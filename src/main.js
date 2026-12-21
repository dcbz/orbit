import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { createHarvestModels, stages, stageIndex } from './harvest.js';
import { buildSnakeHead } from './snake-head.js';
import { createPatrolModel } from './patrol-models.js';
import { setupRooms } from './rooms.js';
import { boostModels } from './boosts.js';
import { EFFECTS, RACERS, SKINS, skinHex, CLASSES, classAt, MODE_NAMES, MAX_LENGTH, SEGMENT_SPACING, FRUIT_CATCH_RADIUS, MAGNET_PULL, STAR, SUPERFRUIT, BOMB, CAKE, CAKE_LENGTH, CAKE_RESPAWN_SECONDS, MAGMA, reward } from './race-rules.js';
import { createSound } from './sound.js';
import { createHarvestMarkers, createPickupEffects } from './pickup-effects.js';
import { createBeam, createBeamLighting } from './beam.js';
import { createBombEffects } from './bomb-effects.js';
import { createPortalEffects } from './portal-effects.js';
import { PORTAL_DETAIL_LAYER, PORTAL_PREVIEW_LAYER } from './portal-camera.js';
import { PORTAL_TRAIL_SAMPLES, addPortalSeam, advancePortalShot, createPortalPair, firePortal, portalColor, portalCrossing, portalView, shrinkCubePortals } from './portal-rules.js';
import { bombDamage, queueBombAtHead } from './bomb-rules.js';
import { blastHitsSnake, tailHasPassed } from './snake-contact.js';
import { createEnemyDefeats } from './enemy-defeat.js';
import { createAmbience, createBubbleVents, createBreath } from './particles.js';
import { createSchools } from './schools.js';
import { createUnderwaterPass } from './underwater.js';
import { createPowerFx } from './power-fx.js';
import { createHabitat, detail, RADIUS, HEIGHT, floorY, roofY, wallR } from './habitat.js';
import { createCameraGuard } from './chase-camera.js';
import { createCaveFlashlight, createRivalCaveLamp } from './cave-flashlight.js';
import { gardenOak } from './garden-oak.js';
import { icePillarGeometry } from './igloo.js';
import { createFrostVolley, FROST_SLOW, frostFruit } from './frost-arena.js';
import { createFrostScenery } from './frost-scenery.js';
import { createFrostEffects } from './frost-effects.js';
import { cityFruit, cityTrafficHit } from './city-rules.js';
import { createCityScenery } from './city-scenery.js';
import { createTombScenery } from './tomb-scenery.js';
import { sunWardHit, tombFruit, tombLift } from './tomb-rules.js';
import { createStationScenery } from './station-scenery.js';
import { STATION_BOUNDS, stationCargoHit, stationFruit, stationSlipstream, stationWaypoint } from './station-rules.js';
import { createCubeScenery } from './cube-scenery.js';
import { CUBE_BODY_CLEARANCE, CUBE_FRUIT_CLEARANCE, cubeFruitSpot, cubeState, slideCubeTrail, slideIntoCube } from './cube-rules.js';
import { cityPatrolAnchor, createSidewalkCats, stepCityPatrol } from './city-cats.js';
import { outsideArena } from './arena-shape.js';
import { createArenaLayout, soloOpening, terrainHit } from './arena-layout.js';
import { touchesGardenTree } from './garden-tree.js';
import { landform, scatterHabitat, gardenTreeGeometry } from './habitat-flora.js';
import { ALL_STAR_ACHIEVEMENT, COSMETICS, PETS, createProgression } from './progression.js';
import { createProgressMenu } from './progress-menu.js';
import { applySave, collectSave, parseSave, saveFileName } from './save-file.js';
import { equipHeadCosmetic } from './snake-cosmetics.js';
import { createPetRider } from './snake-pets.js';
import { createWardrobePreview } from './wardrobe-preview.js';
import { createWardrobe, skinName, skinSwatch } from './wardrobe.js';
import { createLetterHunt, createLetterRoute, LETTER_HUNTS, SNAKE_LETTERS } from './letter-hunt.js';
import { createLetterPickups } from './letter-pickups.js';
import { TUNNEL, advanceTunnelRide, blastOpensWall, cakeSpot, canEnterTunnel, createCrackedWall, planWall, slideWall } from './cracked-walls.js';
import { createTunnelApertures } from './wall-fracture.js';
import { createRenderQuality } from './render-quality.js';
import { createImageAssets, textureURL } from './image-assets.js';

// World state and map definitions are independent of the renderer so a remote
// player can later use the same SnakeState shape and spawn rules.
const MAPS = {
  reef: { title: 'Neon Reef', tag: 'NEON REEF', color: 0x0b242a, fog: 0x1e6c77, accent: 0x58d9ae, fruit: 0xf5b965, obstacles: 'coral', floorTint: 0xbfd8cd, wallTint: 0x8fa9a4, ceilTint: 0x4a5a5e, light: 0x9fe8cf, enemy: { model: 'fish', name: 'snapfish', hit: 'Snapped by a fish' } },
  crystal: { title: 'Crystal Cavern', tag: 'CRYSTAL CAVERN', color: 0x000000, fog: 0x000000, accent: 0xa99cec, fruit: 0x71dddb, obstacles: 'crystal', floorTint: 0x7d819c, wallTint: 0x6a6580, ceilTint: 0x2c2838, light: 0x9d93c9, dark: true, enemy: { model: 'bat', name: 'bats', hit: 'Swept up by bats' } },
  garden: { title: 'Cloud Garden', tag: 'CLOUD GARDEN', color: 0xc1e9fb, fog: 0xf0ebc3, accent: 0xb0d893, fruit: 0xf3c979, obstacles: 'garden', floorTint: 0xfff0c9, wallTint: 0xa2b595, ceilTint: 0x556147, light: 0xd8ecc0, enemy: { model: 'bird', name: 'birds', hit: 'Pecked by a bird' } },
  ice: { title: 'Frost Igloo', tag: 'FROST IGLOO', color: 0x709ac4, fog: 0x8ac1de, accent: 0xa4e6ff, floorTint: 0xe2ecff, light: 0xc1e8ff, enemy: { model: 'hawk', name: 'ice hawks', hit: 'Clipped by an ice hawk' } },
  city: { title: 'After Hours', tag:'AFTER HOURS', color:0x725464, fog:0x8b6572, light:0xffceb1,
    enemy:{model:'cat',name:'feral cats',hit:'Pounced on by a feral cat'} },
  tomb: { title:'Tomb of the Sun', tag:'TOMB OF THE SUN', color:0x38271b, fog:0x64452d, light:0xffd29a,
    enemy:{model:'scarab',name:'scarab sentries',hit:'Struck by a scarab sentry'} },
  station: { title:'Kepler Ring', tag:'KEPLER RING', color:0x050b1c, fog:0x233748, light:0xc7e5ff,
    enemy:{model:'drone',name:'security drones',hit:'Clipped by a security drone'} },
  cube: { title:'Iron Reliquary', tag:'IRON RELIQUARY', color:0x160b10, fog:0x321b1c, light:0xffc6a2 },
};
const WORLD_RADIUS = RADIUS;
const WORLD_HALF_HEIGHT = HEIGHT;
const START_LENGTH = 5;
const GROWTH_PER_FRUIT = 4;
const MOBILE = matchMedia('(max-width: 760px), (pointer: coarse)').matches;
// ?qa=1 keeps a rolling record of the authoritative sim on window, for live
// probes of a hosted room. Off by default so a real game allocates nothing.
const params = new URLSearchParams(location.search);
const QA_RECORD = params.has('qa');
const PREVIEW_RUN = ['score','len','beasts','fx'].some(key=>params.has(key));
const progression = createProgression(localStorage);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const rand = (a, b) => a + Math.random() * (b - a);

const app = document.querySelector('#app');
const canvas = document.querySelector('#game');
const startupLoading = document.querySelector('#startup-loading');
const startupProgress = document.querySelector('#startup-progress');
const startupStatus = document.querySelector('#startup-status');
const preparedHabitats = new Set();
// Three drops a program when its last material is disposed. Keep a starter
// set of materials for this WebGL context, while retiring their old geometry.
const startupMaterials = new Set();
canvas.addEventListener('webglcontextlost',()=>{
  preparedHabitats.clear();
  for (const material of startupMaterials) material.dispose();
  startupMaterials.clear();
});
const arenaLoading = document.querySelector('#arena-loading');
const arenaLoadingHabitat = document.querySelector('#arena-loading-habitat');
arenaLoading.addEventListener('cancel', event => event.preventDefault());
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(63, innerWidth / innerHeight, 0.1, 180);
camera.layers.enable(PORTAL_DETAIL_LAYER);
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: !MOBILE, alpha: false, powerPreference: 'high-performance' });
} catch (error) {
  startupStatus.textContent = 'Orbit Snake needs WebGL 2 to run.';
  startupProgress.hidden = true;
  throw error;
}
const renderScales=[1,.83,.68];
const sampleRenderQuality=createRenderQuality(renderScales.length);
let renderQuality=0;
const pixelScale=limit=>Math.min(devicePixelRatio||1,limit)*renderScales[renderQuality];
const setRenderScale=()=>{
  renderer.setPixelRatio(pixelScale(MOBILE ? 1.15 : 1.5));
  composer?.setPixelRatio(pixelScale(1.15));
  animate.lastDraw=undefined;
};
let composer=null;
setRenderScale();
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
scene.background = new THREE.Color(MAPS.reef.color);
scene.fog = new THREE.FogExp2(MAPS.reef.fog, 0.009);

// Desktop-grade finish: MSAA HDR target plus restrained bloom so emissive
// fixtures and pickup sparks read like real lights. Mobile keeps the direct path.
let waterPass = null;
if (!MOBILE) {
  const hdrTarget = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: 4 });
  composer = new EffectComposer(renderer, hdrTarget);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.3, 0.6, 0.8));
  waterPass = createUnderwaterPass();
  composer.addPass(waterPass.pass);
  composer.addPass(new OutputPass());
  composer.setPixelRatio(pixelScale(1.15));
}

const world = new THREE.Group();
scene.add(world);
const sound=createSound();
const sparks=createPickupEffects(world,MOBILE);
const enemyDefeats=createEnemyDefeats(world);
const powerFx = createPowerFx(world);
let fxTime = 0;
const ambient = new THREE.HemisphereLight(0xb9dbd4, 0x172322, 1.35);
scene.add(ambient);
const keyLight = new THREE.DirectionalLight(0xc3f5dc, 1.9);
keyLight.position.set(-12, 20, 10);
scene.add(keyLight);

const textureLoader = createImageAssets();
const surfaces = new Map();
function surface(name, repeatX, repeatY) {
  const key = [name, repeatX, repeatY].join('/');
  if (!surfaces.has(key)) {
    const texture = textureLoader.load(textureURL(name));
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(repeatX, repeatY);
    texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
    surfaces.set(key, texture);
  }
  return surfaces.get(key);
}

const tunnelApertures=createTunnelApertures();
const habitat=createHabitat(scene,world,surface,MOBILE,textureLoader,tunnelApertures);
const cameraGuard=createCameraGuard();

const snakeRoot = new THREE.Group();
world.add(snakeRoot);
const BODY_RINGS = (MAX_LENGTH - 1) * 2 + 1;
// Path history one buffer per snake: enough samples to cover the longest
// possible body along its true arc, plus slack for tight curls.
const TRAIL_SAMPLES = Math.ceil((MAX_LENGTH - 1) / 0.52) + 12 + PORTAL_TRAIL_SAMPLES;
const bodyProfiles=new WeakMap();
const dorsal = new THREE.Color(0x8ef0bd), flank = new THREE.Color(0x2a9b77), belly = new THREE.Color(0xc5dea0);
function createBodyGeometry(radials) {
  const stride=radials+1;
  const geometry=new THREE.BufferGeometry();
  const positions=new Float32Array(BODY_RINGS*stride*3), normals=new Float32Array(positions.length);
  const colors=new Float32Array(positions.length), uvs=new Float32Array(BODY_RINGS*stride*2);
  const indices=[];
  const circle=Array.from({length:stride},(_,side)=>{
    const angle=side*2*Math.PI/radials;
    return [Math.cos(angle),Math.sin(angle)];
  });
  const crossSection=circle.map(([up])=>up<-.46 ? belly : flank.clone().lerp(dorsal,Math.max(0,up)**5));
  for (let ring=0;ring<BODY_RINGS;ring++) for (let side=0;side<stride;side++) {
    const a=ring*stride+side;
    crossSection[side].toArray(colors,a*3);
    // Keep a scale tile the same physical length as the body grows.
    uvs[a*2]=ring*SEGMENT_SPACING*.5/3;
    uvs[a*2+1]=side/radials;
    if (side<radials && ring<BODY_RINGS-1) {
      const b=a+1,c=a+stride,d=c+1;
      indices.push(a,c,b,b,c,d);
    }
  }
  geometry.setAttribute('position',new THREE.BufferAttribute(positions,3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('normal',new THREE.BufferAttribute(normals,3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('color',new THREE.BufferAttribute(colors,3));
  geometry.setAttribute('uv',new THREE.BufferAttribute(uvs,2));
  geometry.setIndex(indices);
  geometry.index.setUsage(THREE.DynamicDrawUsage);
  geometry.setDrawRange(0,0);
  geometry.boundingSphere=new THREE.Sphere(new THREE.Vector3(),WORLD_RADIUS);
  bodyProfiles.set(geometry,{stride,circle,indicesPerRing:radials*6,continuousIndex:geometry.index.array.slice()});
  return geometry;
}
const bodyGeometry=createBodyGeometry(MOBILE ? 10 : 14);
const scaleTexture = surface('scales', 1, 1);
const bodyMaterial = new THREE.MeshStandardMaterial({ map: scaleTexture, vertexColors: true, roughness: 0.46, metalness: 0.04, emissive: 0x092c20, emissiveIntensity: 0.22, flatShading: false });
const bodyMesh = new THREE.Mesh(bodyGeometry, bodyMaterial);
bodyMesh.frustumCulled = false;
snakeRoot.add(bodyMesh);

const headRoot = new THREE.Group();
snakeRoot.add(headRoot);
const headMaterial = new THREE.MeshStandardMaterial({ map: surface('scales', 1, 1), vertexColors: true, color: 0xc1eaba, roughness: .38, emissive: 0x174c36, emissiveIntensity: .22 });
buildSnakeHead(headRoot, headMaterial);

let race;
let currentMap = 'reef';
let layoutSeed;
let firstSoloRun=true;
let obstacleMeshes = [];
let mapVisuals = [];
let fruitMeshes = [];
let score = 0;
let runPeak = 0;
let best = Number(localStorage.getItem('orbitSnakeBest') || 0);
let paused = false;
let gameOver = false;

let fruitEaten = 0;
let speed = 1;
let toastTimer;

const state = {
  position: new THREE.Vector3(0, -6, 0),
  direction: new THREE.Vector3(0.35, 0.08, -1).normalize(),
  trail: [],
  length: START_LENGTH,
  rider: createPetRider(snakeRoot),
};
let frostEffects, soloFrostTime=0, raceFrostClock;
let cityScenery, sidewalkCats, tombScenery, stationScenery, cubeScenery, raceArenaClock, movingHit, obstacleTime=0;
let lastCubePhase;
const cubeClock=document.querySelector('#cube-clock');
const cubeLabel=document.querySelector('#cube-clock-label'), cubeSeconds=document.querySelector('#cube-clock-time');
let inSlipstream=false, inTombLift=false;
let letterHunt, letterPickups, letterHudAt=0, letterShownIndex=-1;
const letterHud=document.querySelector('#letter-hunt'), letterClock=document.querySelector('#letter-clock');
const letterWord=document.querySelector('#letter-word');
const letterChips=Array.from(SNAKE_LETTERS,()=>{
  const chip=document.createElement('span');
  letterWord.append(chip);
  return chip;
});
const frostPlayer={previous:new THREE.Vector3(),frostUntil:0};
const frostPlayers=[frostPlayer];
const soloFrost=createFrostVolley((impact,victims)=>frostImpact(impact,victims.length>0));
function frostImpact(impact,local) {
  frostEffects?.burst(impact);
  if (local || state.position.distanceToSquared(impact)<24**2) sound.cue('snow-impact');
  if (local) showToast('Snowball hit · Slowed');
}
let steering = { x: 0, y: 0 };
let keyboard = new Set();

function resetTrail() {
  state.growthAt=-Infinity;
  state.trail = [];
  for (let i = 0; i < TRAIL_SAMPLES; i++) state.trail.push(state.position.clone().addScaledVector(state.direction, -i * SEGMENT_SPACING * 0.52));
  state.length = START_LENGTH;
  state.direction.normalize();
  document.querySelector('#length').textContent = String(state.length).padStart(2, '0');
}
resetTrail();

// Rim lights shape the perimeter, while the head carries its own local fill.
const rimLights = [0, 1, 2, 3].map(i => {
  const light = new THREE.PointLight(0xffffff, 150, 65, 1.9);
  const a = i * Math.PI / 2 + Math.PI / 4;
  light.position.set(Math.cos(a) * 26, i % 2 ? 9 : -5, Math.sin(a) * 26);
  scene.add(light);
  return light;
});
const headLight = new THREE.PointLight(0xffffff, 10, 22, 2);
headLight.position.copy(state.position);
scene.add(headLight);
const flashlight = createCaveFlashlight(scene,renderer,MOBILE);
const ambience = createAmbience(world, MOBILE);
const schools = createSchools(MOBILE);
schools.object.traverse(part=>part.layers.set(PORTAL_DETAIL_LAYER));
world.add(schools.object);

const bubbleVents = createBubbleVents(world, -WORLD_HALF_HEIGHT);
const breath = createBreath(world);
const breathOrigin = new THREE.Vector3();

function setScore(value) {
  score = value;
  document.querySelector('#score').textContent = String(score).padStart(3, '0');
  if (score > best) {
    best = score;
    localStorage.setItem('orbitSnakeBest', String(best));
    document.querySelector('#best').textContent = String(best).padStart(3, '0');
  }
}
document.querySelector('#best').textContent = String(best).padStart(3, '0');

function clearLetterHunt(retiredMaterials) {
  if (letterPickups) disposeObject(letterPickups.root,retiredMaterials);
  letterHunt=letterPickups=null;
  letterHud.hidden=true;
  letterHudAt=0;letterShownIndex=-1;
}

function clearMap(retiredMaterials) {
  sparks.clear();
  enemyDefeats.clear();
  bombEffects.clear();
  resetPortals();
  soloWall=null;
  tunnelApertures.set(null);
  frostEffects=null;
  sidewalkCats?.dispose(retiredMaterials);
  cityScenery=sidewalkCats=tombScenery=stationScenery=cubeScenery=raceArenaClock=movingHit=null;
  lastCubePhase=null;
  cubeClock.hidden=true;
  inSlipstream=inTombLift=false;
  clearLetterHunt(retiredMaterials);
  soloFrostTime=frostPlayer.frostUntil=0;
  raceFrostClock=null;
  soloFrost.reset();
  soloBomb=null;
  queuedSoloBomb=null;
  soloBombCooldown=0;
  if(soloBoost)world.remove(soloBoost);
  soloBoost=null; soloEffect=null; effectTime=0;nextBoost='magnet';effectHud(null,0);
  for (const fruit of fruitMeshes) world.remove(fruit);
  for (const hazard of hazards) {
    world.remove(hazard);
    hazard.userData.rig.releaseMaterials(retiredMaterials);
  }
  hazards.length = 0;
  for (const obj of mapVisuals) {
    disposeObject(obj,retiredMaterials);
  }
  mapVisuals = [];
  obstacleMeshes = [];
  fruitMeshes = [];
  markedFruit = null;
}

function disposeObject(obj,retiredMaterials) {
  world.remove(obj);
  obj.traverse(child => {
    if (child.isInstancedMesh) child.dispose();
    if (!child.isSprite) child.geometry?.dispose(); // Sprites share Three's billboard geometry.
    const materials = Array.isArray(child.material) ? child.material : [child.material];
    for (const material of materials) {
      if (!material) continue;
      if (material.userData.ownsMap) material.map.dispose();
      if (retiredMaterials) retiredMaterials.add(material);
      else material.dispose();
    }
  });
}

function makeCoralGeometry() {
  const pieces = [];
  const up = new THREE.Vector3(0, 1, 0);
  function limb(start, end, root, tip) {
    const from = new THREE.Vector3(...start);
    const to = new THREE.Vector3(...end);
    const axis = to.clone().sub(from);
    const piece = new THREE.CylinderGeometry(tip, root, axis.length(), 7);
    piece.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, axis.normalize()));
    piece.translate(...from.lerp(to, .5).toArray());
    pieces.push(piece);
  }
  limb([0,0,0], [.1,2.6,0], .54,.29);
  for (let i=0; i<7; i++) {
    const angle = i * 2.4;
    const y = 1 + .21*i;
    const x = Math.cos(angle) * (1.05 - .08*i);
    const z = Math.sin(angle) * (1.05 - .08*i);
    limb([.07,y,0],[x,y+.55,z],.24,.17);
    limb([x,y+.55,z],[1.18*x,y+1.45,1.18*z],.17,.055);
    limb([x,y+.55,z],[1.52*x,y+1.03,1.52*z],.13,.045);
  }
  const merged = mergeGeometries(pieces);
  pieces.forEach(piece => piece.dispose());
  return merged;
}

function selectHabitat(key,seed=Math.floor(Math.random()*0x100000000)) {
  currentMap=key;
  layoutSeed=seed;
  app.dataset.habitat=key;
  const data = MAPS[key];
  document.querySelector('#map-tag').textContent=data.tag;
  document.querySelector('#launch-habitat').textContent=data.title;
  document.querySelector('#launch-habitat-thumb').className='map-thumb '+key+'-thumb';
  syncHabitatPicker(key);
}
function syncHabitatPicker(key) {
  for (const button of document.querySelectorAll('.map-option[data-map]')) {
    if (button.dataset.map==='cube') button.hidden=!!race?.joined && !race.supportsCube;
    const selected=button.dataset.map===key;
    button.classList.toggle('active',selected);
    button.setAttribute('aria-pressed',String(selected));
  }
}

function buildMap(key,seed,retiredMaterials,preloading=false) {
  clearMap(retiredMaterials);
  selectHabitat(key,seed);
  const data=MAPS[key];
  const {blockers,beds,placements,rim,ridges,stalEntries,vents,props,stems,crowns,rocks,frost} =
    createArenaLayout(key,layoutSeed);
  const opening=race?.joined ? null : soloOpening(key,blockers);
  if (opening) {
    state.position.copy(opening.position);
    state.direction.copy(opening.direction);
    resetTrail();
    snakeRoot.position.copy(state.position);
    updateSnakeBody();
    headRoot.quaternion.setFromUnitVectors(forward,state.direction);
    camera.position.copy(state.position).addScaledVector(state.direction,-7.5);
    camera.position.addScaledVector(bodyRight.crossVectors(state.direction,bodyWorldUp).normalize(),1.9);
    camera.position.y += 2.9;
  }
  habitat.rebuild(key,data,retiredMaterials);
  scene.fog.color.setHex(data.fog);
  keyLight.position.set(-23,30,-17);
  keyLight.color.setHex(key==='garden'?0xffdfa3:data.light);
  ambient.color.setHex(key==='cube'?0xffd8c0:key==='station'?0xc4e9ff:key==='tomb'?0xffe6c5:key==='city'?0xcbd6ff:key==='garden'||key==='ice'?0xd4edff:key==='reef'?0x9fe6ed:0xa19bc3);
  ambient.groundColor.setHex(key==='cube'?0x744443:key==='station'?0x5a8590:key==='tomb'?0x9c5930:key==='city'?0x645673:key==='ice'?0x738bc4:key==='garden'?0xa6ac71:key==='reef'?0x30615e:0x1b1727);
  for (const light of rimLights) {
    light.color.setHex(data.light);
    light.visible = !data.dark;
  }
  headLight.color.setHex(data.light);
  headLight.visible = ambient.visible = keyLight.visible = !data.dark;
  ambient.intensity = key === 'station' ? 1.6 : key === 'tomb' ? 1.24 : key === 'reef' ? 1.8 : 2.05;
  keyLight.intensity = key === 'tomb' ? 1.44 : key === 'garden' ? 2.85 : 1.9;
  bodyMaterial.emissiveIntensity = data.dark ? .12 : .22;
  headMaterial.emissiveIntensity = data.dark ? .17 : .22;
  scene.fog.density = key === 'station' ? .007 : key === 'tomb' ? .013 : key === 'city' ? .017 : key === 'ice' ? .013 : data.dark ? .019 : key === 'reef' ? .021 : .012;
  flashlight.setActive(!!data.dark);
  bearing.hidden = !!data.dark;
  ambience.setMap(key);
  breath.setActive(key === 'reef');
  if (waterPass) waterPass.setActive(key === 'reef');

  for (const part of starfruit.children) part.material.emissiveIntensity = data.dark ? 0 : 1;
  for (const part of superfruit.children) {
    if (part.material.emissive.getHex()) part.material.emissiveIntensity = data.dark ? 0 : .8;
  }

  obstacleMeshes = blockers;
  bubbleVents.setVents(vents);
  const dummy = new THREE.Object3D();
  let habitatSolids=[];
  const addInstances = (geometry, material, entries, getTransform) => {
    if (!entries.length) { geometry.dispose(); material.dispose(); return; }
    if (geometry.attributes.color && material.vertexColors)
      detail(material,key,'outcrop',habitat.clock);
    const mesh = new THREE.InstancedMesh(geometry, material, entries.length);
    mesh.frustumCulled = false;
    mesh.castShadow = mesh.receiveShadow = !!data.dark;
    entries.forEach((entry, index) => {
      const { position, rotation, scale, color } = getTransform(entry, index);
      dummy.position.copy(position); dummy.rotation.set(0, rotation, 0);
      if (typeof scale === 'number') dummy.scale.setScalar(scale); else dummy.scale.copy(scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);
      if (color) mesh.setColorAt(index, color);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    world.add(mesh); mapVisuals.push(mesh);
    return mesh;
  };

  const rockStyle = {map:key==='city'||key==='tomb'||key==='station'||key==='cube'?null:surface(key==='ice'?'ice-frost':key,1,1),roughness:.9,vertexColors:true};
  function addRockForms(entries,style) {
    if (!entries.length) return;
    const rocks=addInstances(landform(key),new THREE.MeshStandardMaterial(style),entries,e=>e);
    if (MOBILE) {
      rocks.layers.set(PORTAL_DETAIL_LAYER);
      const preview=addInstances(landform(key,1),new THREE.MeshStandardMaterial(style),entries,e=>e);
      preview.layers.set(PORTAL_PREVIEW_LAYER);
      preview.castShadow=false;
    }
  }
  addRockForms(rim,rockStyle);
  addRockForms(ridges,{
    ...rockStyle,roughness:.92,emissive:new THREE.Color(data.floorTint).multiplyScalar(data.dark?0:.1),
  });
  if (stalEntries.length) {
      const stalGeometry = new THREE.LatheGeometry([
        [.018,-.5],[.12,-.36],[.24,-.16],[.33,-.07],[.39,.1],[.52,.23],[.74,.39],[1,.53]
      ].map(pair=>new THREE.Vector2(...pair)),9);
      const tips=stalGeometry.attributes.position;
      for(let i=0;i<tips.count;i++){
        const y=tips.getY(i),angle=Math.atan2(tips.getZ(i),tips.getX(i));
        const rib=1+.09*Math.cos(angle*4+y*2);
        tips.setXYZ(i,tips.getX(i)*rib+.15*(.5-y)**2,y,tips.getZ(i)*rib);
      }
      stalGeometry.computeVertexNormals();
    addInstances(stalGeometry,new THREE.MeshStandardMaterial({
      map:rockStyle.map,roughness:.95,flatShading:true,
    }),stalEntries,e=>e);
  }
  if (key==='cube') {
    cubeScenery=createCubeScenery(MOBILE,reducedMotion,surface('cube-plate',1,1),tunnelApertures);
    world.add(cubeScenery.root);
    mapVisuals.push(cubeScenery.root);
  } else if (key==='city') {
    cityScenery=createCityScenery(MOBILE,reducedMotion,surface('after-hours-panorama',1,1),tunnelApertures);
    sidewalkCats=createSidewalkCats(world,MOBILE,stages.at(-1).hazards);
    sidewalkCats.update(0,reducedMotion);
    world.add(cityScenery.root);
    mapVisuals.push(cityScenery.root);
    habitatSolids=cityScenery.solids;
    movingHit=cityTrafficHit;
  } else if (key==='tomb') {
    tombScenery=createTombScenery(blockers,MOBILE,reducedMotion,
      surface('tomb-sun-mural',1,1),surface('tomb-sand',1,1),surface('tomb-limestone',1,1),tunnelApertures);
    world.add(tombScenery.root);
    mapVisuals.push(tombScenery.root);
    habitatSolids=tombScenery.solids;
  } else if (key==='station') {
    stationScenery=createStationScenery(blockers,MOBILE,reducedMotion,layoutSeed,surface('kepler-panorama',1,1),tunnelApertures);
    world.add(stationScenery.root);
    mapVisuals.push(stationScenery.root);
    habitatSolids=stationScenery.solids;
    movingHit=stationCargoHit;
  } else if (key==='ice') {
    addInstances(icePillarGeometry(),new THREE.MeshStandardMaterial({
      ...rockStyle,roughness:.38,metalness:.14,emissive:0x4f8ebb,emissiveIntensity:.14,
    }),props,e=>e);
    const scenery=createFrostScenery(frost,rockStyle.map,MOBILE);
    frostEffects=createFrostEffects(rockStyle.map,MOBILE,reducedMotion);
    world.add(scenery.root,frostEffects.root);
    mapVisuals.push(scenery.root,frostEffects.root);
    habitatSolids=scenery.solids;
  } else if (key==='reef') {
    addInstances(new THREE.IcosahedronGeometry(1,1),new THREE.MeshStandardMaterial({
      map:rockStyle.map,roughness:.95,flatShading:true,
      emissive:new THREE.Color(data.floorTint).multiplyScalar(.12),
    }),vents,v=>({position:new THREE.Vector3(v.x,-WORLD_HALF_HEIGHT+.35,v.z),rotation:v.x,scale:new THREE.Vector3(v.r*1.7,.8,v.r*1.7)}));
    addInstances(makeCoralGeometry(),new THREE.MeshStandardMaterial({
      roughness:.56,metalness:.08,emissive:0x092a28,emissiveIntensity:.32,
    }),props,e=>e);
  } else if (key==='crystal') {
    addInstances(new THREE.OctahedronGeometry(1,0),new THREE.MeshStandardMaterial({
      roughness:.27,metalness:.26,
    }),props,e=>e);
  } else {
    const {trunk,crown}=gardenTreeGeometry(MOBILE);
    addInstances(trunk,new THREE.MeshStandardMaterial({vertexColors:true,roughness:.91}),stems,
      e=>({...e,rotation:e.yaw}));
    const canopy=addInstances(crown,new THREE.MeshStandardMaterial({vertexColors:true,side:THREE.DoubleSide,roughness:.86}),crowns,
      e=>({...e,rotation:e.yaw}));
    if (MOBILE && canopy) {
      canopy.layers.set(PORTAL_DETAIL_LAYER);
      const foliage=addInstances(new THREE.IcosahedronGeometry(.72,1),new THREE.MeshLambertMaterial({color:0x719b51}),crowns,
        e=>({...e,rotation:e.yaw}));
      foliage.layers.set(PORTAL_PREVIEW_LAYER);
    }
    addInstances(new THREE.IcosahedronGeometry(1,1),new THREE.MeshStandardMaterial({
      map:rockStyle.map,roughness:.95,flatShading:true,
      emissive:new THREE.Color(data.floorTint).multiplyScalar(.1),
    }),rocks,e=>e);
  }
  if (key === 'garden') {
    const oak = gardenOak(MOBILE,habitat.clock);
    world.add(oak);
    mapVisuals.push(oak);
  }
  // Set the habitat's one cracked wall before the fruit goes out, so nothing
  // can grow inside the stones, and before the decoration pass, so it is read as
  // solid rock by the camera rather than as foliage.
  soloWall = buildSecretWall(key, obstacleMeshes);
  const firstDecoration=mapVisuals.length;
  if (key !== 'ice' && key !== 'city' && key !== 'tomb' && key !== 'station' && key !== 'cube') scatterHabitat(key,beds,addInstances,habitat.clock,MOBILE);
  schools.setMap(key, placements, obstacleMeshes);
  for (const mesh of mapVisuals.slice(firstDecoration)) {
    mesh.userData.softFoliage = true;
    mesh.castShadow = false;
    mesh.layers.set(PORTAL_DETAIL_LAYER);
  }
  if (!race?.joined) {
    for (let i = 0; i < SOLO_FRUIT_COUNT; i++) spawnFruit(i===0,(key==='tomb' || key==='station') && i===1);
    placeSoloBoost();
    const route=(preloading || (!PREVIEW_RUN && !progression.letterTime(key))) && createLetterRoute(key,blockers,opening);
    if (route) {
      letterHunt=createLetterHunt(key,route);
      letterPickups=createLetterPickups(route);
      world.add(letterPickups.root);
    }
  }
  world.updateMatrixWorld(true);
  cameraGuard.rebuild([...mapVisuals.filter(m=>!m.userData.softFoliage && !m.layers.isEnabled(PORTAL_PREVIEW_LAYER)),...habitatSolids]);
  if (opening) chase(0);
  abilityWarmupPending = true;
  if (!preloading) showToast(data.title.toUpperCase());
}

const { produce, starfruit, superfruit, cake, magma } = createHarvestModels(textureLoader);
const raceFruitModels = {
  ...Object.fromEntries(produce.map(fruit=>[fruit.userData.name.toLowerCase(),fruit])),
  [STAR]:starfruit,
  [SUPERFRUIT]:superfruit,
  // The two kinds that never grow: one is left behind by the Beam's line, the
  // other only appears once something heavy has been detonated next to it.
  [CAKE]:cake,
  [MAGMA]:magma,
};
let produceIndex = 0;
const hazards = [];
const boosts = boostModels();
const caveBoosts = boostModels(true);
let soloBoost, nextBoost = 'magnet', soloEffect = null, effectTime = 0;
const powerLabel = document.querySelector('#active-power');
function effectHud(kind,seconds) {
  const label = kind ? (EFFECTS[kind]?.name || kind) + ' · ' + Math.ceil(seconds) + 's' : '';
  if(powerLabel.textContent !== label) powerLabel.textContent=label;
  powerLabel.hidden=!kind;
}
function placeSoloBoost() {
  if (soloBoost) world.remove(soloBoost);
  soloBoost=(currentMap === 'crystal' ? caveBoosts : boosts)[nextBoost].clone();
  soloBoost.traverse(part=>{ if(part.isMesh)part.receiveShadow=currentMap === 'crystal'; });
  soloBoost.userData.kind=nextBoost;
  { const ks = Object.keys(EFFECTS); nextBoost = ks[(ks.indexOf(nextBoost) + 1) % ks.length]; }
  const p=state.position.clone().addScaledVector(state.direction,5);
  if (cubeScenery) {
    if (!clearForFruit(p)) p.copy(cubeFruitSpot(cubeState(runTime).half,fruitMeshes.map(fruit=>fruit.position),[state.position]));
  } else if (!clearForFruit(p) || Math.hypot(p.x,p.z)>34 || Math.abs(p.y)>10) {
    do {p.set(rand(-21,21),rand(-5,8),rand(-21,21));} while(!clearForFruit(p)||p.distanceToSquared(state.position)<25);
  }
  soloBoost.position.copy(p);world.add(soloBoost);
}
function updateSoloBoost(dt) {
  effectTime=Math.max(0,effectTime-dt);
  if(!effectTime) soloEffect=null;
  if(soloBoost){
    soloBoost.rotation.y+=dt*1.3;
    if(soloBoost.position.distanceToSquared(state.position)<1.8){
      soloEffect=soloBoost.userData.kind;effectTime=EFFECTS[soloEffect].duration;
      sparks.burst(soloBoost.position,soloEffect);
      world.remove(soloBoost);soloBoost=null;
      showToast(EFFECTS[soloEffect].name); sound.cue(soloEffect);
    }
  }else if(!effectTime)placeSoloBoost();
  effectHud(soloEffect,effectTime);
}
let runTime = 0;
const chainWindow = 6;
let chainCount = 0, bestChain = 0, chainExpires = 0, chainGrow = 0; // chainGrow: Boost's part-segment bank
// The same clock in a room, where the engine owns the chain and says how much of
// it is left on every frame. Kept separate because solo's chainExpires is wall
// time and this is the host's tick count, and the two never advance together.
let raceChainLeft = 0;
// Portal Chain, same split as the fruit chain: solo keeps its own stack and
// window, a room reads both from the host's frames.
let riftChain = 0, riftUntil = 0, raceRift = 0, raceRiftLeft = 0;
let markedFruit;
const SOLO_FRUIT_COUNT = 3;
// Solo lays out three fruit; a room's board is wider - an apple per opening, the
// standing crops, the ice star and a cinder star for every Beam snake - and both
// worlds draw from one instanced mesh, so the buffer is sized for the wider board.
const HARVEST_BOARD = 16;
const drawHarvestMarkers = createHarvestMarkers(world, HARVEST_BOARD);
// Public textures live under the deploy base (Pages serves /orbit/), so CSS
// can't hard-code '/textures/...' — the app injects the URLs as variables.
const uiTextures=[
  ...Object.keys(MAPS).map(map=>[`--tex-title-${map}`,`title-${map}`]),
  ["--tex-reef-thumb","title-reef"],["--tex-crystal-thumb","crystal"],["--tex-garden-thumb","garden-sky"],
  ["--tex-ice-thumb","ice-thumb"],["--tex-city-thumb","city-thumb"],
];
for (const [variable,file] of uiTextures)
  document.documentElement.style.setProperty(variable,`url("${textureURL(file)}")`);
const imageURLs=[...uiTextures.map(([,file])=>file),'reef','garden','garden-lawn','ice-frost','scales',
  'kepler-panorama','after-hours-panorama','tomb-sun-mural','tomb-sand','tomb-limestone','cube-plate',
  ...produce.map(model=>model.userData.name.toLowerCase()),
].map(textureURL);
const levelText = document.querySelector('#level');
const progressText = document.querySelector('#progress');

function refreshStage() {
  const index = stageIndex(fruitEaten);
  speed = stages[index].speed;
  levelText.textContent = 'Stage ' + (index + 1);
  const next = stages[index + 1];
  progressText.textContent = next ? (next.catches-fruitEaten) + ' to advance' : 'Final stage';
  document.querySelector('#speed').textContent = speed.toFixed(2) + '×';
}

function clearForFruit(p) {
  const half = cubeScenery ? cubeState(runTime).half : undefined;
  return !outsideArena(currentMap,p,half===undefined ? 1.6 : CUBE_FRUIT_CLEARANCE,half)
    && !terrainHit(currentMap,obstacleMeshes,p,2)
    && fruitMeshes.every(f => f.position.distanceToSquared(p) > 16)
    && hazards.every(h => h.userData.anchor.distanceToSquared(p) > 30);
}

function spawnFruit(starter = false, bonus = false, at = null, model = null) {
  const template = model ?? (bonus ? starfruit : produce[produceIndex++ % produce.length]);
  const fruit = template.clone();
  fruit.traverse(part=>{ if(part.isMesh)part.receiveShadow=currentMap === 'crystal'; });
  const p = new THREE.Vector3();
  // Cinders hands a cooked critter's starfruit to the spot it died on. The caller
  // only passes a position it has already checked for rock, so `at` is taken at
  // face value: no search, no rounding through the arena.
  const onTheSpot = !!at;
  let openingDistance = 0;
  if (!onTheSpot && starter) {
    // Put the first catch on a clear approach even when a random cavern ridge
    // crosses the usual 12 m starting lane.
    for (let d = 1; d <= 12; d += 0.5) {
      p.copy(state.position).addScaledVector(state.direction, d);
      if (!clearForFruit(p)) break;
      openingDistance = d;
    }
  }
  if (onTheSpot) p.copy(at);
  else if (openingDistance >= 3) {
    p.copy(state.position).addScaledVector(state.direction, openingDistance);
  } else if (cubeScenery) {
    const occupied=fruitMeshes.map(fruit=>fruit.position);
    if (soloBoost) occupied.push(soloBoost.position);
    p.copy(cubeFruitSpot(cubeState(runTime).half,occupied,[state.position]));
  } else {
    const habitatFruit=currentMap==='city' ? cityFruit : currentMap==='ice' ? frostFruit : currentMap==='tomb' ? tombFruit : currentMap==='station' ? stationFruit : null;
    // The opening starfruit introduces each habitat's landmark.
    const openingRoute=currentMap==='tomb' ? runTime===0 : currentMap==='station' && bonus && runTime===0
      ? Math.atan2(state.position.z,state.position.x)+.61 : undefined;
    const route=habitatFruit && (bonus || Math.random()<.72) ? habitatFruit(bonus,position=>{
      const distance=state.position.distanceToSquared(position);
      return distance>81 && (bonus || distance<25**2) && clearForFruit(position);
    },openingRoute) : null;
    if (route) p.copy(route);
    let chosen = !!route;
    for (let i = 0; !chosen && i < 48; i++) {
      p.copy(state.position).addScaledVector(state.direction, rand(9,18));
      p.x += rand(-9,9); p.y += rand(-5,5); p.z += rand(-9,9);
      if (Math.hypot(p.x,p.z) < WORLD_RADIUS-4 && Math.abs(p.y)<WORLD_HALF_HEIGHT-3
          && p.distanceToSquared(state.position)>49 && clearForFruit(p)) { chosen=true; break; }
    }
    while (!chosen) {
      p.set(rand(-30,30),rand(-9,9),rand(-30,30));
      chosen = Math.hypot(p.x,p.z)<34 && p.distanceToSquared(state.position)>64 && clearForFruit(p);
    }
  }
  if (onTheSpot) placeCinder(fruit,p);
  else {
    fruit.position.copy(p);
    fruit.userData.baseY = p.y;
  }
  world.add(fruit);
  fruitMeshes.push(fruit);
}

// One cut in one wall of every habitat, with a fruit cake packed behind it and a
// slide beyond. It is a secret in the way that matters: it is standing in plain
// sight, wearing the wall's own skin, and the only key is a bomb going off beside
// it. The plan is a function of the arena's own terrain, so a room's simulation and
// every client in it land on the same stone without anybody having to send it.
let soloWall = null;
// Whether the local snake is in the tube in a room, which the frame tells us: the
// sim owns the ride, and the camera has to leave the habitat with it.
let raceRide = false;

function buildSecretWall(map, blockers) {
  // The Reliquary's plates are at full stretch when an arena is first built, so
  // the plan needs no measuring: it is the closing that moves it, and that is what
  // slideWall is for.
  const plan = planWall(map, blockers);
  tunnelApertures.set(plan);
  if (!plan) return null;
  const mesh = createCrackedWall(map, { tint:MAPS[map].wallTint,
    rockMap:map==='cube' ? surface('cube-plate',1,1)
      : ['reef','garden','crystal','ice'].includes(map) ? surface(map==='ice' ? 'ice-frost' : map,1,1)
      : map==='tomb' ? surface('tomb-limestone',1,1) : null });
  mesh.place(plan);
  world.add(mesh.root);
  mapVisuals.push(mesh.root);
  return { plan, mesh, cake: null, nextAt: 0, ride: null };
}

function retireFruit(fruit) {
  world.remove(fruit);
  fruitMeshes = fruitMeshes.filter(item => item !== fruit);
  if (markedFruit === fruit) markedFruit = null;
}

function growSecretCake(wall) {
  if (wall.cake) return;
  // The alcove is the one place a fruit is not chosen for the run: this one has
  // been sitting behind the stone since before anybody loaded the habitat.
  spawnFruit(false, false, cakeSpot(wall.plan), cake);
  wall.cake = fruitMeshes.at(-1);
}

function removeSecretCake(wall) {
  if (!wall.cake) return;
  retireFruit(wall.cake);
  wall.cake = null;
}

// Taking the face off: the hole appears in the wall, the tube lights up across the
// habitat, and the cake shows itself on the spot it was baked on.
function openSecretWall(wall, announce = true) {
  if (!wall || wall.plan.open) return;
  wall.plan.open = true;
  wall.mesh.crumble();
  tunnelApertures.set(wall.plan);
  // Only a solo run has to grow its own cake. In a room the sim lays the item on
  // the board and every client hears about it the same way it hears about fruit.
  if (!race?.joined) growSecretCake(wall);
  if (announce) {
    sparks.burst(wall.plan.mouth, 'rubble', 1.7);
    sound.cue('crumble');
    showToast('Cracked wall splits open · Fruit cake inside');
  }
}

// A room's next round starts with the wall standing and shut, so the stone goes
// back on rather than the habitat being rebuilt for it.
function sealSecretWall(wall) {
  if (!wall?.plan.open) return;
  wall.plan.open = false;
  wall.ride = null;
  wall.mesh.sealUp();
  tunnelApertures.set(wall.plan);
  removeSecretCake(wall);
  wall.nextAt = 0;
}

// The blast test is the same rule the sim runs: centre distance against the cut's
// reach, so a hit that would have singed a snake also takes the face off.
function blastSecretWalls(point) {
  if (soloWall && blastOpensWall(soloWall.plan, point)) openSecretWall(soloWall);
}

// Cakes bake on their own schedule: a minute and a half after one is taken,
// another is sitting in the same hole, whether or not anyone came back for it.
function updateSecretWall() {
  const wall = soloWall;
  if (!wall?.plan.open || wall.cake || runTime < (wall.nextAt ?? 0)) return;
  growSecretCake(wall);
}

/**
 * The hole is a slide the moment the cake is off it: coming at it takes the tiller
 * away, carries the head through the rock, and puts it back in the arena out of the
 * second hole moving. Returns whether the slide is flying the snake this frame,
 * which is also the frame the walls get out of the way.
 */
function updateSecretSlide(dt) {
  const wall = soloWall;
  if (!wall || race?.joined || !wall.plan.open) return false;
  if (wall.ride) {
    const ride=advanceTunnelRide(wall.plan,wall.ride,dt);
    state.position.copy(ride.position);
    state.direction.copy(ride.direction);
    if (ride.done) {
      wall.ride = null;
      wall.exitUntil=runTime+dt+TUNNEL.exitGrace;
      releaseAbility();
      showToast('Out of the far wall');
    }
    return true;
  }
  // The cake is in the way until it is eaten, and it is worth stopping for.
  if (wall.cake || !canEnterTunnel(wall.plan,state.position,state.direction)) return false;
  const { mouth } = wall.plan;
  wall.ride = {progress:0,runout:0};
  sparks.burst(mouth, 'portal', 1.7);
  sound.cue('slide');
  showToast('The hole takes you · Slide across the habitat');
  return true;
}

function addPatrol(target) {
  const enemy = MAPS[currentMap].enemy;
  const { root: mine, ...rig } = createPatrolModel(enemy.model,hazards.length);
  mine.traverse(part=>{ if(part.isMesh)part.receiveShadow=currentMap === 'crystal'; });
  const anchor = enemy.model==='cat' ? cityPatrolAnchor(target.position,obstacleMeshes) : target.position.clone();
  // Patrol alongside the pickup, leaving a clear approach from the opposite side.
  if (enemy.model!=='cat') anchor.x += anchor.x > 0 ? -4 : 4;
  // Never seat a chomper inside ridge rock - it would read as an invisible hazard.
  for (const o of obstacleMeshes) {
    if (enemy.model==='cat' || o.halfX!==undefined || o.taper) continue;
    const dx = anchor.x - o.center.x, dz = anchor.z - o.center.z;
    const d = Math.hypot(dx, dz), clear = o.radius + 2.2;
    if (d < clear && Math.abs(anchor.y - o.center.y) < o.verticalRadius + 2) {
      const k = clear / (d || .001);
      anchor.x = o.center.x + dx * k; anchor.z = o.center.z + dz * k;
    }
  }
  if (currentMap === 'garden' && touchesGardenTree(anchor, 1.6)) anchor.copy(target.position);
  if ((stationScenery && outsideArena(currentMap,anchor,1.65))
    || ((currentMap === 'ice' || currentMap === 'tomb' || stationScenery)
      && terrainHit(currentMap,obstacleMeshes,anchor,1.6))) {
    anchor.copy(target.position);
  }
  mine.userData.anchor = anchor;
  mine.userData.start = runTime;
  mine.userData.t = Math.random() * Math.PI * 2;
  mine.userData.seed = Math.random() * Math.PI * 2;
  mine.userData.chomp = Math.random() * Math.PI * 2;
  mine.userData.anger = 0;
  mine.userData.prev = anchor.clone();
  mine.userData.rig = rig;
  mine.userData.wingPhase = Math.random() * Math.PI * 2;
  mine.userData.model = enemy.model;
  mine.position.copy(anchor);
  world.add(mine);
  hazards.push(mine);
  abilityWarmupPending = true;
}

const patrolPull = new THREE.Vector3();
const shortestTurn = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const warnCat=()=>sound.cue('cat-hiss');
function updatePatrols(dt) {
  runTime += dt;
  const sweep = stages[stageIndex(fruitEaten)].sweep;
  for (const mine of hazards) {
    const u = mine.userData;
    if (!beamOn) u.cook = 0;
    const targetHeat = u.cook ? Math.min(1,.26+u.cook*1.35) : 0;
    const heat = THREE.MathUtils.lerp(u.heat ?? 0,targetHeat,1-Math.exp(-dt*(u.cook ? 12 : 5)));
    u.heat = heat < .007 ? 0 : heat;
    u.rig.setHeat(u.heat);
    u.stun = Math.max(0, (u.stun || 0) - dt); // a beamed critter hangs frozen for a beat
    if (u.model==='cat') {
      if (stepCityPatrol(mine,dt,runTime,state.position,obstacleMeshes,reducedMotion,warnCat)) return true;
      continue;
    }
    const age = runTime - u.start;
    const dist = mine.position.distanceTo(state.position);
    u.anger = u.stun ? 0 : clamp(1 - dist / 9, 0, 1);
    u.t += u.stun ? 0 : dt * (0.5 + sweep * 2.4) * (1 + u.anger);
    const w = u.t + u.seed;
    // Each species moves like its kind: fish cruise the low band, bats
    // flutter a nervous zigzag, birds glide slow arcs up high.
    let x = u.anchor.x + 2.9 * Math.sin(w * 0.8);
    let y;
    let z = u.anchor.z + 3.4 * Math.sin(w);
    if (u.model === 'drone') {
      y = u.anchor.y + 1.3*Math.sin(w*1.6);
    } else if (u.model === 'scarab') {
      y = u.anchor.y+.85*Math.sin(w*2.4);
    } else if (u.model === 'bat') {
      x += 0.9 * Math.sin(w * 6.1);
      z += 0.6 * Math.sin(w * 4.7);
      y = u.anchor.y + 2.1 + (1.3 + u.anger * 1.7) * Math.sin(w * 3.9);
    } else if (u.model === 'hawk') {
      x += 1.4 * Math.sin(w * 2.1);
      z += 1.16 * Math.sin(w * 1.51 + u.seed);
      y = u.anchor.y + 2.7 + 2.25 * Math.cos(w * 1.2);
    } else if (u.model === 'bird') {
      x += 0.7 * Math.sin(w * 0.45 + 2);
      y = u.anchor.y + 2.8 + 1.2 * Math.sin(w * 0.7);
    } else {
      y = u.anchor.y + 0.42 * Math.sin(w * 2.1);
    }
    mine.position.set(x, y, z);
    // Angry critters lean in toward the head, but far too slow to catch it.
    if (u.anger > 0) mine.position.addScaledVector(patrolPull.subVectors(state.position, mine.position), u.anger * (u.model === 'hawk' ? 1.5 : u.model === 'bird' ? 1.3 : 0.9) * dt);
    if (currentMap === 'garden' && touchesGardenTree(mine.position, .85)) mine.position.copy(u.prev);
    if (u.model === 'hawk') {
      const p = mine.position, radius = Math.hypot(p.x,p.z);
      if (radius > 35) { p.x *= 35/radius; p.z *= 35/radius; }
      p.y = clamp(p.y, floorY(p.x,p.z)+1.2, roofY('ice',p.x,p.z)-1.2);
      if (terrainHit('ice',obstacleMeshes,p,.85)) p.copy(u.prev);
    }
    if ((u.model === 'scarab' || u.model === 'drone') && (outsideArena(currentMap,mine.position,1.3) ||
      terrainHit(currentMap,obstacleMeshes,mine.position,1.05))) mine.position.copy(u.prev);
    const vx = mine.position.x - u.prev.x, vz = mine.position.z - u.prev.z;
    if (vx * vx + vz * vz > 1e-5) mine.rotation.y += shortestTurn(Math.atan2(-vx, -vz) - mine.rotation.y) * Math.min(1, dt * 6);
    const { rig, model } = u;
    const easeMotion = reducedMotion.matches;
    const bat = model === 'bat', bird = model === 'bird' || model === 'hawk';
    const speed = bat ? 15 + u.anger * 10 : (model === 'hawk' ? 5.6 : 4.4) + u.anger * 2;
    u.wingPhase += dt * speed;
    const glide = bird ? .45 + .55 * u.anger : 1;
    const beat = easeMotion ? .22 : Math.sin(u.wingPhase) * glide;
    for (const { wing, tip, side } of rig.wings) {
      wing.rotation.z = side * (.17 + (bat ? .87 : .58) * beat);
      tip.rotation.z = side * (.13 + (bat ? .60 : .38) *
        (easeMotion ? 0 : Math.sin(u.wingPhase - .75) * glide));
      tip.rotation.y = side * (bat ? -.28 * beat : -.13 * beat);
    }
    if (rig.tail) rig.tail.rotation.y = easeMotion ? 0 : Math.sin(u.wingPhase) * .39;
    const dy = mine.position.y - u.prev.y;
    const bank = Math.sin(w * 1.6) * (bird ? .2 : .12);
    const pitch = Math.atan2(dy, Math.hypot(vx,vz));
    mine.rotation.x = easeMotion ? 0 : mine.rotation.x + (clamp(pitch,-.34,.34)-mine.rotation.x)*Math.min(1,dt*4);
    mine.rotation.z = easeMotion ? 0 : bank;
    u.prev.copy(mine.position);
    u.chomp += dt * (bird ? 6.5 + u.anger * 14 : 5 + u.anger * 9);
    const bite = easeMotion ? .28 : .5 + .5 * Math.sin(u.chomp);
    rig.jawBottom.rotation.x = -(.035 + (.38 + u.anger * .16) * bite);
    rig.jawTop.rotation.x = (.10 + u.anger*.06) * bite;
    rig.body.scale.y = 1 - .045 * bite;
    mine.scale.setScalar(Math.min(1, age / 1.5));
    if (age > 1.5 && mine.position.distanceToSquared(state.position) < 1.65 ** 2) return true;
  }
  return false;
}

function showToast(message) {
  const toast = document.querySelector('#toast');
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 1000);
}

const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
// The cue table and the spark palettes are named for the fruit as a player would
// say it, not for the wire's kind: a star is "star" on the network and
// "starfruit" to the sound, and the two kinds that never grow are keyed by kind.
const fruitCue = u => u.kind === STAR ? 'starfruit' : u.kind ?? u.name.toLowerCase();
function harvestFeedback(position,kind,snake,local,chainStep=0) {
  sparks.burst(position,kind,kind===SUPERFRUIT ? 1.5 : 1);
  if(snake && !EFFECTS[kind])snake.growthAt=runTime;
  if(local) {
    sound.cue(kind,chainStep);
    if(!EFFECTS[kind] && !reducedMotion.matches){
      document.querySelector('#length').animate([{transform:'scale(1.35)',color:'#ffe79c'},{transform:'scale(1)'}],{duration:330,easing:'ease-out'});
    }
  }
}

function setPaused(value) {
  if (gameOver) return;
  if (!value && app.dataset.screen==='title') {
    startSoloRun(currentMap,layoutSeed);
    return;
  }
  paused = value;
  if (paused) {
    releaseAbility();
    if (!race?.joined) {
      beamOn = false;
      soloBeam.reset();
    }
    document.querySelector('.message-eyebrow').textContent = MAPS[currentMap].title;
    document.querySelector('.message-card h1').textContent = 'Run paused';
    document.querySelector('.message-card p').textContent = 'Stage ' + (stageIndex(fruitEaten)+1) + ' · ' + fruitEaten + ' fruit collected';
    document.querySelector('#resume-button').textContent = 'Resume →';
    // Mid-run the pause card offers the way back to the pickers too. The title
    // card *is* that screen, so it never grows the button.
    document.querySelector('#menu-button').hidden = app.dataset.screen === 'title';
  }
  document.querySelector('#message').classList.toggle('show', paused);
  document.querySelector('#status-text').textContent = paused ? 'PAUSED' : 'IN MOTION';
  document.querySelector('.status-pill').classList.toggle('paused', paused);
  document.querySelector('#pause-button').setAttribute('aria-label', paused ? 'Resume game' : 'Pause game');
}

function endRun(reason) {
  sound.cue('collision');
  app.dataset.screen = 'results';
  cubeClock.hidden=true;
  gameOver = true;
  paused = true;
  soloBomb=null;
  queuedSoloBomb=null;
  sparks.clear();
  bombEffects.clear();
  portalEffects.sync([],fxTime);
  frostEffects?.clear();
  releaseAbility();
  boostOn = beamOn = false; soloBeam.reset(); // a frozen run must not leave the pill lit or the line burning
  document.querySelector('.message-eyebrow').textContent = 'RUN COMPLETE';
  document.querySelector('.message-card h1').textContent = reason;
  document.querySelector('.message-card p').textContent = `You gathered ${score} points in stage ${stageIndex(fruitEaten) + 1} and grew to ${state.length} segments.` + (bestChain > 1 ? ` Your best chain was ${bestChain} fruit.` : '');
  if (!PREVIEW_RUN) progressMenu.showRating(currentMap,runPeak);
  document.querySelector('#resume-button').innerHTML = 'PLAY AGAIN <span>→</span>';
  document.querySelector('#menu-button').hidden = false; // the way back to the pickers
  document.querySelector('#message').classList.add('show');
  document.querySelector('#status-text').textContent = 'RUN COMPLETE';
  document.querySelector('.status-pill').classList.add('paused');
}

function resetGame(seed,retiredMaterials) {
  delete app.dataset.screen;
  runPeak=0;
  progressMenu.clearRating();
  chainCount = bestChain = chainExpires = chainGrow = 0;
  riftChain = riftUntil = 0; barRift = -1;
  gameOver = false; paused = false; fruitEaten = 0; runTime = 0; produceIndex = 0; refreshStage();
  releaseAbility();
  boostOn = beamOn = false; boostBurn = 0; boostScore = 0; soloBeam.reset();
  setScore(0);
  document.querySelector('.message-eyebrow').textContent = 'RUN PAUSED';
  document.querySelector('.message-card h1').textContent = 'Take a breath.';
  document.querySelector('.message-card p').textContent = 'Your orbit is waiting.';
  document.querySelector('#resume-button').innerHTML = 'RESUME RUN <span>→</span>';
  document.querySelector('#menu-button').hidden = true;
  document.querySelector('#message').classList.remove('show');
  document.querySelector('#status-text').textContent = 'IN MOTION';
  document.querySelector('.status-pill').classList.remove('paused');
  buildMap(currentMap,Number.isInteger(seed)?seed:undefined,retiredMaterials);
  applySoloSkin();
  if (firstSoloRun) {
    firstSoloRun=false;
    applySoloPreview();
  }
}

const nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve));
async function startSoloRun(map=currentMap,seed) {
  if (!startupLoading.hidden || arenaLoading.open || race?.joined) return;
  if (preparedHabitats.has(map)) {
    try {
      currentMap = map;
      resetGame(seed);
      bearingTime=1;
      updateBearing(0);
      warmAbilityPrograms();
      animate.last = undefined;
      return;
    } catch (error) {
      preparedHabitats.delete(map);
      console.warn('Rebuilding the arena after a cached start failed',error);
    }
  }
  arenaLoadingHabitat.textContent = MAPS[map].title;
  app.dataset.habitat = map;
  arenaLoading.showModal();
  keyboard.clear();
  releaseJoy();
  releaseAbility();
  // Keep shader references from the old arena until the next one has rendered.
  // Three drops a cached program as soon as its last material is disposed.
  const retiredMaterials = new Set();
  try {
    await nextFrame();
    await nextFrame(); // Give the loading screen a paint before building geometry.
    currentMap = map;
    resetGame(seed,retiredMaterials);
    await textureLoader.settled(1800);
    const time = await nextFrame();
    bearingTime = 1;
    updateBearing(0);
    drawArena(time,0,true,false);
    await nextFrame();
    warmAbilityPrograms();
    if (MAPS[map].dark) {
      // The first render creates the flashlight shadow map. Draw again with
      // that target available so its materials are ready before movement.
      const shadowFrame = await nextFrame();
      chase(0);
      drawArena(shadowFrame,0,true,false);
    }
    await nextFrame();
  } catch (error) {
    console.error('Could not prepare the arena',error);
    showTitle(map,layoutSeed);
    document.querySelector('.message-card p').textContent = 'The arena couldn’t load. Try starting a new run.';
  } finally {
    for (const material of retiredMaterials) material.dispose();
    animate.last = undefined; // Simulation time begins after the loading screen.
    arenaLoading.close();
  }
}

function axes() {
  let x = steering.x, y = steering.y;
  if (keyboard.has('a') || keyboard.has('arrowleft')) x -= 1;
  if (keyboard.has('d') || keyboard.has('arrowright')) x += 1;
  if (keyboard.has('w') || keyboard.has('arrowup')) y -= 1;
  if (keyboard.has('s') || keyboard.has('arrowdown')) y += 1;
  x = clamp(x, -1, 1); y = clamp(y, -1, 1);
  return [x,y];
}
function updateSteering(dt, turn = 1) {
  const [x,y]=axes();
  const up = bodyWorldUp;
  const right = bodyRight.crossVectors(state.direction, up).normalize();
  if (right.lengthSq() < 0.01) right.set(1, 0, 0);
  const yaw = -x * 2.35 * turn * dt;
  const pitch = -y * 1.7 * turn * dt;
  state.direction.applyAxisAngle(up, yaw).applyAxisAngle(right, pitch).normalize();
}

const bodyWorldUp = new THREE.Vector3(0, 1, 0);
const bodyTangent = new THREE.Vector3();
const bodyRight = new THREE.Vector3();
const bodyUp = new THREE.Vector3();
const bodyNormal = new THREE.Vector3();
const bodyCenterline = Array.from({ length: BODY_RINGS }, () => new THREE.Vector3());
const bodySections=new Uint16Array(BODY_RINGS);
const brokenBodyIndices=new WeakMap();
const bodyGaps=[];
const PET_SEAT_RING = 3;
function updateBodyGaps(geometry,gaps) {
  const previous=brokenBodyIndices.get(geometry) ?? [];
  if (gaps.length===previous.length && gaps.every((ring,i)=>ring===previous[i])) return;
  const index=geometry.index;
  const {stride,indicesPerRing,continuousIndex}=bodyProfiles.get(geometry);
  for (const ring of previous) {
    const start=ring*indicesPerRing;
    index.array.set(continuousIndex.subarray(start,start+indicesPerRing),start);
    index.addUpdateRange(start,indicesPerRing);
  }
  for (const ring of gaps) {
    const start=ring*indicesPerRing;
    index.array.fill(ring*stride,start,start+indicesPerRing);
    index.addUpdateRange(start,indicesPerRing);
  }
  index.needsUpdate=true;
  brokenBodyIndices.set(geometry,gaps.slice());
}

function updateSnakeBody(snake=state, geometry=bodyGeometry) {
  const {stride,circle,indicesPerRing}=bodyProfiles.get(geometry);
  const positions=geometry.attributes.position.array;
  const normals=geometry.attributes.normal.array;
  const activeRings = Math.min(BODY_RINGS, 1 + (snake.length - 1) * 2);
  let pathIndex = 0;
  let pathBeforeDistance = 0;
  let section=0;
  let before = snake.position;
  let after = snake.trail[0];
  let pathAfterDistance = before.distanceTo(after);
  const seams=snake.portalSeams ??= [];
  seams.length=0;
  bodyGaps.length=0;
  for (let ring = 0; ring < activeRings; ring++) {
    const targetDistance = 0.64 + ring * SEGMENT_SPACING * 0.5;
    while ((after.portalBreak || pathAfterDistance < targetDistance) && pathIndex < snake.trail.length - 1) {
      if (after.portalBreak) {
        section++;
        seams.push(...after.portalGates);
      }
      before = after;
      pathBeforeDistance = pathAfterDistance;
      after = snake.trail[++pathIndex];
      pathAfterDistance = pathBeforeDistance + (after.portalBreak ? 0 : before.distanceTo(after));
    }
    bodySections[ring]=section;
    if (ring>0 && bodySections[ring-1]!==section) bodyGaps.push(ring-1);
    const pathLength = Math.max(0.0001, pathAfterDistance - pathBeforeDistance);
    bodyCenterline[ring].lerpVectors(before, after, clamp((targetDistance - pathBeforeDistance) / pathLength, 0, 1));
  }
  for (let ring = 0; ring < activeRings; ring++) {
    const center = bodyCenterline[ring];
    const previous=ring>0 && bodySections[ring-1]===bodySections[ring] ? bodyCenterline[ring-1]
      : ring===0 && !bodySections[ring] ? snake.position : center;
    const next=ring+1<activeRings && bodySections[ring+1]===bodySections[ring] ? bodyCenterline[ring+1] : center;
    bodyTangent.subVectors(previous,next);
    bodyTangent.normalize();
    if (bodyTangent.lengthSq() < 0.01) bodyTangent.copy(snake.direction);
    bodyRight.crossVectors(bodyTangent, bodyWorldUp).normalize();
    if (bodyRight.lengthSq() < 0.01) bodyRight.set(1, 0, 0);
    bodyUp.crossVectors(bodyRight, bodyTangent).normalize();
    const u = ring / Math.max(1, activeRings - 1);
    const taper = Math.pow(1 - u, .58);
    const phase=(runTime-(snake.growthAt ?? -Infinity)-u*.48)/.25;
    const swell=phase>0 && phase<1 && !reducedMotion.matches ? .27*Math.sin(Math.PI*phase) : 0;
    const radius=(0.045 + (0.43 - 0.04 * u) * taper)*(1+swell);
    const sway = .17 * Math.min(1, ring/4) * Math.sin(ring*.52-runTime*5);
    const centerX = center.x + bodyRight.x * sway, centerZ = center.z + bodyRight.z * sway;
    if (ring===PET_SEAT_RING && snake.rider?.equipped) {
      snake.rider.pose(centerX-snake.position.x+bodyUp.x*radius,
        center.y-snake.position.y+bodyUp.y*radius,centerZ-snake.position.z+bodyUp.z*radius,
        bodyRight,bodyUp,bodyTangent,runTime,runTime-(snake.growthAt ?? -Infinity),reducedMotion.matches);
    }
    for (let side = 0; side < stride; side++) {
      const [cos,sin]=circle[side];
      bodyNormal.copy(bodyUp).multiplyScalar(cos).addScaledVector(bodyRight, sin);
      const vertex = ring * stride + side;
      const pos = vertex * 3;
      positions[pos] = centerX - snake.position.x + bodyNormal.x * radius;
      positions[pos + 1] = center.y - snake.position.y + bodyNormal.y * radius;
      positions[pos + 2] = centerZ - snake.position.z + bodyNormal.z * radius;
      normals[pos] = bodyNormal.x; normals[pos + 1] = bodyNormal.y; normals[pos + 2] = bodyNormal.z;
    }
  }
  for (const attribute of [geometry.attributes.position, geometry.attributes.normal]) {
    attribute.clearUpdateRanges();
    attribute.addUpdateRange(0, activeRings * stride * 3);
    attribute.needsUpdate = true;
  }
  geometry.setDrawRange(0, Math.max(0, (activeRings - 1) * indicesPerRing));
  updateBodyGaps(geometry,bodyGaps);
}

const bearing = document.querySelector('#bearing');
const projected = new THREE.Vector3();
let bearingTime = 1;
function updateBearing(dt) {
  bearingTime += dt;
  if (bearingTime < .09) return;
  bearingTime = 0;
  if (currentMap === 'crystal' || !fruitMeshes.length) return;
  const special = fruitMeshes.find(fruit=>fruit.userData.kind===SUPERFRUIT);
  let nearest = special ?? fruitMeshes[0];
  if (!special) {
    for (const fruit of fruitMeshes) {
      if (fruit.userData.bonus) { nearest = fruit; break; }
      if (fruit.position.distanceToSquared(state.position) < nearest.position.distanceToSquared(state.position)) nearest = fruit;
    }
  }
  markedFruit = nearest;
  if (!special && !nearest.userData.bonus && soloBoost && soloBoost.position.distanceToSquared(state.position) < nearest.position.distanceToSquared(state.position)) nearest=soloBoost;
  const bearingPoint = stationScenery ? stationWaypoint(state.position,nearest.position) : nearest.position;
  const label = bearingArrow(bearingPoint) + '  ' + nearest.userData.name + ' · ' + Math.round(nearest.position.distanceTo(state.position)) + ' m';
  if (bearing.textContent !== label) bearing.textContent = label;
}

function bearingArrow(position) {
  camera.updateMatrixWorld();
  projected.copy(position).applyMatrix4(camera.matrixWorldInverse);
  const facingAway = projected.z >= 0;
  projected.applyMatrix4(camera.projectionMatrix);
  let x = projected.x, y = projected.y;
  if (facingAway) { x = x <= 0 ? 1 : -1; y = 0; }
  return Math.abs(x) > .6 ? (x < 0 ? '←' : '→') : Math.abs(y) > .6 ? (y < 0 ? '↓' : '↑') : '◇';
}

function updateLetterHunt() {
  if (progression.letterTime(currentMap)) {
    clearLetterHunt();
    return;
  }
  const result=letterHunt.step(runTime,state.position);
  if (result?.type==='timeout') {
    showToast('Time’s up · Progress reset');
    sound.cue('letter-retry');
  } else if (result) {
    sparks.burst(result.position,'starfruit',.7);
    if (result.type==='finish') {
      const reward=progression.recordLetterHunt(currentMap,letterHunt.finishedIn);
      const time=(letterHunt.finishedIn/1000).toFixed(1)+'s';
      progressMenu.announce(LETTER_HUNTS[currentMap].name,reward?.pet ? PETS[reward.pet].name+' unlocked' : 'Finished in '+time);
      sound.cue('unlock');
      clearLetterHunt();
      return;
    } else {
      if (letterHunt.index===1) showToast((currentMap==='city' ? 'Time your crossings' : 'Spell SNAKE')+' · '+LETTER_HUNTS[currentMap].time+'s');
      sound.cue('letter',letterHunt.index-1);
    }
  }
  if (!result && runTime<letterHudAt) return;
  letterHudAt=runTime+.12;
  const {index,collected}=letterHunt;
  if (letterShownIndex!==index) {
    for (const [i,chip] of letterChips.entries()) {
      chip.textContent=collected[i] ?? '';
      chip.dataset.state=i<index ? 'caught' : i===index ? 'next' : 'waiting';
    }
    letterWord.setAttribute('aria-label',`${index} of ${SNAKE_LETTERS.length} letters collected${collected ? ' · '+collected : ''}`);
    letterShownIndex=index;
  }
  const remaining=Math.ceil(letterHunt.remaining(runTime));
  letterHud.dataset.urgent=String(index>0 && remaining<=7);
  const target=letterHunt.route[index];
  const distance=Math.round(state.position.distanceTo(target));
  const targetLabel=index ? 'Next '+SNAKE_LETTERS[index] : 'Find S';
  const text=`${bearingArrow(target)} ${targetLabel} · ${distance}m${index ? ' · '+remaining+'s' : ''}`;
  if (letterClock.textContent!==text) letterClock.textContent=text;
}

const magnetTo = new THREE.Vector3();
const magnetSide = new THREE.Vector3();
function releasePull(fruit) {
  const u = fruit.userData;
  u.pulled = false;
  u.vel?.set(0, 0, 0);
  u.baseY = fruit.position.y; // resume bobbing from wherever it was dropped
}
function placeCinder(fruit,point) {
  fruit.position.copy(point);
  releasePull(fruit);
  fruit.userData.reveal=0;
  fruit.scale.setScalar(.3);
}
// Class Beam: a burning ray out of the mouth, aimed by steering. The range comes
// from the class table so the visual and the sim's burn line can't drift apart.
const BEAM = CLASSES.find(c => c.ability.id === 'beam')?.ability ?? {};
const BEAM_RANGE = BEAM.range ?? 14;
const beamLighting = createBeamLighting(world,MOBILE);
let abilityWarmupPending = false;
function warmAbilityPrograms(allClasses=false) {
  if (!abilityWarmupPending) return;
  abilityWarmupPending = false;
  const abilities = allClasses ? CLASSES.map(c=>c.ability.id) : race?.joined
    ? [...raceProfiles.values()].map(profile=>classAt(profile.cls).ability.id)
    : [classAt(soloClass).ability.id];
  const portals=abilities.includes('portal');
  if (!allClasses && preparedHabitats.has(currentMap) && (!race?.joined || currentMap!=='crystal')) {
    if (portals) portalEffects.prepareTargets(renderer,renderQuality);
    return;
  }
  if (!tombScenery && !portals && !abilities.includes('beam') && !abilities.includes('bomb')) return;
  if (abilities.includes('bomb')) bombEffects.warm(renderer);
  // Three keys lit materials by light count. Prepare the arena with the spill
  // lights in place, and compile the hidden ribbon, sparks and defeat effects.
  const target = renderer.getRenderTarget();
  const output = composer?.readBuffer ?? null;
  const shadowWarmTarget = allClasses && MAPS[currentMap].dark ? new THREE.WebGLRenderTarget(1,1) : null;
  renderer.setRenderTarget(output);
  try {
    tombScenery?.warm(renderer,camera,scene);
    if (portals) portalEffects.warm(renderer,scene,camera,renderQuality,sparks.object);
    if (abilities.includes('beam') || abilities.includes('bomb')) beamLighting.warm(()=>{
      renderer.compile(scene,camera);
      if (shadowWarmTarget) {
        // Render after compiling with the current lights. This also exercises
        // the separate flashlight depth pass, which compile() alone skips.
        flashlight.aim(state.position,state.direction);
        renderer.setRenderTarget(shadowWarmTarget);
        renderer.render(scene,camera);
        renderer.setRenderTarget(output);
      }
    });
  } finally {
    renderer.setRenderTarget(target);
    shadowWarmTarget?.dispose();
  }
}
function makeBeam() {
  const beam = createBeam(BEAM_RANGE,{ mobile:MOBILE, reducedMotion:reducedMotion.matches });
  world.add(beam.object);
  beamLighting.add(beam);
  return beam;
}
const soloBeam = makeBeam();
const bombEffects = createBombEffects(world,(digit,armed)=>sound.cue(armed?'bomb-arm':'bomb-tick',digit),reducedMotion.matches);
const portalOwnerColor=owner=>skinHex(race?.joined ? skinOf(owner) : soloSkin);
const portalEffects=createPortalEffects(world,reducedMotion,MOBILE,portalOwnerColor);
let soloPortals=createPortalPair(), racePortals=[], racePortalCooldown=0;
const visiblePortalSeams=[];

function resetPortals(newArena=true) {
  soloPortals=createPortalPair();
  racePortals=[];
  racePortalCooldown=0;
  if (state.portalSeams) state.portalSeams.length=0;
  visiblePortalSeams.length=0;
  portalEffects.clear(newArena);
}

let soloBomb = null, queuedSoloBomb = null, soloBombCooldown = 0;
let raceBombCooldown = 0, raceBombQueued = false, raceBlastRespawn = false;
const blastCenter = new THREE.Vector3(), blastPush = new THREE.Vector3();

function dropBomb() {
  if (race?.joined) {
    if (!raceBombCooldown && !raceBombQueued) race.activate();
    return;
  }
  if (soloBombCooldown > 0 || queuedSoloBomb) return;
  const half=cubeScenery ? cubeState(runTime).half : undefined;
  if (!outsideArena(currentMap,state.position,.55,half))
    queuedSoloBomb=queueBombAtHead(currentMap,obstacleMeshes,state.position.clone(),state.trail);
  if (!queuedSoloBomb) showToast('Move away from the terrain to queue a bomb');
}

function useAbility(ability) {
  if (soloWall?.ride || raceRide) return;
  if (ability.id==='bomb') {dropBomb();return;}
  if (ability.id!=='portal') return;
  if (race?.joined) {
    if (!racePortalCooldown) race.activate();
    return;
  }
  const half=cubeScenery ? cubeState(runTime).half : undefined;
  if (firePortal(soloPortals,currentMap,obstacleMeshes,state.position,state.direction,runTime,portalOwnerColor(0),half)) sound.cue('portal-cast');
}

function portalBlocked(message='Aim at a clear wall, roof, or floor') {showToast(message);}

function portalImpact({point,placed,linked,color},local) {
  sparks.burst(point,'portal',placed ? 1.18 : .66,color);
  if (local || state.position.distanceToSquared(point)<24**2)
    sound.cue(linked ? 'portal-link' : 'portal-impact');
  if (local && !placed) portalBlocked();
}

const portalPoint=({x,y,z})=>new THREE.Vector3(x,y,z);
function rememberTransit(snake,transit) {
  addPortalSeam(snake.trail,transit,portalPoint);
  snake.position.copy(transit.destination);
  snake.direction.copy(transit.direction);
  portalEffects.pulse(transit.entryGate,fxTime);
  portalEffects.pulse(transit.exitGate,fxTime);
}

function portalTravelFeedback(local,transit) {
  const {entryGate,exitGate}=transit;
  sparks.burst(transit.entry,'portal',.9,entryGate.color ?? portalColor(portalOwnerColor(entryGate.owner),entryGate.side));
  sparks.burst(transit.exit,'portal',1.25,exitGate.color ?? portalColor(portalOwnerColor(exitGate.owner),exitGate.side));
  if (local) {
    camera.position.copy(state.position);
    chase(.28);
  }
  if (local || state.position.distanceToSquared(transit.exit)<24**2
    || state.position.distanceToSquared(transit.entry)<24**2) sound.cue('portal-pass');
}

function armSoloBomb() {
  if (!queuedSoloBomb || !tailHasPassed(state.position,state.trail,state.length,queuedSoloBomb.anchor)) return;
  const {x,y,z} = queuedSoloBomb;
  queuedSoloBomb=null;
  soloBomb={ id:0,x,y,z,remaining:BOMB.fuse };
  soloBombCooldown=BOMB.cooldown;
  bombEffects.charges([soloBomb],state.position);
}

function showBlast(bomb) {
  bombEffects.explode(bomb);
  sparks.burst(bomb,'bomb',2.7);
  sound.cue('bomb-blast');
}

function blastFeedback(impact, defeatMessage) {
  const parts = [];
  if (defeatMessage) parts.push(defeatMessage);
  if (impact.segments) parts.push('−'+impact.segments+' segments');
  if (impact.points) parts.push('−'+impact.points+' points');
  showToast(parts.length ? parts.join(' · ') : 'Caught in the blast');
}

function updateSoloBomb(dt) {
  soloBombCooldown=Math.max(0,soloBombCooldown-dt);
  if (!soloBomb) return;
  soloBomb.remaining-=dt;
  if (soloBomb.remaining>0) {
    bombEffects.charges([soloBomb],state.position);
    return;
  }
  const bomb=soloBomb;
  soloBomb=null;
  showBlast(bomb);
  // A blast that would have singed a snake also takes the face off a cracked
  // wall, so the secret is opened by the same radius the damage runs on.
  blastSecretWalls(bomb);
  blastCenter.set(bomb.x,bomb.y,bomb.z);
  let defeated=0;
  for (let i=hazards.length-1;i>=0;i--) {
    const mine=hazards[i];
    if (mine.position.distanceToSquared(blastCenter)>(BOMB.radius+.6)**2) continue;
    blastPush.subVectors(mine.position,blastCenter).normalize();
    defeatPatrol(mine,blastPush);
    defeated++;
  }
  const impact = !soloWall?.ride && !(runTime<(soloWall?.exitUntil??0))
    && blastHitsSnake(bomb,BOMB.radius,state.position,state.trail,state.length)
    ? bombDamage(state.length,score) : null;
  if (impact) {
    state.length-=impact.segments;
    setScore(score-impact.points);
    document.querySelector('#length').textContent=String(state.length).padStart(2,'0');
    chainCount=chainExpires=0;
  }
  const defeatMessage=awardDefeats('bomb',defeated);
  if (impact) {
    blastFeedback(impact,defeatMessage);
    if (impact.fatal) endRun('Caught in the blast');
  } else if (defeatMessage) showToast(defeatMessage);
}

function defeatPatrol(mine, direction) {
  const index=hazards.indexOf(mine);
  if(index<0) return;
  hazards.splice(index,1);
  sparks.burst(mine.position,mine.userData.model,1.65);
  enemyDefeats.play(mine,direction,reducedMotion.matches);
  mine.userData.rig.releaseMaterials();
  sound.cue('enemy-defeat');
}

function rateSoloScore() {
  if (race?.joined || PREVIEW_RUN) return;
  runPeak=Math.max(runPeak,score);
  const rating=progression.recordScore(currentMap,score,classAt(soloClass).ability.id);
  if (!rating) return;
  const {stars,reward,achievement,pet,classAchievements}=rating;
  if (stars) progressMenu.syncRatings();
  const rewards=[reward,achievement?.reward].filter(Boolean).map(id=>COSMETICS[id].name);
  if (pet) rewards.unshift(PETS[pet].name);
  const classAward=classAchievements?.at(-1);
  const title=pet ? ALL_STAR_ACHIEVEMENT.name : achievement?.name ?? classAward?.name ??
    MAPS[currentMap].title+' · '+stars+(stars===1?' star':' stars');
  const detail=[];
  if (classAward) detail.push(title===classAward.name ? classAward.target.toLocaleString()+' points in one solo run'
    : classAward.name+' earned');
  if (rewards.length) detail.push(rewards.join(' · ')+' unlocked');
  else if (stars && !classAward) detail.push('New habitat rating');
  progressMenu.announce(title,detail.join(' · '));
  sound.cue('unlock');
}

function awardDefeats(weapon,count) {
  if (!count) return '';
  // A patrol pays roughly two chained fruit at its stage. Double Harvest and
  // Chain Pay still reward fruit pickups.
  const points = count * (stages[stageIndex(fruitEaten)].points * 2 + 20);
  setScore(score + points);
  rateSoloScore();
  if (!PREVIEW_RUN) {
    const achievement=progression.recordDefeats(weapon,count).at(-1);
    if (achievement) {
      progressMenu.announce(achievement.name,achievement.reward ? COSMETICS[achievement.reward].name+' unlocked' : 'Achievement earned');
      sound.cue('unlock');
    }
  }
  return (count === 1 ? 'Enemy defeated' : count+' enemies defeated')+' · +'+points;
}

function beamBurnsHazards(dt) {
  // Solo has no rivals to burn, so the line's targets are the patrols: snapfish,
  // bats, birds, ice hawks - whatever this arena swims or flies. Held on the
  // line they freeze where they hang, and a full second of contact finishes them
  // outright. The stage still wants its quota, so another one drifts in later.
  const reach = (BEAM.width ?? .62) + .8;
  const finish = BEAM.finish ?? 1;
  const dir = state.direction, origin = state.position;
  const done = [];
  let dropped = false; // did a starfruit come out of this burn?
  for (const mine of hazards) {
    const u = mine.userData;
    const x = mine.position.x - origin.x, y = mine.position.y - origin.y, z = mine.position.z - origin.z;
    const along = x * dir.x + y * dir.y + z * dir.z;
    const clear = along > 0 && along <= BEAM_RANGE && x * x + y * y + z * z - along * along < reach * reach;
    if (!clear) { u.cook = 0; continue; } // contact broke: the second starts over
    if (!u.stun) sparks.burst(mine.position, 'collision');
    u.stun = 1.4;
    u.cook = (u.cook || 0) + dt;
    if (u.cook >= finish) done.push(mine);
  }
  if (!done.length) return;
  for (const mine of done) {
    // The part of a critter that does not come back to you is cooked onto the
    // spot it died on, and it does not come out looking like the fruit that grew
    // here: it is scorched, and it is worth a great deal more than a star.
    const at = mine.position;
    if (!dropped && !outsideArena(currentMap, at, 1.6) && !terrainHit(currentMap, obstacleMeshes, at, 2)) {
      spawnFruit(false, false, at, magma);
      dropped = true;
    }
    defeatPatrol(mine,dir);
  }
  const defeatMessage=awardDefeats('beam',done.length);
  showToast(defeatMessage+(dropped ? ' · Magma fruit left' : ''));
}
const magnetCandidate = new THREE.Vector3();
const prePortalStep=new THREE.Vector3();
function updateSnake(dt, elapsed) {
  const cls = race?.joined ? null : classAt(soloClass); // race motion is engine-simulated; only solo wears the stats
  const ab = cls?.ability;
  const boostFloor = ab?.min ?? 6;
  // The held key always means this class's own ability - and both kits use the
  // same one, so only either the surge or the line is ever live. Both run on two
  // fuel tanks: points and length burn together, and either one alone keeps the
  // power going until both run dry. Beam's tanks are twice as leaky as Boost's,
  // which is the price of a line that reaches fourteen metres.
  const firing = !soloWall?.ride && abilityHeld() && (score > 0 || state.length > boostFloor);
  boostOn = ab?.id === 'boost' && firing;
  beamOn = ab?.id === 'beam' && firing;
  if (boostOn || beamOn) {
    boostScore += (ab.drain ?? 1) * (ab.points ?? 5) * dt;
    const spent = Math.floor(boostScore);
    if (spent) { boostScore -= spent; if (score > 0) setScore(Math.max(0, score - spent)); }
    if (state.length > boostFloor) {
      boostBurn += (ab.drain ?? 1) * dt;
      if (boostBurn >= 1) {
        boostBurn -= 1;
        state.length--;
        document.querySelector('#length').textContent = String(state.length).padStart(2, '0');
      }
    } else boostBurn = 0; // no segment debt banks up while riding the floor
  }
  // Turning is untouched by classes everywhere else in the game; the Beam's own
  // downside is the single exception, and only while it fires.
  updateSteering(dt, beamOn ? (ab.turn ?? .25) : 1);
  const ice = !!frostEffects && !race?.joined;
  if (ice) frostPlayer.previous.copy(state.position);
  const time=runTime+dt;
  // The chain is only as alive as its glow: when the window runs out the stack
  // is gone, the same rule the host runs in a room.
  if (riftChain && time >= riftUntil) riftChain = 0;
  const half=cubeScenery ? cubeState(time).half : undefined;
  if (half!==undefined) {
    shrinkCubePortals(soloPortals,cubeState(runTime).half,half);
    if (soloBomb) slideIntoCube(soloBomb,half-CUBE_BODY_CLEARANCE);
    // The Reliquary closes on everything inside it, and a wall is no exception:
    // the cut slides inward with its plates and the slide through it goes with them.
    if (soloWall && slideWall(soloWall.plan, half)) {
      soloWall.mesh.place(soloWall.plan);
      if (soloWall.plan.open) tunnelApertures.set(soloWall.plan);
      if (soloWall.cake) soloWall.cake.position.copy(cakeSpot(soloWall.plan));
    }
    if (queuedSoloBomb) slideIntoCube(queuedSoloBomb,half-CUBE_BODY_CLEARANCE);
    if (soloBoost) slideIntoCube(soloBoost.position,half-CUBE_FRUIT_CLEARANCE);
  }
  const impact=advancePortalShot(soloPortals,time,movingHit ? portalMovingObstacle : undefined);
  if (impact) portalImpact(impact,true);
  const linked=soloPortals.endAt>time && soloPortals.gates.every(Boolean);
  if (linked || stationScenery) prePortalStep.copy(state.position);
  let laserFrom=prePortalStep, laserApproach;
  const velocity = 7.4 * speed * (cls ? cls.speed : 1) * (boostOn ? (ab.mult ?? 1.5) : 1)
    * (ice && frostPlayer.frostUntil>soloFrostTime ? FROST_SLOW.speed : 1)
    * (stationScenery ? stationSlipstream(state.position) : 1);
  const lift=tombScenery ? tombLift(state.position) : 0;
  state.position.addScaledVector(state.direction, velocity * dt);
  state.position.y+=lift*dt;
  // The slide gets the last word on where the head is, because the tube is the
  // reason the walls it punches out of cannot also be the thing that kills you.
  const riding = updateSecretSlide(dt);
  if (linked && !riding) {
    const transit=portalCrossing([soloPortals],prePortalStep,state.position,state.direction,time,currentMap,obstacleMeshes,
      movingHit ? point=>movingHit(point,time) : undefined,half);
    if (transit) {
      if (stationScenery) {
        laserFrom=transit.exit;
        laserApproach={from:prePortalStep,to:transit.entry,fraction:transit.fraction};
      }
      rememberTransit(state,transit);
      if (ice) frostPlayer.previous.copy(transit.exit);
      portalTravelFeedback(true,transit);
      if (cls?.passive?.window) {
        // Stacking is the crossing's own reward: +3 on every fruit from now on,
        // and the glow relights whether or not the old one had run out.
        riftChain = Math.min(cls.passive.cap, riftChain + cls.passive.gain);
        riftUntil = time + cls.passive.window;
        sound.cue('rift-chain', riftChain);
      }
    }
  }
  if (ice && dt>0) {
    soloFrostTime+=dt;
    frostPlayer.x=state.position.x; frostPlayer.y=state.position.y; frostPlayer.z=state.position.z;
    soloFrost.step(soloFrostTime,frostPlayers);
  }
  const last = state.trail[0];
  if (last.distanceTo(state.position) >= SEGMENT_SPACING * 0.52) pushTrailSample(state.trail,state.position,riding);
  if (half!==undefined && !riding) slideCubeTrail(state.trail,half);
  snakeRoot.position.copy(state.position);
  if (!race?.joined) { updateSoloBomb(dt); updateSecretWall(); }
  updateSnakeBody();
  headRoot.quaternion.setFromUnitVectors(forward, state.direction);
  if (gameOver) return;
  if (beamOn) beamBurnsHazards(dt);
  updateSoloBoost(dt);
  const pullRange = MAGNET_PULL; // the suction field's reach
  const fruitLimit=half===undefined ? undefined : half-CUBE_FRUIT_CLEARANCE;
  for (const fruit of fruitMeshes) {
    const u = fruit.userData;
    // Visible suction: inside the field the fruit accelerates into the head,
    // corkscrewing gently, and only pops on contact instead of blinking out.
    const magnetOn = soloEffect === 'magnet' && u.kind !== CAKE;
    if (magnetOn) {
      const to = magnetTo.subVectors(state.position, fruit.position);
      const d = to.length() || 1e-4;
      if (d < pullRange) {
        const k = 1 - d / pullRange;
        to.multiplyScalar(1 / d);
        u.vel ??= new THREE.Vector3();
        u.vel.addScaledVector(to, (14 + 64 * k * k) * dt);
        magnetSide.crossVectors(to, bodyWorldUp);
        if (magnetSide.lengthSq() > 0.01) u.vel.addScaledVector(magnetSide.normalize(), Math.sin(elapsed * 6 + fruit.id) * 16 * k * dt);
        u.vel.multiplyScalar(1 - Math.min(0.9, dt * 2.1));
        if ((ice || movingHit || tombScenery || cubeScenery) && (terrainHit(currentMap,obstacleMeshes,magnetCandidate.copy(fruit.position).addScaledVector(u.vel,dt*.5),.42)
          || terrainHit(currentMap,obstacleMeshes,magnetCandidate.addScaledVector(u.vel,dt*.5),.42)
          || outsideArena(currentMap,magnetCandidate,.45,half))) u.vel.set(0,0,0);
        else {
          fruit.position.addScaledVector(u.vel,dt);
          u.pulled = true;
        }
      } else if (u.pulled) releasePull(fruit);
    } else if (u.pulled) releasePull(fruit);
    if (!u.pulled) {
      if (fruitLimit!==undefined) u.baseY=clamp(u.baseY,-fruitLimit,fruitLimit);
      fruit.position.y = u.baseY + Math.sin(elapsed * 2.2 + fruit.position.x) * 0.17;
    }
    if (fruitLimit!==undefined) slideIntoCube(fruit.position,fruitLimit);
    fruit.rotation.y += dt * (u.pulled ? 3.4 : 0.48);
    let fruitScale = 1 + Math.sin(elapsed * 3 + fruit.position.z)*.06;
    if (u.reveal < 1) {
      u.reveal=Math.min(1,u.reveal+dt/.3);
      fruitScale*=1-.7*(1-u.reveal)**3+.12*Math.sin(u.reveal*Math.PI);
    }
    fruit.scale.setScalar(fruitScale);
    if (fruit.position.distanceTo(state.position) < (magnetOn ? 1.35 : FRUIT_CATCH_RADIUS * (cls ? cls.catch : 1))) {
      world.remove(fruit);
      fruitMeshes = fruitMeshes.filter(item => item !== fruit);
      state.length = Math.min(MAX_LENGTH, state.length + GROWTH_PER_FRUIT);
      const previousStage = stageIndex(fruitEaten);
      chainCount = runTime < chainExpires ? chainCount + 1 : 1;
      chainExpires = runTime + chainWindow;
      bestChain = Math.max(bestChain, chainCount);
      const chainStep = Math.min(chainCount - 1, 3);
      // Boost's Chain Pay: every fruit in your chain pays +1 point and a third
      // of a segment, so the 3rd link returns a whole segment - a hot chain
      // refuels the surge faster than it drains.
      const pas = cls?.passive;
      // Chain Pay pays +1 point and a third of a segment per link; a passive
      // that doesn't trade in those numbers (Cinders) adds nothing here. A
      // Riftwalker's stack pays once per fruit, but only while its glow is lit.
      const riftBonus = pas?.window ? riftChain : 0;
      // `bonus` is the golden starfruit's adder; `value` is what a fruit that
      // never grew here is worth - a cake out of a wall, a scorched thing out of
      // a plasma burn.
      const points = reward(stages[previousStage].points + 5 * chainStep + (u.bonus || u.value || 0)
        + (pas?.score ?? 0) * chainCount + riftBonus, soloEffect);
      setScore(score + points);
      rateSoloScore();
      if (pas?.length) {
        chainGrow += pas.length * chainCount;
        // The epsilon keeps thirds of a segment from drifting a link behind
        // through float rounding.
        const extra = Math.floor(chainGrow + 1e-6);
        if (extra) { chainGrow -= extra; state.length = Math.min(MAX_LENGTH, state.length + extra); }
      }
      fruitEaten++;
      const index = stageIndex(fruitEaten);
      refreshStage();
      document.querySelector('#length').textContent = String(state.length).padStart(2, '0');
      spawnFruit(false, index > previousStage && !fruitMeshes.some(item => item.userData.bonus));
      const enemy=MAPS[currentMap].enemy;
      if (enemy && hazards.length < stages[index].hazards) addPatrol(fruitMeshes.at(-1));
      bearingTime = 1;
      harvestFeedback(fruit.position, fruitCue(u), state, true, chainStep);
      // The chain's colour on the fruit is the only place the passive is seen
      // happening; the bar at the edge of the screen says why.
      if (riftBonus) sparks.burst(fruit.position,'portal',1.5);
      if(index>previousStage)sound.cue('stage');
      const riftTail = riftBonus ? ' · rift +' + riftBonus : '';
      if (u.kind === CAKE) {
        // The alcove starts baking the next one the moment this one is gone, and
        // until it does the hole is a slide across the habitat.
        if (soloWall?.cake === fruit) {
          soloWall.cake = null;
          soloWall.nextAt = runTime + CAKE_RESPAWN_SECONDS;
        }
        // A cake is worth a fortune and a quarter of a grown snake.
        state.length = Math.min(MAX_LENGTH, state.length + CAKE_LENGTH);
        document.querySelector('#length').textContent = String(state.length).padStart(2, '0');
        showToast('Fruit cake  +' + points + ' · +' + CAKE_LENGTH + ' segments' + riftTail
          + ' · Bakes again in 1:30');
      }
      else if (index > previousStage) showToast('Stage ' + (index+1) + (enemy ? ' · Watch for ' + enemy.name : '') + ' · Starfruit +' + starfruit.userData.bonus);
      else if (u.kind === MAGMA) showToast('Magma fruit  +' + points + riftTail);
      else if (u.bonus) showToast('Golden starfruit  +' + points + riftTail);
      else if (chainCount > 1) showToast(chainCount + '-fruit chain  +' + points + riftTail);
      else showToast(fruit.userData.name + '  +' + points + riftTail + ' · Link another in ' + chainWindow + 's');
      break;
    }
  }

  chase(dt,half);
  updateBearing(dt);
  const tunnelShelter=riding || time<(soloWall?.exitUntil??0);
  const obstacle = terrainHit(currentMap,obstacleMeshes,state.position,.42);
  if (riding) updatePatrols(dt);
  else if (outsideArena(currentMap,state.position,.45,half)) {
    if (cityScenery) animate.lastDraw=undefined;
    if (cubeScenery) {
      runTime=time;
      animate.lastDraw=undefined;
    }
    endRun(cubeScenery ? 'Hit a pressure wall' : 'Arena boundary');
  }
  else if (obstacle === 'tree') endRun('Hit the oak');
  else if (obstacle) endRun('Terrain collision');
  else if (!tunnelShelter && movingHit?.(state.position,time)) {runTime+=dt;endRun(stationScenery ? 'Hit by a cargo shuttle' : 'Hit by traffic');}
  else if (!tunnelShelter && tombScenery && sunWardHit(state.position,runTime+dt)) {runTime+=dt;endRun('Swept up by a Sun Ward');}
  else if (!tunnelShelter && stationScenery?.hitLaser(laserFrom,state.position,runTime,time,laserApproach)) {
    runTime=time;
    if (stationScenery.update(time,state.position)) sound.cue('station-zap');
    animate.lastDraw=undefined;
    endRun('Zapped by a security laser');
  }
  else if (updatePatrols(dt) && !tunnelShelter) endRun(MAPS[currentMap].enemy.hit);
  else if (!tunnelShelter && hitsSelf()) endRun('Self collision');
  if (letterHunt && !gameOver) updateLetterHunt();
  if (!gameOver && !race?.joined) armSoloBomb();
}

// The head must not clip the body just behind it: tighter turns plus a longer
// snake mean real loops, and grazing arcs deserve a grace margin.
const SELF_HIT_RADIUS_SQ = 0.62 ** 2;
const SELF_MIN_ARC = 1.9;
function hitsSelf() {
  if (state.length < 12) return false;
  const maxArc = (state.length - 1) * SEGMENT_SPACING + 0.64;
  let arc = 0;
  let prev = state.position;
  for (const point of state.trail) {
    if (!point.portalBreak) arc += prev.distanceTo(point);
    prev = point;
    if (arc > maxArc) return false;
    if (arc >= SELF_MIN_ARC && point.distanceToSquared(state.position) < SELF_HIT_RADIUS_SQ) return true;
  }
  return false;
}

function pushTrailSample(trail,point,tunnel=false) {
  const sample=trail.pop().copy(point);
  sample.portalBreak=false;
  sample.portalGates=undefined;
  sample.tunnel=tunnel;
  trail.unshift(sample);
}

const cameraOffset = new THREE.Vector3();
const desiredCamera = new THREE.Vector3();
const aim = new THREE.Vector3();
function arenaTime() {
  if (!race?.joined) return runTime;
  if (!raceArenaClock) return 0;
  return raceArenaClock.time+(race.playing ? Math.min(.07,(performance.now()-raceArenaClock.arrived)/1000) : 0);
}
const obstacleClipsCamera=(point,clearance)=>movingHit(point,obstacleTime,clearance);
const portalMovingObstacle=(point,time)=>movingHit(point,time,.12);
function chase(dt,cubeHalf=cubeScenery ? cubeState(arenaTime()).half : undefined) {
  // A ride through the wall takes the snake out of the habitat, and the view has to
  // go with it: the tube runs outside the shell, so nothing that keeps a camera from
  // being pressed through a wall applies while the rider is inside one.
  const riding = Boolean(soloWall?.ride) || (race?.joined ? raceRide : false);
  soloWall?.mesh.saddled(riding);
  cameraOffset.copy(state.direction).multiplyScalar(riding ? -4.4 : -7.5);
  cameraOffset.y += riding ? .78 : 2.9;
  cameraOffset.addScaledVector(bodyRight.crossVectors(state.direction,bodyWorldUp).normalize(),riding ? .65 : 1.9);
  desiredCamera.copy(state.position).add(cameraOffset);
  desiredCamera.lerpVectors(camera.position,desiredCamera,1-Math.exp(-dt*(riding ? 20 : 4.2)));
  if (movingHit && !riding) obstacleTime=arenaTime()+(race?.joined ? 0 : dt);
  if (!riding) cameraGuard.solve(camera,state.position,desiredCamera,currentMap,movingHit ? obstacleClipsCamera : undefined,cubeHalf);
  // A view must never end up inside or beyond the arena shell: snakes die hard
  // against the boundary, and a frozen camera pressed through the wall rendered
  // the aftermath as a black void. Only the radial case needs enforcing - the
  // guard's own view-ray march keeps floor and ceiling clearance, and a hard y
  // clamp here floated the view above rugged terrain and made honest contacts
  // look like phantom hits (the snake read as airborne over rock it grazed).
  if (riding) camera.position.copy(desiredCamera);
  else if (cubeHalf!==undefined) slideIntoCube(camera.position,cubeHalf-.75);
  else {
    const camFlat = Math.hypot(camera.position.x, camera.position.z);
    const camInside = wallR(currentMap, Math.atan2(camera.position.z, camera.position.x), camera.position.y) - 1.1;
    const camOutside = stationScenery ? STATION_BOUNDS.inner+1.1 : 0;
    const camRadius = clamp(camFlat,camOutside,camInside);
    if (camFlat>0 && camRadius!==camFlat) {
      camera.position.x *= camRadius/camFlat;
      camera.position.z *= camRadius/camFlat;
    }
    camera.position.y = Math.min(camera.position.y, roofY(currentMap, camera.position.x, camera.position.z) - .6);
  }
  aim.copy(state.position).addScaledVector(state.direction, riding ? 8 : 5.5);
  aim.y += .45;
  camera.lookAt(aim);
  // Boosting pulls the horizon wider - the classic sense-of-velocity kick.
  const fovWant = 63 + (boostOn || raceBoost ? 9 : inSlipstream ? 4 : 0) + (riding ? 10 : 0);
  if (Math.abs(camera.fov - fovWant) > 0.05) { camera.fov += (fovWant - camera.fov) * Math.min(1, dt * 5); camera.updateProjectionMatrix(); }
  headLight.position.copy(state.position).addScaledVector(state.direction, 1.6);
  headLight.position.y += 1.1;
  flashlight.aim(state.position,state.direction);
}

const flashlightReveals = fruit => flashlight.strength(fruit.position) > .26
  && !cameraGuard.blocksSight(flashlight.origin,fruit.position);
const letterRevealed = point => (state.position.distanceToSquared(point)<5.5**2 || flashlight.strength(point)>.23)
  && !cameraGuard.blocksSight(flashlight.origin,point);

function drawArena(time,dt,inPlay,moving) {
  const dark = MAPS[currentMap].dark;
  if (cubeScenery) {
    const {phase,left}=cubeScenery.update(arenaTime());
    cubeClock.hidden=!moving;
    if (moving && phase!==lastCubePhase) {
      cubeLabel.textContent=phase==='warning' ? 'Contraction imminent' : phase==='closing' ? 'Walls closing' : phase==='final' ? 'Final size' : 'Next squeeze';
      cubeClock.dataset.phase=phase;
      if (phase==='warning' || phase==='closing') sound.cue('cube-'+phase);
      lastCubePhase=phase;
    }
    const seconds=phase==='final' ? '' : Math.ceil(left)+'s';
    if (cubeSeconds.textContent!==seconds) cubeSeconds.textContent=seconds;
  }
  beamLighting.update(dark,bombEffects.flash);
  // One drawing, two clocks: solo counts its own wall time, a room is told how
  // much chain the engine has left. The meshes are shared already - raceItem
  // pushes room fruit into the same list solo uses.
  const chained = race?.joined ? raceChainLeft : Math.max(0, chainExpires - runTime);
  drawHarvestMarkers(inPlay ? fruitMeshes : [], dark ? null : markedFruit,
    clamp(chained / chainWindow, 0, 1), dark ? flashlightReveals : undefined);
  if (letterPickups) {
    letterPickups.root.visible=inPlay;
    if (inPlay) letterPickups.update(letterHunt.index,runTime,reducedMotion.matches,dark ? letterRevealed : undefined);
  }
  if (cityScenery) {
    const trafficTime=arenaTime();
    cityScenery.update(trafficTime,state.position);
    sidewalkCats.update(trafficTime,reducedMotion,hazards);
  }
  if (tombScenery) {
    if (tombScenery.update(arenaTime(),moving ? state.position : null)) sound.cue('sun-ward');
    const rising=moving && tombLift(state.position)>.65;
    if (rising && !inTombLift) {
      sound.cue('sun-shaft');
      showToast('Updraft');
    }
    inTombLift=rising;
  }
  if (stationScenery) {
    if (stationScenery.update(arenaTime(),moving ? state.position : null)) sound.cue('station-zap');
    const slipstream = moving && stationSlipstream(state.position)>1;
    if (slipstream && !inSlipstream) {
      sound.cue('slipstream');
      showToast('Slipstream');
    }
    inSlipstream = slipstream;
  }
  habitat.update(time/1000,camera.position);
  ambience.update(dt,dark ? flashlight.origin : state.position,state.direction,flashlight.glowOrigin);
  schools.update(dt,state.position);
  bubbleVents.update(dt);
  breath.update(dt, breathOrigin.copy(state.position).addScaledVector(state.direction, .7), inPlay && !race?.joined);
  if (inPlay) fxTime += dt;
  powerFx.update(fxTime, state.position, state.direction, soloEffect, boostOn || !!raceBoost || inSlipstream);
  const localPortal=!gameOver && !race?.joined ? portalView(soloPortals,runTime) : null;
  portalEffects.sync(race?.joined ? racePortals : localPortal ? [localPortal] : [],fxTime);
  visiblePortalSeams.length=0;
  if (race?.joined) {
    for (const {snake} of peers.values()) visiblePortalSeams.push(...(snake.portalSeams ?? []));
  } else visiblePortalSeams.push(...(state.portalSeams ?? []));
  portalEffects.draw(fxTime,visiblePortalSeams);
  if (moving || !MOBILE) portalEffects.updateViews(renderer,scene,camera,time/1000,renderQuality);

  if (waterPass) waterPass.update(time / 1000);
  if (composer) composer.render();
  else renderer.render(scene,camera);
  animate.lastDraw=time;
}

function animate(time) {
  requestAnimationFrame(animate);
  const rawDt = Math.max(0, (time - (animate.last ?? time)) / 1000);
  animate.last = time;
  if (!startupLoading.hidden || arenaLoading.open) return;
  const screen=app.dataset.screen;
  const countingDown=race?.countingDown;
  if (screen==='title' || screen==='results' || countingDown) {
    sampleRenderQuality(rawDt,false);
    sound.scene(mixer.open,currentMap,screen==='results' ? Math.min(2,stageIndex(fruitEaten)) : 0);
    // Show a still frame behind results and the countdown. A resize or new
    // starting pose invalidates it.
    if ((screen==='results' || countingDown) && animate.lastDraw===undefined) {
      drawArena(time,0,countingDown,false);
      if (countingDown) warmAbilityPrograms();
    }
    return;
  }
  const playing=race?.joined ? race.playing : !paused && !gameOver && !mixer.open;
  const quality=sampleRenderQuality(rawDt,playing && !document.hidden);
  if (renderQuality!==quality) {
    renderQuality=quality;
    setRenderScale();
  }
  // Carry movement across slower mobile frames so the snake does not enter slow motion.
  const dt = Math.min(rawDt, 0.12);
  if (race?.joined) {
    if(race.playing) { const [x,y]=mixer.open?[0,0]:axes();race.tick(time,x,y);drawRace(dt); }
  } else if (!paused && !gameOver && !mixer.open) {
    updateSnake(dt, time / 1000);
    if (gameOver) return;
  } else {
    camera.lookAt(aim.copy(state.position).addScaledVector(state.direction, 5));
  }
  updateAbilityHud();
  // Paused gameplay still refreshes when arena textures finish loading.
  const inPlay = race?.joined ? race.playing : !paused && !gameOver;
  const moving=inPlay && (race?.joined || !mixer.open);
  const hideLetters=!letterHunt || !inPlay;
  if (letterHud.hidden!==hideLetters) letterHud.hidden=hideLetters;
  if (!race?.joined) soloBeam.aim(time/1000,state.position,state.direction,moving && beamOn,dt);
  sound.scene(inPlay || mixer.open,currentMap,race?.playing ? 2 : Math.min(2,stageIndex(fruitEaten)));
  const audioLive = sound.ready();
  if (audioLive !== animate.audioLive) {
    animate.audioLive = audioLive;
    const b = document.querySelector('#sound-button');
    b.classList.toggle('is-muted', !audioLive);
    b.title = audioLive ? 'Audio settings' : 'Audio paused by the browser — click or press any key once';
  }
  sparks.tick(moving || race?.joined ? dt : 0,canvas.height);
  enemyDefeats.update(moving ? dt : 0);
  const blasting=bombEffects.tick(moving || race?.joined ? dt : 0,fxTime);
  if (frostEffects && moving && (!race?.joined || raceFrostClock)) {
    const t=race?.joined ? raceFrostClock.time+Math.min(.07,(time-raceFrostClock.arrived)/1000) : soloFrostTime;
    const spent=race?.joined ? raceFrostClock.spent : soloFrost.spent;
    if (frostEffects.update(t,spent,dt) && Math.abs(state.position.x)<23 && Math.abs(state.position.z)<21)
      sound.cue('snow-bell');
  }
  if (moving || blasting || time-(animate.lastDraw ?? -1000)>=250) {
    drawArena(time,dt,inPlay,moving);
    warmAbilityPrograms();
  }
}

// Steering is keyboard (WASD/arrows) and touch joystick only: mouse aiming
// drifted with incidental pointer moves and fought the keys on hybrids.
window.addEventListener('keydown', e => {
  if(!startupLoading.hidden || document.querySelector('dialog[open]') || e.target.tagName==='INPUT')return;
  const key = e.key.toLowerCase();
  if (['arrowup','arrowdown','arrowleft','arrowright',' '].includes(key)) e.preventDefault();
  if (race?.countingDown) return;
  keyboard.add(key);
  if (key === 'f') toggleFullscreen();
  const ability=classAt(equippedClassIndex()).ability;
  if (key === ability.key && !paused && !gameOver) {
    if (ability.hold) abilityKeyHeld=true;
    else if (!e.repeat) useAbility(ability);
  }
  if (!race?.joined && key === 'escape') setPaused(!paused); // Escape only: the ability keys are spoken for
  if (!race?.joined && key === 'p') setPaused(!paused);
  if (!race?.joined && key === 'r' && !e.repeat && (gameOver || !paused)) startSoloRun();
});
window.addEventListener('keyup', e => { const key = e.key.toLowerCase(); keyboard.delete(key); if (key === classAt(equippedClassIndex()).ability.key) abilityKeyHeld = false; });
// A tab that loses focus never sees the keyup: drop the held ability on blur.
window.addEventListener('blur', () => releaseAbility());

const joystick = document.querySelector('#joystick');
const knob = document.querySelector('#joy-knob');
let joyPointer = null;
function moveJoy(e) {
  if (paused || gameOver) return;
  const rect = joystick.getBoundingClientRect();
  const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
  const dx = e.clientX - cx, dy = e.clientY - cy, max = rect.width * 0.34;
  const len = Math.hypot(dx, dy), factor = len > max ? max / len : 1;
  const x = dx * factor, y = dy * factor;
  knob.style.transform = `translate(calc(-50% + ${x}px), calc(-50% + ${y}px))`;
  steering.x = clamp(x / max, -1, 1); steering.y = clamp(y / max, -1, 1);
}
joystick.addEventListener('pointerdown', e => {
  e.preventDefault();
  if (joyPointer !== null || paused || gameOver || race?.countingDown) return;
  joyPointer = e.pointerId;
  try { joystick.setPointerCapture(e.pointerId); } catch {} // capture is an enhancement; never let it veto the first move
  moveJoy(e);
});
joystick.addEventListener('pointermove', e => { if (joyPointer === e.pointerId) moveJoy(e); });
function releaseJoy() { joyPointer = null; steering.x = 0; steering.y = 0; knob.style.transform = 'translate(-50%,-50%)'; }
for (const ev of ['pointerup','pointercancel','lostpointercapture'])
  window.addEventListener(ev,e=>{ if (joyPointer === e.pointerId) releaseJoy(); },true);

document.querySelector('#pause-button').addEventListener('click', () => setPaused(!paused));
document.querySelector('#resume-button').addEventListener('click', () => {sound.unlock(); sound.cue('start');gameOver ? startSoloRun() : setPaused(false);});
document.querySelector('#menu-button').addEventListener('click',()=>showTitle(currentMap,layoutSeed));
document.querySelector('#restart-button').addEventListener('click', () => startSoloRun());

// Fullscreen with the game surface locked down: while in (or entering)
// fullscreen the browser keeps the pointer inside the page and the
// selectstart guard below stops drag-selection of HUD text.
const fullscreenButton = document.querySelector('#fullscreen-button');
function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  else document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {
    fullscreenButton.title = 'Fullscreen is not available in this frame';
  });
}
fullscreenButton.addEventListener('click', toggleFullscreen);
document.addEventListener('fullscreenchange', () => {
  const on = !!document.fullscreenElement;
  fullscreenButton.classList.toggle('is-fullscreen', on);
  fullscreenButton.title = on ? 'Exit fullscreen (Esc)' : 'Fullscreen';
  fullscreenButton.setAttribute('aria-label', on ? 'Exit fullscreen' : 'Enter fullscreen');
});
// Keep drags on the game surface from starting a text selection or a ghost image.
const inDialog = node => node && typeof node.closest === 'function' && node.closest('dialog');
document.addEventListener('selectstart', e => {
  if (!inDialog(e.target)) e.preventDefault();
});
document.addEventListener('dragstart', e => {
  if (!inDialog(e.target)) e.preventDefault();
});
const mixer=document.querySelector('#audio-mixer');
function openMixer() {
  sound.unlock();keyboard.clear();releaseJoy();releaseAbility();steering.x=steering.y=0;
  mixer.showModal();
}
document.querySelectorAll('[data-open-audio]').forEach(button=>button.addEventListener('click',openMixer));
for(const key of ['music','effects']){
  const slider=document.querySelector('#volume-'+key);
  const output=document.querySelector('#value-'+key);
  slider.value=sound.mix[key];output.value=slider.value+'%';
  slider.addEventListener('input',()=>{
    sound.volume(key,Number(slider.value));output.value=slider.value+'%';
  });
  if(key==='effects')slider.addEventListener('change',()=>sound.cue('apple'));
}
const habitatDialog=document.querySelector('#habitat-dialog'), classDialog=document.querySelector('#class-dialog');
function pauseForMenu() {
  keyboard.clear();releaseJoy();releaseAbility();
  if (!race?.joined && !paused && !gameOver) setPaused(true);
}
for (const button of document.querySelectorAll('[data-open-maps]')) button.addEventListener('click',()=>{
  if (race?.joined && !race.canChangeMap()) return;
  syncHabitatPicker(race?.joined ? race.habitat : currentMap);
  pauseForMenu();
  habitatDialog.showModal();
  habitatDialog.querySelector('.map-option.active')?.focus();
});
for (const button of document.querySelectorAll('[data-open-classes]')) button.addEventListener('click',()=>{
  if (race?.joined && !race.canChooseClass()) return;
  syncClasses();
  pauseForMenu();
  classDialog.showModal();
  classDialog.querySelector('.class-option.active')?.focus();
});
function habitatIntro() {
  if (currentMap==='cube') return 'Collect fruit as all six walls close in. Your tail slides inward. Keep your head clear of the walls.';
  if (currentMap==='station') return 'Ride the turquoise slipstreams and dodge cargo shuttles. Faint red lasers mark where the next pulse will fire.';
  if (currentMap==='tomb') return 'Time the Sun Wards or climb over them. Glowing sun shafts lift you to the routes above the stone gateways.';
  if (currentMap==='city') return 'Weave through alleys, dive between cars, or climb to the rooftops for starfruit. Watch for cats crouching before they pounce.';
  return currentMap === 'crystal' ? 'Sweep your flashlight through the cavern to find fruit. Bats start patrolling after three catches.'
    : `Collect the fruit. After three catches, angry ${MAPS[currentMap].enemy.name} start patrolling the harvest.`;
}
function showTitle(map,seed) {
  selectHabitat(map,seed);
  app.dataset.screen='title';
  gameOver=false;
  letterHud.hidden=true;
  effectHud(null,0);
  progressMenu.clearRating();
  setPaused(true);
  document.querySelector('.message-card h1').textContent='Orbit Snake';
  document.querySelector('.message-card p').textContent=habitatIntro();
  document.querySelector('#resume-button').textContent='Play solo';
}
document.querySelectorAll('.map-option[data-map]').forEach(button => button.addEventListener('click', () => {
  habitatDialog.close();
  const map=button.dataset.map;
  if (race?.joined) {
    race.chooseMap(map);
    return;
  }
  if (map===currentMap) return;
  if (app.dataset.screen==='title') {
    showTitle(map);
    return;
  }
  if (paused && !gameOver && !fruitEaten && !score) {
    // A fresh pause can swap the active arena in place without starting motion.
    runTime=0;
    buildMap(map);
    applySoloSkin();
    document.querySelector('.message-eyebrow').textContent = MAPS[currentMap].title;
    document.querySelector('.message-card p').textContent = habitatIntro();
  } else {
    startSoloRun(map);
  }
}));
window.addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  if (!startupLoading.hidden) return;
  setRenderScale();
  renderer.setSize(innerWidth, innerHeight);
  composer?.setSize(innerWidth, innerHeight);
});

const peers=new Map();
const rivalLamps=[];
const raceItems=new Map();
let mySlot=0;
const forward=new THREE.Vector3(0,0,-1);
let raceHeadSkin, raceBodySkin, soloArena;
function racerSkin(base,skin,head,dark) {
  const tint=base.clone();
  if(!skin) return tint; // classic keeps its native vertex-colored scales
  tint.vertexColors=head;
  tint.color.setHex(RACERS[skin-1].color);
  tint.emissive.copy(tint.color);
  tint.emissiveIntensity=dark ? .058 : .15;
  tint.onBeforeCompile=shader=>{
    const scales=THREE.ShaderChunk.map_fragment.replace('diffuseColor *= sampledDiffuseColor;',`
      float scaleShade=dot(sampledDiffuseColor.rgb,vec3(.2126,.7152,.0722));
      diffuseColor.rgb*=mix(.32,1.0,scaleShade);
      diffuseColor.a*=sampledDiffuseColor.a;
    `);
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',scales);
  };
  return tint;
}
function swapHeadSkin(root,before,after) {
  root.traverse(part=>{if (part.isMesh && part.material===before) part.material=after;});
}
// A chosen skin belongs to the player, not a seat: index 0 keeps the classic
// vertex-colored scales, index n wears RACERS[n-1]'s tint in solo and in
// multiplayer alike. Race renderings read the room roster (raceProfiles),
// which falls back to the old slot colors so older clients keep working.
let soloSkin=Number(localStorage.getItem('orbitSnakeSkin'));
if (!Number.isInteger(soloSkin) || soloSkin<0 || soloSkin>=SKINS.length) soloSkin=0;
// Class is identity too: its stats only run in solo physics (race motion is
// simulated by the engine), and its ability fires solo locally or over the
// wire in a room. Timers ride runTime, the solo game clock.
let soloClass=Math.min(Math.max(0,Number(localStorage.getItem('orbitSnakeClass'))||0),CLASSES.length-1);
let raceBoost=0, raceBeam=0, abilityKeyHeld=false, boostOn=false, beamOn=false, boostBurn=0, boostScore=0;
const abilityPointers=new Set();
const abilityHeld=()=>abilityKeyHeld || abilityPointers.size>0;
let profileName=(localStorage.getItem('orbitRacerName')||'').slice(0,16);
const raceProfiles=new Map();
const equippedClassIndex=()=>race?.joined ? raceProfiles.get(mySlot)?.cls ?? soloClass : soloClass;
const skinOf=slot=>Number.isInteger(raceProfiles.get(slot)?.skin)?raceProfiles.get(slot).skin:slot+1;
const nameOf=slot=>raceProfiles.get(slot)?.name||RACERS[slot].name;
const cosmeticOf=slot=>raceProfiles.get(slot)?.cosmetic ?? null;
const petOf=slot=>raceProfiles.get(slot)?.pet ?? null;
function applySoloCosmetic(id) {
  if (race?.joined) return;
  equipHeadCosmetic(headRoot,id);
  abilityWarmupPending=true;
}
function applySoloPet(id) {
  if (race?.joined || state.rider.equipped===id) return;
  state.rider.equip(id);
  updateSnakeBody();
}
let wardrobePreview;
const wardrobe=createWardrobe(progression,MAPS,()=>soloSkin,saveLook,(canvas,look,angle)=>{
  if (!wardrobePreview) {
    if (MOBILE) {canvas.width=448;canvas.height=294;}
    wardrobePreview=createWardrobePreview(renderer,canvas,headMaterial,bodyMaterial,
      (material,skin,head)=>racerSkin(material,skin,head,false));
  }
  wardrobePreview(look,angle);
},pauseForMenu);
const progressMenu=createProgressMenu(progression,MAPS,()=>{
  applyAppearance(false);
  wardrobe.refresh();
});
applySoloCosmetic(progression.equipped);
applySoloPet(progression.equippedPet);
let soloHeadSkin,soloBodySkin;
function clearSoloSkin() {
  if(!soloBodySkin) return;
  swapHeadSkin(headRoot,soloHeadSkin,headMaterial);
  bodyMesh.material=bodyMaterial;
  soloHeadSkin.dispose();soloBodySkin.dispose();
  soloHeadSkin=soloBodySkin=null;
}
function applySoloSkin() {
  clearSoloSkin();
  abilityWarmupPending = true;
  // The line of fire wears the snake's own scales, in solo and in a room alike.
  soloBeam.tint(skinHex(soloSkin));
  if(!soloSkin||race?.joined) return;
  const dark=MAPS[currentMap].dark;
  soloHeadSkin=racerSkin(headMaterial,soloSkin,true,dark);
  soloBodySkin=racerSkin(bodyMaterial,soloSkin,false,dark);
  swapHeadSkin(headRoot,headMaterial,soloHeadSkin);
  bodyMesh.material=soloBodySkin;
}
function syncLook() {
  document.querySelector('#launch-look').textContent=skinName(soloSkin);
  document.querySelector('#launch-swatch').style.setProperty('--swatch',skinSwatch(soloSkin));
}
function applyAppearance(colorChanged=true) {
  if (race?.joined) race.shareProfile();
  else {
    if (colorChanged) applySoloSkin();
    applySoloCosmetic(progression.equipped);
    applySoloPet(progression.equippedPet);
  }
}
function saveLook(index) {
  const colorChanged=soloSkin!==index;
  if (colorChanged) {
    soloSkin=index;
    localStorage.setItem('orbitSnakeSkin',String(index));
  }
  syncLook();
  applyAppearance(colorChanged);
}
window.addEventListener('storage',event=>{
  if (event.key!=='orbitSnakeSkin') return;
  const index=Number(event.newValue);
  if (!Number.isInteger(index) || index<0 || index>=SKINS.length || index===soloSkin) return;
  soloSkin=index;
  syncLook();
  applyAppearance();
  wardrobe.refresh();
});
// Save files. Export hands the browser's own keys over as one document; import
// replaces them and reloads, because skin, class, name, mix and progression are
// each read once at startup and a live game should not half-adopt a new past.
const saveStatus=document.querySelector('#save-status');
function saySaved(message,bad=false) {
  saveStatus.textContent=message;
  saveStatus.classList.toggle('save-error',bad);
}
document.querySelector('#save-download').addEventListener('click',()=>{
  const save=collectSave(localStorage);
  const name=saveFileName(save);
  const url=URL.createObjectURL(new Blob([JSON.stringify(save,null,2)],{type:'application/json'}));
  const link=document.createElement('a');
  link.href=url;link.download=name;
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),4000);
  saySaved('Downloaded '+name);
});
const savePicker=document.querySelector('#save-import-file');
document.querySelector('#save-import').addEventListener('click',()=>{
  saySaved('');
  savePicker.click();
});
savePicker.addEventListener('change',async()=>{
  const file=savePicker.files?.[0];
  savePicker.value=''; // picking the same file twice must fire change again
  if (!file) return;
  const parsed=parseSave(await file.text());
  if (!parsed.ok) return saySaved(parsed.error,true);
  try { applySave(localStorage,parsed.save.values); }
  catch { return saySaved('This browser refused the import.',true); }
  sessionStorage.setItem('orbitSaveImported','1');
  saySaved('Save imported. Reloading.');
  setTimeout(()=>location.reload(),700);
});
if (sessionStorage.getItem('orbitSaveImported')) {
  sessionStorage.removeItem('orbitSaveImported');
  progressMenu.announce('Save imported','Everything now reads from the imported file');
}
const nameField=document.querySelector('#racer-name');
nameField.value=profileName;
nameField.addEventListener('input',()=>{
  profileName=nameField.value.trim().slice(0,16);
  localStorage.setItem('orbitRacerName',nameField.value.slice(0,16));
  if(race?.joined) race.shareProfile();
});
syncLook();
if(soloSkin) applySoloSkin();
const launchClassIcon=document.querySelector('.launch-class-icon');
const raceClassIcon=document.querySelector('#race-class-toggle .class-icon');
function setClassIcon(icon,ability) {
  icon.dataset.ability=ability;
  icon.querySelector('use').setAttribute('href','#class-icon-'+ability);
}
function syncClasses(){
  const index = equippedClassIndex();
  for (const button of document.querySelectorAll('.class-option')) {
    const selected=Number(button.dataset.cls)===index;
    button.classList.toggle('active',selected);
    button.setAttribute('aria-pressed',String(selected));
  }
  const preferred=classAt(soloClass);
  const equipped=classAt(index);
  const ab=equipped.ability;
  document.querySelector('#launch-class').textContent=preferred.name;
  document.querySelector('#race-class-name').textContent=equipped.name;
  setClassIcon(launchClassIcon,preferred.ability.id);
  setClassIcon(raceClassIcon,ab.id);
  // The bottom-bar hint and the pill follow whichever key the chosen class uses.
  const shot=ab.id==='portal'?'fire a portal':'drop a bomb';
  const keycap = { shift: '⇧', ' ': '␣', control: '⌃' }[ab.key] ?? ab.key;
  document.querySelector('#ability-key').textContent = keycap;
  document.querySelector('#ability-hint').textContent = ab.hold ? 'hold to '+ab.id : 'press to '+shot;
  document.querySelector('#touch-ability-hint').textContent = ab.hold ? 'HOLD ELSEWHERE' : ab.id==='portal' ? 'TAP TO FIRE PORTAL' : 'TAP TO DROP BOMB';
  const named = { shift: 'Shift', ' ': 'Space', control: 'Control' }[ab.key] ?? ab.key;
  abilityPill.title = ab.hold ? `Hold ${named} or hold the arena` : `Press ${named} or tap the arena to ${shot}`;
}
function setSoloClass(i){
  if (race?.joined && !race.canChooseClass()) return;
  soloClass=i;localStorage.setItem('orbitSnakeClass',String(i));syncClasses();
  abilityWarmupPending = true;
  if(race?.joined) race.shareProfile();
}
const classRow=document.querySelector('#snake-classes');
for(const [i,c] of CLASSES.entries()) {
  const option=document.createElement('button');
  option.type='button';option.className='map-option class-option';option.dataset.cls=i;
  const icon=launchClassIcon.cloneNode(true);
  icon.classList.remove('launch-class-icon');
  setClassIcon(icon,c.ability.id);
  const label=document.createElement('span');
  label.className='class-option-label';
  const strong=document.createElement('strong');strong.textContent=c.name;
  const small=document.createElement('small');small.textContent=c.blurb;
  const ab=document.createElement('small');ab.className='class-ability';ab.textContent=c.ability.text;
  const lines=[strong,small,ab];
  // Passives are rare, so only classes that actually have one advertise it.
  if(c.passive){const pa=document.createElement('small');pa.className='class-passive';pa.textContent=c.passive.name+' — '+c.passive.text;lines.push(pa);}
  label.append(...lines);
  const check=document.createElement('span');check.className='map-check';check.setAttribute('aria-hidden','true');check.textContent='✓';
  option.append(icon,label,check);
  option.addEventListener('click',()=>{setSoloClass(i);classDialog.close();});
  classRow.append(option);
}
const abilityPill=document.querySelector('#ability-pill');
// The portal chain lives at the edge of the screen because it is read in the
// corner of an eye: a fill that grows with every crossing, and a spark sliding
// down it while the last one's glow is still lit. A Riftwalker sees it from the
// first frame of the run, empty, so the number has somewhere to go.
const riftBar=document.querySelector('#rift-bar'),riftFill=document.querySelector('#rift-fill'),
  riftSpark=document.querySelector('#rift-spark'),riftMark=document.querySelector('#rift-mark'),
  riftCount=document.querySelector('#rift-count');
let barRift=-1;
function hideRiftBar(){ if(!riftBar.hidden){riftBar.hidden=true;barRift=-1;} }
function updateRiftBar(hidden) {
  const passive=classAt(equippedClassIndex()).passive;
  if (!passive?.window) return hideRiftBar();
  if (hidden) return hideRiftBar();
  const stack=race?.joined?raceRift:riftChain;
  const left=race?.joined?raceRiftLeft:Math.max(0,riftUntil-runTime);
  // One number carries the whole passive: the line falls from the stack's height
  // to the bottom of the track, and it lands exactly as the window closes, so
  // the lit column visibly drains away. The notch above it is what the crossings
  // earned, which is the only thing that outlives the glow.
  const level=Math.min(100,stack/passive.cap*100), drain=level*Math.min(1,left/passive.window);
  riftBar.hidden=false;
  riftBar.dataset.live=stack&&left>0?'on':'off';
  riftBar.dataset.armed=stack?'on':'off';
  riftFill.style.height=drain+'%';
  riftSpark.style.bottom=drain+'%';
  riftMark.style.bottom=level+'%';
  riftCount.textContent='+'+stack;
  // The crossing punches the number. The bar filling a step is the whole payoff,
  // so it should land like one.
  if (barRift>=0&&stack>barRift) riftCount.animate(
    [{transform:'scale(1.5)',filter:'brightness(2.2)'},{transform:'scale(1)',filter:'none'}],
    {duration:380,easing:'ease-out'});
  barRift=stack;
}
const arenaHold=document.querySelector('#arena-hold');
function holdAbility(e){
  if (paused || gameOver || (race?.joined && !race.playing)) return;
  e.preventDefault();
  const ability=classAt(equippedClassIndex()).ability;
  if (!ability.hold) { useAbility(ability); return; }
  abilityPointers.add(e.pointerId);
  try { e.currentTarget.setPointerCapture(e.pointerId); } catch {} // Keep the press if capture is unavailable.
}
function releaseAbility(){
  abilityPointers.clear();
  abilityKeyHeld=false;
}
arenaHold.addEventListener('pointerdown',holdAbility);
abilityPill.addEventListener('pointerdown',holdAbility);
for (const ev of ['pointerup','pointercancel','lostpointercapture'])
  window.addEventListener(ev,e=>abilityPointers.delete(e.pointerId),true);
arenaHold.addEventListener('contextmenu',e=>e.preventDefault());
function updateAbilityHud(){
  const hidden=!!document.querySelector('#app').dataset.screen||(race?.joined&&!race.playing);
  abilityPill.hidden=hidden;
  updateRiftBar(hidden);
  if(hidden) return;
  const ab=classAt(equippedClassIndex()).ability, beaming=ab.id==='beam';
  if (ab.id==='portal') {
    const pair=race?.joined ? racePortals.find(portals=>portals.owner===mySlot) : portalView(soloPortals,runTime);
    const cooldown=race?.joined ? racePortalCooldown : runTime<soloPortals.readyAt;
    const linked=pair?.gates.every(Boolean);
    abilityPill.dataset.state=cooldown||pair?.shot?'cool':linked?'on':'ready';
    abilityPill.querySelector('.ab-name').textContent=pair?.shot?'SHOT IN FLIGHT':linked?'PORTALS LINKED'
      : pair?.gates.some(Boolean)?'LINK SECOND':'FIRE PORTAL';
    abilityPill.querySelector('.ab-time').textContent=pair?.remaining ? pair.remaining+'s' : '';
    return;
  }
  if (!ab.hold) {
    const cooldown=Math.ceil(race?.joined ? raceBombCooldown : soloBombCooldown);
    const queued=race?.joined ? raceBombQueued : !!queuedSoloBomb;
    abilityPill.dataset.state=cooldown||queued?'cool':'ready';
    abilityPill.querySelector('.ab-name').textContent='BOMB';
    abilityPill.querySelector('.ab-time').textContent=queued ? 'Queued' : cooldown ? cooldown+'s' : '';
    return;
  }
  const active=race?.joined?(beaming?!!raceBeam:!!raceBoost):(beaming?beamOn:boostOn);
  const name=active?(beaming?'BEAMING':'BOOSTING'):ab.name.toUpperCase();
  // Held but dark means both tanks are dry. At a keyboard you learn that from the
  // speed you do not get; on a phone this pill is the only place left to say it.
  abilityPill.dataset.state=active?'on':(abilityHeld()?'dry':'ready');
  abilityPill.querySelector('.ab-name').textContent=name;
  abilityPill.querySelector('.ab-time').textContent='';
}
syncClasses();
const collarGeometry = new THREE.TorusGeometry(.38,.045,7,28);
const collarColor=(skin,map,slot)=>skinHex(map==='cube' ? slot+1 : skin);
function racerCollar(skin,map,slot) {
  const color = collarColor(skin,map,slot);
  const material = map === 'crystal' ? new THREE.MeshStandardMaterial({color})
    : new THREE.MeshBasicMaterial({color});
  const mesh=new THREE.Mesh(collarGeometry,material);
  mesh.position.z=.42;
  return mesh;
}
let localCollar;
function clearLocalCollar() {
  if (!localCollar) return;
  headRoot.remove(localCollar);
  localCollar.material.dispose();
  localCollar=null;
}
function equipLocalCollar(map) {
  clearLocalCollar();
  localCollar=racerCollar(skinOf(mySlot),map,mySlot);
  localCollar.name='local-collar';
  headRoot.add(localCollar);
}
function removePeer(peer) {
  if(peer.root!==snakeRoot) {
    // Only dispose materials the peer cloned; the detail mesh shares the
    // local head's, and disposing it used to blacken the player's own eyes.
    world.remove(peer.root);peer.geometry.dispose();peer.tint.dispose();peer.headTint.dispose();peer.collar.material.dispose();
    beamLighting.remove(peer.beamFx);
    peer.beamFx.dispose();
    peer.effects.dispose();
    if (peer.lamp) {
      peer.lamp.dispose();
      rivalLamps.splice(rivalLamps.indexOf(peer.lamp),1);
      ambience.setRivalLamps(rivalLamps);
    }
  }
}
function clearRace() {
  sparks.clear();
  bombEffects.clear();
  resetPortals(false);
  frostEffects?.clear();
  raceFrostClock=null;
  raceArenaClock=null;
  lastCubePhase=null;
  cubeClock.hidden=true;
  raceBombCooldown=0;
  raceBombQueued=false;
  raceBlastRespawn=false;
  raceRide=false;
  raceChainLeft=0;
  raceRift=raceRiftLeft=0;
  for(const peer of peers.values())removePeer(peer);
  peers.clear();
  for(const item of raceItems.values())world.remove(item);
  raceItems.clear();fruitMeshes=[];
}
function makePeer(slot) {
  let root=snakeRoot, head=headRoot, geometry=bodyGeometry, snake=state,tint,headTint,collar,lamp,effects,body,beamFx=soloBeam;
  if(slot!==mySlot) {
    root=new THREE.Group();head=headRoot.clone();geometry=createBodyGeometry(MOBILE ? 8 : 14);beamFx=makeBeam();
    equipHeadCosmetic(head,cosmeticOf(slot));
    const dark=MAPS[currentMap].dark, skin=skinOf(slot);
    beamFx.tint(skinHex(skin)); // a rival's fire is recognisably theirs
    tint=racerSkin(bodyMaterial,skin,false,dark);
    headTint=racerSkin(headMaterial,skin,true,dark);
    swapHeadSkin(head,raceHeadSkin,headTint);
    effects=createPowerFx(world);
    collar=racerCollar(skin,currentMap,slot);
    if(localCollar)head.remove(head.getObjectByName('local-collar'));
    head.add(collar);
    body=new THREE.Mesh(geometry,tint);body.frustumCulled=false;
    if (currentMap === 'crystal') {
      body.receiveShadow = true;
      head.traverse(part=>{if(part.isMesh)part.receiveShadow=true;});
      lamp = createRivalCaveLamp(scene,head,skinHex(skin));
      rivalLamps.push(lamp);
      ambience.setRivalLamps(rivalLamps);
    }
    root.add(head,body);world.add(root);
    abilityWarmupPending = true;
    snake={position:new THREE.Vector3(),direction:new THREE.Vector3(),length:5,trail:[],rider:createPetRider(root)};
    snake.rider.equip(petOf(slot));
  }
  return {root,head,geometry,body,snake,tint,target:new THREE.Vector3(),facing:new THREE.Vector3(),life:-1,headTint,collar,lamp,effects,effect:null,beam:0,beamFx};
}
function reskinRace() {
  // A roster change between matches: rebuild every racer material from the
  // players' chosen skins. Never called mid-race, so the "lock" holds.
  if(!race?.joined) return;
  const dark=MAPS[currentMap].dark, mine=skinOf(mySlot);
  equipHeadCosmetic(headRoot,cosmeticOf(mySlot));
  state.rider.equip(petOf(mySlot));
  swapHeadSkin(headRoot,raceHeadSkin,headMaterial);
  raceHeadSkin.dispose();raceBodySkin.dispose();
  raceHeadSkin=racerSkin(headMaterial,mine,true,dark);
  raceBodySkin=racerSkin(bodyMaterial,mine,false,dark);
  swapHeadSkin(headRoot,headMaterial,raceHeadSkin);
  bodyMesh.material=raceBodySkin;
  if(localCollar)localCollar.material.color.setHex(collarColor(mine,currentMap,mySlot));
  soloBeam.tint(skinHex(mine));
  document.querySelector('#status-text').textContent=nameOf(mySlot);
  for(const [slot,peer] of peers) {
    if(peer.root===snakeRoot) continue;
    equipHeadCosmetic(peer.head,cosmeticOf(slot));
    peer.snake.rider.equip(petOf(slot));
    const skin=skinOf(slot);
    const tint=racerSkin(bodyMaterial,skin,false,dark), headTint=racerSkin(headMaterial,skin,true,dark);
    swapHeadSkin(peer.head,peer.headTint,headTint);
    if(peer.body)peer.body.material=tint;else peer.geometry.material=tint;
    peer.tint.dispose();peer.headTint.dispose();
    peer.tint=tint;peer.headTint=headTint;
    if(peer.collar)peer.collar.material.color.setHex(collarColor(skin,currentMap,slot));
    peer.beamFx.tint(skinHex(skin));
  }
}
function raceItem(item) {
  let mesh=raceItems.get(item.id);
  if(!mesh) {
    const template=(currentMap === 'crystal' ? caveBoosts : boosts)[item.kind]
      || raceFruitModels[item.kind];
    if (!template) return;
    mesh=template.clone();
    mesh.userData.kind = item.kind;
    mesh.userData.raceTarget = new THREE.Vector3();
    mesh.traverse(part=>{ if(part.isMesh)part.receiveShadow=currentMap === 'crystal'; });
    world.add(mesh);raceItems.set(item.id,mesh);
    if(!boosts[item.kind])fruitMeshes.push(mesh);
  }
  mesh.position.set(item.x,item.y,item.z);
  mesh.userData.raceTarget.copy(mesh.position);
  mesh.userData.pulling = false;
}
function removeRaceItem(id) {
  const mesh = raceItems.get(id);
  if (!mesh) return;
  world.remove(mesh);
  raceItems.delete(id);
  fruitMeshes = fruitMeshes.filter(fruit=>fruit!==mesh);
  if (markedFruit===mesh) markedFruit=null;
  bearingTime=1;
}
function drawRace(dt) {
  runTime+=dt;
  const half=cubeScenery ? cubeState(arenaTime()).half : undefined;
  if (half!==undefined && soloWall && slideWall(soloWall.plan,half)) {
    soloWall.mesh.place(soloWall.plan);
    if (soloWall.plan.open) tunnelApertures.set(soloWall.plan);
  }
  const alpha=1-Math.exp(-dt*22);
  for(const peer of peers.values()) {
    const {snake,head,root,geometry}=peer;
    snake.position.lerp(peer.target,alpha);snake.direction.lerp(peer.facing,alpha).normalize();
    if (half!==undefined && !peer.riding) {
      slideIntoCube(snake.position,half-.44);
      slideCubeTrail(snake.trail,half);
    }
    root.position.copy(snake.position);
    head.quaternion.setFromUnitVectors(forward,snake.direction);
    updateSnakeBody(snake,geometry);
    peer.lamp?.aim(snake.position,snake.direction);
    peer.effects?.update(fxTime,snake.position,snake.direction,peer.effect,peer.boost);
    peer.beamFx.aim(fxTime,snake.position,snake.direction,!!peer.beam,dt);
  }
  for (const mesh of raceItems.values()) {
    mesh.position.lerp(mesh.userData.raceTarget,alpha);
    if (half!==undefined) slideIntoCube(mesh.position,half-CUBE_FRUIT_CLEARANCE);
    mesh.rotation.y+=dt*(mesh.userData.pulling ? 3.4 : .7);
  }
  chase(dt,half);updateBearing(dt);
}
race=setupRooms({
  pause:pauseForMenu,
  map:()=>currentMap,
  layoutSeed:()=>layoutSeed,
  roomHabitat(map){
    document.querySelector('#race-habitat-name').textContent=MAPS[map].title;
    document.querySelector('#race-habitat-thumb').className='map-thumb '+map+'-thumb';
  },
  input:()=>mixer.open?[0,0,0]:[...axes(), abilityHeld()?1:0], // live axis read for timer-driven steer packets
  join(map,slot,mode,seed){
    delete app.dataset.screen;
    soloBeam.reset();
    mySlot=slot; gameOver=false;paused=false; // race motion gates on race.joined; a stale 'paused' here would deafen mouse/joystick steering for the whole race
    raceProfiles.clear(); // the new room's roster arrives with its first lobby
    document.querySelector('.status-pill').classList.remove('paused');
    soloArena={map:currentMap,seed:layoutSeed};
    clearSoloSkin(); // race skins clone the base materials, so solo tints must come off first
    equipLocalCollar(map);
    raceHeadSkin=racerSkin(headMaterial,skinOf(slot),true,MAPS[map].dark);
    raceBodySkin=racerSkin(bodyMaterial,skinOf(slot),false,MAPS[map].dark);
    swapHeadSkin(headRoot,headMaterial,raceHeadSkin);
    bodyMesh.material=raceBodySkin;
    document.body.classList.add('racing');document.querySelector('#message').classList.remove('show');
    document.querySelector('#mode').textContent=MODE_NAMES[mode].toUpperCase();document.querySelector('#status-text').textContent=nameOf(slot);
    buildMap(map,seed);
  },
  finish(won){
    app.dataset.screen = 'results';
    raceRide=false;
    soloWall?.mesh.saddled(false);
    cubeClock.hidden=true;
    sound.cue(won?'win':'finish');
    sparks.clear();
    bombEffects.clear();
    releaseAbility();
    frostEffects?.clear();
    soloEffect=null;effectHud(null,0);
    for(const peer of peers.values()) {
      peer.effect=null;
      peer.effects?.update(fxTime,peer.snake.position,peer.snake.direction,null);
      peer.beamFx.reset();
    }
    raceBeam=0;
  },
  start(map,seed){
    delete app.dataset.screen;
    wardrobe.close();
    classDialog.close();
    habitatDialog.close();
    clearRace();
    if (map!==currentMap || seed!==layoutSeed) {
      equipLocalCollar(map);
      buildMap(map,seed);
      textureLoader.settled(1800).then(()=>{
        if (race?.countingDown && currentMap===map && layoutSeed===seed) animate.lastDraw=undefined;
      });
    }
    keyboard.clear();releaseJoy();releaseAbility();
    soloEffect=null;setScore(0);runTime=0;effectHud(null,0);reskinRace();
    raceBoost=0;raceBeam=0;boostOn=false;beamOn=false;soloBeam.reset();
    bearingTime=1;
    updateAbilityHud();
  },
  go(mode){
    sound.cue('start');
    showToast((mode==='deathsnake'?'Survive the first crash':'First to 100')+' · '+nameOf(mySlot));
  },
  members(slots){ for(const [slot,peer] of peers)if(!slots.includes(slot)){removePeer(peer);peers.delete(slot);}},
  profiles(entries,apply){
    for(const entry of entries)if(Number.isInteger(entry?.slot))raceProfiles.set(entry.slot,entry);
    syncClasses();
    if(apply) {
      reskinRace(); // between matches only; rooms.js withholds this mid-race
      abilityWarmupPending = true;
    } else {
      // A reconnect uses the gear and pet locked in for that round.
      equipHeadCosmetic(headRoot,cosmeticOf(mySlot));
      state.rider.equip(petOf(mySlot));
    }
  },
  profile(){ return { name:profileName, skin:soloSkin, cls:soloClass, cosmetic:progression.equipped, pet:progression.equippedPet }; },
  pirateCredits:()=>progression.pirateCredits,
  pirateProgress(series,total) {
    const achievement=progression.recordPirateCredits(series,total);
    if (achievement) {
      progressMenu.announce(achievement.name,COSMETICS[achievement.reward].name+' unlocked');
      sound.cue('unlock');
    }
  },
  racerName:slot=>nameOf(slot),
  ability(slot,id){ if(slot!==mySlot)showToast(nameOf(slot)+' · '+id+'!'); },
  portals(views){
    const previous=racePortals.find(pair=>pair.owner===mySlot);
    const current=views.find(pair=>pair.owner===mySlot);
    if (current?.shot && current.shot.id!==previous?.shot?.id) sound.cue('portal-cast');
    racePortals=views;
  },
  portalImpact(impact){portalImpact(impact,impact.slot===mySlot);},
  portalTransit({slot,life,transit,rift}){
    const peer=peers.get(slot);
    if (!peer || peer.life!==life) return;
    rememberTransit(peer.snake,transit);
    peer.target.copy(peer.snake.position);
    peer.facing.copy(peer.snake.direction);
    portalTravelFeedback(slot===mySlot,transit);
    if (rift&&slot===mySlot) sound.cue('rift-chain',rift);
  },
  // Somebody took the slide. The sim owns where they went - this is the flash at
  // the mouth, the whoosh, and the note that they are somewhere else now.
  tunnel({slot,at}){
    sparks.burst(at,'portal',1.6);
    if (slot===mySlot) { raceRide = true; camera.position.copy(state.position); chase(.3); }
    if (slot===mySlot || state.position.distanceTo(at)<30) sound.cue('slide');
    if (slot!==mySlot) showToast(nameOf(slot)+' took the tunnel');
  },
  bombs(charges){ bombEffects.charges(charges,state.position); },
  // The sim owns the wall: this is where a client learns somebody's bomb took the
  // face off, and where the stones go back on for the next round.
  secrets(states) {
    if (!soloWall) return;
    if (states[0]) openSecretWall(soloWall);
    else sealSecretWall(soloWall);
  },
  bombBlast(bomb,victims,slot){
    showBlast(bomb);
    const impact=victims.find(victim=>victim.slot===slot);
    if (impact) {
      blastFeedback(impact);
      raceBlastRespawn ||= impact.fatal;
    }
  },
  bombBlocked(){ showToast('Move away from the terrain to queue a bomb'); },
  frostImpact,
  items(items){
    const active = new Set(items.map(item=>item.id));
    for (const id of raceItems.keys()) if (!active.has(id)) removeRaceItem(id);
    items.forEach(raceItem);
  },
  // A new drop gets a mesh. When Cinders moves an existing starfruit,
  // drawRace glides it towards the updated position.
  drop(item){
    const mesh = raceItems.get(item.id);
    if (item.kind===SUPERFRUIT) {
      raceItem(item);
      bearingTime=1;
      showToast(mesh ? 'Superfruit moved' : 'Superfruit has appeared');
      return;
    }
    if (!mesh) return raceItem(item);
    mesh.userData.raceTarget.set(item.x, item.y, item.z);
    mesh.userData.pulling = false;
  },
  pickup(msg,slot){
    const item=raceItems.get(msg.item.id);
    if (msg.kind===SUPERFRUIT) {
      const local = msg.slot===slot;
      harvestFeedback(msg.collectedAt || msg.item,SUPERFRUIT,peers.get(msg.slot)?.snake,local);
      removeRaceItem(msg.item.id);
      const gain = msg.lengthGain ? '+'+msg.lengthGain+' segments' : 'Max length';
      showToast(local ? 'Superfruit · '+gain : nameOf(msg.slot)+' collected the Superfruit');
      return;
    }
    const chainStep=Math.min(Math.max((msg.chain||0)-1,0),3);
    if (msg.kind===CAKE) {
      // A cake is the one thing on the board that is not scattered back out: it
      // belongs to the alcove, and the sim drops the next one there on its own.
      const local = msg.slot===slot;
      if (item) harvestFeedback(msg.collectedAt || item.position,CAKE,peers.get(msg.slot)?.snake,local,chainStep);
      removeRaceItem(msg.item.id);
      showToast(local ? 'Fruit cake  +'+msg.points+(msg.lengthGain?' · +'+msg.lengthGain+' segments':'')
        +(msg.rift?' · rift +'+msg.rift:'')
        : nameOf(msg.slot)+' found the fruit cake');
      return;
    }
    // The cue table is named after the fruit rather than the engine's kind, and the
    // golden one is "star" on the wire and "starfruit" to the sound: passing the
    // kind straight through is how eating one in a room ended up silent.
    if(item)harvestFeedback(msg.collectedAt || item.position,msg.kind === STAR ? 'starfruit' : msg.kind,peers.get(msg.slot)?.snake,msg.slot===slot,chainStep);
    if(msg.rift&&msg.slot===slot&&item)sparks.burst(msg.collectedAt||item.position,'portal',1.5);
    raceItem(msg.item);
    if(msg.slot===slot)showToast((msg.chain>1?msg.chain+'-fruit chain  +'+msg.points:(EFFECTS[msg.kind]?.name || '+'+msg.points))
      +(msg.rift?' · rift +'+msg.rift:''));
  },
  frame(players,slot,fruitMoves=[],frost,habitatTime){
    if (frostEffects && frost) raceFrostClock={time:frost[0],spent:frost[1],arrived:performance.now()};
    if ((movingHit || tombScenery || cubeScenery) && Number.isFinite(habitatTime)) raceArenaClock={time:habitatTime,arrived:performance.now()};
    for(const {id,x,y,z,pulling} of fruitMoves){
      const mesh=raceItems.get(id);
      if(!mesh)continue;
      mesh.userData.raceTarget.set(x,y,z);
      mesh.userData.pulling=pulling;
    }
    for(const p of players){
      if(!peers.has(p.slot))peers.set(p.slot,makePeer(p.slot));
      const peer=peers.get(p.slot),snake=peer.snake;
      if (peer.life === p.life && snake.trail[0].distanceToSquared(peer.target) >= .32**2)
        pushTrailSample(snake.trail,peer.target,peer.riding);
      peer.target.set(p.x,p.y,p.z);
      peer.facing.set(Math.sin(p.yaw)*Math.cos(p.pitch),Math.sin(p.pitch),-Math.cos(p.yaw)*Math.cos(p.pitch));
      if(peer.life!==p.life){
        peer.beamFx.reset();
        if(peer.life>=0) {
          sparks.burst(snake.position,'collision');
          if(p.slot===slot){
            if (!raceBlastRespawn) { sound.cue('collision');showToast('Collision · Respawn'); }
            raceBlastRespawn=false;
          }
        }
        snake.growthAt=-Infinity;
        peer.life=p.life;snake.position.copy(peer.target);snake.direction.copy(peer.facing);
        const restored=p.portalTrail?.map(([x,y,z,gates,tunnel])=>{
          const sample=new THREE.Vector3(x/100,y/100,z/100);
          if (gates) {sample.portalBreak=true;sample.portalGates=gates;}
          if (tunnel) sample.tunnel=true;
          return sample;
        }) ?? [];
        if (restored.length) {
          const oldest=restored.at(-1);
          while (restored.length<TRAIL_SAMPLES) restored.push(oldest.clone());
          snake.trail=restored;
        } else snake.trail=Array.from({length:TRAIL_SAMPLES},(_,i)=>peer.target.clone().addScaledVector(peer.facing,-i*.32));
        if(p.slot===slot)camera.position.copy(peer.target).addScaledVector(peer.facing,-7.5).y+=2.9;
      }
      peer.effect=p.effect || null;
      peer.boost=p.boost||0;
      peer.beam=p.beam||0;
      peer.riding = Boolean(p.slide);
      if (p.slot === slot) raceRide = peer.riding;
      snake.length=p.length ?? Math.min(MAX_LENGTH,5+p.catches*2);
      // A compact record of the authoritative sim, for live QA probes: the HUD
      // only shows the local row, and geometry like a class beam can only be
      // checked against the poses the engine actually ran for everybody.
      if (QA_RECORD) (window.__orbitLast ??= new Map()).set(p.slot, { s: p.slot,
        x: +p.x.toFixed(2), y: +p.y.toFixed(2), z: +p.z.toFixed(2),
        w: +p.yaw.toFixed(3), q: +p.pitch.toFixed(3), n: p.length, c: p.catches,
        k: p.score, b: p.boost || 0, m: p.beam || 0 });
      if(p.slot===slot){
        if(score!==p.score)setScore(p.score);
        const length=String(snake.length).padStart(2,'0');
        if(document.querySelector('#length').textContent!==length)document.querySelector('#length').textContent=length;
        soloEffect=p.effect||null;effectTime=p.remaining||0; // server-driven, also feeds the power FX
        effectHud(p.effect,p.remaining);
        raceBoost=p.boost||0;raceBeam=p.beam||0;
        raceBombCooldown=p.cd||0;
        raceBombQueued=!!p.bombQueued;
        racePortalCooldown=p.portalCd||0;
        raceChainLeft=p.chainLeft||0;
        raceRift=p.rift||0;raceRiftLeft=p.riftLeft||0;
      }
    }
    if (QA_RECORD) {
      (window.__orbitFrames ??= []).push([...(window.__orbitLast?.values() ?? [])]);
      if (window.__orbitFrames.length > 1200) window.__orbitFrames.splice(0, 400);
    }
    if (race.countingDown) {
      drawRace(0);
      animate.lastDraw=undefined;
    }
  },
  leave(){
    classDialog.close();
    habitatDialog.close();
    clearRace();
    raceBoost=0;raceBeam=0;boostOn=false;beamOn=false;soloBeam.reset();
    swapHeadSkin(headRoot,raceHeadSkin,headMaterial);
    bodyMesh.material=bodyMaterial;
    raceHeadSkin.dispose();raceBodySkin.dispose();
    const {map,seed}=soloArena;
    clearLocalCollar();
    document.body.classList.remove('racing');document.querySelector('#mode').textContent='SOLO RUN';
    showTitle(map,seed);
    syncClasses();
    applySoloCosmetic(progression.equipped);
    applySoloPet(progression.equippedPet);
  }
});
function applySoloPreview() {
  if (!PREVIEW_RUN) return;
  if (params.get('beasts') && MAPS[currentMap].enemy) {
    for (const offset of [[6,1,-7],[-7,3,-5],[3,2,10]])
      addPatrol({position:state.position.clone().add(new THREE.Vector3(...offset))});
  }
  const effect=params.get('fx');
  if (Object.hasOwn(EFFECTS,effect)) {soloEffect=effect;effectTime=999;}
  const length=Math.round(Number(params.get('len'))||0);
  if (length>START_LENGTH && length<=MAX_LENGTH) {
    state.length=length;
    document.querySelector('#length').textContent=String(length);
  }
  const purse=Math.round(Number(params.get('score'))||0);
  if (purse>0) setScore(purse);
  updateSnake(0,0);
}

async function finishWarmup() {
  const gl = renderer.getContext();
  const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);
  if (!fence) return;
  gl.flush();
  const deadline = performance.now()+30000;
  try {
    while (gl.clientWaitSync(fence,0,0)===gl.TIMEOUT_EXPIRED && performance.now()<deadline) {
      await nextFrame();
    }
  } finally {
    gl.deleteSync(fence);
  }
}

async function prepareGame(initialMap) {
  const habitats = Object.keys(MAPS).filter(map=>map!==initialMap);
  habitats.push(initialMap);
  startupProgress.max = 1+habitats.length;
  startupProgress.value = 0;
  startupStatus.textContent = 'Loading images…';

  // Start every request together and let a slow or failed image finish on its
  // own if the startup window expires.
  let showDownload = true;
  void textureLoader.preload(imageURLs,(done,total)=>{
    if (showDownload) startupProgress.value = done/total;
  });
  try {
    await textureLoader.settled(8000);
    showDownload = false;
    startupProgress.value = 1;
    // Submit representative draws at thumbnail size to warm the GPU
    // without filling a full-size framebuffer for each habitat.
    renderer.setSize(64,64,false);
    composer?.setSize(64,64);
    // A new arena can render with standard, spill-light and portal-preview
    // lighting. Compile those variants on the same renderer used by gameplay.
    const samples = new THREE.Group();
    const coloredBody = bodyMesh.clone();
    coloredBody.material=racerSkin(bodyMaterial,1,false,false);
    const classicHead = new THREE.Group();
    buildSnakeHead(classicHead,headMaterial);
    const coloredHead = classicHead.clone();
    const tintedHead = racerSkin(headMaterial,1,true,false);
    swapHeadSkin(coloredHead,headMaterial,tintedHead);
    samples.add(classicHead,coloredBody,coloredHead,...Object.values(raceFruitModels).map(model=>model.clone()));
    samples.visible = false;
    samples.name = 'Startup render samples';
    world.add(samples);
    startupMaterials.add(coloredBody.material);
    startupMaterials.add(tintedHead);
    try {
      for (const [index,map] of habitats.entries()) {
        startupStatus.textContent = `Preparing ${MAPS[map].title}…`;
        await nextFrame();
        await nextFrame(); // Paint the updated status before building geometry.
        buildMap(map,0,startupMaterials,true);
        samples.traverse(part=>{if (part.isMesh) part.receiveShadow = !!MAPS[map].dark;});
        if (map!=='cube') addPatrol(fruitMeshes.at(-1));
        else renderer.initTexture(surface('cube-plate',1,1));
        if (MAPS[map].dark || map===initialMap || map==='cube' || (map==='reef' && waterPass)) {
          const culledCasters = [];
          world.traverse(object=>{
            if (object.castShadow && object.frustumCulled) {
              object.frustumCulled = false;
              culledCasters.push(object);
            }
          });
          try { drawArena(performance.now(),0,true,false); }
          finally { for (const caster of culledCasters) caster.frustumCulled = true; }
        }
        const target = renderer.getRenderTarget();
        try {
          renderer.setRenderTarget(composer?.readBuffer ?? null);
          if (renderer.extensions.has('KHR_parallel_shader_compile')) await renderer.compileAsync(scene,camera);
          else renderer.compile(scene,camera);
        } finally {
          renderer.setRenderTarget(target);
        }
        warmAbilityPrograms(true);
        // Upload shared fruit and glyph images that may be outside the
        // opening camera or hidden from the cavern flashlight.
        for (const group of [samples,letterPickups?.root]) group?.traverse(part=>{
          const texture=part.material?.map;
          if (texture?.image) renderer.initTexture(texture);
        });
        preparedHabitats.add(map);
        startupProgress.value = 2+index;
      }
      startupProgress.removeAttribute('value');
      startupStatus.textContent = 'Finishing graphics…';
      await finishWarmup();
    } finally {
      samples.removeFromParent();
      const sampleGeometries = new Set();
      classicHead.traverse(part=>{if (part.isMesh) sampleGeometries.add(part.geometry);});
      for (const geometry of sampleGeometries) geometry.dispose();
      clearMap(startupMaterials);
    }
  } catch (error) {
    console.warn('Some startup shaders could not be prepared',error);
  } finally {
    showDownload = false;
    keyboard.clear();
    releaseJoy();
    releaseAbility();
    showTitle(initialMap);
    setRenderScale();
    renderer.setSize(innerWidth,innerHeight);
    composer?.setSize(innerWidth,innerHeight);
    animate.last = undefined;
    startupLoading.hidden = true;
    app.inert = false;
    race.openInvite();
    if (params.get('run') && !params.get('room') && params.get('pvp')!=='cube') startSoloRun(initialMap);
  }
}

const requestedMap=params.get('map');
const initialMap=Object.hasOwn(MAPS,requestedMap) ? requestedMap : 'reef';
showTitle(initialMap);
animate(0);
prepareGame(initialMap);
