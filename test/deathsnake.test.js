import test from "node:test";
import assert from "node:assert/strict";
import { createRace } from "../src/race-engine.js";
import { snakeContacts, seedTrail } from "../src/snake-contact.js";
import { roundLength, MAX_LENGTH, STAR_BONUS } from "../src/race-rules.js";

function snake(slot, x, y, z) {
  const p = { slot, length: 5, x, y, z, pitch: 0, yaw: 0 };
  seedTrail(p);
  return p;
}

test("crossing heads collide simultaneously, independent of slot order", () => {
  const a = snake(0, -2, 0, 0), b = snake(1, 2, 0, 0);
  a.x = 2;
  b.x = -2;
  for (const order of [[a,b], [b,a]]) {
    const hits = snakeContacts(order, true);
    assert.equal(hits.get(0), "head-on");
    assert.equal(hits.get(1), "head-on");
  }
});

test("a swept hit on a long rival only eliminates the attacking head", () => {
  const attacker = snake(0, -2, 0, 17), rival = snake(1, 0, 0, 0);
  attacker.x = 2;
  assert.equal(snakeContacts([attacker, rival], false).size, 0, "past the short tail");
  rival.length = 45;
  assert.deepEqual([...snakeContacts([attacker, rival], false)], [[0, "body"]]);
  attacker.y = attacker.previous.y = 2;
  assert.equal(snakeContacts([attacker, rival], false).size, 0, "safe vertical overpass");
});

test("self hits use the visible body and skip the neck", () => {
  const p = snake(0, 0, 0, 0);
  assert.equal(snakeContacts([p], true).size, 0);
  p.trail = [[0,0,2],[2,0,2],[2,0,0],[0,0,0]].map(([x,y,z]) => ({ x,y,z }));
  assert.equal(snakeContacts([p], true).size, 0);
  p.length = 20;
  assert.equal(snakeContacts([p], true).get(0), "self");
  assert.equal(snakeContacts([p], false).size, 0);
});

function startRoom(t, mode, count, map = "reef", classes = []) {
  let elapsed = 1000;
  t.mock.method(performance, "now", () => elapsed);
  let seed = 281;
  t.mock.method(Math, "random", () => ((seed = (Math.imul(1664525,seed)+1013904223) >>> 0) / 4294967296));
  const messages = [];
  const room = createRace("ABCDEF", map, (client, msg) => {
    if (client === 0) messages.push(msg);
  }, mode);
  // Classes have to be on the profile before the round starts: a Beam snake's
  // Cinders star is laid out with the rest of the board in start().
  for (let i = 0; i < count; i++)
    room.add(i, undefined, undefined, undefined, Number.isInteger(classes[i]) ? { cls: classes[i] } : undefined);
  room.input(0, { type: "start" });
  function advance(ticks) {
    for (let i = 0; i < ticks; i++) {
      elapsed += 1000 / 30;
      room.tick();
    }
  }
  return { room, advance, messages, last: type => messages.findLast(m => m.type === type) };
}

test("first death ends a four-player round, shared result and clean rematch", t => {
  const { room, advance, last } = startRoom(t, "deathsnake", 4, "ice");
  advance(120);
  assert.equal(last("lobby").phase, "playing");
  assert.ok(last("frame").players.every(p => p.length >= 10));
  room.input(0, { type: "steer", x: 0, y: -1 });
  advance(180);
  assert.deepEqual(last("lobby").result, { out: [{ slot: 0, cause: "wall" }], survivors: [1,2,3] });
  room.input(0, { type: "start" });
  assert.equal(last("lobby").phase, "playing");
  assert.equal(last("lobby").result, null);
  assert.ok(last("frame").players.every(p => p.length === 5 && p.score === 0));
  room.remove(2);
  assert.deepEqual(last("lobby").result, { out: [{ slot: 2, cause: "left" }], survivors: [0,1,3] });
});

test("Harvest keeps its respawn and score rules after player contact", t => {
  const { advance, last, messages } = startRoom(t, undefined, 2);
  advance(85);
  assert.equal(last("joined").mode, "harvest");
  // Chain Pay adds the chain's size to the base, so a first link pays 10 + 1.
  assert.ok(messages.some(m => m.type === "pickup" && m.points === 11 && m.chain === 1));
  // The contact penalty still wipes a single fruit: 11 earned, 10 lost.
  assert.ok(last("frame").players.every(p => p.life === 2 && p.score <= 1));
  assert.equal(last("lobby").phase, "playing");
  assert.equal(roundLength("deathsnake", 10, 120), 46);
  assert.equal(roundLength("deathsnake", 100, 12000), MAX_LENGTH);
});

test("Beam bills the purse, grounds its own steering, and adds no speed", t => {
  const { room, advance, last } = startRoom(t, "harvest", 2);
  room.add(0, undefined, 2, undefined, { cls: 1 }); // slot 0 wears the Beam class
  const me = () => last("frame").players.find(p => p.slot === 0);
  const items = last("items").items;
  for (const item of items) if (item.kind !== "apple") Object.assign(item, { x: 9999, z: 9999 });
  const apple = items.find(item => item.kind === "apple");
  for (let tick = 0; tick < 200 && me().score < 60; tick++) {
    const p = me();
    Object.assign(apple, { x: p.x, y: p.y, z: p.z });
    advance(1);
  }
  assert.ok(me().score >= 60, "the purse has to cover a whole second of fire");

  const measure = b => {
    const snake = me();
    const yaw = snake.yaw, at = { x: snake.x, z: snake.z }, body = snake.length;
    room.input(0, { type: "steer", x: 1, y: 0, b });
    for (let tick = 0; tick < 30; tick++) {
      // Nothing on the table during a measurement: what the purse and the body
      // lose is then only ever the bill.
      for (const item of last("items").items) Object.assign(item, { x: 9999, z: 9999 });
      advance(1);
    }
    const after = me();
    return {
      turn: Math.abs(after.yaw - yaw), body: snake.length - after.length,
      travel: Math.hypot(after.x - at.x, after.z - at.z), beam: after.beam,
      bill: snake.score - after.score,
    };
  };
  room.input(0, { type: "steer", x: 0, y: 0, b: 0 });
  advance(2);
  const free = measure(0), lit = measure(1);
  assert.equal(free.beam, 0, "the line is dark until the key is held");
  assert.equal(lit.beam, 1, "frames carry the beam so every client can draw it");
  // The whole downside: it fires at full cruise and can barely come about.
  assert.ok(lit.turn / free.turn < .35 && lit.turn / free.turn > .1, `turn ratio ${lit.turn / free.turn}`);
  assert.ok(Math.abs(lit.travel / free.travel - 1) < .15, "speed is untouched");
  assert.ok(free.bill === 0 && free.body === 0, "a dark line costs nothing at all");
  assert.ok(lit.bill >= 18 && lit.bill <= 24, `it bills the purse by the second, double Boost's eleven: ${lit.bill}`);
  assert.ok(lit.body >= 3 && lit.body <= 5, `and the same twice over in body: ${lit.body} segments`);
  room.input(0, { type: "steer", x: 0, y: 0, b: 0 });
  const purse = me().score;
  advance(30);
  assert.equal(me().score, purse, "and stops billing the moment the key lifts");
});

test("Chain Pay pays the chain's size and banks thirds of a segment", t => {
  const { advance, messages, last } = startRoom(t, "harvest", 2);
  const items = last("items").items;
  for (const item of items) if (item.kind !== "apple") Object.assign(item, { x: 9999, z: 9999 });
  const apples = items.filter(item => item.kind === "apple");
  const picks = [];
  for (let tick = 0; tick < 400 && picks.length < 3; tick++) {
    const me = last("frame")?.players.find(p => p.slot === 0);
    if (me) Object.assign(apples[picks.length], { x: me.x, y: me.y, z: me.z });
    advance(1);
    for (const m of messages)
      if (m.type === "pickup" && m.slot === 0 && m.points && !picks.includes(m)) picks.push(m);
  }
  assert.deepEqual(picks.map(p => p.chain), [1, 2, 3]);
  // Base 10, the link bonus (+5, +10), then one point per fruit in the chain.
  assert.deepEqual(picks.map(p => p.points), [11, 17, 23]);
  const me = last("frame").players.find(p => p.slot === 0);
  assert.equal(me.score, 11 + 17 + 23);
  // Three links bank six thirds of a segment: two whole segments of extra body.
  assert.equal(me.length, roundLength("harvest", 3, 0) + 2);
});

test("Frames carry the chain clock, because that is all a client has to draw the ring with", t => {
  const { room, advance, last } = startRoom(t, "harvest", 2);
  const frame = () => last("frame").players.find(p => p.slot === 0);
  const self = [...room.state.players.values()].find(p => p.slot === 0);
  assert.equal(frame().chainLeft, 0, "nobody has linked a fruit yet, so there is nothing to count down");

  const apple = room.state.items.find(item => item.kind === "apple");
  Object.assign(apple, { x: self.x, y: self.y, z: self.z });
  advance(1);
  assert.ok(frame().chainLeft > 5.9 && frame().chainLeft <= 6,
    `the take opens the six second window: ${frame().chainLeft}`);

  // Nothing else may be within reach, or a second link refreshes the clock and the
  // drain this is about is never seen. A take moves its own fruit, not the id.
  for (const item of room.state.items) Object.assign(item, { x: 9999, y: 0, z: 9999 });
  advance(30);
  assert.ok(frame().chainLeft > 4.8 && frame().chainLeft < 5.2,
    `and it counts down in seconds, not whole ticks, so the arc can move smoothly: ${frame().chainLeft}`);

  // A crash clears the chain and leaves the window alone, so the frame has to read
  // the chain rather than the deadline: five seconds left on a broken chain is none.
  Object.assign(self, { y: 400, grace: 0 });
  advance(2);
  assert.equal(frame().chainLeft, 0, "a crash stops the clock where it stood");
});

test("Beam bleeds a held rival and keeps half of it", t => {
  for (const mode of [undefined, "deathsnake"]) {
    const { room, advance, last } = startRoom(t, mode, 2);
    const at = slot => [...room.state.players.values()].find(p => p.slot === slot);
    at(0).cls = 1; // slot 0 wears the Beam class; the rival stays a plain Boost snake
    room.input(1, { type: "steer", x: 0, y: 0 });
    advance(2);
    // Fuel is bought up front and never refilled, and so is the victim's body:
    // this is the siphon's arithmetic, not a farming run. Deathsnake has no
    // purse to burn, so there the caster fires on body alone.
    if (mode === "deathsnake") at(0).extra = 24; else at(0).score = 240;
    at(1).extra = 120; // deep enough that ten seconds of burn never reaches the floor
    at(1).score = mode === "deathsnake" ? 0 : 40;
    advance(1); // one tick to let each body recompute from the banked segments
    const before = { purse: at(0).score, extra: at(0).extra, rival: at(1).length, coins: at(1).score };
    assert.ok(before.rival > 6, "the victim needs body to lose before the beam starts: " + before.rival);

    for (let tick = 0; tick < 300; tick++) {
      const p = at(0), v = at(1);
      const dx = Math.sin(p.yaw) * Math.cos(p.pitch), dz = -Math.cos(p.yaw) * Math.cos(p.pitch);
      Object.assign(p, { x: 0, y: -2, z: 0, pitch: 0 });
      Object.assign(v, { x: dx * 7, y: -2, z: dz * 7, yaw: p.yaw, pitch: 0 }); // held on the line
      // Nothing may be eaten anywhere in the hold: a gained segment has to be a
      // siphoned one, and a lost one has to be the beam's doing.
      for (const item of room.state.items) Object.assign(item, { x: 9999, y: 0, z: 9999 });
      room.input(0, { type: "steer", x: 0, y: 0, b: 1 });
      advance(1);
    }
    assert.equal(room.state.phase, "playing", "and nobody finished on the way");
    const took = at(1).burned, kept = at(0).extra - before.extra;
    assert.ok(at(1).length > 6, "a long burn stops short of the floor, so nobody dies here: " + at(1).length);
    assert.equal(at(1).grace, 0, "and no contact was ever finished");
    assert.ok(took >= 5, `the line took ${took} segments off the rival`);
    assert.ok(Math.abs(kept - took / 2) <= 1, `and half of it - ${kept} of ${took} - grew onto the caster`);
    if (mode === "deathsnake") {
      assert.equal(at(1).score, before.coins, "Deathsnake's purse is a tiebreaker, so the line never touches it");
      assert.ok(at(0).beam, "and even on body alone a connected line funds itself: it came back with "
        + (at(0).extra - before.extra) + " segments against " + at(0).burned + " burned");
    } else {
      assert.equal(at(1).score, 0, "a held rival is bled dry as well, at the same 5/3 rate");
      assert.ok(at(0).score > before.purse - 22 * 10, `and ${before.coins / 2} of that came back: ${at(0).score} left`);
      assert.ok(at(0).beam, `a purse-fed line stays lit (score ${at(0).score})`);
    }
    assert.equal(last("frame").players.find(p => p.slot === 1).length, at(1).length);
    assert.equal(last("frame").players.find(p => p.slot === 0).beam, at(0).beam ? 1 : 0, "frames carry the beam for the clients");
  }
});

test("A rival drained down to six segments is finished where they hang", t => {
  for (const mode of [undefined, "deathsnake"]) {
    const { room, advance, last } = startRoom(t, mode, 2);
    const at = slot => [...room.state.players.values()].find(p => p.slot === slot);
    at(0).cls = 1; // slot 0 wears the Beam class
    room.input(1, { type: "steer", x: 0, y: 0 });
    if (mode === "deathsnake") at(0).extra = 24; else at(0).score = 240;
    at(1).extra = 6; // eleven long: five segments of body, then the floor
    at(1).score = mode === "deathsnake" ? 0 : 60;
    advance(1);
    assert.ok(at(1).length > 6, "the victim starts just above the floor: " + at(1).length);

    let died = -1;
    for (let tick = 0; tick < 90 && room.state.phase === "playing"; tick++) {
      const p = at(0), v = at(1);
      const dx = Math.sin(p.yaw) * Math.cos(p.pitch), dz = -Math.cos(p.yaw) * Math.cos(p.pitch);
      Object.assign(p, { x: 0, y: -2, z: 0, pitch: 0 });
      Object.assign(v, { x: dx * 7, y: -2, z: dz * 7, yaw: p.yaw, pitch: 0 }); // held on the line
      for (const item of room.state.items) Object.assign(item, { x: 9999, y: 0, z: 9999 });
      room.input(0, { type: "steer", x: 0, y: 0, b: 1 });
      advance(1);
      if (died < 0 && v.life) died = tick;
    }
    // Five segments off a held rival is under a second of a line that eats 7⅓ a
    // second, so the kill has to arrive long before the loop's three seconds.
    assert.ok(died >= 0 && died < 40, `the burn finished them (tick ${died}, ${at(1).burned} burned)`);
    assert.equal(at(1).burned, 5, "and it took exactly the body above the floor, no more");
    assert.equal(at(1).length, 6, "the line leaves six segments, never the game's own tail of five");
    assert.equal(at(0).knockoutCount, 1);
    assert.equal(at(1).knockoutCount, undefined);
    if (mode === "deathsnake") {
      assert.equal(room.state.phase, "finished", "where one death is the whole round");
      assert.deepEqual(last("lobby").result.out, [{ slot: 1, cause: "burned" }]);
      const [series,total] = last("frame").players[0].knockouts;
      assert.match(series,/^[a-f0-9]{16}$/);
      assert.equal(total,1);
      room.input(0,{ type:"start" });
      assert.deepEqual(last("frame").players[0].knockouts,[series,1]);
      continue;
    }
    assert.equal(room.state.phase, "playing", "Harvest only crashes them, like any other contact");
    assert.ok(at(1).score < 60, "and the crash bills the purse the way a wall does");

    // The hold goes on: they came back at six, and six is not crossed again.
    const lives = at(1).life;
    for (let tick = 0; tick < 90; tick++) {
      const p = at(0), v = at(1);
      const dx = Math.sin(p.yaw) * Math.cos(p.pitch), dz = -Math.cos(p.yaw) * Math.cos(p.pitch);
      Object.assign(p, { x: 0, y: -2, z: 0, pitch: 0 });
      Object.assign(v, { x: dx * 7, y: -2, z: dz * 7, yaw: p.yaw, pitch: 0 });
      for (const item of room.state.items) Object.assign(item, { x: 9999, y: 0, z: 9999 });
      room.input(0, { type: "steer", x: 0, y: 0, b: 1 });
      advance(1);
    }
    assert.equal(at(1).life, lives, "a rival already at the floor is too thin to finish twice");
    assert.equal(at(1).burned, 5, "and nothing more comes off them: the line is on empty");
    assert.equal(at(0).knockoutCount, 1);
  }
});

test("only the Beam class burns, and a rival's key never buys it", t => {
  for (const mode of [undefined, "deathsnake"]) {
    const { room, advance, last } = startRoom(t, mode, 2);
    const at = slot => [...room.state.players.values()].find(p => p.slot === slot);
    for (let tick = 0; tick < 300 && at(0).score < 30; tick++) {
      const p = at(0);
      for (const item of last("items").items) if (item.kind === "apple") Object.assign(item, { x: p.x, y: p.y, z: p.z });
      advance(1);
    }
    assert.ok(at(0).score > 20, "slot 0 is the Boost class: it farms a purse, but it cannot fire");
    room.input(1, { type: "steer", x: 0, y: 0 });
    const purse = at(0).score, casterBody = at(0).length;
    for (let tick = 0; tick < 150; tick++) {
      const p = at(0), v = at(1);
      const dx = Math.sin(p.yaw) * Math.cos(p.pitch), dz = -Math.cos(p.yaw) * Math.cos(p.pitch);
      Object.assign(p, { x: 0, y: -2, z: 0, pitch: 0 });
      Object.assign(v, { x: dx * 7, y: -2, z: dz * 7, yaw: p.yaw, pitch: 0 }); // the same free shot
      room.input(0, { type: "steer", x: 0, y: 0, b: 1 }); // held, but Shift is a Boost key
      for (const item of room.state.items) Object.assign(item, { x: 9999, y: 0, z: 9999 });
      advance(1);
    }
    assert.equal(at(0).beam, false, "the same held key means a surge for Boost, never a beam");
    assert.equal(at(1).burned, 0, "and nothing burned: one key, one class's power");
    if (mode === "deathsnake")
      assert.ok(at(0).length < casterBody, "there it pays in body, since the purse is a tiebreaker");
    else
      assert.ok(at(0).score < purse, "and in harvest it pays in points, the way it always has");
  }
});

test("Cinders drags the golden fruit onto a rival held on the line", t => {
  const { room, advance, last } = startRoom(t, undefined, 2, "reef", [1, 0]);
  const at = slot => [...room.state.players.values()].find(p => p.slot === slot);
  const star = room.state.items.find(item => item.kind === "star");
  assert.ok(star, "a Beam snake brings a starfruit onto the board with it");
  assert.equal(star.caster, 0, "and it is the Beam snake's own");
  assert.equal(room.state.items.filter(item => item.kind === "star").length, 1, "one star, not one per burn");
  Object.assign(star, { x: -60, y: 0, z: 0 }); // a spot plainly nowhere near the fight

  at(0).score = 240;
  at(1).extra = 12;
  advance(1);
  assert.ok(at(1).length >= 17, "the victim has to have eight segments to give: " + at(1).length);
  room.input(1, { type: "steer", x: 0, y: 0 });

  let held = null;
  for (let tick = 0; tick < 120 && !last("drop"); tick++) {
    const p = at(0), v = at(1);
    const dx = Math.sin(p.yaw) * Math.cos(p.pitch), dz = -Math.cos(p.yaw) * Math.cos(p.pitch);
    Object.assign(p, { x: 0, y: -2, z: 0, pitch: 0 });
    Object.assign(v, { x: dx * 7, y: -2, z: dz * 7, yaw: p.yaw, pitch: 0 });
    held = { x: v.x, y: v.y, z: v.z };
    // Nothing else may be eaten, and the star must not drift in on its own.
    for (const item of room.state.items) if (item !== star) Object.assign(item, { x: 9999, y: 0, z: 9999 });
    room.input(0, { type: "steer", x: 0, y: 0, b: 1 });
    advance(1);
  }
  const drop = last("drop");
  assert.ok(drop, `eight burned segments pulled the star in (took ${at(1).burned})`);
  assert.equal(drop.item.id, star.id, "the frame's drop names the same fruit");
  assert.ok(Math.hypot(drop.item.x - held.x, drop.item.z - held.z) < 2,
    `and it landed where the rival stood: ${Math.round(drop.item.x)},${Math.round(drop.item.z)} not ${Math.round(held.x)},${Math.round(held.z)}`);
  assert.ok(at(1).burned >= 8 && at(1).burned < 10, `the bank spends exactly eight: ${at(1).burned}`);

  // A dark line drags nothing, and seven more segments are not yet eight.
  const settled = { x: star.x, y: star.y, z: star.z };
  room.input(0, { type: "steer", x: 0, y: 0, b: 0 });
  for (let tick = 0; tick < 30; tick++) {
    const p = at(0), v = at(1);
    const dx = Math.sin(p.yaw) * Math.cos(p.pitch), dz = -Math.cos(p.yaw) * Math.cos(p.pitch);
    Object.assign(p, { x: 0, y: -2, z: 0, pitch: 0 });
    Object.assign(v, { x: dx * 7, y: -2, z: dz * 7, yaw: p.yaw, pitch: 0 });
    for (const item of room.state.items) if (item !== star) Object.assign(item, { x: 9999, y: 0, z: 9999 });
    advance(1);
  }
  assert.deepEqual({ x: star.x, y: star.y, z: star.z }, settled, "letting go of the key stops the dragging too");
});

test("Cinders seats its own star when the board never got one", t => {
  const { room, advance, last, messages } = startRoom(t, undefined, 2, "reef", [1, 0]);
  const at = slot => [...room.state.players.values()].find(p => p.slot === slot);
  // start() laid one out for the Beam snake; taking it away is what a round that
  // began without this class looks like from the engine's side.
  const laid = room.state.items.find(item => item.kind === "star");
  room.state.items.splice(room.state.items.indexOf(laid), 1);
  assert.ok(!room.state.items.includes(laid));

  at(0).score = 240;
  at(1).extra = 24; // deep enough that two drags never reach the six-segment floor
  advance(1);
  room.input(1, { type: "steer", x: 0, y: 0 });
  const held = () => {
    const p = at(0), v = at(1);
    const dx = Math.sin(p.yaw) * Math.cos(p.pitch), dz = -Math.cos(p.yaw) * Math.cos(p.pitch);
    Object.assign(p, { x: 0, y: -2, z: 0, pitch: 0 });
    Object.assign(v, { x: dx * 7, y: -2, z: dz * 7, yaw: p.yaw, pitch: 0 });
    for (const item of room.state.items) if (item.kind !== "star") Object.assign(item, { x: 9999, y: 0, z: 9999 });
    return { x: v.x, y: v.y, z: v.z };
  };
  const drops = () => messages.filter(msg => msg.type === "drop").length;

  let spot = null;
  for (let tick = 0; tick < 120 && !drops(); tick++) { spot = held(); room.input(0, { type: "steer", x: 0, y: 0, b: 1 }); advance(1); }
  assert.equal(drops(), 1, `the first burn made a star of its own (took ${at(1).burned} segments)`);
  const born = room.state.items.find(item => item.kind === "star");
  assert.ok(born, "and it stayed on the board for the rest of the round");
  assert.equal(born.caster, 0, "tagged to the snake that burned it");
  assert.equal(last("drop").item.id, born.id, "the message carries the fruit the room is holding");
  assert.ok(new Set(room.state.items.map(item => item.id)).size === room.state.items.length,
    "and its id collides with nothing, even though a fruit left the list");
  assert.ok(Math.hypot(born.x - spot.x, born.z - spot.z) < 2, "seated where the rival stood");

  // A second burn drags that star rather than adding another fruit to the board.
  for (let tick = 0; tick < 120 && drops() < 2; tick++) { spot = held(); room.input(0, { type: "steer", x: 0, y: 0, b: 1 }); advance(1); }
  assert.equal(drops(), 2, `eight more segments dropped it again (took ${at(1).burned} in all)`);
  assert.equal(room.state.items.filter(item => item.kind === "star").length, 1, "still exactly one star in play");
  assert.equal(last("drop").item.id, born.id, "and the second drop names that same fruit");
});

test("Cinders' starfruit feeds the snake that burned for it, not the rival", t => {
  const { room, advance } = startRoom(t, undefined, 2, "reef", [1, 0]);
  const at = slot => [...room.state.players.values()].find(p => p.slot === slot);
  const star = room.state.items.find(item => item.kind === "star");
  const parked = () => {
    for (const item of room.state.items) if (item !== star) Object.assign(item, { x: 9999, y: 0, z: 9999 });
    for (const p of room.state.players.values()) room.input(p.slot, { type: "steer", x: 0, y: 0 });
  };
  Object.assign(at(0), { score: 100 });
  Object.assign(at(1), { score: 40 });
  advance(1);

  // The whole point of the drop: it lands on whoever is held on the line. Sitting
  // there must not pay them a single point, or eight segments off a rival would be
  // worth +35 to that rival and the burn would fund the snake it is punishing.
  parked();
  const rival = at(1);
  rival.effect = "magnet";
  rival.time = 5;
  const nearRival = { x: rival.x + 3, y: rival.y, z: rival.z };
  Object.assign(star, nearRival);
  advance(6);
  assert.deepEqual({ x: star.x, y: star.y, z: star.z }, nearRival, "the rival's magnet cannot pull it");

  Object.assign(star, { x: at(1).x, y: at(1).y, z: at(1).z });
  const before = { score: at(1).score, catches: at(1).catches, length: at(1).length };
  advance(6);
  assert.equal(at(1).catches, before.catches, "the victim never catches their own burning");
  assert.equal(at(1).score, before.score, "and never gains points from it");
  assert.equal(at(1).length, before.length, "nor a segment");
  assert.ok(room.state.items.includes(star), "the star is still there, waiting for its owner");

  parked();
  Object.assign(star, { x: at(0).x, y: at(0).y, z: at(0).z });
  advance(6);
  assert.equal(at(0).catches, 1, "the caster collects it off their own line");
  assert.equal(at(0).score, 100 + 10 + STAR_BONUS, "at the usual fruit value plus the golden bonus");
});

test("simultaneous fatal boundary contact is a draw", t => {
  const { room, advance, last } = startRoom(t, "deathsnake", 2, "ice");
  advance(1); // Establish the frame time so both steer packets land before the next tick.
  for (const slot of [0,1]) room.input(slot, { type: "steer", x: 0, y: -1 });
  advance(180);
  assert.deepEqual(last("lobby").result, {
    out: [{ slot: 0, cause: "wall" }, { slot: 1, cause: "wall" }],
    survivors: [],
  });
  assert.ok(last("frame").players.every(p=>p.knockouts===undefined));
});

for (const [name, turn, out, survivors] of [
  ["striking the rival's body", -7/8, [{ slot: 0, cause: "body" }], [1]],
  ["two heads crossing", -1, [{ slot: 0, cause: "head-on" }, { slot: 1, cause: "head-on" }], []],
]) {
  test("Deathsnake ends on " + name, t => {
    const { room, advance, last } = startRoom(t, "deathsnake", 2);
    advance(30);
    room.input(0, { type: "steer", x: turn, y: 0 });
    room.input(1, { type: "steer", x: -5/8, y: 0 });
    advance(330);
    assert.deepEqual(last("lobby").result, { out, survivors });
    assert.deepEqual(last("frame").players.map(p=>p.knockouts?.[1]),[undefined,survivors.length || undefined]);
  });
}

test("Deathsnake shares two power-ups and publishes the magnet's fruit motion to both racers", t => {
  let elapsed = 1000;
  t.mock.method(performance, "now", () => elapsed);
  const opening = (along,side) => ({
    x: .5*along + Math.sqrt(.75)*side,
    y: -2,
    z: 17 - Math.sqrt(.75)*along + .5*side,
  });
  const offLane = opening(9.5,4.8);
  const positions = [
    offLane, {x:-14,y:1,z:-13}, {x:-16,y:-2,z:1}, {x:5,y:4,z:-14},
    opening(5.5,0), {x:-7,y:4,z:-10},
  ];
  const draws = positions.flatMap(({x,y,z})=>[
    (x*x+z*z)/26**2, (Math.atan2(z,x)+2*Math.PI)%(2*Math.PI)/(2*Math.PI), (y+7)/13,
  ]);
  let seed = 9827;
  t.mock.method(Math,"random",()=>draws.shift() ??
    ((seed = (Math.imul(1664525,seed)+1013904223) >>> 0) / 4294967296));
  const clients = [[],[]];
  const room = createRace("AB22CD","reef",(client,message)=>{
    clients[client].push(structuredClone(message));
  },"deathsnake");
  room.add(0);
  room.add(1);
  room.input(0,{type:"start"});
  const items = clients[0].find(message=>message.type==="items").items;
  assert.deepEqual(items.filter(item=>["magnet","sprint","double"].includes(item.kind)).map(item=>item.kind),["magnet"]);
  const pear = items.find(item=>item.kind==="pear");
  assert.ok(Math.hypot(pear.x-offLane.x,pear.z-offLane.z)<.01);

  for(let tick=0;tick<70;tick++){
    elapsed += 1000/30;
    room.tick();
  }
  const log = clients[0];
  const magnet = log.find(message=>message.type==="pickup"&&message.slot===0&&message.kind==="magnet");
  const moving = log.find(message=>message.fruitMoves?.some(item=>item.id===pear.id&&item.pulling));
  const picked = log.find(message=>message.type==="pickup"&&message.slot===0&&message.item.id===pear.id);
  assert.ok(magnet && moving && picked);
  assert.ok(log.indexOf(magnet)<log.indexOf(moving) && log.indexOf(moving)<log.indexOf(picked));
  const fruit = moving.fruitMoves.find(item=>item.id===pear.id);
  assert.ok(Math.hypot(fruit.x-pear.x,fruit.z-pear.z)>.1);
  assert.deepEqual(clients[1].find(message=>message.fruitMoves?.some(item=>item.id===pear.id)),moving);
  assert.ok(log.findLast(message=>message.type==="frame").players[0].length>=13);
  assert.ok(!log.findLast(message=>message.type==="frame").fruitMoves?.some(item=>item.id===pear.id));
});
