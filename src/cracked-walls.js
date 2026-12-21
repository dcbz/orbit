import * as THREE from 'three';
import { outsideArena, wallR } from './arena-shape.js';
import { blockerAt, terrainHit } from './arena-layout.js';
import { BOMB } from './race-rules.js';
import { CITY_BUILDINGS } from './city-rules.js';
import { CUBE_HALF } from './cube-rules.js';
import { mouthHeight, mouthRadius, mouthWidth, wallFractureGlow, wallFractureTexture } from './wall-fracture.js';

// Every habitat has one wall that has been cut into, and the only key is a bomb
// going off beside it. The cut is flush with the standing wall and wears its skin,
// because it IS that wall: the seal is drawn straight onto the habitat's own
// surface with that surface's own lighting, and the only thing giving it away is
// the fracture across the face of it. Blow it open and there is a fruit cake in
// the hole, and once the cake is eaten the hole is the mouth of a slide that fires
// you through the rock and out of a second hole somewhere else in the level, which
// anyone in the room can then ride.
export const WALL = {
  width: 11, height: 8.4,
  // How far out from the face the mouth is: the cake and the ride's trigger have
  // to be somewhere a head can actually reach, and a snake stops about half a
  // metre short of any wall, so the prize sits just outside that line.
  stand: 1.6,
  // Measured from the bomb to the mouth, so this is the blast radius the game
  // already deals plus what it means to be standing beside a cut this size.
  reach: BOMB.radius + 4.5,
};

// The ride. Nobody steers inside the tube and the far end throws you out moving,
// which is why a slide can be the fastest thing in a habitat without handing
// anybody a speed modifier they keep. `out` is how far behind the wall face the
// tube runs: past the shell's own thickness, so a ride leaves the map, follows the
// outside of the habitat, and comes back in through the far hole.
export const TUNNEL = {
  speed:62, radius:2.6, out:9.5, lift:3.6, catch:3.2,
  exitRun:4.5, exitSpeed:18, exitGrace:.35,
};

// Where the cut is worth hiding, described in the terms that habitat's wall is
// actually built with: a bearing and a height on a shell, a hull or a room face,
// or a building in After Hours, where the buildings are the walls. `tall` shortens
// the cut on habitats whose wall is not full height. The far mouth is authored
// alongside it, and a slide between the two is a chord through the rock and across
// the arena, so a habitat needs two numbers and nothing goes on the wire.
const SEATS = {
  reef: { in: { bearing: 1.28, y: -4.6 }, out: { bearing: 3.38, y: 3.1 } },
  crystal: { in: { bearing: 2.62, y: 2.2 }, out: { bearing: .92, y: -5.4 } },
  // The glasshouse's stone plinth is the only masonry in Cloud Garden, so the cut
  // goes into that and the slide runs along its base.
  garden: { in: { bearing: 4.35, y: -9.5, tall: 5.8 }, out: { bearing: 2.25, y: -9.5, tall: 5.8 } },
  ice: { in: { bearing: 5.62, y: -7.4, tall: 7.2 }, out: { bearing: 3.5, y: -7.8, tall: 7.2 } },
  station: { in: { bearing: .48, y: -1.6 }, out: { bearing: 2.62, y: 2.2 } },
  tomb: { in: { bearing: Math.PI / 2, y: -3.4 }, out: { bearing: 4.1, y: -5.6 } },
  cube: { in: { bearing: .34, y: -3.6 }, out: { bearing: 2.76, y: 2.4 } },
  city: {
    in: { building: 4, face: 'x', sign: -1, y: -3.8 },
    out: { building: 2, face: 'x', sign: 1, y: -4.6 },
  },
};

const TAU = Math.PI * 2;

// The habitat's surface at a bearing and height, measured rather than assumed: the
// shell maps bulge, the rooms are boxes, and the Reliquary's box shrinks.
function boundary(map, bearing, y, half) {
  if (map === 'cube') {
    const reach = half ?? CUBE_HALF;
    return reach / Math.max(Math.abs(Math.cos(bearing)), Math.abs(Math.sin(bearing)));
  }
  return wallR(map, bearing, y);
}

// A place on a wall: the point the cut is at, and the two horizontal axes it is
// measured along. `normal` always points out of the rock and into the air, which is
// the direction a snake comes at it from and the direction a rider leaves by.
function spot(map, seat, shift, half) {
  if (seat.building !== undefined) {
    const b = CITY_BUILDINGS[seat.building];
    const normal = { x: seat.face === 'x' ? seat.sign : 0, y: 0, z: seat.face === 'z' ? seat.sign : 0 };
    const reach = (seat.face === 'x' ? b.width : b.depth) / 2;
    return {
      map, flat: true, wide: WALL.width, tall: seat.tall ?? WALL.height,
      position: { x: b.x + normal.x * reach, y: seat.y, z: b.z + normal.z * reach },
      normal, right: { x: normal.z, y: 0, z: -normal.x },
    };
  }
  const bearing = seat.bearing + (shift ?? 0);
  const radius = boundary(map, bearing, seat.y, half);
  const x=Math.cos(bearing), z=Math.sin(bearing);
  const flat=map==='cube'||map==='tomb';
  const normal = flat
    ? { x:Math.abs(x)>Math.abs(z) ? -Math.sign(x) : 0, y:0, z:Math.abs(x)>Math.abs(z) ? 0 : -Math.sign(z) }
    : { x:-x,y:0,z:-z };
  return {
    map, flat, bearing, radius, wide: WALL.width, tall: seat.tall ?? WALL.height,
    position: { x:x*radius, y:seat.y, z:z*radius },
    normal, right: { x: normal.z, y: 0, z: -normal.x },
  };
}

// A point on the wall's face, then out from it: `s` along the wall, `t` up it, and
// `out` away from the rock. Shells are sampled at the bearing the chord lands on,
// which is what keeps a wide cut flush with a bulging wall instead of bridging it.
function surfacePoint(place, s, t, out, half) {
  const base = place.flat
    ? { x: place.position.x + place.right.x * s, y: place.position.y, z: place.position.z + place.right.z * s }
    : (() => {
      const bearing = place.bearing + s / place.radius;
      const radius = boundary(place.map, bearing, place.position.y + t, half);
      return { x: Math.cos(bearing) * radius, y: place.position.y, z: Math.sin(bearing) * radius };
    })();
  return {
    x: base.x + place.normal.x * out, y: place.position.y + t, z: base.z + place.normal.z * out,
  };
}

const mouthOf = (place, half) => surfacePoint(place,0,0,WALL.stand,half);
export const tunnelMouth = (wall,side) => side==='entry' ? wall.mouth : mouthOf(wall.exit,wall.half);

function exitLaneClear(map, blockers, exit, half) {
  for (let distance=0;distance<=TUNNEL.exitRun+2.5;distance+=.5) {
    const point=surfacePoint(exit,0,0,WALL.stand+distance,half);
    if (outsideArena(map,point,.65,half)||terrainHit(map,blockers,point,.65)) return false;
  }
  return true;
}

// The cut has to be somewhere a snake can fly to and nowhere a boulder has already
// buried. The mouth is probed, and so are four points spread across the face of it,
// which is what moves the secret off a seed that put a ridge against the wall. On
// the habitats whose wall is itself made of blockers - the city's buildings, the
// Reliquary's plates, the Reliquary's stones - the host is excluded, because the
// thing the cut is drawn onto is not an obstacle to being in it.
function fits(map, blockers, place, half) {
  const carved = map === 'city' || map === 'cube' || map === 'tomb';
  const host = carved ? blockerAt(blockers, surfacePoint(place, 0, 0, -.6, half), 0) : null;
  const rest = host ? blockers.filter(entry => entry !== host) : blockers;
  const probes = [[0, 0, WALL.stand, .9, 1.05],
    [-place.wide * .34, 0, 1.1, .5, .8], [place.wide * .34, 0, 1.1, .5, .8],
    [0, -place.tall * .32, 1.1, .5, .8], [0, place.tall * .32, 1.1, .5, .8]];
  return probes.every(([s, t, out, gap, margin]) => {
    const point = surfacePoint(place, s, t, out, half);
    return !outsideArena(map, point, gap, half) && !terrainHit(map, rest, point, margin);
  });
}

/**
 * The habitat's one secret, or nothing on a map with no wall to put it in. Every
 * habitat's perimeter is lined with something - the garden's boulders, the cavern's
 * teeth - so the authored seat is a starting bearing and the search walks the wall,
 * up and down and around, until it finds a face with air in front of it and a far
 * hole the tube can come out of. Pure function of the arena, which is how the
 * simulation and every client in it agree without a byte about it on the wire.
 */
export function planWall(map, blockers, half) {
  const seat = SEATS[map];
  if (!seat) return null;
  // Fourteen steps around a ring is about nine metres of wall each, and four steps
  // up or down is about one rock's height. The pairs are tried from the authored
  // seat outward, so a habitat's secret lands where it was written whenever it can.
  const walk = Array.from({ length: 14 }, (_, step) => (step * TAU) / 14);
  const lifts = [0, 1.9, -1.9, 3.8, -3.8, 5.7, -5.7];
  const houses = seat.in.building !== undefined ? CITY_BUILDINGS.length : 1;
  for (let round = 0; round < houses; round++) {
    for (const step of walk) for (const lift of lifts) {
      const entrySeat = seat.in.building === undefined
        ? { ...seat.in, y: seat.in.y + lift }
        : { ...seat.in, building: (seat.in.building + round) % houses, y: seat.in.y + lift };
      const entry = spot(map, entrySeat, seat.in.building === undefined ? step : 0, half);
      if (!fits(map,blockers,entry,half)||!exitLaneClear(map,blockers,entry,half)) continue;
      // The far mouth is the authored swing between the two seats, applied to
      // wherever the entry ended up, plus a hop along the wall if that is buried.
      const swing = seat.out.bearing - seat.in.bearing;
      const exitLifts=map==='garden' ? [0,2.5,4.5] : [0];
      for (const raise of exitLifts) for (const hop of [0, .5, -.5, 1, -1, 1.5, -1.5, 2, -2, 2.6, -2.6]) {
        const exitSeat = seat.out.building === undefined
          ? {
            bearing: entry.bearing + swing + hop,
            y: seat.out.y + lift * .5 + raise,
          }
          : { ...seat.out, building: (seat.out.building + round) % houses };
        const exit = spot(map, exitSeat, 0, half);
        // A slide across the habitat, not a hop over the same stone: the two holes
        // have to be worth the tube between them.
        const journey = Math.hypot(exit.position.x - entry.position.x,
          exit.position.y - entry.position.y, exit.position.z - entry.position.z);
        if (journey < 34) continue;
        // The far end only has to be clear of the wall it is cut in, so the
        // Reliquary's own stones and the city's buildings do not veto it; every
        // other habitat is checked against its terrain, because a tube that ends
        // inside a boulder is not a tunnel.
        if (!fits(map,blockers,exit,half)||!exitLaneClear(map,blockers,exit,half)) continue;
        const mouth=mouthOf(entry,half);
        return {
          map, seat, seats: { entry: entrySeat, exit: exitSeat, step, hop }, half,
          entry, exit, mouth, position:mouth,
          open: false, cakeId: null, nextAt: 0, curve: null,
        };
      }
    }
  }
  return null;
}

// The Reliquary closes on everything inside it, and a wall is no exception: the
// cut slides inward with its stones and the slide with them. Geometry only, never
// the search, so a shrinking box cannot make the secret vanish mid-round.
export function slideWall(wall, half) {
  if (wall.map !== 'cube' || wall.half === half) return false;
  const { entry, exit, step } = wall.seats;
  wall.entry = spot('cube', entry, step, half);
  wall.exit = spot('cube', exit, 0, half);
  wall.half = half;
  wall.mouth = wall.position = mouthOf(wall.entry,half);
  wall.curve = null;
  return true;
}

export function blastOpensWall(wall, point) {
  return !wall.open && Math.hypot(
    wall.mouth.x - point.x, wall.mouth.y - point.y, wall.mouth.z - point.z,
  ) < WALL.reach;
}

// Where the cake sits: in the hole, an arm's reach out of the wall so a head that
// cannot touch stone can still take it.
export function cakeSpot(wall) {
  return wall.mouth;
}

export function tunnelEntrance(wall, position, direction) {
  if (!wall.open) return null;
  for (const side of ['entry','exit']) {
    const mouth=tunnelMouth(wall,side);
    const x=mouth.x-position.x, y=mouth.y-position.y, z=mouth.z-position.z;
    const distance=Math.hypot(x,y,z);
    if (distance>TUNNEL.catch) continue;
    const normal=wall[side].normal;
    const approach=distance>.01 ? (x*direction.x+y*direction.y+z*direction.z)/distance
      : -(direction.x*normal.x+direction.z*normal.z);
    if (approach>.2) return side;
  }
  return null;
}

/**
 * The tube, in world space. It does not cut through the habitat: it leaves the hole
 * in the wall, drops out through the rock to the air outside the map, runs the
 * perimeter where anybody watching can see it, and comes back in through the far
 * hole, so a rider is thrown out of the second mouth moving. Arc-length
 * parametrised, so the speed the ride advances by is the speed it is drawn at.
 */
export function tunnelCurve(wall) {
  if (wall.curve) return wall.curve;
  const { entry, exit } = wall;
  // A point `out` metres behind the face, which for every habitat here is outside
  // the wall's own thickness and so outside the map.
  const outside = (place, out) => surfacePoint(place, 0, 0, -(WALL.stand + out), wall.half);
  const ring = (bearing, y, out) => {
    const reach = boundary(wall.map, bearing, y, wall.half) + out;
    return { x: Math.cos(bearing) * reach, y, z: Math.sin(bearing) * reach };
  };
  const from = bearingOf(entry), to = bearingOf(exit);
  const sweep = ((to - from + Math.PI) % TAU + TAU) % TAU - Math.PI;
  const legs = 6;
  const arc = Array.from({ length: legs }, (_, leg) => {
    const at = (leg + 1) / (legs + 1);
    const bearing = from + (sweep === 0 ? Math.PI : sweep) * at;
    const height = entry.position.y * (1 - at) + exit.position.y * at
      + TUNNEL.lift * Math.sin(Math.PI * at);
    return ring(bearing, height, TUNNEL.out * .55);
  });
  wall.curve = new THREE.CatmullRomCurve3([
    v(wall.mouth), v(outside(entry,0)), v(outside(entry,TUNNEL.out*.8)), ...arc.map(v),
    v(outside(exit,TUNNEL.out*.8)), v(outside(exit,0)), v(mouthOf(exit,wall.half)),
  ], false, 'centripetal');
  return wall.curve;
}

const bearingOf = place => place.bearing ?? Math.atan2(place.position.z, place.position.x);

/**
 * Where a rider is after `distance` metres of the slide: on the tube, facing along
 * it, and finished once the far mouth is behind them.
 */
export function rideAt(wall, distance, reverse=false) {
  const curve = tunnelCurve(wall), length = curve.getLength();
  const progress=Math.min(1,Math.max(0,distance/length));
  const u=reverse ? 1-progress : progress;
  const here = curve.getPointAt(u);
  const there = curve.getPointAt(Math.min(1, u + .01));
  const from = curve.getPointAt(Math.max(0, u - .01));
  return {
    position:here, direction:there.sub(from).normalize().multiplyScalar(reverse?-1:1), length, done:distance>=length,
  };
}

// Progress along the glass is relative to its current length. During a
// contraction the track and both of its mouths move beneath the rider.
export function advanceTunnelRide(wall, ride, dt) {
  const length=tunnelCurve(wall).getLength();
  const travel=dt*TUNNEL.speed;
  const remaining=(1-ride.progress)*length;
  const reverse=ride.from==='exit';
  if (travel<remaining) {
    ride.progress+=travel/length;
    return rideAt(wall,ride.progress*length,reverse);
  }
  ride.progress=1;
  ride.runout=Math.min(TUNNEL.exitRun,ride.runout+(travel-remaining)/TUNNEL.speed*TUNNEL.exitSpeed);
  const destination=reverse ? wall.entry : wall.exit;
  return {
    position:surfacePoint(destination,0,0,WALL.stand+ride.runout,wall.half),
    direction:destination.normal,
    done:ride.runout>=TUNNEL.exitRun,
  };
}

const v = ({ x, y, z }) => new THREE.Vector3(x, y, z);
const AXIS_Y = new THREE.Vector3(0, 1, 0);

// Crystal Cavern projects the crack onto its wall shader. The other arenas
// draw only the fracture, sampled along the surface that carries it.
export function createCrackedWall(map, { tint=0x8f8878, rockMap=null }={}) {
  const root = new THREE.Group();
  root.name = 'Cracked wall';
  const cavern = map === 'crystal';
  const seal = cavern ? null : new THREE.Mesh(new THREE.BufferGeometry(),new THREE.MeshStandardMaterial({
    map:wallFractureTexture(), side:THREE.DoubleSide, roughness:.92,
    emissiveMap:wallFractureGlow(), emissive:map==='cube'||map==='tomb' ? 0xffb164 : 0x88dae9,
    emissiveIntensity:.42,
    transparent:true, depthWrite:false, polygonOffset:true, polygonOffsetFactor:-2,
  }));
  if (seal) {
    seal.name = 'Wall fracture';
    seal.material.onBeforeCompile=shader=>{
      shader.fragmentShader=shader.fragmentShader
        .replace('#include <map_fragment>',`
          #include <map_fragment>
          diffuseColor.a=max(diffuseColor.a,texture2D(emissiveMap,vEmissiveMapUv).a*.34);
        `)
        .replace('#include <emissivemap_fragment>',`
          vec4 seep=texture2D(emissiveMap,vEmissiveMapUv);
          totalEmissiveRadiance*=seep.rgb*seep.a;
        `);
    };
    root.add(seal);
  }
  const stone = new THREE.MeshStandardMaterial({
    color:tint, map:rockMap, vertexColors:true, roughness:.94, side:THREE.DoubleSide,
  });
  const mouthLighting = new THREE.LineBasicMaterial({
    color:map==='cube'||map==='tomb' ? 0xffc077 : 0x83dfea,
    transparent:true, opacity:.5, depthWrite:false,
  });
  const entrances = Array.from({length:2},()=>{
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(),stone);
    mesh.name = 'Broken rock';
    mesh.visible = false;
    mesh.receiveShadow = cavern;
    const guide=new THREE.LineSegments(new THREE.BufferGeometry(),mouthLighting);
    guide.name='Tunnel mouth lights';
    mesh.add(guide);
    root.add(mesh);
    return mesh;
  });

  // The rocky mouths and their guide lights belong to the arena. The glass
  // outside the walls is visible from the rider's camera.
  const glass = new THREE.Mesh(
    new THREE.BufferGeometry(),
    new THREE.MeshBasicMaterial({
      color:0x6eabbf, transparent:true, opacity:.045,
      side:THREE.DoubleSide, depthWrite:false,
    }));
  const ribs = new THREE.Mesh(
    new THREE.BufferGeometry(),
    new THREE.MeshBasicMaterial({
      map: ribbing(), transparent: true, opacity: cavern ? .23 : .39, side: THREE.DoubleSide,
      depthWrite: false, blending: THREE.AdditiveBlending,
    }));
  const rail = new THREE.LineSegments(
    new THREE.BufferGeometry(),
    new THREE.LineBasicMaterial({ color:0x83e5ef, transparent:true, opacity:.64, depthWrite:false }));
  const carriage = new THREE.Group();
  carriage.name='Tunnel glass';
  carriage.add(glass, ribs, rail);
  carriage.visible = false;
  ribs.material.userData.ownsMap = true;
  root.add(carriage);

  let wall = null, open = false, riding = false, tunnelHalf;
  const lay = plan => {
    tunnelHalf = plan.half;
    const route = tunnelCurve(plan);
    const endTrim = 4.2 / route.getLength();
    // Start the glass past the rock lip. The full route still carries the
    // snake between the two mouths.
    const curve = new THREE.Curve();
    curve.getPoint = (t,target)=>route.getPointAt(endTrim+(1-2*endTrim)*t,target);
    const length = curve.getLength();
    for (const mesh of [glass, ribs]) {
      mesh.geometry.dispose();
      mesh.geometry = new THREE.TubeGeometry(curve, Math.max(64, Math.round(length / 1.6)),
        mesh === ribs ? TUNNEL.radius * 1.01 : TUNNEL.radius, 16, false);
    }
    // A hoop every few metres down the pipe, which is what a tube that long needs to
    // read as something built rather than a smear of glass, and the two rails it is
    // wearing. The ribs' texture repeats along the length, so the hoops keep their
    // size however far the tube happens to run.
    ribs.material.map.repeat.set(Math.max(1, Math.round(length / 4.2)), 1);
    const points = [];
    const steps = Math.max(48, Math.round(length / 2.2));
    for (const side of [-1, 1]) {
      let previous = null;
      for (let rung = 0; rung <= steps; rung++) {
        const at = Math.min(1, rung / steps);
        const here = curve.getPointAt(at), along = curve.getTangentAt(at);
        const right = new THREE.Vector3().crossVectors(along,AXIS_Y).normalize();
        const across=right.clone().multiplyScalar(side*.71)
          .addScaledVector(new THREE.Vector3().crossVectors(right,along),-.71);
        const point = here.clone().addScaledVector(across, TUNNEL.radius * .92);
        if (previous) points.push(previous.x, previous.y, previous.z, point.x, point.y, point.z);
        previous = point;
      }
    }
    rail.geometry.dispose();
    rail.geometry = new THREE.BufferGeometry();
    rail.geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  };
  function shapeEntrance(mesh, place) {
    mesh.geometry.dispose();
    mesh.geometry = rockMouth(place,wall.half);
    const guide=mesh.children[0], points=[];
    for (const side of [-1,1]) for (const depth of [-.18,-.72,-1.18,-2.40]) {
      const point=surfacePoint(place,side*1.26,-1.78,depth,wall.half);
      points.push(point.x,point.y,point.z);
    }
    guide.geometry.dispose();
    guide.geometry=new THREE.BufferGeometry();
    guide.geometry.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
  }
  function shapeEntrances(plan) {
    shapeEntrance(entrances[0],plan.entry);
    shapeEntrance(entrances[1],plan.exit);
  }
  return {
    root,
    get open() { return open; },
    saddled(on) {
      if (on === riding) return;
      riding = on;
      carriage.visible = open && riding;
      if (carriage.visible && wall.half!==tunnelHalf) lay(wall);
    },
    place(plan) {
      wall = plan;
      if (seal && !open) putFracture(seal,plan.entry,plan.half);
      if (!open) return;
      shapeEntrances(plan);
      // The wall tracks every step. A fraction of a metre is enough before
      // rebuilding the much longer glass tube during a contraction.
      if (carriage.visible && Math.abs(plan.half-tunnelHalf)>=.18) lay(plan);
    },
    crumble() {
      if (open || !wall) return;
      open = true;
      if (seal) seal.visible = false;
      shapeEntrances(wall);
      for (const mesh of entrances) mesh.visible = true;
      lay(wall);
      carriage.visible = open && riding;
    },
    sealUp() {
      open = false;
      riding = false;
      if (seal) {
        putFracture(seal,wall.entry,wall.half);
        seal.visible = true;
      }
      for (const mesh of entrances) mesh.visible = false;
      carriage.visible = false;
    },
  };
}

function putFracture(mesh,place,half) {
  const columns=32, rows=18, count=(columns+1)*(rows+1);
  const geometry=mesh.geometry;
  if (!geometry.hasAttribute('position')) {
    const uv=[], indices=[];
    for (let row=0;row<=rows;row++) for (let column=0;column<=columns;column++) {
      uv.push(column/columns,row/rows);
      if (row===rows || column===columns) continue;
      const a=row*(columns+1)+column, b=a+columns+1;
      indices.push(a,a+1,b,b,a+1,b+1);
    }
    geometry.setAttribute('position',new THREE.BufferAttribute(new Float32Array(count*3),3));
    geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
    geometry.setIndex(indices);
  }
  const { position, uv } = geometry.attributes;
  for (let i=0;i<count;i++) {
    const point=surfacePoint(place,(uv.getX(i)-.5)*place.wide,(uv.getY(i)-.5)*place.tall,.18,half);
    position.setXYZ(i,point.x,point.y,point.z);
  }
  position.needsUpdate=true;
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
}

function rockMouth(place, half) {
  const position=[], color=[], uv=[], indices=[], steps=40;
  const rings=[[1.06,.12,.96],[.96,-.27,.83],[.88,-.96,.70],[.88,-2.6,.52]];
  for (const [ring,[size,depth,shade]] of rings.entries()) for (let i=0;i<=steps;i++) {
    const angle=i/steps*TAU, edge=mouthRadius(angle);
    const x=Math.cos(angle)*mouthWidth*edge*size, y=Math.sin(angle)*mouthHeight*edge*size;
    const chip=(.08*Math.sin(angle*17+ring)+.05*Math.cos(angle*7))*size;
    const point=surfacePoint(place,x,y,depth+chip,half);
    position.push(point.x,point.y,point.z);
    uv.push(x*.36+depth*.17,y*.36+depth*.22);
    const tone=shade*(.89+.08*Math.sin(angle*13+ring)+.04*Math.cos(angle*21));
    color.push(tone,tone,tone);
    if (ring===rings.length-1 || i===steps) continue;
    const a=ring*(steps+1)+i, b=a+steps+1;
    indices.push(a,a+1,b,b,a+1,b+1);
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(position,3));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(color,3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * The pipe's own skin: the sheen glass gets where it curves away from you, and the
 * hoop that holds it to the rock. The tube repeats it along its length, so the hoops
 * stay the size of a snake however far the route happens to run.
 */
function ribbing() {
  const node = document.createElement('canvas');
  node.width = 16; node.height = 96;
  const ctx = node.getContext('2d');
  for (let around = 0; around < node.height; around++) {
    const at = (around / node.height) * TAU;
    // Bright on the shoulders of the tube, dark where you see straight through the
    // middle of it and where it turns away underneath.
    const sheen = Math.pow(Math.abs(Math.cos(at)), 3) * .09 + .02;
    ctx.fillStyle = `rgba(186,238,255,${sheen.toFixed(3)})`;
    ctx.fillRect(0, around, node.width, 1);
  }
  const edge = 4;
  const band = ctx.createLinearGradient(0, 0, edge, 0);
  band.addColorStop(0, 'rgba(140,214,246,0)');
  band.addColorStop(.4, 'rgba(224,251,255,.58)');
  band.addColorStop(.75, 'rgba(150,212,238,.21)');
  band.addColorStop(1, 'rgba(140,214,246,0)');
  ctx.fillStyle = band;
  ctx.fillRect(0, 0, edge, node.height);
  const texture = new THREE.CanvasTexture(node);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

export const SECRET_MAPS = Object.keys(SEATS);
