import { GOAL, MODE_NAMES, classAt } from "./race-rules.js";
import { FROST_ROOM_PROTOCOL } from "./frost-arena.js";
import { CITY_ROOM_PROTOCOL } from "./city-rules.js";
import { PORTAL_ROOM_PROTOCOL } from "./portal-rules.js";

import { newPlayerId, roomPlayerId } from "./room-identity.js";

const rules = {
  harvest: "First to 100 points wins. A collision with terrain or another snake costs 10 points.",
  deathsnake: "First crash ends the round. Grow four segments per fruit and one every four seconds. Share one Fruit Magnet.",
};
function survivalResult(result, nameOf) {
  const names = result.survivors.map(nameOf);
  const verdict = names.length ? names.join(" & ") + (names.length === 1 ? " wins!" : " survive!") : "Draw!";
  const causes = { wall: "hit the boundary", shoal: "hit a shoal", terrain: "hit the terrain", tree: "hit the oak", traffic: "hit a car", body: "hit another snake", self: "hit their own tail", "head-on": "collided head-on", burned: "burned to the tail", bombed: "was caught in a blast", left: "left the room" };
  return verdict + " " + result.out.map(({ slot, cause }) => nameOf(slot) + " " + causes[cause]).join(" · ") + ".";
}

export function setupRooms(game) {
  const raceUrl = import.meta.env.VITE_RACE_URL;
  const peerRooms = import.meta.env.VITE_PAGES_BUILD === "true" && !raceUrl;
  let attempt = 0;
  const dialog = document.querySelector("#race-dialog");
  const joinPanel = document.querySelector("#race-entry");
  const lobby = document.querySelector("#race-lobby");
  const info = document.querySelector("#room-info");
  const start = document.querySelector("#race-start");
  const field = document.querySelector("#room-input");
  const identity = document.querySelector("#race-profile");
  const board = document.querySelector("#standings");
  let socket,
    joined = false,
    slot,
    code,
    phase,
    boardText = "";
  const scores = new Map();
  let inviteHost, mode;
  const modes = document.querySelector("#room-modes");
  const selectedMode = () => modes.querySelector(":checked").value;
  function displayMode(value) {
    mode = value === "deathsnake" ? value : "harvest";
    document.querySelector("#room-title").textContent = MODE_NAMES[mode];
    document.querySelector("#room-rules").textContent = rules[mode];
  }
  modes.onchange = () => displayMode(selectedMode());
  displayMode(selectedMode());
  function open() {
    game.pause();
    if (!dialog.open) dialog.showModal();
  }
  function close() {
    attempt++;
    steerTimer(false);
    const old = socket;
    socket = null;
    old?.close();
    if (joined) {
      joined = false;
      game.leave();
    }
    joined = false;
    phase = null;
    boardText = "";
    board.textContent = "";
    board.hidden = true;
    joinPanel.hidden = false;
    identity.hidden = false;
    lobby.hidden = true;
    info.textContent = "";
    dialog.close();
    displayMode(selectedMode());
  }
  async function connect(type) {
    if (type === "join" && !/^[0-9a-f]{6}$/i.test(field.value.trim())) {
      info.textContent = "Enter the six-character room code.";
      field.focus();
      return;
    }
    const id = ++attempt;
    socket?.close();
    socket = null;
    const roomCode = field.value.trim().toUpperCase();
    const playerId = type === "create" ? newPlayerId() : roomPlayerId(roomCode);
    const profile = game.profile();
    if (!profile.name) {
      info.textContent = "Enter a display name before you can race.";
      document.querySelector("#racer-name").focus();
      return;
    }
    const request = { type, protocol:PORTAL_ROOM_PROTOCOL, code:roomCode, playerId, profile, map:game.map(), seed:game.layoutSeed(), mode:selectedMode() };
    info.textContent = "Connecting…";
    function receive(m) {
      if (attempt !== id) return;
      if (m.type === "error") {
        info.textContent = m.message;
        return;
      }
      if (m.type === "joined") {
        if (joined) return;
        if (classAt(profile.cls).ability.id==="portal" && !(m.protocol>=PORTAL_ROOM_PROTOCOL))
          return disconnected("The room host or server needs the latest Orbit Snake build for Riftwalker.");
        if ((m.map === "city" && !(m.protocol >= CITY_ROOM_PROTOCOL)) ||
          (type === "create" && request.map === "city" && m.map !== "city"))
          return disconnected("The room server needs the latest Orbit Snake build to load After Hours.");
        if (m.map === "ice" && !(m.protocol >= FROST_ROOM_PROTOCOL))
          return disconnected("The room host needs to reload Orbit Snake for the updated Frost Igloo.");
        if (!Number.isInteger(m.seed)) {
          info.textContent = "The room host needs the latest Orbit Snake build.";
          return;
        }
        joined = true;
        roomPlayerId(m.code, playerId);
        inviteHost = m.lanAddress;
        slot = m.slot;
        code = m.code;
        joinPanel.hidden = true;
        lobby.hidden = false;
        document.querySelector("#room-code").textContent = code;
        displayMode(m.mode);
        game.join(m.map, slot, mode, m.seed);
      }
      if (!joined) return;
      if (m.type === "lobby") {
        const before = phase;
        phase = m.phase;
        if (phase === "finished" && before === "playing") game.finish(m.result ? m.result.survivors.includes(slot) : m.winner === slot);
        if (phase === "playing" && before !== phase) scores.clear();
        document.querySelector("#back-race").hidden = phase !== "playing";
        identity.hidden = phase === "playing"; // identity is lobby-only: locked mid-match
        if (m.profiles) game.profiles(m.profiles, m.phase !== "playing"); // mid-race echoes record for next match, never re-skin
        document.querySelector("#room-members").textContent = m.members
          .map(
            (i) =>
              game.racerName(i) +
              (i === slot ? " (you)" : "") +
              (phase === "finished" && mode === "harvest" ? " " + (scores.get(i) || 0) : ""),
          )
          .join(" · ");
        game.members(m.members);
        start.hidden = m.host !== slot || phase === "playing";
        start.disabled = m.members.length < 2;
        start.textContent = phase === "finished" ? "Play again" : mode === "deathsnake" ? "Start Deathsnake" : "Start race";
        info.textContent =
          phase === "finished"
            ? (m.result ? survivalResult(m.result, game.racerName) : game.racerName(m.winner) + " wins!")
            : m.members.length < 2
              ? (peerRooms && m.host === slot ? "Share the code and keep this game open while hosting." : "Waiting for a second racer.")
              : m.host === slot
                ? "Ready to race."
                : "Waiting for the host.";
        if (phase === "playing") {
          if (before !== "playing") {
            boardText = "";
            game.start(mode);
            dialog.close();
            board.hidden = false;
            steerTimer(true);
          }
        } else {
          steerTimer(false);
          game.bombs([]);
          game.portals([]);
          board.hidden = phase !== "finished";
          if (!dialog.open) dialog.showModal(); // re-showing an open modal throws
        }
      }
      if (m.type === "items") game.items(m.items);
      if (m.type === "drop") game.drop(m.item);
      if (m.type === "ability") game.ability(m.slot, m.id);
      if (m.type === "bomb-blast") game.bombBlast(m.bomb,m.victims,slot);
      if (m.type === "bomb-blocked") game.bombBlocked();
      if (m.type === "portal-blocked") game.portalBlocked(m.message);
      if (m.type === "portal-impact") game.portalImpact(m);
      if (m.type === "portal-transit") game.portalTransit(m);
      if (m.type === "frost-impact") game.frostImpact(m,m.slots.includes(slot));
      if (m.type === "pickup") game.pickup(m, slot);
      if (m.type === "frame") {
        game.frame(m.players, slot, m.fruitMoves, m.frost, m.cityTime);
        game.bombs(m.bombs ?? []);
        game.portals(m.portals ?? []);
        for (const p of m.players) scores.set(p.slot, p.score);
        const byLength = mode === "deathsnake";
        const lines = [...m.players]
          .sort((a, b) => (byLength ? b.length - a.length : b.score - a.score) || a.slot - b.slot)
          .map(
            (p) =>
              game.racerName(p.slot) +
              (p.slot === slot ? " (you)" : "") +
              "  " +
              (byLength ? p.length + " seg" : p.score),
          );
        const next = lines.join("   ·   ");
        if (next !== boardText) {
          board.textContent = next;
          boardText = next;
        }
      }
    }
    function disconnected(message) {
      if (attempt !== id) return;
      close();
      open();
      info.textContent = message;
    }
    try {
      if (peerRooms) {
        const { connectPeerRoom } = await import("./peer-rooms.js");
        if (attempt === id) socket = connectPeerRoom(request, receive, disconnected, message => {
          if (attempt === id && !joined) info.textContent = message;
        });
      } else {
        const ws = new WebSocket(raceUrl || ((location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/race"));
        const send = message => {
          if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
        };
        socket = { close: () => ws.close(), send };
        ws.onopen = () => send(request);
        ws.onmessage = event => receive(JSON.parse(event.data));
        ws.onclose = () => disconnected("Connection closed. Create or join a room to reconnect.");
        ws.onerror = () => disconnected("Could not reach the room server. Try again.");
      }
    } catch {
      disconnected("Could not open multiplayer. Check your connection and try again.");
    }
  }
  document.querySelectorAll("[data-open-race]").forEach(
    (button) =>
      (button.onclick = () => {
        open();
        if (phase === "playing")
          info.textContent = mode === "deathsnake" ? "Deathsnake in progress · First crash ends the round" : "Race in progress · First to " + GOAL;
      }),
  );
  document.querySelector("#create-room").onclick = () => connect("create");
  document.querySelector("#join-form").onsubmit = (e) => {
    e.preventDefault();
    connect("join");
  };
  document.querySelector("#exit-room").onclick = close;
  document.querySelector("#back-race").onclick = () => dialog.close();
  dialog.addEventListener("cancel", (e) => {
    if (joined) {
      e.preventDefault();
      if (phase === "playing") dialog.close();
    } else close();
  });
  start.onclick = () => socket?.send({ type: "start" });
  const invite = new URLSearchParams(location.search).get("room");
  if (invite) {
    field.value = invite.toUpperCase().slice(0, 6);
    open();
  }
  document.querySelector("#copy-invite").onclick = async () => {
    const url = new URL(location.href);
    if (inviteHost && !raceUrl) url.hostname = inviteHost;
    url.searchParams.set("room", code);
    try {
      await navigator.clipboard.writeText(url.href);
      info.textContent = "Invite link copied.";
    } catch {
      info.textContent =
        "Share room code " + code + " with a friend on this server.";
    }
  };
  const latest=[0,0], neutral=[0,0,0], lastAxes=[0,0,0];
  let lastInput=-Infinity, sendTimer=0;
  function pumpInput(time) {
    if (phase !== "playing" || !socket) return;
    // Read the axes live, not last-frame values: in a frozen tab the rAF
    // loop never refreshes, but key events keep landing in the keyboard set.
    const live = dialog.open ? neutral : game.input ? game.input() : latest;
    const [x,y,b=0]=live;
    const changed=Math.abs(x-lastAxes[0])>.012 || Math.abs(y-lastAxes[1])>.012 || b!==lastAxes[2];
    if (time-lastInput<(changed ? 20 : 75)) return;
    lastInput=time;
    lastAxes[0]=x;lastAxes[1]=y;lastAxes[2]=b;
    socket.send({type:"steer",x,y,b});
  }
  function steerTimer(on) {
    if (on && !sendTimer) {
      lastInput=-Infinity;
      sendTimer=setInterval(()=>pumpInput(performance.now()),30);
    }
    else if (!on && sendTimer) {
      clearInterval(sendTimer);
      sendTimer = 0;
    }
  }
  return {
    activate() { if (phase === "playing" && !dialog.open) socket?.send({ type:"act" }); },
    get mode() { return mode; },
    get joined() {
      return joined;
    },
    get playing() {
      return phase === "playing";
    },
    shareProfile() {
      if (joined) socket?.send({ type: "profile", ...game.profile() });
    },
    tick(time, x, y) {
      latest[0] = x;
      latest[1] = y;
      pumpInput(time);
    },
  };
}
