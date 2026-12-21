import * as THREE from 'three';
import { createCityBoundary } from './city-boundary.js';
import { createArenaBackdrop, createLightPools } from './arena-backdrop.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildVehicle, buildWheel, vehicleTrim } from './city-vehicles.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { PORTAL_DETAIL_LAYER } from './portal-camera.js';
import { CITY_BINS, CITY_BOUNDS, CITY_BRIDGE, CITY_BUILDINGS, CITY_CARS, CITY_DUMPSTERS,
  CITY_ROAD, cityCarZ, trafficApproaches } from './city-rules.js';

const floor=CITY_BOUNDS.floor;
const solid=(color,settings={})=>new THREE.MeshStandardMaterial({color,roughness:.78,...settings});
const detail=(x,y,z,w,h,d,color)=>({x,y,z,w,h,d,color});

function cityWall() {
  const material=solid(0xffffff,{roughness:.89});
  material.onBeforeCompile=shader=>{
    shader.vertexShader=shader.vertexShader.replace('#include <common>',`#include <common>
      varying vec3 wallPoint, wallNormal;`).replace('#include <begin_vertex>',`#include <begin_vertex>
      wallPoint=(instanceMatrix*vec4(position,1.)).xyz;wallNormal=normal;`);
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>',`#include <common>
      varying vec3 wallPoint, wallNormal;`).replace('#include <color_fragment>',`#include <color_fragment>
      vec3 n=abs(normalize(wallNormal));
      vec2 p=vec2(n.x>n.z?wallPoint.z:wallPoint.x,n.y>.7?wallPoint.z:wallPoint.y);
      vec2 brick=p/vec2(.94,.42);
      brick.x+=.5*mod(floor(brick.y),2.);
      vec2 edge=abs(fract(brick)-.5);
      float mortar=smoothstep(.448,.484,max(edge.x,edge.y));
      float variance=fract(sin(dot(floor(brick),vec2(19.31,44.87)))*43758.54);
      float streaks=.93+.07*sin(p.x*4.9+sin(p.x*13.3)*.22+p.y*.31);
      diffuseColor.rgb*=mix((.75+.34*variance)*streaks,.58,mortar*(1.-smoothstep(.18,.55,fwidth(brick.x))));
      diffuseColor.rgb*=.72+.28*smoothstep(-14.,3.,wallPoint.y);
    `);
  };
  return material;
}

function pavement() {
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=256;
  const ctx=canvas.getContext('2d');
  const image=ctx.createImageData(256,256);
  let seed=4913;
  for (let y=0;y<256;y++) for (let x=0;x<256;x++) {
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const roll=2*Math.PI/256;
    const wear=17*Math.sin(x*roll*2+Math.sin(y*roll*3)*.6)*Math.cos(y*roll*2);
    const grain=160+wear+((seed>>>25)&63);
    const i=(y*256+x)*4;
    image.data[i]=grain;image.data[i+1]=grain;image.data[i+2]=grain;image.data[i+3]=255;
  }
  ctx.putImageData(image,0,0);
  const map=new THREE.CanvasTexture(canvas);
  map.colorSpace=THREE.SRGBColorSpace;
  map.wrapS=map.wrapT=THREE.RepeatWrapping;
  map.repeat.set(23,30);
  const material=solid(0x434450,{map,roughness:.57,metalness:.07});
  material.userData.ownsMap=true;
  return material;
}

function storefrontSigns() {
  const canvas=document.createElement('canvas');
  canvas.width=512;canvas.height=512;
  const ctx=canvas.getContext('2d');
  const signs=[];
  for (const [i,building] of CITY_BUILDINGS.entries()) {
    const y=(i%4)*128, x=Math.floor(i/4)*256;
    const tint='#'+building.neon.toString(16).padStart(6,'0');
    ctx.fillStyle='#202226';ctx.fillRect(x+2,y+2,252,124);
    ctx.strokeStyle=tint;ctx.lineWidth=2;ctx.strokeRect(x+7,y+13,242,102);
    ctx.font='800 43px system-ui, sans-serif';ctx.textBaseline='middle';ctx.textAlign='center';
    ctx.shadowBlur=8;ctx.shadowColor=tint;ctx.fillStyle=tint;ctx.fillText(building.sign,x+128,y+64);
    ctx.shadowBlur=0;
    const side=Math.sign(building.x);
    const sign=new THREE.PlaneGeometry(5.8,1.63).rotateY(-side*Math.PI/2)
      .translate(building.x-side*(building.width/2+.22),-7.65,building.z+1.0);
    const uv=sign.attributes.uv;
    for (let j=0;j<uv.count;j++) uv.setXY(j,(x+3+uv.getX(j)*250)/512,1-(y+3+(1-uv.getY(j))*122)/512);
    signs.push(sign);
  }
  const map=new THREE.CanvasTexture(canvas);
  map.colorSpace=THREE.SRGBColorSpace;
  const material=new THREE.MeshBasicMaterial({map});
  material.userData.ownsMap=true;
  const mesh=new THREE.Mesh(mergeGeometries(signs),material);
  mesh.name='Neon shop signs';
  signs.forEach(sign=>sign.dispose());
  return mesh;
}

export function createCityScenery(mobile,reducedMotion,panorama,openings) {
  const root=new THREE.Group();
  root.name='City street and alleys';
  const boundary=createCityBoundary(reducedMotion);
  root.add(boundary.root);
  const dummy=new THREE.Object3D(), tint=new THREE.Color();
  function batch(name,geometry,material,entries,parent=root) {
    const mesh=new THREE.InstancedMesh(geometry,material,entries.length);
    mesh.name=name;
    entries.forEach(({x,y,z,w,h,d,color,yaw=0,roll=0},index)=>{
      dummy.position.set(x,y,z);dummy.rotation.set(0,yaw,roll);dummy.scale.set(w,h,d);dummy.updateMatrix();
      mesh.setMatrixAt(index,dummy.matrix);
      if (color!==undefined) mesh.setColorAt(index,tint.set(color));
    });
    parent.add(mesh);
    return mesh;
  }
  root.add(createArenaBackdrop('After Hours skyline panorama',panorama,{heading:.65,horizon:.35,exposure:.92}));
  const ground=new THREE.Mesh(new THREE.PlaneGeometry(146,174).rotateX(-Math.PI/2),pavement());
  ground.position.y=floor-.01;
  root.add(ground);

  const concrete=[], buildings=[], trim=[], windows=[], lamps=[], roofStuff=[], pipes=[], piles=[];
  const roadMarks=[], pools=[], puddles=[];
  for (const side of [-1,1]) {
    concrete.push(detail(side*18.4,floor+.069,0,19.6,.15,73,0x6a6c72));
    concrete.push(detail(side*(CITY_ROAD.halfWidth+1),floor+.16,0,.28,.28,72,0xb39b86));
    roadMarks.push(detail(side*(CITY_ROAD.halfWidth-.3),floor+.024,0,.11,.02,68,0xaaa18f));
    for (const z of [-23,-12,12,23]) {
      const x=side*10.35;
      pipes.push(detail(x,-10.53,z,.21,4.9,.21,0x4b4e59));
      const arm=detail(x-side*.62,-8.13,z,1.55,.11,.11,0x434651);
      arm.roll=-side*.075;
      trim.push(arm,detail(x-side*1.32,-8.14,z,.73,.18,.4,0x343e4a));
      lamps.push(detail(x-side*1.32,-8.254,z,.62,.045,.31,0xffdfa0));
      pools.push({x:x-side*4.1,y:floor+.052,z,width:11,depth:10,color:0xffb35d,intensity:.30});
      pools.push({x:x+side*.93,y:floor+.153,z,width:5,depth:7,color:0xffc884,intensity:.26});
      puddles.push({x:side*5.4,z:z+(side>0?1.7:-1.3),width:1.25,depth:2.65});
    }
    for (const z of [-27.4,-5.2,8.4,24.4]) {
      const x=side*7.72;
      roadMarks.push(detail(x,floor+.014,z,.64,.025,.86,0x232932));
      for (let i=-2;i<=2;i++) roadMarks.push(detail(x,floor+.029,z+i*.13,.54,.012,.043,0x58616a));
    }
    for (const z of [-28,-2,18,28]){
      roadMarks.push(detail(side*8.11,floor+.031,z,.13,.026,2.3,0xb6a586));
    }
  }
  for (let z=-32;z<=32;z+=4.4) {
    roadMarks.push(detail(-.13,floor+.016,z,.105,.023,2.36,0xd6a858),detail(.13,floor+.016,z,.105,.023,2.36,0xd6a858));
  }
  for (const side of [-1,1]) {
    concrete.push(detail(-14,floor+.069,side*59,11,.15,44,0x565964));
    concrete.push(detail(14,floor+.069,side*59,11,.15,44,0x565964));
    for (let z=39;z<82;z+=4.4) roadMarks.push(detail(0,floor+.016,side*z,.18,.023,2.3,0xc69b63));
  }
  for (const z of CITY_ROAD.crossings) {
    for (let x=-7.57;x<=7.6;x+=1.09) roadMarks.push(detail(x,floor+.022,z,.55,.024,2.20,0xd4cbc0));
  }
  for (const building of CITY_BUILDINGS) {
    const {x,z,width,depth,height,wall,neon}=building;
    const side=Math.sign(x), top=floor+height, street=x-side*width/2;
    buildings.push(detail(x,floor+height/2,z,width,height,depth,wall));
    trim.push(detail(x,top-.04,z,width+.26,.24,depth+.27,building.trim));
    trim.push(detail(street-side*.04,-9.45,z,.13,.34,depth,building.trim));
    trim.push(detail(street-side*.06,-11.55,z,.18,2.35,depth-.64,0x272731));
    pools.push({x:street-side*1.16,y:floor+.153,z:z+1,width:5.75,depth:7.2,color:neon,intensity:.40});
    pools.push({x:side*6.7,y:floor+.052,z:z+1.2,width:3.8,depth:7.8,color:neon,intensity:.32});
    puddles.push({x:side*7.09,z:z+1.7,width:1.42,depth:2.2});
    lamps.push(detail(street-side*.117,-9.91,z,.045,.093,5.28,neon));
    for (let row=0;floor+4.95+row*2.48<top-1.0;row++) {
      const y=floor+4.95+row*2.48;
      for (let column=0;column<5;column++) {
        const zz=z+(column-2)*depth/5.5;
        const color=(row*13+column*7+Math.round(z))%5===0 ? 0xc89668 : 0x25394e;
        windows.push(detail(street-side*.051,y,zz,.102,1.28,1.28,color));
        trim.push(detail(street-side*.115,y-.655,zz,.17,.12,1.49,building.trim));
        if (!mobile) trim.push(detail(street-side*.111,y,zz,.057,1.27,.085,building.trim));
      }
      for (const face of [-1,1]) for (let column=0;column<4;column++) {
        const xx=x+(column-1.5)*width/4.4;
        const color=(row+column+(face+1))%5===2 ? 0xc7a074 : 0x2a394d;
        windows.push(detail(xx,y,z+face*(depth/2+.04),1.17,1.24,.082,color));
      }
    }
    for (let column=0;column<4;column++) {
      const zz=z+(column-1.5)*3.14;
      windows.push(detail(street-side*.144,-11.37,zz,.127,1.83,2.59,column===2?0xc29b74:0x708d83));
      trim.push(detail(street-side*.223,-11.38,zz,.095,1.93,.07,0x343943));
      trim.push(detail(street-side*.225,-11.77,zz,.105,.075,2.65,building.trim));
      if (column===2) lamps.push(detail(street-side*.259,-11.68,zz+.23,.09,.055,.065,neon));
    }
    const kioskZ=z-5.64;
    trim.push(detail(street-side*.20,-11.82,kioskZ,.34,1.48,.82,0x292c42));
    lamps.push(detail(street-side*.38,-11.65,kioskZ,.025,.72,.55,neon));
    trim.push(detail(street-side*.40,-12.15,kioskZ,.062,.08,.55,0x566575));
    for (let i=0;i<9;i++) {
      const stripe=detail(street-side*.67,-9.88,z+(i-4)*.60,1.22,.135,.585,i%2?neon:0xd2c2a6);
      stripe.roll=-side*.20;
      trim.push(stripe);
    }
    roofStuff.push(detail(x+1,top+.56,z-.5,2.7,1.16,2.35,0x666d77));
    roofStuff.push(detail(x+1,top+1.17,z-.5,2.84,.11,2.42,0xa9a1a0));
    for (let i=0;i<6;i++) {
      roofStuff.push(detail(x+.76+(i-2.5)*.32,top+1.232,z-.5,.081,.028,1.81,0x3b4652));
    }
    roofStuff.push(detail(x-side*2.4,top+.23,z+depth*.26,1.08,.5,2.7,0x646c78));
    pipes.push(detail(x-side*2.4,top+.49,z+depth*.26,.13,.12,2.7,0x92a0b2));
    pipes.push(detail(x+width*.29,top+1.47,z-depth*.25,.145,2.84,.145,0x555f72));
    // Narrow fire-escape landings and a ladder on the side facing the alley.
    const escapeX=street+side*2.42, escapeZ=z+depth/2+.37;
    for (let y=floor+4.5;y<top-1.75;y+=3.3) {
      trim.push(detail(escapeX,y,escapeZ,2.35,.095,.83,0x3e4149));
      trim.push(detail(escapeX,y+.66,escapeZ+.43,2.29,.058,.063,0x4a4e5b));
      for (const dx of [-1.1,0,1.1]) pipes.push(detail(escapeX+dx,y+.34,escapeZ+.43,.054,.69,.054,0x4a4e5b));
    }
    for (const dx of [-.28,.28]) pipes.push(detail(escapeX+dx,floor+height*.5,escapeZ+.19,.07,height-1,.07,0x4e525d));
  }
  const bridge=CITY_BRIDGE;
  buildings.push(detail(bridge.x,bridge.y,bridge.z,bridge.width,bridge.height,bridge.depth,0x647380));
  for (const side of [-1,1]) {
    const face=bridge.z+side*1.89;
    trim.push(detail(0,bridge.y-1.11,face,bridge.width+.12,.16,.26,0x7c8b9b));
    trim.push(detail(0,bridge.y+.96,face,bridge.width,.19,.24,0x465664));
    lamps.push(detail(0,bridge.y-.86,face,.76,.09,.14,0xffc890));
    for (let i=-6;i<=6;i++) {
      const x=i*2.06;
      windows.push(detail(x,bridge.y+.13,face,1.54,.94,.11,i%3 ? 0x68889b : 0xc39e71));
      trim.push(detail(x,bridge.y+.12,face+side*.065,.065,.94,.052,0x59616b));
      const brace=detail(x,bridge.y-.72,face+side*.03,1.57,.085,.12,0x465160);
      brace.roll=(i%2===0 ? 1 : -1)*.30;
      trim.push(brace);
    }
  }
  for (const side of [-1,1]) {
    for (const z of [-36.6,36.6]) {
      const x=side*10.4;
      buildings.push(detail(x,-4.6,z,2.7,16.8,2.8,0x595663));
      const entryX=x-side*1.37;
      trim.push(detail(x,-11.7,z,2.83,.46,2.94,0x43434b));
      trim.push(detail(x,2.8,z,2.85,.42,2.88,0x73727b));
      trim.push(detail(entryX,-5.65,z,.07,4.3,1.14,0x384652));
      lamps.push(detail(entryX-side*.056,-6.5,z,.026,2.56,.13,0xf4b66c));
      lamps.push(detail(x,-8.55,z-side*.08,.68,.32,.26,0xe2a978));
      pools.push({x:x-side*3.0,y:floor+.052,z,width:8.2,depth:9.5,color:0xffc496,intensity:.27});
    }
  }
  for (const z of [-36.6,36.6]) trim.push(detail(0,3.35,z,23,2.0,2.3,0x575d6c));

  const solids=[];
  const facade=cityWall();
  openings.attach(facade);
  solids.push(batch('Brick buildings and pedestrian bridge',new THREE.BoxGeometry(),facade,buildings));
  batch('Sidewalks and curbs',new THREE.BoxGeometry(),solid(0xffffff),concrete);
  batch('Crosswalks and lane paint',new THREE.BoxGeometry(),solid(0xffffff,{roughness:.89}),roadMarks);
  const cornices=solid(0xffffff,{roughness:.65});
  openings.attach(cornices);
  batch('Cornices and fire escapes',new THREE.BoxGeometry(),cornices,trim);
  const glazing=solid(0xffffff,{roughness:.24,metalness:.11});
  glazing.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
      float warm=smoothstep(.045,.28,diffuseColor.r);
      totalEmissiveRadiance+=diffuseColor.rgb*(.15+warm*.72);`);
  };
  openings.attach(glazing);
  batch('Windows and lit interiors',new THREE.BoxGeometry(),glazing,windows);
  batch('Roof vents',new THREE.BoxGeometry(),solid(0xffffff),roofStuff);
  batch('Street posts',new THREE.CylinderGeometry(.5,.5,1,8),solid(0xffffff,{metalness:.25}),pipes);
  batch('Streetlight glow',new THREE.BoxGeometry(),new THREE.MeshBasicMaterial(),lamps);
  root.add(storefrontSigns(),cityPuddles(puddles),createLightPools('Wet reflections from the signs and lamps',pools,{wet:true}));

  const dumpsters=[],lids=[],cans=[],caps=[];
  for (const {x,z,width,height,depth} of CITY_DUMPSTERS) {
    dumpsters.push(detail(x,floor+height/2,z,width,height,depth,0x315751));
    lids.push(detail(x,floor+height,z,width+.07,.19,depth+.072,0x373c46));
    for (let i=0;i<5;i++) lids.push(detail(x+(i-2)*width*.177,floor+height+.106,z,.09,.063,depth*.81,0x515561));
    for (const offset of [-.6,.78]) piles.push(detail(x+offset,floor+.25,z+depth*.64,.55,.61,.57,0x363343));
  }
  for (const {x,z,radius,height} of CITY_BINS) {
    cans.push(detail(x,floor+height/2,z,radius*2,height,radius*2,0x777c80));
    caps.push(detail(x,floor+height,z,radius*2.14,.18,radius*2.14,0xabb0af));
    lids.push(detail(x,floor+height+.13,z,.24,.105,.095,0x444c53));
  }
  solids.push(batch('Alley dumpsters',new RoundedBoxGeometry(1,1,1,1,.06),solid(0xffffff),dumpsters));
  solids.push(batch('Trash cans',new THREE.CylinderGeometry(.5,.42,1,14),solid(0xffffff,{metalness:.27}),cans));
  batch('Metal lids',new RoundedBoxGeometry(1,1,1,1,.07),solid(0xffffff),lids);
  batch('Trash can caps',new THREE.CylinderGeometry(.5,.5,1,14),solid(0xffffff,{metalness:.18}),caps);
  batch('Refuse sacks',new THREE.IcosahedronGeometry(.5,1),solid(0xffffff,{roughness:.67}),piles);

  const signals=[], cases=[];
  for (const z of CITY_ROAD.crossings) for (const side of [-1,1]) {
    const x=side*9.56;
    cases.push(detail(x,-10.9,z,.115,4.1,.115,0x3e4651),detail(x,-8.84,z,.41,.59,.39,0x29313c));
    signals.push(detail(x,-8.85,z-side*.201,.264,.27,.056,0x71e9bd));
  }
  batch('Crossing signal housings',new THREE.BoxGeometry(),solid(0xffffff),cases);
  const signal=batch('Crossing indicators',new THREE.BoxGeometry(),new THREE.MeshBasicMaterial(),signals);

  const traffic=createTraffic(mobile);
  root.add(traffic.root);
  const safety=new THREE.Color(0x72edc1), warning=new THREE.Color(0xff8b45);
  const danger=[null,null];
  function update(time,head) {
    traffic.update(time);
    if (head) boundary.update(head,time);
    for (const [i,z] of CITY_ROAD.crossings.entries()) {
      const approaching=trafficApproaches(z,time);
      if (danger[i]===approaching) continue;
      danger[i]=approaching;
      const color=approaching ? warning : safety;
      signal.setColorAt(i*2,color);signal.setColorAt(i*2+1,color);
      signal.instanceColor.needsUpdate=true;
    }
  }
  update(0);
  return {root,solids,update};
}

function cityPuddles(entries) {
  const parts=entries.map(({x,z,width,depth},index)=>{
    const shape=new THREE.CircleGeometry(1,16);
    const points=shape.attributes.position;
    for (let i=1;i<points.count;i++) {
      const angle=Math.atan2(points.getY(i),points.getX(i));
      const ripple=1+.15*Math.sin(3*angle+index*1.65)+.1*Math.cos(5*angle-index*.83);
      points.setXY(i,points.getX(i)*ripple*width,points.getY(i)*ripple*depth);
    }
    return shape.rotateX(-Math.PI/2).translate(x,floor+.041,z);
  });
  const mesh=new THREE.Mesh(mergeGeometries(parts),new THREE.MeshBasicMaterial({
    color:0x434458,transparent:true,opacity:.36,depthWrite:false,
  }));
  mesh.name='Standing rainwater';
  mesh.renderOrder=-2;
  parts.forEach(part=>part.dispose());
  return mesh;
}

function createTraffic(mobile) {
  const root=new THREE.Group();root.name='Moving city traffic';
  const finishes=vehicleTrim();
  const paint=solid(0xffffff,{roughness:.39,metalness:.13});
  const batches=[];
  function fleetBatch(geometry,material,count,name) {
    const mesh=new THREE.InstancedMesh(geometry,material,count);
    mesh.name=name;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled=false;
    batches.push(mesh);
    root.add(mesh);
    return mesh;
  }
  const drivers=[];
  for (const [kind,indices] of Object.entries({van:[0,4],hatchback:[1,5],sedan:[2,3]})) {
    const model=buildVehicle(kind,mobile);
    const shell=fleetBatch(model.paint,paint,indices.length,kind+' body');
    const fitted=fleetBatch(model.fitted,finishes,indices.length,kind+' windows and trim');
    indices.forEach((index,slot)=>{
      shell.setColorAt(slot,new THREE.Color(CITY_CARS[index].color));
      drivers[index]={shell,fitted,slot,axles:model.axles};
    });
  }
  const wheels=fleetBatch(buildWheel(mobile),finishes,CITY_CARS.length*4,'Spinning wheels');
  wheels.layers.set(PORTAL_DETAIL_LAYER);
  const shadow=streetGlow('Car shadows',0x100c18,.55,0);
  const headlights=streetGlow('Headlight reflections',0xffd9a5,.36,1);
  const taillights=streetGlow('Tail light reflections',0xff3a35,.24,0);
  const animated=[...batches,shadow,headlights,taillights];
  const vehicle=new THREE.Object3D(), wheel=new THREE.Object3D(), wheelMatrix=new THREE.Matrix4();
  function update(time) {
    for (const [i,car] of CITY_CARS.entries()) {
      const {shell,fitted,slot,axles}=drivers[i];
      const z=cityCarZ(i,time);
      vehicle.position.set(CITY_ROAD.lanes[car.lane],floor,z);
      vehicle.rotation.y=car.lane ? Math.PI : 0;
      vehicle.scale.set(1,car.height,car.length);
      vehicle.updateMatrix();
      shell.setMatrixAt(slot,vehicle.matrix);
      fitted.setMatrixAt(slot,vehicle.matrix);

      const spin=(car.lane ? z : -z)/.43;
      let wheelIndex=i*4;
      for (const axle of axles) for (const side of [-1,1]) {
        wheel.position.set(side*1.176,.42,axle);
        wheel.rotation.set(0,side*Math.PI/2,-side*spin,'YXZ');
        wheel.updateMatrix();
        wheelMatrix.multiplyMatrices(vehicle.matrix,wheel.matrix);
        wheels.setMatrixAt(wheelIndex++,wheelMatrix);
      }

      vehicle.position.y=floor+.007;
      vehicle.scale.set(2.05,1,3.55*car.length);
      vehicle.updateMatrix();
      shadow.setMatrixAt(i,vehicle.matrix);
      vehicle.position.y=floor+.038;
      vehicle.position.z+=(car.lane ? 1 : -1)*5.0*car.length;
      vehicle.scale.set(2.55,1,4.5);
      vehicle.updateMatrix();
      headlights.setMatrixAt(i,vehicle.matrix);
      vehicle.position.z=z-(car.lane ? 1 : -1)*3.55*car.length;
      vehicle.position.y=floor+.05;
      vehicle.scale.set(1.21,1,1.9);
      vehicle.updateMatrix();
      taillights.setMatrixAt(i,vehicle.matrix);
    }
    for (const mesh of animated) mesh.instanceMatrix.needsUpdate=true;
  }
  function streetGlow(name,color,opacity,turn) {
    const geometry=new THREE.PlaneGeometry(2,2).rotateX(-Math.PI/2);
    const material=new THREE.ShaderMaterial({
      transparent:true,depthWrite:false,
      uniforms:{tint:{value:new THREE.Color(color)},opacity:{value:opacity},spread:{value:turn}},
      vertexShader:`varying vec2 vPoint;varying float vDepth;
        void main(){
          vec4 p=modelViewMatrix*instanceMatrix*vec4(position,1.);
          vDepth=-p.z;vPoint=uv*2.-1.;gl_Position=projectionMatrix*p;
        }`,
      fragmentShader:`uniform vec3 tint;uniform float opacity,spread;
        varying vec2 vPoint;varying float vDepth;
        void main(){
          vec2 p=vPoint;
          p.x/=mix(1.,.85-.30*p.y,spread);
          float alpha=(1.-smoothstep(.14,1.,length(p)))*(1.-smoothstep(19.,65.,vDepth));
          gl_FragColor=vec4(tint,alpha*opacity);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const mesh=new THREE.InstancedMesh(geometry,material,CITY_CARS.length);
    mesh.name=name;mesh.renderOrder=turn-4;mesh.frustumCulled=false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    root.add(mesh);
    return mesh;
  }
  return {root,update};
}
