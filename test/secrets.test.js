import test from "node:test";
import assert from "node:assert/strict";
import { blockerAt, createArenaLayout, terrainHit } from "../src/arena-layout.js";
import { outsideArena } from "../src/arena-shape.js";
import {
  TUNNEL, WALL, advanceTunnelRide, blastOpensWall, cakeSpot, createCrackedWall, planWall, rideAt, slideWall,
  tunnelCurve, tunnelMouth,
} from "../src/cracked-walls.js";
import { cubeState } from "../src/cube-rules.js";
import {
  BOMB, CAKE, HARVEST_CAKE_BONUS, CAKE_LENGTH, CAKE_RESPAWN_SECONDS, CLASSES,
  RACE_COUNTDOWN_SECONDS,
} from "../src/race-rules.js";
import { createRace } from "../src/race-engine.js";
import { startRound } from "./support/round.js";
import { seedTrail } from "../src/snake-contact.js";

const habitats = ["reef", "crystal", "garden", "ice", "city", "tomb", "station", "cube"];
const bomber = CLASSES.findIndex(({ ability }) => ability.id === "bomb");
const step = 1000 / 30;
const cakeTicks = Math.round(CAKE_RESPAWN_SECONDS * 30);
const fuseTicks = Math.round(BOMB.fuse * 30);
// The far end of a slide, in the terms the sim and every client derive it in.
const mouthOf = place => ({
  x: place.position.x + place.normal.x * WALL.stand,
  y: place.position.y,
  z: place.position.z + place.normal.z * WALL.stand,
});

test("every habitat hides one flush cut, and both ends of its slide are somewhere a snake can fly", () => {
  for (const map of habitats) {
    for (const seed of [0, 7, 1234]) {
      const blockers = createArenaLayout(map, seed).blockers;
      const wall = planWall(map, blockers);
      assert.ok(wall, `${map}/${seed} has a secret`);
      for (const { place, mouth } of [
        { place: wall.entry, mouth: wall.mouth },
        { place: wall.exit, mouth: mouthOf(wall.exit) },
      ]) {
        assert.ok(!outsideArena(map, mouth, .5), `${map}/${seed} mouth sits in the arena`);
        // The mouth has to be somewhere a head can actually go: clear of the rock,
        // which on the habitats built out of blocks means clear of everything but
        // the wall the cut is wearing.
        const carved = map === 'city' || map === 'cube' || map === 'tomb';
        const host = carved ? blockerAt(blockers, {
          x: place.position.x - place.normal.x * .6, y: place.position.y,
          z: place.position.z - place.normal.z * .6,
        }, 0) : null;
        const rest = host ? blockers.filter(entry => entry !== host) : blockers;
        assert.equal(terrainHit(map, rest, mouth, 0), null, `${map}/${seed} mouth is not buried`);
      }
      // The cut wears the wall it is drawn on, so it is never a thing of its own:
      // no collider to add, and nothing to take away when it breaks.
      assert.equal(wall.collider, undefined, `${map}/${seed} adds no collision`);
      // A ride has to be a journey and not a teleport: worth building a tube for,
      // and short enough that nobody is off the controls for a whole second.
      const curve = tunnelCurve(wall), length = curve.getLength();
      assert.ok(length > 30 && length < 180, `${map}/${seed} slide is ${length.toFixed(0)}m`);
      // And the tube is not cut through the middle of the habitat. It drops out
      // through the rock at one hole, runs the outside of the shell where anybody
      // watching can see it go, and comes back in through the far hole.
      let beyond = 0;
      const samples = 12;
      for (let i = 0; i <= samples; i++) {
        if (outsideArena(map, curve.getPointAt(i / samples), 0)) beyond++;
      }
      assert.ok(beyond >= samples * .6,
        `${map}/${seed} slide leaves the map and comes back (${beyond}/${samples} outside)`);
      for (const at of [0, length]) {
        assert.ok(!outsideArena(map, rideAt(wall, at).position, .2),
          `${map}/${seed} ride starts and ends inside the arena`);
      }
      for (const from of ['entry','exit']) {
        const exit=advanceTunnelRide(wall,{from,progress:1,runout:0},1);
        assert.ok(exit.done);
        for (let distance=0;distance<=2;distance+=.5) {
          const point={x:exit.position.x+exit.direction.x*distance,y:exit.position.y,
            z:exit.position.z+exit.direction.z*distance};
          assert.equal(outsideArena(map,point,.45),false,`${map}/${seed} gives back control inside the boundary`);
          assert.equal(terrainHit(map,blockers,point,.42),null,`${map}/${seed} has a clear exit lane`);
        }
      }
      // Planned twice from the same arena it is the same wall twice, which is how
      // the simulation and every client agree on it with nothing on the wire but
      // whether the hole is open.
      const again = planWall(map, createArenaLayout(map, seed).blockers);
      assert.deepEqual(again.mouth, wall.mouth);
      assert.deepEqual(again.exit.position, wall.exit.position);
      assert.equal(again.entry.flat, wall.entry.flat);
    }
  }
});

test("a blast reaches a cut from further than it singes a snake, and no further", () => {
  const wall = { mouth: { x: 4, y: -3, z: -8 }, open: false };
  assert.ok(WALL.reach > BOMB.radius, "a blast that grazes a snake takes the stone off");
  assert.ok(blastOpensWall(wall, { x: 4, y: -3, z: -8 + WALL.reach - .5 }));
  assert.ok(blastOpensWall(wall, { x: 4 + BOMB.radius, y: -3, z: -8 }));
  assert.ok(!blastOpensWall(wall, { x: 4, y: -3, z: -8 + WALL.reach + .5 }));
  wall.open = true;
  assert.equal(blastOpensWall(wall, wall.mouth), false, "an open hole has nothing left to break");
  assert.ok(TUNNEL.speed > 40, "a slide is faster than any snake can steer");
});

/**
 * A room with the wall already blasted - or not - so a test can start from the
 * interesting part. The run's own fruit is parked out of reach every tick: a test
 * about a hole in a wall should not end because a snake chained three apples. The
 * mode is Harvest because a slide is a flight at a wall, and Deathsnake would call
 * the practice run a crash.
 */
function secretRace(t, map = "ice", open = true, mode) {
  let time = 1000;
  t.mock.method(performance, "now", () => time);
  const messages = [[], []];
  const race = createRace("SEC001", map,
    (seat, message) => messages[seat].push(structuredClone(message)),mode);
  race.add(0, undefined, undefined, undefined, { cls: bomber });
  race.add(1, undefined, undefined, undefined, { cls: 0 });
  const park = () => {
    for (const item of race.state.items) if (item.kind !== CAKE) Object.assign(item, { x: 9999, z: 9999 });
  };
  const begin = () => {
    startRound(race, 0);
    time += RACE_COUNTDOWN_SECONDS * 1000;
    race.tick();
    park();
  };
  begin();
  const [caster, rival] = [...race.state.players.values()];
  const advance = (ticks, each) => {
    for (let i = 0; i < ticks; i++) {
      each?.();
      park();
      time += step;
      race.tick();
    }
  };
  const place = (player, point, yaw) => {
    Object.assign(player, { x: point.x, y: point.y, z: point.z, yaw, pitch: 0, sx: 0, sy: 0 });
    seedTrail(player);
  };
  // Held on one heading without losing the ground it has crossed, which is how a
  // snake is made to arrive at a wall nose-first instead of wandering into it.
  const fly = (player, yaw) => place(player, player, yaw);
  const last = (seat, kind) => messages[seat].findLast(message => message.type === kind);
  const mine = (seat, kind) => messages[seat].filter(message => message.type === kind && message.slot === seat);
  const until = (settled, ticks, each) => {
    for (let i = 0; i < ticks; i++) {
      if (settled()) return true;
      advance(1, each);
    }
    return settled();
  };
  // Aimed straight into the wall: the heading a snake arrives on when it means to
  // take the hole rather than pass in front of it.
  const facing = normal => Math.atan2(-normal.x, normal.z);
  const inFront = (wall,away,side='entry') => {
    const mouth=tunnelMouth(wall,side), {normal}=wall[side];
    return {x:mouth.x+normal.x*away,y:mouth.y,z:mouth.z+normal.z*away};
  };
  // Taking a cake the way a snake does, without the flight: the hole starts
  // baking the next one and the way through opens up.
  const take = wall => {
    race.state.items = race.state.items.filter(item => item.id !== wall.cakeId);
    wall.cakeId = null;
    wall.nextAt = race.state.elapsed + cakeTicks;
  };
  const wall = race.state.walls[0];
  assert.ok(wall, "the arena exposes its own secret to the tests and the probes");
  if (open) {
    wall.open = true;
    race.state.items.push({ id: 9001, kind: CAKE, ...cakeSpot(wall) });
    wall.cakeId = 9001;
  }
  return { race, messages, begin, caster, rival, place, fly, advance, last, mine, until,
    wall, facing, inFront, take };
}

test("one cut to a habitat, standing and shut when the round drops", t => {
  const { race, wall, advance, last } = secretRace(t, "ice", false);
  assert.equal(race.state.walls.length, 1, "one secret to a habitat");
  assert.equal(wall.open, false);
  assert.equal(wall.cakeId, null, "nothing is sitting in a shut wall");
  assert.deepEqual(last(0, "frame").secrets, [0], "and every client is told it is shut");
  advance(6);
  assert.equal(wall.open, false, "and it stays that way until somebody brings a bomb");
});

test("a bomb beside the wall splits it open and puts a cake in the hole", t => {
  const { race, caster, place, advance, last, until, wall, facing, inFront } = secretRace(t, "ice", false);
  // The Bomber parks a fuse two metres in front of the cut and runs.
  const beside = inFront(wall, 2);
  const aimed = facing(wall.entry.normal);
  place(caster, beside, aimed);
  race.input(0, { type: "act" });
  race.input(0, { type: "act" });
  advance(3, () => place(caster, beside, aimed));
  const bomb = last(0, "frame").bombs?.[0];
  assert.ok(bomb, "the bomb gets away");
  assert.ok(Math.hypot(bomb.x - wall.mouth.x, bomb.y - wall.mouth.y, bomb.z - wall.mouth.z) < WALL.reach,
    "and it is close enough to the stone to matter");

  const away = inFront(wall, -26);
  assert.ok(until(() => wall.open, fuseTicks + 20, () => place(caster, away, 0)),
    "the blast took the face off");
  assert.deepEqual(last(0, "frame").secrets, [1], "and every client hears it in the next frame");
  const cake = race.state.items.find(item => item.kind === CAKE);
  assert.ok(cake, "and the hole has a cake in it");
  assert.deepEqual({ x: cake.x, y: cake.y, z: cake.z }, cakeSpot(wall));
  assert.equal(wall.cakeId, cake.id);
  advance(4, () => place(caster, away, 0));
  assert.ok(race.state.items.some(item => item.id === cake.id), "and it stays there");
});

test("a bomb nowhere near the wall leaves it standing", t => {
  const { race, caster, place, advance, wall, inFront } = secretRace(t, "ice", false);
  const far = inFront(wall, -34);
  place(caster, far, 0);
  race.input(0, { type: "act" });
  race.input(0, { type: "act" });
  advance(fuseTicks + 20, () => place(caster, far, 0));
  assert.equal(wall.open, false, "a bomb on the other side of the habitat is somebody else's problem");
  assert.equal(race.state.items.some(item => item.kind === CAKE), false);
});

test("Harvest cake keeps the round running and lets its collector ride the tunnel", t => {
  const { race, caster, place, mine, until, wall, facing, inFront, fly } = secretRace(t);
  const before = caster.length;
  const aimed = facing(wall.entry.normal);
  // Twelve metres out, which is the longest straight run to the wall that stays in
  // open air: on the habitats built around a middle of rock, a longer approach starts
  // inside one and the round is over before the snake has flown anywhere.
  place(caster, inFront(wall, 12), aimed);
  until(() => mine(0, "pickup").some(message => message.kind === CAKE), 220, () => fly(caster, aimed));
  const eaten = mine(0, "pickup").find(message => message.kind === CAKE);
  assert.ok(eaten, "the cake came off the wall");
  assert.equal(eaten.lengthGain, CAKE_LENGTH, "a cake is worth 25 segments");
  assert.equal(eaten.points, HARVEST_CAKE_BONUS);
  assert.equal(caster.length, before + CAKE_LENGTH + 2, "harvest grows it as a catch on top");
  assert.equal(wall.cakeId, null, "and the hole is empty from now on");
  assert.equal(race.state.phase, "playing");
  until(() => Boolean(caster.slide), 60, () => fly(caster, aimed));
  assert.ok(caster.slide);
});

test("a cake in the mouth is a fruit to stop for, not a ride to take", t => {
  const { caster, place, mine, until, wall, facing, inFront, fly } = secretRace(t);
  const aimed = facing(wall.entry.normal);
  place(caster, inFront(wall, 14), aimed);
  until(() => wall.cakeId === null, 220, () => fly(caster, aimed));
  assert.equal(wall.cakeId, null, "the cake was eaten");
  assert.equal(mine(0, "tunnel").length, 0, "and the hole took nobody on the way into it");
});

test("the empty hole is a slide across the habitat that anyone can ride", t => {
  const { race, caster, place, advance, last, until, wall, facing, inFront, take, fly } = secretRace(t);
  const aimed = facing(wall.entry.normal);
  take(wall);
  place(caster, inFront(wall, 12), aimed);
  assert.ok(until(() => caster.slide, 140, () => fly(caster, aimed)),
    "coming at the hole takes the wheel");
  assert.ok(last(0, "tunnel"), "and the room hears about it");
  assert.equal(race.state.phase, "playing", "a slide through stone is not a crash into it");
  const ride = rideAt(wall, TUNNEL.speed / 30);
  assert.ok(Math.hypot(caster.x - ride.position.x, caster.z - ride.position.z) < 8,
    "and every client can derive where they are from the frame count");

  for (let i = 0; i < 120 && caster.slide; i++) advance(1);
  assert.equal(caster.slide, null, "the ride ends by itself");
  const exit = mouthOf(wall.exit);
  const away = Math.hypot(caster.x - exit.x, caster.y - exit.y, caster.z - exit.z);
  assert.ok(away < 18, `out of the far wall, not the near one (${away.toFixed(1)}m away)`);
  assert.ok(!outsideArena("ice", caster, .1), "and dropped in the open");
  assert.ok(wall.open, "the hole stays open for the rest of the round");
});

test("snakes can ride in both directions and land safely in every habitat", t => {
  for (const map of habitats) for (const from of ['entry','exit']) {
    const {race,caster,place,last,until,wall,facing,inFront,take}=secretRace(t,map);
    const aimed=facing(wall[from].normal);
    take(wall);
    place(caster,inFront(wall,4,from),aimed);
    assert.ok(until(()=>caster.slide,35),`${map} accepts ${from}`);
    assert.deepEqual(last(0,"tunnel").at,tunnelMouth(wall,from));
    const life=caster.life, to=from==='entry'?'exit':'entry';
    assert.ok(until(()=>!caster.slide,120),`${map} ride ends`);
    assert.equal(race.state.phase,"playing");
    assert.equal(caster.life,life,`${map} rider keeps their current life`);
    const landing=inFront(wall,TUNNEL.exitRun,to);
    assert.ok(Math.hypot(caster.x-landing.x,caster.y-landing.y,caster.z-landing.z)<.25);
  }
});

test("the rival rides the same hole, so the secret is nobody's own", t => {
  const { rival, place, advance, last, until, wall, facing, inFront, take, fly } = secretRace(t);
  const aimed = facing(wall.entry.normal);
  take(wall);
  place(rival, inFront(wall, 12), aimed);
  assert.ok(until(() => rival.slide, 160, () => fly(rival, aimed)),
    "the second snake in the room takes the same slide");
  assert.ok(last(1, "tunnel"), "and the room hears about it from them too");
  for (let i = 0; i < 120 && rival.slide; i++) advance(1);
  const exit = mouthOf(wall.exit);
  assert.ok(Math.hypot(rival.x - exit.x, rival.z - exit.z) < 18, "and out of the far wall they come");
});

test("Deathsnake hands back a long snake inside the Reliquary during and after contraction", t=>{
  const {race,caster,rival,wall,take,place,inFront,facing,advance,until,last}=secretRace(t,"cube",true,"deathsnake");
  take(wall);
  for (const [time,from] of [[14,'entry'],[85,'exit'],[91,'entry']]) {
    race.state.elapsed=time*30;
    const {half}=cubeState(time);
    slideWall(wall,half);
    const track=tunnelCurve(wall);
    assert.equal(outsideArena("cube",wall.mouth,.6,half),false);
    assert.equal(outsideArena("cube",track.getPointAt(1),.6,half),false);
    place(caster,inFront(wall,4,from),facing(wall[from].normal));
    caster.extra=90;
    const parkRival=()=>place(rival,{x:0,y:6.5,z:-1},0);
    assert.ok(until(()=>caster.slide,25,parkRival),"the entry moves inward with the wall");
    assert.ok(until(()=>!caster.slide,110,parkRival),"the ride returns control");
    assert.equal(race.state.phase,"playing");
    assert.ok(!outsideArena("cube",caster,4,cubeState(race.state.elapsed/30).half));
    const to=from==='entry'?'exit':'entry';
    const landing=inFront(wall,TUNNEL.exitRun,to);
    assert.ok(Math.hypot(caster.x-landing.x,caster.y-landing.y,caster.z-landing.z)<.25);
    advance(12,parkRival);
    assert.ok(caster.trail.some(point=>point.tunnel && outsideArena("cube",point,0,
      cubeState(race.state.elapsed/30).half)),"body still follows the part of the tube outside the box");
    const lobby=last(0,"lobby");
    assert.equal(lobby.phase,"playing",`${time}s ${from} ride: ${JSON.stringify(lobby.result)}`);
  }
});

test("Deathsnake riders can pass through each other inside the tube", t=>{
  const {race,caster,rival,wall,take,place,inFront,facing,advance,until}=secretRace(t,"cube",true,"deathsnake");
  take(wall);
  place(caster,inFront(wall,2,'entry'),facing(wall.entry.normal));
  place(rival,inFront(wall,2,'exit'),facing(wall.exit.normal));
  advance(1);
  assert.equal(caster.slide?.from,'entry');
  assert.equal(rival.slide?.from,'exit');
  assert.ok(until(()=>!caster.slide&&!rival.slide,120));
  assert.equal(race.state.phase,"playing");
  assert.ok(caster.x<0 && rival.x>0,"the riders trade sides");
});

test("snakes using the same tunnel exit regain contact after they separate", t=>{
  const {race,caster,rival,wall,take,place,inFront,facing,advance,until,last}=secretRace(t,"cube",true,"deathsnake");
  take(wall);
  for (const rider of [caster,rival]) place(rider,inFront(wall,2),facing(wall.entry.normal));
  advance(1);
  assert.ok(caster.slide&&rival.slide);
  assert.ok(until(()=>!caster.slide&&!rival.slide,120));
  advance(20);
  assert.equal(race.state.phase,"playing","overlapping heads survive beyond ordinary exit grace");
  assert.ok(caster.tunnelPartners.has(rival));

  place(caster,{x:-5,y:0,z:0},0);
  place(rival,{x:5,y:0,z:0},0);
  advance(1);
  assert.equal(caster.tunnelPartners.has(rival),false);
  place(rival,caster,0);
  advance(1);
  assert.equal(last(0,"lobby").phase,"finished","contact returns once they clear each other");
});

test("a cake bakes again every 1:30 and a new round puts the stone back", t => {
  const { race, begin, caster, advance, last, wall, take } = secretRace(t);
  take(wall);
  advance(2);
  assert.equal(race.state.items.find(item => item.kind === CAKE), undefined, "it is not early yet");
  advance(cakeTicks - 8);
  assert.equal(race.state.items.find(item => item.kind === CAKE), undefined, "still not early");
  advance(14);
  const grown = race.state.items.find(item => item.kind === CAKE);
  assert.ok(grown, "the hole bakes another one on its own clock");
  assert.deepEqual({ x: grown.x, y: grown.y, z: grown.z }, cakeSpot(wall));
  assert.equal(wall.cakeId, grown.id);
  assert.ok(last(0, "drop"), "and every client is told about it like any other fruit");

  // A cake is worth ten harvests, so the plainest way to ask whether the next round
  // puts the stone back is to finish this one on the scoreboard.
  caster.score = 100;
  race.state.phase = "finished";
  begin();
  assert.equal(wall.open, false, "a new round starts with the wall standing");
  assert.equal(wall.cakeId, null, "with nothing in the hole");
  assert.equal(race.state.items.find(item => item.kind === CAKE), undefined);
  assert.deepEqual(last(0, "frame").secrets, [0], "and every client is told the wall is shut again");
});

test("the glass is visible from the rider's camera while the openings stay in the arena", t => {
  globalThis.document = {
    createElement: () => ({
      getContext: () => ({
        fillRect() {}, beginPath() {}, closePath() {}, fill() {},
        moveTo() {}, lineTo() {},
        createLinearGradient: () => ({ addColorStop() {} }),
      }),
    }),
  };
  t.after(()=>delete globalThis.document);
  const plan = planWall("city", createArenaLayout("city", 0).blockers);
  const wall = createCrackedWall("city", { tint: 0x8f8878 });
  const carriage = wall.root.getObjectByName("Tunnel glass");
  assert.ok(carriage, "the slide carries its glass in its own group");

  wall.place(plan);
  assert.equal(carriage.visible, false, "standing and shut, the level is nothing but wall");
  wall.crumble();
  assert.ok(wall.open, "a blast beside it puts a hole in the stone");
  assert.equal(carriage.visible, false, "and what shows is two mouths in rock, not a pipe");
  wall.saddled(true);
  assert.equal(carriage.visible, true, "a snake inside the slide sees the pipe it is in");
  wall.saddled(false);
  assert.equal(carriage.visible, false, "and it goes back out of the level when they are out");
  assert.equal(wall.root.children.filter(child=>child.name==="Broken rock"&&child.visible).length,2);
  wall.saddled(true);
  wall.sealUp();
  assert.equal(carriage.visible, false, "a new round takes the tube away with the stone");
});
