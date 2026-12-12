import {
  GOAL,
  EFFECTS,
  RACERS,
  FRUIT_CATCH_RADIUS,
  MAGNET_PULL,
  classAt,
  skinHex,
  CLASSES,
  MAX_LENGTH,
  STAR,
  STAR_BONUS,
  BOMB,
  reward,
  roundLength,
} from "./race-rules.js";

import { outsideArena } from "./arena-shape.js";
import { createArenaLayout, racingOpening, terrainHit } from "./arena-layout.js";
import { seedTrail, recordTrail, snakeContacts, blastHitsSnake, tailHasPassed, portalTrailForReconnect } from "./snake-contact.js";
import { bombDamage, queueBombAtHead } from "./bomb-rules.js";
import { validCosmetic, validPet } from "./progression.js";
import { createFrostVolley, FROST_ROOM_PROTOCOL, FROST_SLOW, frostFruit } from "./frost-arena.js";
import { CITY_ROOM_PROTOCOL, cityFruit, cityTrafficHit } from "./city-rules.js";
import { PORTAL_ROOM_PROTOCOL, addPortalSeam, advancePortalShot, createPortalPair, firePortal, portalCrossing, portalView } from "./portal-rules.js";

const dt = 1 / 30;
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const portalTraffic=(point,time)=>cityTrafficHit(point,time,.12);
function clearPull(map, blockers, item, player, length) {
  if (length <= .65) return true;
  const samples = Math.ceil(length / .65);
  const step = { x:(player.x-item.x)/samples, y:(player.y-item.y)/samples, z:(player.z-item.z)/samples };
  const sample = { x:item.x, y:item.y, z:item.z };
  for (let i=1; i<samples; i++) {
    sample.x += step.x;
    sample.y += step.y;
    sample.z += step.z;
    if (outsideArena(map,sample,.30) || terrainHit(map,blockers,sample,.30)) return false;
  }
  return true;
}
function home(p, opening) {
  Object.assign(p, opening, { pitch:0, sx:0, sy:0, queuedBomb:null, portals:null, frostUntil:0 });
  p.life++;
  seedTrail(p);
}
// Player-chosen identity: a display name plus one of the selectable skins
// (0 keeps the classic scales). Anything malformed falls back to null so
// peers use slot defaults, matching how older builds behaved.
function cleanProfile(value) {
  return {
    name: typeof value?.name === "string" && value.name.trim() ? value.name.trim().slice(0, 16) : null,
    skin: Number.isInteger(value?.skin) && value.skin >= 0 && value.skin <= RACERS.length ? value.skin : null,
    cls: Number.isInteger(value?.cls) && value.cls >= 0 && value.cls < CLASSES.length ? value.cls : 0,
    cosmetic: validCosmetic(value?.cosmetic),
    pet: validPet(value?.pet),
  };
}

// Each room has one simulation, owned by the Node server or the browser hosting the race.
export function createRace(code, map, send, selectedMode, layoutSeed = 0) {
  const mode = selectedMode === "deathsnake" ? "deathsnake" : "harvest";
  const room = {
    code,
    map: ["reef", "garden", "crystal", "ice", "city"].includes(map) ? map : "reef",
    players: new Map(),
    host: 0,
    phase: "waiting",
  };
  const seed = Number.isInteger(layoutSeed) ? layoutSeed >>> 0 : 0;
  const {blockers} = createArenaLayout(room.map,seed);
  const openings = Array.from({length:4},(_,slot)=>racingOpening(room.map,blockers,slot,mode));
  // Include shifted fruit in subsequent snapshots so a dropped frame can't
  // leave a guest looking at the original spawn position.
  const displaced = new Map();
  const bombs = new Map();
  const city=room.map==="city";
  const frost=room.map==="ice" ? createFrostVolley(({x,y,z},victims)=>{
    publish(room,"frost-impact",{ x,y,z, slots:victims.map(p=>p.slot) });
  }) : null;
  let nextBombId = 0;
  function applyProfile(player, profile, keepClass = false) {
    const clean = cleanProfile(profile);
    if (room.phase === "playing") {
      clean.cosmetic = player.cosmetic;
      clean.pet = player.pet;
      if (keepClass) clean.cls = player.cls;
    }
    Object.assign(player,clean);
  }
  function publish(room, type, fields, recipient) {
    if (recipient !== undefined) return send(recipient, { type, ...fields });
    for (const socket of room.players.keys()) send(socket, { type, ...fields });
  }
  function lobby(room, recipient) {
    publish(room, "lobby", {
      phase: room.phase,
      host: room.host,
      members: [...room.players.values()].map((p) => p.slot),
      profiles: [...room.players.values()].map((p) => ({ slot: p.slot, name: p.name ?? null, skin: p.skin ?? null, cls: p.cls, cosmetic: p.cosmetic, pet: p.pet })),
      winner: room.winner,
      result: room.result,
    }, recipient);
  }
  function snapshot(room, recipient) {
    const time=room.elapsed*dt;
    const portals=[...room.players.values()].map(p=>portalView(p.portals,time)).filter(Boolean);
    publish(room, "frame", {
      ...(portals.length ? {portals} : {}),
      ...(frost ? { frost:[room.elapsed*dt,frost.spent] } : {}),
      ...(city ? { cityTime:room.elapsed*dt } : {}),
      ...(bombs.size ? { bombs: [...bombs.values()].map(({ expires,...bomb }) => ({
        ...bomb, remaining: (expires-room.elapsed)*dt,
      })) } : {}),
      ...(displaced.size ? {
        fruitMoves: room.items.filter(item=>displaced.has(item.id))
          .map(({id,x,y,z})=>({id,x,y,z,pulling:displaced.get(id)})),
      } : {}),
      players: [...room.players.values()].map((p) => ({
        slot: p.slot,
        x: p.x,
        y: p.y,
        z: p.z,
        yaw: p.yaw,
        pitch: p.pitch,
        life: p.life,
        score: p.score,
        catches: p.catches,
        length: p.length,
        effect: p.effect,
        remaining: Math.ceil(p.time),
        ab: p.act ?? null,
        boost: p.boosting ? 1 : 0,
        beam: p.beam ? 1 : 0,
        ...(p.queuedBomb ? { bombQueued:true } : {}),
        ...(p.portals?.readyAt>time ? { portalCd:p.portals.readyAt-time } : {}),
        ...(recipient!==undefined && p.trail.some(point=>point.portalBreak) ? {portalTrail:portalTrailForReconnect(p)} : {}),
        ...(p.knockoutCount ? { knockouts:[p.knockoutSeries,p.knockoutCount] } : {}),
        cd: Math.max(0, Math.ceil((p.readyAt - room.elapsed) / 30)),
        // The chain ring is drawn by the client, so the chain clock has to come from
        // here: seconds left, not the count, which the take message already carries.
        // Ungrouped and unrounded so the arc can drain smoothly between frames.
        chainLeft: p.chain ? Math.max(0, (p.chainUntil - room.elapsed) * dt) : 0,
      })),
    }, recipient);
  }
  function randomSpot(room, item, kind=item?.kind) {
    const clear=spot=>!outsideArena(room.map,spot,1.5) && !terrainHit(room.map,blockers,spot,2)
      && room.items.every(o=>o===item || distance(spot,o)>3)
      && [...room.players.values()].every(p=>distance(spot,p)>5);
    if ((frost || city) && kind && !EFFECTS[kind] && (kind===STAR || Math.random()<.68)) {
      const route=(city ? cityFruit : frostFruit)(kind===STAR,clear);
      if (route) return route;
    }
    for (;;) {
      const r = 26 * Math.sqrt(Math.random()),
        a = Math.random() * 2 * Math.PI;
      const spot = {
        x: r * Math.cos(a),
        y: city ? Math.random()*18-9 : Math.random() * 13 - 7,
        z: r * Math.sin(a),
      };
      if (clear(spot)) return spot;
    }
  }
  function start(room) {
    room.items = [];
    displaced.clear();
    bombs.clear();
    frost?.reset();
    room.phase = "playing";
    room.winner = null;
    room.result = null;
    room.elapsed = 0;
    for (const p of room.players.values()) {
      home(p, openings[p.slot]);
      Object.assign(p, { score: 0, catches: 0, length: 5, grace: 0, effect: null, time: 0, act: null, actUntil: 0, readyAt: 0, boost: false, boosting: false, beam: false, segOwed: 0, coinOwed: 0, siphonSeg: 0, siphonScore: 0, cinders: 0, burn: 0, burned: 0, scoreBurn: 0, extra: 0, grow: 0, chain: 0, chainUntil: 0 });
      const appleDistance = Math.min(10,openings[p.slot].runway-1);
      const opening = mode === "deathsnake" ? [["apple",appleDistance]]
        : [["magnet",Math.min(4,appleDistance*.5)],["apple",appleDistance]];
      for (const [kind, d] of opening) {
        room.items.push({
          id: room.items.length,
          kind,
          x: p.x + Math.sin(p.yaw) * d,
          y: p.y,
          z: p.z - Math.cos(p.yaw) * d,
        });
      }
    }
    const powers = mode === "deathsnake" ? ["magnet"]
      : ["double","double","magnet","magnet"];
    for (const kind of ["pear","mandarin","apple","pear",...powers])
      room.items.push({ id: room.items.length, kind, ...randomSpot(room,undefined,kind) });
    if (frost || city) room.items.push({ id:room.items.length, kind:STAR, ...randomSpot(room,undefined,STAR) });
    // Cinders needs its golden fruit on the board before the first burn, so every
    // Beam snake starts the round with a star of its own somewhere in the arena.
    // What the line burns drags that star to the point of contact.
    for (const p of room.players.values())
      if (classAt(p.cls).passive?.star)
        room.items.push({ id: room.items.length, kind: STAR, caster: p.slot, ...randomSpot(room,undefined,STAR) });
    lobby(room);
    publish(room, "items", { items: room.items });
    snapshot(room);
  }
  function finishDeathsnake(hits) {
    room.phase = "finished";
    bombs.clear();
    room.result = {
      out: [...hits].map(([slot, cause]) => ({ slot, cause })),
      survivors: [...room.players.values()].map(p => p.slot).filter(slot => !hits.has(slot)),
    };
    snapshot(room);
    lobby(room);
  }
  function armQueuedBomb(p) {
    const queued = p.queuedBomb;
    if (!queued || !tailHasPassed(p,p.trail,p.length,queued.anchor)) return;
    const {x,y,z} = queued;
    const id = nextBombId++;
    p.queuedBomb=null;
    p.readyAt=room.elapsed+BOMB.cooldown/dt;
    bombs.set(id,{ id,x,y,z,owner:p.slot,expires:room.elapsed+BOMB.fuse/dt });
  }
  function detonateBombs(players, hits, attackers) {
    const damage = new Map(), blasts = [];
    for (const [id,bomb] of bombs) {
      if (room.elapsed < bomb.expires) continue;
      bombs.delete(id);
      const victims = [];
      for (const p of players) {
        if (p.grace || !blastHitsSnake(bomb,BOMB.radius,p,p.trail,p.length)) continue;
        victims.push(p.slot);
        if (!damage.has(p)) damage.set(p,[]);
        damage.get(p).push(bomb.owner);
      }
      const { expires,...position } = bomb;
      blasts.push({ bomb:position, victims });
    }
    // Resolve every intersection before shortening anyone. Two blasts in one
    // tick can both hit the same section of tail.
    const injuries = new Map();
    for (const [p,owners] of damage) {
      const impact = bombDamage(p.length,p.score,owners.length);
      const lethalBlast = Math.max(0,Math.ceil((p.length-BOMB.minimumLength)/BOMB.segments)-1);
      p.burned += impact.segments;
      p.length -= impact.segments;
      p.score -= impact.points;
      p.chain = 0;
      injuries.set(p.slot,impact);
      if (impact.fatal) {
        hits.set(p.slot,"bombed");
        attackers.set(p.slot,owners[lethalBlast]);
      }
    }
    for (const { bomb,victims } of blasts)
      publish(room,"bomb-blast",{ bomb, victims:victims.map(slot=>({ slot,...injuries.get(slot) })) });
  }
  // Ids are handed out by position in the list, which is unique because a fruit
  // that is eaten gets moved rather than removed. The maximum is only for the one
  // thing that can add a fruit mid-round: a Beam snake's first cinder.
  const nextItemId = () => 1 + room.items.reduce((top, item) => Math.max(top, item.id), -1);
  function beamBurns(players) {
    // A beam is a ray, not an area. Whatever is held on the line pays 5/3 of
    // what the caster pays to keep it lit - body first, purse alongside it -
    // and half of everything stripped off sticks to the caster. That is the
    // whole trick of the kit: an empty line is ruinous and a connected one
    // nearly pays for itself. A graze along the visible body does it at half
    // rate, and nothing is taken below the tail floor or past a rival's purse.
    // Anything the line drains all the way down to that floor is finished with:
    // the slots it kills belong to the caller, which folds them into the same
    // contact list as walls, tails and heads.
    const killed = new Map();
    for (const p of players) {
      if (!p.beam) continue;
      const a = classAt(p.cls).ability;
      const range = a.range ?? 14, reach = (a.width ?? .62) + .55;
      const prey = a.prey ?? 5 / 3, keep = a.keep ?? .5;
      // The line leaves six segments of body behind - the same floor the caster
      // burns down to - and the tick a rival crosses it is the tick they are
      // finished. Six rather than the game's own tail of five so that reaching
      // the bottom means the burn got there first.
      const floor = a.floor ?? a.min ?? 6;
      const segs = (a.drain ?? 1) * prey, coins = segs * (a.points ?? 5);
      const dx = Math.sin(p.yaw) * Math.cos(p.pitch);
      const dy = Math.sin(p.pitch);
      const dz = -Math.cos(p.yaw) * Math.cos(p.pitch);
      const onLine = (x, y, z) => {
        const along = x * dx + y * dy + z * dz;
        return along > 0 && along <= range && x * x + y * y + z * z - along * along < reach * reach;
      };
      let cooked = null; // the last rival the line actually took body from
      for (const v of players) {
        if (v === p || v.grace) continue;
        let rate = 0;
        if (onLine(v.x - p.x, v.y - p.y, v.z - p.z)) rate = 1;
        else for (let i = 6; v.trail && i < v.trail.length && i < (v.length - 1) * 2; i += 6)
          if (onLine(v.trail[i].x - p.x, v.trail[i].y - p.y, v.trail[i].z - p.z)) { rate = .5; break; }
        if (!rate) { v.segOwed = v.coinOwed = 0; continue; } // the contact broke: no debt banks
        const whole = Math.max(0, Math.floor(v.length - floor)); // body the line can take
        v.segOwed = (v.segOwed || 0) + segs * rate * dt;
        const taken = Math.min(Math.floor(v.segOwed + 1e-6), whole);
        if (taken) {
          v.segOwed -= taken;
          v.burned += taken;
          v.length = Math.max(5, roundLength(mode, v.catches, room.elapsed) + v.extra - v.burned);
          p.siphonSeg += taken * keep;
          p.cinders = (p.cinders || 0) + taken; // Cinders counts what came off
          cooked = v;
        } else if (!whole) v.segOwed = 0; // nothing above the floor left to take
        if (mode !== "deathsnake") {
          // Deathsnake's purse is a tiebreaker, not a resource, so there the
          // line only ever takes body - from both snakes.
          v.coinOwed = (v.coinOwed || 0) + coins * rate * dt;
          const paid = Math.min(Math.floor(v.coinOwed + 1e-6), v.score);
          if (paid) { v.coinOwed -= paid; v.score -= paid; p.siphonScore += paid * keep; }
          else if (!v.score) v.coinOwed = 0; // a broke rival simply cannot pay
        }
        // Burned to the floor is burned out. Crossing it is the kill, not sitting
        // on it: a rival already six long is too thin to finish, and one who
        // respawns back into the line is not burned twice for the same tail.
        if (whole && v.length <= floor) killed.set(v.slot,p.slot);
      }
      // Cinders: eight segments come off a rival and the golden fruit slides
      // along the line to the spot where they stood, so a good burn always has
      // something to show for it. It drags rather than spawns because every Beam
      // snake's star is already in play from the first tick of the round.
      const need = classAt(p.cls).passive?.star ?? 0;
      if (need && p.cinders >= need && cooked) {
        p.cinders -= need;
        const star = room.items.find(item => item.kind === STAR && item.caster === p.slot);
        if (star) {
          Object.assign(star, { x: cooked.x, y: cooked.y, z: cooked.z });
          displaced.delete(star.id);
          publish(room, "drop", { item: { ...star } });
        } else {
          // A Beam snake that joined after the round began never had its star laid
          // out with the board, so the first burn seats one at the point of contact
          // instead of quietly doing nothing. Clients meet a fruit they have never
          // seen with raceItem, so all it needs is an id nobody is holding.
          const born = { id: nextItemId(), kind: STAR, caster: p.slot, x: cooked.x, y: cooked.y, z: cooked.z };
          room.items.push(born);
          publish(room, "drop", { item: { ...born } });
        }
      }
      // The take lands the way Chain Pay's thirds of a segment do: banked on top
      // of the body, and never beyond what a snake can actually draw.
      const grown = Math.min(Math.floor(p.siphonSeg + 1e-6), Math.max(0, MAX_LENGTH - p.length));
      if (grown) {
        p.siphonSeg -= grown;
        p.extra += grown;
        p.length = Math.max(5, roundLength(mode, p.catches, room.elapsed) + p.extra - p.burned);
      }
      const kept = Math.floor(p.siphonScore + 1e-6);
      if (kept) { p.siphonScore -= kept; p.score += kept; }
    }
    return killed;
  }
  // A starfruit laid down by Cinders belongs to the snake that burned for it. It
  // lands on the rival holding the line, so without this the passive would hand
  // the victim a fruit the tick it drops: eight segments off them for +35 to them.
  const claimed = (item, p) => item.caster === undefined || item.caster === p.slot;
  function pullFruit(players, hits) {
    // Magnet power-ups pull at stock range; Gather is a Forager's wider field.
    const magnets = players.filter(p=>(p.effect==="magnet"||p.act==="gather") && !hits.has(p.slot))
      .map(p=>[p, Math.max(p.effect==="magnet" ? MAGNET_PULL : 0, p.act==="gather" ? MAGNET_PULL*1.5 : 0)]);
    if (!magnets.length && !displaced.size) return;
    for (const item of room.items) {
      if (EFFECTS[item.kind]) continue;
      let target;
      let nearest = Infinity, nearestRange = MAGNET_PULL;
      for (const [player, range] of magnets) {
        if (!claimed(item, player)) continue; // nobody hauls in another snake's cinders
        const length = distance(player,item);
        if (length >= range || length >= nearest || !clearPull(room.map,blockers,item,player,length)) continue;
        target = player;
        nearest = length;
        nearestRange = range;
      }
      if (!target || nearest < .001) {
        if (displaced.has(item.id)) displaced.set(item.id,false);
        continue;
      }
      const pullSpeed = 10 + 12 * (1 - nearest/nearestRange);
      const fraction = Math.min(1,pullSpeed*dt/nearest);
      const next = {
        x:item.x+(target.x-item.x)*fraction,
        y:item.y+(target.y-item.y)*fraction,
        z:item.z+(target.z-item.z)*fraction,
      };
      if (outsideArena(room.map,next,.30) || terrainHit(room.map,blockers,next,.30)) {
        if (displaced.has(item.id)) displaced.set(item.id,false);
        continue;
      }
      Object.assign(item,next);
      displaced.set(item.id,true);
    }
  }
  function step(room) {
    const players = [...room.players.values()];
    room.elapsed++;
    const time=room.elapsed*dt;
    for (const p of players) {
      const impact=advancePortalShot(p.portals,time,city ? portalTraffic : undefined);
      if (impact) publish(room,"portal-impact",{slot:p.slot,...impact});
    }
    const portals=players.filter(p=>p.portals?.endAt>time && p.portals.gates.every(Boolean)).map(p=>p.portals);
    for (const p of players) {
      const c = classAt(p.cls);
      p.previous.x = p.x;
      p.previous.y = p.y;
      p.previous.z = p.z;
      p.portalApproach=null;
      p.grace = Math.max(0, p.grace - 1);
      // Boost burns are permanent until more fruit grows the snake back out;
      // Chain Pay's regrown segments (extra) are banked on top of the body.
      p.length = Math.max(5, roundLength(mode, p.catches, room.elapsed) + p.extra - p.burned);
      if (p.act && room.elapsed >= p.actUntil) p.act = null;
      const a = c.ability;
      // The held key always means "my class's ability": only Boost trades speed
      // for fuel, only Beam pays to burn a line it aims by steering. Both run on
      // two fuel tanks - points and length together - and only die when both
      // run dry (Deathsnake stays length-only, because its purse is a
      // tiebreaker rather than fuel). Beam's tanks are twice as leaky.
      p.beam = !!p.boost && a.id === "beam" && (mode === "deathsnake"
        ? p.length > (a.min ?? 6)
        : p.score > 0 || p.length > (a.min ?? 6));
      p.boosting = !!p.boost && a.id === "boost" && (mode === "deathsnake"
        ? p.length > (a.min ?? 6)
        : p.score > 0 || p.length > (a.min ?? 6));
      // The one hard negative: a firing snake is a freight train. Full speed,
      // no turn, so the line has to be chosen before it is lit.
      const turnRate = c.turn * (p.beam ? (a.turn ?? 0.25) : 1);
      p.yaw += p.sx * 1.65 * turnRate * dt;
      p.pitch = clamp(p.pitch - p.sy * 1.22 * turnRate * dt, -1.35, 1.35);
      const travel = (6.6 + 0.12 * Math.min(p.catches, 12)) * dt * c.speed * (p.boosting ? (a.mult ?? 1.5) : 1)
        * (p.frostUntil>time ? FROST_SLOW.speed : 1);
      const direction={x:Math.sin(p.yaw)*Math.cos(p.pitch),y:Math.sin(p.pitch),z:-Math.cos(p.yaw)*Math.cos(p.pitch)};
      p.x += direction.x*travel;
      p.y += direction.y*travel;
      p.z += direction.z*travel;
      if (portals.length) {
        const transit=portalCrossing(portals,p.previous,p,direction,time,room.map,blockers,
          city ? point=>cityTrafficHit(point,time) : undefined);
        if (transit) {
          p.portalApproach={from:{...p.previous},to:transit.entry,fraction:transit.fraction};
          Object.assign(p,transit.destination);
          p.yaw=Math.atan2(transit.direction.x,-transit.direction.z);
          p.pitch=Math.asin(clamp(transit.direction.y,-1,1));
          // The next sweep starts at the exit. There is no flight between the gates.
          Object.assign(p.previous,transit.exit);
          addPortalSeam(p.trail,transit);
          publish(room,"portal-transit",{slot:p.slot,life:p.life,transit});
        }
      }
      p.time = Math.max(0, p.time - dt);
      if (!p.time) p.effect = null;
      if (p.boosting || p.beam) {
        // Points first, segments alongside them: the score tank drains at
        // `points` per segment burned, and the length tank only pays out
        // while there is body above the floor to give. Beam reads the same two
        // knobs at twice the rate, which is the whole difference between them.
        if (mode !== "deathsnake") {
          p.scoreBurn += (a.drain ?? 1) * (a.points ?? 5) * dt;
          const paid = Math.floor(p.scoreBurn);
          if (paid) { p.scoreBurn -= paid; p.score = Math.max(0, p.score - paid); }
        }
        if (mode === "deathsnake" || p.length > (a.min ?? 6)) p.burn += (a.drain ?? 1) * dt;
        else p.burn = 0; // riding the floor: no segment debt banks up
        const spent = Math.floor(p.burn);
        if (spent) { p.burn -= spent; p.burned += spent; }
      }
    }
    frost?.step(time,players);
    const burned = beamBurns(players), attackers = new Map();
    const hits = snakeContacts(players, mode === "deathsnake", attackers);
    for (const p of players) {
      const blocked = outsideArena(room.map,p,.45) ? "wall" : terrainHit(room.map,blockers,p,.42)
        || (city && !p.grace && cityTrafficHit(p,time) ? "traffic" : null);
      if (blocked) {
        hits.set(p.slot,blocked);
        attackers.delete(p.slot);
      }
    }
    // A burn that drained somebody to the floor is a death like any other, so it
    // rides the contact list the modes already read: crash and respawn in Harvest,
    // the round ending in Deathsnake. It goes in last so the card blames the beam
    // rather than whatever wall they happened to be nosed into at the time.
    for (const [slot, attacker] of burned) {
      hits.set(slot,"burned");
      attackers.set(slot,attacker);
    }
    if (bombs.size) detonateBombs(players,hits,attackers);
    // Phase and Steel ride out whatever they touched; the danger resumes the
    // moment the ability lapses, so phasing into a wall is still fatal.
    for (const p of players)
      if ((p.act === "phase" || p.act === "steel") && hits.has(p.slot)) hits.delete(p.slot);
    for (const [victim,owner] of attackers) {
      if (victim===owner || !hits.has(victim)) continue;
      const player=players.find(p=>p.slot===owner);
      if (!player) continue;
      player.knockoutSeries ??= Array.from(crypto.getRandomValues(new Uint8Array(8)),
        byte=>byte.toString(16).padStart(2,"0")).join("");
      player.knockoutCount=(player.knockoutCount ?? 0)+1;
    }
    if (mode === "deathsnake" && hits.size) {
      finishDeathsnake(hits);
      return;
    }
    pullFruit(players,hits);
    for (const p of players) {
      if (hits.has(p.slot)) {
        p.grace = 30;
        home(p, openings[p.slot]);
        if (hits.get(p.slot) !== "bombed") p.score = Math.max(0, p.score - Math.round(10 * classAt(p.cls).penalty));
        p.effect = null;
        p.time = 0;
        p.chain = 0; // a crash breaks the chain, like everything else does
        continue;
      }
      recordTrail(p);
      for (const item of room.items) {
        const power = EFFECTS[item.kind];
        if (!claimed(item, p)) continue; // another snake's cinders are not on the menu
        if (distance(p, item) > (power ? 1.35 : FRUIT_CATCH_RADIUS * classAt(p.cls).catch))
          continue;
        let points = 0;
        if (power) {
          p.effect = item.kind;
          p.time = power.duration;
        } else {
          // Fruit chain, same as solo: land the next one within six seconds
          // and the link pays +5 more (up to +15) on top of the base.
          p.chain = room.elapsed <= p.chainUntil ? p.chain + 1 : 1;
          p.chainUntil = room.elapsed + 6 * 30;
          // Chain Pay is Boost's passive: every fruit in the chain pays +1
          // point and banks a third of a segment, so chaining refuels the surge.
          const pas = classAt(p.cls).passive;
          points = reward(10 + 5 * Math.min(p.chain - 1, 3) + (item.kind === STAR ? STAR_BONUS : 0) + (pas?.score ?? 0) * p.chain, p.effect);
          p.score += points;
          if (pas?.length) {
            p.grow += pas.length * p.chain;
            // The epsilon keeps thirds of a segment from drifting a link behind
            // through float rounding.
            const extra = Math.floor(p.grow + 1e-6);
            if (extra) { p.grow -= extra; p.extra += extra; }
          }
          p.catches++;
          p.length = Math.max(5, roundLength(mode, p.catches, room.elapsed) + p.extra - p.burned);
        }
        const collectedAt = {x:item.x, y:item.y, z:item.z};
        Object.assign(item, randomSpot(room, item));
        displaced.delete(item.id);
        publish(room, "pickup", {
          slot: p.slot,
          kind: item.kind,
          points,
          chain: points ? p.chain : 0,
          collectedAt,
          item: { ...item },
        });
        if (mode === "harvest" && p.score >= GOAL) {
          room.phase = "finished";
          bombs.clear();
          room.winner = p.slot;
          snapshot(room);
          lobby(room);
          return;
        }
      }
      armQueuedBomb(p);
    }
  }
  function confirmSeat(socket, slot, lanAddress) {
    send(socket, { type:"joined", slot, code:room.code, map:room.map, mode, seed, lanAddress, protocol:PORTAL_ROOM_PROTOCOL });
  }
  // Time as 30 Hz steps come due on the wall clock, never as fast as whatever
  // called us: a host tab backgrounded to a 1 Hz timer still simulates every
  // step when guest steer packets pump the loop, and long stalls resume in
  // bounded catch-up bursts. Every pump with anything due publishes one frame,
  // so guests render at the true rate even between the host's starved timers.
  let lastRun = 0, lastSnap = 0;
  function pump() {
    if (room.phase !== "playing") return;
    const now = (typeof performance === "undefined" ? Date : performance).now();
    if (!lastRun || now - lastRun > 250) lastRun = now - 33; // wake-up, not warp
    const due = ((now - lastRun) * 30) / 1000;
    if (due < 0.5) return;
    const steps = Math.min(5, Math.round(due));
    lastRun += (steps * 1000) / 30;
    for (let i = 0; i < steps; i++) {
      step(room);
      if (room.phase !== "playing") return;
    }
    // Emit at most ~40 snapshots/s however busy the pump callers are: inputs
    // and timers both drive frames, and one frame per game is plenty.
    if (now - lastSnap > 25) {
      lastSnap = now;
      snapshot(room);
    }
  }
  return {
    get size() { return room.players.size; },
    add(socket, lanAddress, protocol = PORTAL_ROOM_PROTOCOL, playerId, profile) {
      if (city && !(protocol >= CITY_ROOM_PROTOCOL)) {
        send(socket,{ type:"error", message:"Reload Orbit Snake to join After Hours." });
        return false;
      }
      if (frost && !(protocol >= FROST_ROOM_PROTOCOL)) {
        send(socket,{ type:"error", message:"Reload Orbit Snake to join the updated Frost Igloo." });
        return false;
      }
      if (protocol<PORTAL_ROOM_PROTOCOL && room.phase==="playing"
        && [...room.players.values()].some(p=>p.portals)) {
        send(socket,{type:"error",message:"Reload Orbit Snake to rejoin a round with portals."});
        return false;
      }
      const current = room.players.get(socket);
      if (current) {
        current.protocol=protocol;
        if (profile) applyProfile(current,profile);
        confirmSeat(socket, current.slot, lanAddress);
        lobby(room, socket);
        if (room.phase === "playing") {
          send(socket, { type: "items", items: room.items });
          snapshot(room, socket);
        }
        return true;
      }
      if (typeof playerId !== "string" || !/^[0-9a-f]{32}$/.test(playerId)) playerId = undefined;
      if (playerId) {
        const prior = [...room.players.entries()].find(([, p]) => p.playerId === playerId);
        if (prior && prior[0] !== socket) {
          // The same tab arriving on a fresh connection (a reload or transport
          // switch hands the old link's close first, but not always). Hand the
          // seat over instead of refusing, so reconnects never lose progress.
          room.players.delete(prior[0]);
          prior[1].protocol=protocol;
          if (profile) applyProfile(prior[1],profile);
          room.players.set(socket, prior[1]);
          confirmSeat(socket, prior[1].slot, lanAddress);
          lobby(room, socket);
          if (room.phase === "playing") {
            send(socket, { type: "items", items: room.items });
            snapshot(room, socket);
          }
          return true;
        }
      }
      if (mode === "deathsnake" && protocol < 2) {
        send(socket, { type: "error", message: "Reload Orbit Snake to join this Deathsnake room." });
        return false;
      }
      if (room.players.size >= 4 || room.phase === "playing") {
        send(socket, { type: "error", message: room.phase === "playing"
          ? "Race underway. Join after the finish." : "Room is full." });
        return false;
      }
      const used = new Set([...room.players.values()].map((p) => p.slot));
      const slot = [0, 1, 2, 3].find((i) => !used.has(i));
      room.players.set(socket, { slot, life: 0, playerId, protocol, ...cleanProfile(profile) });
      confirmSeat(socket, slot, lanAddress);
      lobby(room);
      return true;
    },
    input(socket, msg) {
      const p = room.players.get(socket);
      if (!p) return;
      if (msg.type === "profile") {
        // Names, skins and classes may change between matches; the rebroadcast
        // lobby is what clients render from, and clients ignore swaps mid-race.
        applyProfile(p,msg,true);
        lobby(room);
        return;
      }
      if (msg.type === "act" && room.phase === "playing") {
        const ability=classAt(p.cls).ability.id;
        if (ability==="portal") {
          if ([...room.players.values()].some(player=>player.protocol<PORTAL_ROOM_PROTOCOL)) {
            publish(room,"portal-blocked",{message:"Everyone needs the latest Orbit Snake build to use portals."},socket);
            return;
          }
          p.portals ??= createPortalPair(p.slot);
          const facing={x:Math.sin(p.yaw)*Math.cos(p.pitch),y:Math.sin(p.pitch),z:-Math.cos(p.yaw)*Math.cos(p.pitch)};
          if (firePortal(p.portals,room.map,blockers,p,facing,room.elapsed*dt,skinHex(p.skin ?? p.slot+1))) snapshot(room);
        } else if (ability === "bomb" && !p.queuedBomb && room.elapsed >= p.readyAt) {
          p.queuedBomb = queueBombAtHead(room.map,blockers,{x:p.x,y:p.y,z:p.z},p.trail);
          if (!p.queuedBomb) {
            publish(room,"bomb-blocked",{},socket);
            return;
          }
          snapshot(room);
        }
        return;
      }
      if (
        msg.type === "start" &&
        p.slot === room.host &&
        room.players.size >= 2 &&
        room.phase !== "playing"
      )
        start(room);
      if (
        msg.type === "steer" &&
        room.phase === "playing" &&
        Number.isFinite(msg.x) &&
        Number.isFinite(msg.y)
      ) {
        p.sx = clamp(msg.x, -1, 1);
        p.sy = clamp(msg.y, -1, 1);
        p.boost = msg.b === 1; // hold-state rides every steer, so drops self-heal
        // Network events fire even in a background tab whose 30 Hz timer has
        // been throttled to 1 Hz — let each incoming steer pump the sim so a
        // host that loses focus still plays at (nearly) full speed.
        pump();
      }
    },
    remove(socket) {
      const departed = room.players.get(socket);
      if (!room.players.delete(socket) || !room.players.size) return;
      if (![...room.players.values()].some((p) => p.slot === room.host))
        room.host = room.players.values().next().value.slot;
      if (mode === "deathsnake" && room.phase === "playing") {
        finishDeathsnake(new Map([[departed.slot, "left"]]));
        return;
      }
      if (room.phase === "playing" && room.players.size < 2) {
        room.phase = "waiting";
        bombs.clear();
        room.winner = null;
      }
      lobby(room);
    },
    tick() {
      pump();
    },
    // A door for tests and live QA probes: the room object is the whole truth
    // (phase, elapsed, items, and the live players), and the frames the room
    // broadcasts are deliberately a lossy view of it. Nothing gameplay-facing
    // reads this; it exists so a harness can pose a snake where a ray would
    // have to land.
    get state() {
      return room;
    },
  };
}
