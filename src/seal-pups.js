import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SHOALS } from './race-rules.js';
import { FROST_TREES } from './frost-arena.js';
import { softSprite } from './particles.js';

const cream = new THREE.Color(0xf4f3ec);
const shade = new THREE.Color(0x9caebe);
const pale = new THREE.Color(0xcdd5d9);
const color = new THREE.Color();

function paint(geometry, tint) {
  const p = geometry.attributes.position;
  const colors = new Float32Array(p.count*3);
  for (let i=0;i<p.count;i++) tint(p.getX(i),p.getY(i),p.getZ(i)).toArray(colors,i*3);
  geometry.setAttribute('color',new THREE.BufferAttribute(colors,3));
  return geometry;
}

function solid(hex) {
  const pigment = new THREE.Color(hex);
  return () => pigment;
}

export function pupGeometry(mobile=false) {
  function oval(p,size,tint,rotate=0) {
    const detail=Math.max(...size)>.25;
    const geometry=new THREE.SphereGeometry(1,mobile ? (detail ? 16 : 9) : 20,mobile ? (detail ? 10 : 6) : 13);
    return paint(geometry.scale(...size).rotateX(rotate).translate(...p),tint);
  }
  const coat=(x,y,z)=>color.copy(shade).lerp(cream,THREE.MathUtils.smoothstep(y,-.04,.64))
    .lerp(pale,.24*Math.sin(x*12-z*7)**2*Math.sin(y*11+z*9)**2);
  const parts = [
    oval([0,.43,.24],[.61,.52,1.01],coat,.10),
    oval([0,.65,-.64],[.448,.46,.48],coat,-.14),
    oval([0,.49,-.90],[.365,.225,.30],solid(0xe0e7e6)),
    oval([0,.56,-1.145],[.107,.068,.059],solid(0x2d3745)),
    oval([0,.412,-1.14],[.121,.018,.025],solid(0x798897)),
  ];
  for (const side of [-1,1]) {
    // Dark forward-facing eyes and a little catchlight above each muzzle pad.
    parts.push(
      oval([side*.264,.759,-.979],[.127,.140,.095],solid(0x55707c)),
      oval([side*.282,.764,-1.019],[.098,.111,.077],solid(0x202835)),
      oval([side*.258,.803,-1.071],[.028,.027,.024],solid(0xeaf6fb)),
      oval([side*.156,.481,-1.098],[.145,.113,.110],solid(0xf7f4e9)),
    );
    for (let j=0;j<3;j++) {
      const y = .49+j*.037;
      const points = [
        new THREE.Vector3(side*.18,y,-1.17),
        new THREE.Vector3(side*.31,y-.018,-1.196),
        new THREE.Vector3(side*(.40+j*.035),y-.054+j*.024,-1.156),
      ];
      const wire = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points),4,.008,4,false);
      parts.push(paint(wire,solid(0xb0bcc5)));
    }
  }
  const geometry=mergeGeometries(parts);
  parts.forEach(part=>part.dispose());
  return geometry;
}

export function flipperGeometry(mobile=false) {
  const flipper = new THREE.SphereGeometry(1,mobile ? 12 : 16,mobile ? 6 : 8);
  const p=flipper.attributes.position;
  for(let i=0;i<p.count;i++) {
    const x=p.getX(i), z=p.getZ(i), u=(z+1)*.5;
    p.setXYZ(i,x*(.18+.096*u)-.15*u*u,
      p.getY(i)*.077-.022*u*u,.66*u);
  }
  flipper.computeVertexNormals();
  return paint(flipper,(_x,_y,z)=>color.copy(cream).lerp(shade,.31+z*.69));
}

export function createSealPups(heightAt, mobile) {
  const count = mobile ? 9 : 14;
  const material = new THREE.MeshStandardMaterial({vertexColors:true,roughness:.69});
  const bodies = new THREE.InstancedMesh(pupGeometry(mobile),material,count);
  const flippers = new THREE.InstancedMesh(flipperGeometry(mobile),material.clone(),count*4);
  const shadows = new THREE.InstancedMesh(new THREE.PlaneGeometry(2,2).rotateX(-Math.PI/2),
    new THREE.MeshBasicMaterial({map:softSprite,color:0x155072,transparent:true,opacity:.31,depthWrite:false}),count);
  const object = new THREE.Group();
  object.name='Seal pups';
  object.add(bodies,flippers,shadows);
  for(const mesh of [bodies,flippers,shadows]) {
    mesh.frustumCulled=false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  }
  const homes = [];
  for(let i=0;i<count;i++) {
    const radius=29+(i*7.31)%5.5;
    let angle=i*2.39996+.8, x, z;
    // Give each pup room to slide along the edge without entering the trees or ice.
    for (let attempt=0;attempt<12;attempt++,angle+=.34) {
      x=Math.cos(angle)*radius;
      z=Math.sin(angle)*radius;
      if (!SHOALS.some(p=>Math.hypot(x-p.x,z-p.z)<p.radius+3.3)
        && !FROST_TREES.some(p=>Math.hypot(x-p.x,z-p.z)<4.0)) break;
    }
    homes.push({x,z,phase:i*1.731,scale:.80+.22*Math.cos(i*2.73)**2});
  }
  const root = new THREE.Object3D(), limb = new THREE.Object3D();
  const transform = new THREE.Matrix4();
  function update(time) {
    for (let i=0;i<count;i++) {
      const {x,z,phase,scale}=homes[i];
      const a=time*.51+phase, swing=a*1.81;
      const px=x+2.25*Math.cos(a), pz=z+1.8*Math.sin(a);
      const y=heightAt(px,pz);
      const flap=Math.sin(time*6.4+phase)*(.38+.62*Math.sin(swing)**2);
      root.position.set(px,y+.019+.04*Math.max(0,flap),pz);
      root.rotation.set(.022*flap,Math.atan2(2.25*Math.sin(a),-1.8*Math.cos(a)),.044*Math.sin(swing),'YXZ');
      root.scale.setScalar(scale);
      root.updateMatrix();
      bodies.setMatrixAt(i,root.matrix);
      for (const side of [-1,1]) {
        const j = i*4+(side+1);
        limb.position.set(side*.46,.25,-.24);
        limb.rotation.set(-.43*flap,side*1.13,side*.13);
        limb.scale.set(1,1,1);
        limb.updateMatrix();
        flippers.setMatrixAt(j,transform.multiplyMatrices(root.matrix,limb.matrix));
        limb.position.set(side*.108,.21,.91);
        limb.rotation.set(.19*Math.sin(time*6.4+phase+.7),side*.49,0);
        limb.scale.set(.81,.77,.84);
        limb.updateMatrix();
        flippers.setMatrixAt(j+1,transform.multiplyMatrices(root.matrix,limb.matrix));
      }
      limb.position.set(px,y+.044,pz);
      limb.rotation.set(0,root.rotation.y,0);
      limb.scale.set(.89*scale,1,1.44*scale);
      limb.updateMatrix();shadows.setMatrixAt(i,limb.matrix);
    }
    for(const mesh of [bodies,flippers,shadows]) mesh.instanceMatrix.needsUpdate=true;
  }
  update(0);
  return {object,update};
}
