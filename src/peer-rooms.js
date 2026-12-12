import { Peer } from "peerjs";
import { createBrowserRaceHost } from "./browser-race-host.js";
import { newPlayerId } from "./room-identity.js";

const roomId = code => "orbit-snake-race-v1-" + code;
const roomBus = code => "orbit-snake-room-" + code;
// Room codes must vary per create, even from one identity-cached tab.
const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(3)),
  byte => byte.toString(16).padStart(2, "0")).join("").toUpperCase();
const connectionFailed = "Could not connect to the host. Keep the host’s game open and try another network.";

export function connectPeerRoom(request, receive, disconnected, status) {
  const hosting = request.type === "create";
  const code = hosting ? newCode() : request.code;
  const hostId = roomId(code);
  const attemptId = newPlayerId();
  const peer = new Peer(hosting ? hostId : "orbit-guest-" + attemptId, {
    secure: true,
    config: { iceServers: [
      // STUN only: every free public TURN pool (peerjs', openrelay's) has
      // shut down, and pointing at a dead relay would stall gathering.
      { urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] },
      { urls: "stun:stun.cloudflare.com:3478" },
    ] },
  });
  const local = {};
  const pendingTimers = new Set();
  const tabs = new Map(); // same-origin tabs, keyed by their attempt id
  let bus = null, viaBus = false;
  let lastBusAt = 0, busWatched = false, busPhase = "waiting", busGaveUp = false;
  let closed = false, joined = false, ready = false, started = false;
  let guest, outbound, race, helloTimer, attempts = 0;

  function later(fn, ms) {
    const timer = setTimeout(() => {
      pendingTimers.delete(timer);
      if (!closed) fn();
    }, ms);
    pendingTimers.add(timer);
    return timer;
  }
  const deadline = later(() => fail(hosting
    ? "Could not open a room. Try creating one again." : connectionFailed), 30000);

  function close() {
    if (closed) return;
    closed = true;
    for (const timer of pendingTimers) clearTimeout(timer);
    race?.close();
    clearInterval(helloTimer);
    if (bus) {
      try {
        if (hosting) for (const ep of tabs.values())
          bus.postMessage({ to: ep.attemptId, from: "host", m: { type: "error", message: "The host left the room." } });
        else if (viaBus)
          bus.postMessage({ to: "host", from: attemptId, m: { type: "leave" } });
        bus.close();
      } catch {}
      bus = null;
    }
    peer.destroy();
  }
  function fail(message) {
    if (closed) return;
    close();
    disconnected(message);
  }
  function deliver(message) {
    if (closed || !message || typeof message !== "object") return;
    if (message.type === "error") return fail(message.message);
    if (message.type === "joined") {
      if (joined) return;
      joined = true;
    }
    if (!joined) return;
    if (!ready && message.type === "lobby") {
      ready = true;
      clearTimeout(deadline);
      clearInterval(helloTimer);
    }
    receive(message);
  }
  function broadcastTo(player, message) {
    if (player === local) deliver(message);
    else if (player.attemptId) player.send(message); // same-origin tab: postMessage, no backpressure gate needed
    else if (player.open) {
      // Only ordinary frames are replaceable. A rejoin frame may carry the one
      // copy of a split trail, and game events still need reliable delivery.
      if (message.type === "frame" && player.dataChannel.bufferedAmount >= 8192 &&
          !message.players.some(p=>p.portalTrail)) return;
      player.send(message);
    }
  }
  function rejectPlayer(player) {
    if (player.attemptId) tabs.delete(player.attemptId);
    else if (player!==local) player.close({flush:true});
  }

  // Either side can open the channel. Only the guest chooses a path and sends
  // a join request. Probing a second path therefore never consumes a seat.
  function guestChannel(channel) {
    function select() {
      if (closed || (guest && guest !== channel)) return channel.close();
      if (guest === channel) return;
      guest = channel;
      status("Connected to the host. Joining the room…");
      const hello = () => {
        if (!ready && channel.open) channel.send({ type: "join" });
      };
      hello();
      helloTimer = setInterval(hello, 1000);
    }
    channel.on("open", select);
    channel.on("data", message => {
      if (channel === guest) deliver(message);
    });
    function lost() {
      if (closed || channel !== guest) return;
      if (joined) return fail("Lost the connection to the host. Reopen the invite to join again.");
      guest = undefined;
      clearInterval(helloTimer);
      dial();
    }
    channel.on("close", lost);
    channel.on("error", lost);
    if (channel.open) select();
  }
  function dial() {
    if (closed || guest || peer.disconnected || attempts >= 2) return;
    attempts++;
    outbound?.close();
    if (attempts > 1) status("Retrying the connection to the host…");
    outbound = peer.connect(hostId, {
      reliable: true, serialization: "json",
      metadata: { protocol: request.protocol, attemptId, playerId: request.playerId, profile: request.profile },
    });
    guestChannel(outbound);
    if (attempts === 1) later(dial, 10000);
  }
  function hostChannel(channel, metadata) {
    function admit() {
      if (!closed && channel.open) race.add(channel,metadata.protocol ?? 1,metadata.playerId,metadata.profile);
    }
    // Older guests expect the host to announce their seat on open.
    if (!(metadata.protocol >= 3)) channel.on("open", admit);
    channel.on("data", message => {
      if (!message || typeof message !== "object") return;
      if (message.type === "join") admit();
      else race.input(channel, message);
    });
    channel.on("close", () => { if (!closed) race.remove(channel); });
    channel.on("error", () => {
      if (!closed) race.remove(channel);
      channel.close();
    });
  }
  // Same-origin tabs skip WebRTC entirely: a BroadcastChannel carries the room
  // between tabs of one browser at zero hops, where P2P pairing is flakiest.
  function openBus() {
    if (!window.BroadcastChannel) return;
    try { bus = new BroadcastChannel(roomBus(code)); } catch { return; }
    bus.onmessage = ({ data }) => {
      if (closed || !data || data.to !== "host" || !data.from || !data.m) return;
      let ep = tabs.get(data.from);
      if (!ep) {
        if (data.m.type !== "join") return;
        ep = { attemptId: data.from, send: m => { try { bus.postMessage({ to: data.from, from: "host", m }); } catch {} } };
        tabs.set(data.from, ep);
        race.add(ep,data.m.protocol ?? 3,data.m.playerId,data.m.profile);
        return;
      }
      if (data.m.type === "leave") { race.remove(ep); tabs.delete(ep.attemptId); return; }
      race.input(ep, data.m);
    };
  }
  function dialViaBus() {
    if (window.BroadcastChannel) {
      try { bus = new BroadcastChannel(roomBus(code)); } catch { bus = null; }
      if (bus) {
        bus.onmessage = ({ data }) => {
          if (closed || !data || data.from !== "host" || (data.to && data.to !== attemptId) || !data.m) return;
          viaBus = true; // an answer means the host tab is on this channel
          lastBusAt = performance.now();
          if (data.m.type === "lobby") busPhase = data.m.phase;
          if (!busWatched) {
            busWatched = true;
            // A closed channel fires no event: while the round is running,
            // silence can only mean the host tab vanished.
            later(function watch() {
              if (viaBus && busPhase === "playing" && performance.now() - lastBusAt > 6000)
                fail("Lost the host tab. Ask for a new invite.");
              else later(watch, 2000);
            }, 2000);
          }
          deliver(data.m);
        };
        bus.postMessage({ to: "host", from: attemptId, m: { type:"join", protocol:request.protocol, playerId:request.playerId, profile:request.profile } });
        later(() => {
          if (joined) return;
          try { bus.close(); } catch {}
          bus = null;
          busGaveUp = true; // peer.on('open') dials if signaling lagged behind
          if (started) dial();
        }, 1200);
        return;
      }
    }
    dial();
  }
  // Set up synchronously: same-tab players shouldn't wait on PeerJS signaling,
  // and cross-device guests start their bus probe immediately too.
  if (hosting) {
    race=createBrowserRaceHost(code,request,broadcastTo,rejectPlayer,
      ()=>fail("The room simulation stopped. Open a new room to keep playing."));
    race.add(local,request.protocol,request.playerId,request.profile);
    openBus();
  } else {
    status("Contacting the host…");
    dialViaBus();
  }
  peer.on("open", () => {
    if (closed) return;
    started = true;
    // Hosting needs nothing from signaling once the bus is up; guests only
    // reach dial() through the busGaveUp path (peer-to-peer is the fallback).
    if (!hosting && !guest && busGaveUp) dial();
  });
  peer.on("connection", channel => {
    const meta = channel.metadata || {};
    if (!hosting) {
      if (channel.peer === hostId && meta.replyTo === attemptId) guestChannel(channel);
      else channel.close();
      return;
    }
    if (!race) return channel.close();
    hostChannel(channel, meta);
    if (meta.protocol >= 3 && meta.attemptId && !meta.replyTo) {
      // When the first offer stalls, try the opposite negotiation direction.
      later(() => {
        if (channel.open || !channel.peerConnection || peer.disconnected) return;
        const reply = peer.connect(channel.peer, { reliable: true, serialization: "json",
          metadata: { replyTo: meta.attemptId } });
        hostChannel(reply, meta);
        later(() => { if (!reply.open) reply.close(); }, 12000);
      }, 2500);
    }
    later(() => { if (!channel.open) channel.close(); }, 18000);
  });
  peer.on("error", error => {
    if (error.type === "peer-unavailable") {
      if (!hosting && !guest && attempts >= 2)
        fail("Room unavailable. Check the code or ask the host for a new invite.");
    } else if (error.type === "unavailable-id") {
      fail("Room address is already in use. Try again.");
    } else if (error.type !== "webrtc" && !(started && error.type === "network")) {
      // Candidate failures and signaling interruptions have their own retry
      // paths and can occur even when the game channel is still healthy.
      fail("Could not connect to multiplayer. Check your connection and try again.");
    }
  });
  peer.on("disconnected", () => {
    if (closed) return;
    later(() => {
      if (peer.disconnected && !peer.destroyed) peer.reconnect();
    }, 750);
  });
  return {
    close,
    send(message) {
      if (closed) return;
      if (hosting) race.input(local, message);
      else if (viaBus && bus) { try { bus.postMessage({ to: "host", from: attemptId, m: message }); } catch {} }
      else if (guest?.open) guest.send(message);
    },
  };
}
