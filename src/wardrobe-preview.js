import * as THREE from 'three';
import { buildSnakeHead } from './snake-head.js';
import { equipHeadCosmetic } from './snake-cosmetics.js';
import { createPetRider } from './snake-pets.js';

function bodyGeometry() {
  const profile=[[.35,.48],[.39,.73],[.40,1.05],[.40,1.38],[.38,1.7],[.35,2.02],
    [.31,2.35],[.27,2.67],[.21,2.98],[.14,3.25],[.07,3.5],[.006,3.68]];
  const geometry=new THREE.LatheGeometry(profile.map(pair=>new THREE.Vector2(...pair)),28).rotateX(Math.PI/2);
  const p=geometry.attributes.position;
  const colors=new Float32Array(p.count*3);
  const dorsal=new THREE.Color(0x8ef0bd), flank=new THREE.Color(0x2a9b77), belly=new THREE.Color(0xc5dea0);
  const tint=new THREE.Color();
  for (let i=0;i<p.count;i++) {
    const z=p.getZ(i), y=p.getY(i);
    const curve=Math.max(0,z-1.38);
    p.setX(i,p.getX(i)+.37*curve**2);
    p.setZ(i,z-.12*curve**2);
    tint.copy(y<-.16 ? belly : flank).lerp(dorsal,Math.max(0,y*2.5)**2*.82).toArray(colors,i*3);
  }
  geometry.setAttribute('color',new THREE.BufferAttribute(colors,3));
  geometry.computeVertexNormals();
  return geometry;
}

// Use the game's renderer, and capture only after a selection or a drag.
export function createWardrobePreview(renderer,canvas,headMaterial,bodyMaterial,tintSkin) {
  const {width,height}=canvas;
  const target=new THREE.WebGLRenderTarget(width,height,{samples:2});
  const pixels=new Uint8Array(width*height*4);
  const srgb=Uint8Array.from({length:256},(_,i)=>{
    const x=i/255;
    return Math.round(255*(x<=.0031308?12.92*x:1.055*x**(1/2.4)-.055));
  });
  const scene=new THREE.Scene();
  const camera=new THREE.PerspectiveCamera(33,width/height,.1,16);
  const aim=new THREE.Vector3(.42,.21,1.25);
  const head=new THREE.Group();
  buildSnakeHead(head,headMaterial);
  const body=new THREE.Mesh(bodyGeometry(),bodyMaterial);
  const rider=createPetRider(scene);
  const right=new THREE.Vector3(1,0,0), up=new THREE.Vector3(0,1,0), forward=new THREE.Vector3(0,0,-1);
  const key=new THREE.DirectionalLight(0xffecd2,1.85);
  key.position.set(3,5,-3);
  const rim=new THREE.DirectionalLight(0xa1e6ff,1.33);
  rim.position.set(-2,2,3);
  const platform=new THREE.Mesh(new THREE.CylinderGeometry(2.12,2.19,.10,64),
    new THREE.MeshStandardMaterial({color:0x244047,metalness:.28,roughness:.70}));
  platform.position.set(.42,-.46,1.24);
  const ring=new THREE.Mesh(new THREE.RingGeometry(1.97,1.98,64).rotateX(-Math.PI/2),
    new THREE.MeshBasicMaterial({color:0x537e80}));
  ring.position.copy(platform.position).y=-.407;
  scene.add(head,body,platform,ring,new THREE.HemisphereLight(0xc6eff2,0x51374a,1.35),key,rim);
  const ctx=canvas.getContext('2d');
  const image=ctx.createImageData(width,height);
  const previousClear=new THREE.Color();
  let appliedSkin=0, appliedGear;
  let currentHead=headMaterial;
  return ({skin,gear,pet},angle)=>{
    if (appliedSkin!==skin) {
      const material=skin ? tintSkin(headMaterial,skin,true) : headMaterial;
      head.traverse(part=>{if (part.isMesh && part.material===currentHead) part.material=material;});
      if (currentHead!==headMaterial) currentHead.dispose();
      if (body.material!==bodyMaterial) body.material.dispose();
      currentHead=material;
      body.material=skin ? tintSkin(bodyMaterial,skin,false) : bodyMaterial;
      appliedSkin=skin;
    }
    if (appliedGear!==gear) {
      equipHeadCosmetic(head,gear);
      appliedGear=gear;
    }
    rider.equip(pet);
    rider.pose(.01,.395,1.46,right,up,forward,1.17,Infinity,true);
    camera.position.set(Math.sin(angle)*6.10,2.70,-Math.cos(angle)*6.10).add(aim);
    camera.lookAt(aim);
    const previous=renderer.getRenderTarget();
    const clearAlpha=renderer.getClearAlpha();
    renderer.getClearColor(previousClear);
    try {
      renderer.setClearColor(0x000000,0);
      renderer.setRenderTarget(target);
      renderer.render(scene,camera);
      renderer.readRenderTargetPixels(target,0,0,width,height,pixels);
    } finally {
      renderer.setRenderTarget(previous);
      renderer.setClearColor(previousClear,clearAlpha);
    }
    for (let y=0;y<height;y++) for (let x=0;x<width;x++) {
      const src=((height-y-1)*width+x)*4, dest=(y*width+x)*4;
      image.data[dest]=srgb[pixels[src]];
      image.data[dest+1]=srgb[pixels[src+1]];
      image.data[dest+2]=srgb[pixels[src+2]];
      image.data[dest+3]=pixels[src+3];
    }
    ctx.putImageData(image,0,0);
  };
}
