import { Color, SRGBColorSpace } from 'three';
import { floorY, outsideArena, RADIUS, roofY, wallClearance } from './arena-shape.js';
import { blockerAt, terrainHit } from './arena-layout.js';
import { touchesGardenTree } from './garden-tree.js';
import { CLASSIC_COLOR } from './race-rules.js';

export const PORTAL_ROOM_PROTOCOL=7;
export const PORTAL={radius:1.82,speed:58,lifetime:20,recharge:.75,exitOffset:.22};
export const PORTAL_TRAIL_SAMPLES=24;
const entryRadius=PORTAL.radius-.32;
const mountOffsets=[.66,.88,1.12,1.40,1.70];
const rimSamples=Array.from({length:8},(_,i)=>{
  const angle=i*Math.PI/4, radius=PORTAL.radius*.94;
  return [radius*Math.cos(angle),radius*Math.sin(angle)];
});
const mountShifts=[[0,0],[0,.75],[0,-.75],[.75,0],[-.75,0],[0,1.45],[0,-1.45],
  [1.45,0],[-1.45,0],[.85,.85],[-.85,.85],[.85,-.85],[-.85,-.85],[0,2.15],[0,-2.15]];
const axes=[{x:1,y:0,z:0},{x:0,y:1,z:0},{x:0,y:0,z:1}];
const dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z;
const offset=(a,b,t=1)=>({x:a.x+b.x*t,y:a.y+b.y*t,z:a.z+b.z*t});
const delta=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z});
const unit=p=>offset({x:0,y:0,z:0},p,1/Math.hypot(p.x,p.y,p.z));
const negate=p=>({x:-p.x,y:-p.y,z:-p.z});
const cross=(a,b)=>({x:a.y*b.z-a.z*b.y,y:a.z*b.x-a.x*b.z,z:a.x*b.y-a.y*b.x});

export function portalColor(snakeColor,side) {
  if (side===0) return snakeColor;
  const color=new Color(snakeColor);
  const {h,s,l}=color.getHSL({},SRGBColorSpace);
  return color.setHSL((h+.5)%1,s,l,SRGBColorSpace).getHex();
}

export function portalBasis(normal) {
  const right=unit(cross(Math.abs(normal.y)>.975 ? {x:0,y:0,z:1} : {x:0,y:1,z:0},normal));
  return {right,up:cross(normal,right),normal};
}

function rotateThrough(vector,entry,exit) {
  const x=-dot(vector,entry.right), y=dot(vector,entry.up), z=-dot(vector,entry.normal);
  return offset(offset(offset({x:0,y:0,z:0},exit.right,x),exit.up,y),exit.normal,z);
}

export function createPortalPair(owner=0) {
  return {owner,gates:[null,null],next:0,serial:0,readyAt:0,endAt:0,shot:null};
}

function clearSpace(map,blockers,point,margin) {
  return !outsideArena(map,point,margin) && !terrainHit(map,blockers,point,margin);
}

function shellFaces(map) {
  const floor=p=>p.y-floorY(p.x,p.z,map);
  // The city's sky and open street ends are outside the playable space but
  // have no surface to hold a gate.
  return [floor,p=>roofY(map,p.x,p.z)-p.y,p=>wallClearance(map,p.x,p.y,p.z)];
}

function gradient(at,field,fallback,span=.09) {
  const [x,y,z]=axes.map(axis=>field(offset(at,axis,span))-field(offset(at,axis,-span)));
  return Math.hypot(x,y,z)>1e-6 ? unit({x,y,z}) : fallback;
}

function terrainNormal(blocker,hit) {
  const {center,halfX,halfZ,radius,verticalRadius,taper}=blocker;
  const {x,y,z}=delta(hit,center);
  const vertical=verticalRadius-Math.abs(y);
  const cap={x:0,y:Math.sign(y),z:0};
  if (halfX!==undefined) {
    const across=halfX-Math.abs(x), along=halfZ-Math.abs(z);
    if (vertical<=Math.min(across,along)) return cap;
    return across<=along ? {x:Math.sign(x),y:0,z:0} : {x:0,y:0,z:Math.sign(z)};
  }
  const height=(y/verticalRadius+.52)/1.52;
  const r=taper ? radius*(1-.88*Math.max(0,Math.min(1,height))) : radius;
  const radial=Math.hypot(x,z);
  if (vertical<=r-radial || radial<.001) return cap;
  return unit({x:x/radial,y:taper && height>0 && height<1 ? .88*radius/(1.52*verticalRadius) : 0,z:z/radial});
}

export function tracePortalShot(map,blockers,from,direction) {
  const faces=shellFaces(map);
  const collision=point=>outsideArena(map,point,0) || terrainHit(map,blockers,point,0);
  for (let distance=.16;distance<=RADIUS*3;distance+=.16) {
    if (!collision(offset(from,direction,distance))) continue;
    let a=distance-.16,b=distance;
    for (let i=0;i<9;i++) {
      const t=(a+b)/2;
      if (collision(offset(from,direction,t))) b=t;
      else a=t;
    }
    const hit=offset(from,direction,a), inside=offset(from,direction,b+.002);
    const blocker=blockerAt(blockers,inside,0);
    let normal=null, surface=null, wall=false;
    if (blocker) normal=terrainNormal(blocker,inside);
    else if (map==='garden' && touchesGardenTree(inside,0)) {
      normal=gradient(inside,p=>touchesGardenTree(p,0)?0:1,negate(direction));
    } else {
      const face=faces.reduce((nearest,face)=>face(inside)<nearest(inside) ? face : nearest);
      if (map!=='city' || face===faces[0]) {
        surface=face;
        wall=face===faces[2];
        normal=gradient(hit,surface,negate(direction));
      }
    }
    return {hit,normal,surface,wall,distance:a};
  }
  return null;
}

function projectToSurface(point,normal,surface) {
  let back=-2, front=2;
  if (surface(offset(point,normal,back))>0 || surface(offset(point,normal,front))<0) return null;
  for (let i=0;i<8;i++) {
    const depth=(back+front)/2;
    if (surface(offset(point,normal,depth))<0) back=depth;
    else front=depth;
  }
  return offset(point,normal,front);
}

function mountPortal(map,blockers,impact,other,direction) {
  const {hit,normal,surface,wall}=impact;
  if (!normal) return null;
  // A ledge can have a steep local normal while the wall as a whole faces inwards.
  const average=wall ? unit({x:-hit.x,y:0,z:-hit.z}) : surface ? gradient(hit,surface,normal,.85) : normal;
  const orientations=(dot(normal,average)>.995 ? [normal] : [normal,average])
    .filter(axis=>dot(direction,axis)<-.015).map(portalBasis);
  const solid=surface ? point=>surface(point)<0 : point=>!clearSpace(map,blockers,point,0);
  for (const [x,y] of mountShifts) for (const {normal:axis,right,up} of orientations) {
    const shifted=x!==0 || y!==0;
    const center=shifted ? offset(offset(hit,right,x),up,y) : hit;
    const anchor=shifted && surface ? projectToSurface(center,axis,surface) : center;
    if (!anchor) continue;
    const rim=rimSamples.map(([a,b])=>offset(offset(anchor,right,a),up,b));
    // Look a little deeper behind rough rock. Nearby open air still can't hold a gate.
    const backed=rim.filter(edge=>solid(offset(edge,axis,-.52)) ||
      (map!=='city' && solid(offset(edge,axis,-1.25)))).length;
    if (backed<5) continue;
    for (const depth of mountOffsets) {
      const gate=offset(anchor,axis,depth);
      if (other && Math.hypot(gate.x-other.x,gate.y-other.y,gate.z-other.z)<PORTAL.radius*2+.85) continue;
      if (clearSpace(map,blockers,gate,.50) &&
          clearSpace(map,blockers,offset(gate,axis,PORTAL.exitOffset),.53) &&
          rim.every(edge=>clearSpace(map,blockers,offset(edge,axis,depth),.45) &&
            clearSpace(map,blockers,offset(edge,axis,depth+PORTAL.exitOffset),.53))) return {...gate,normal:axis};
    }
  }
  return null;
}

export function firePortal(pair,map,blockers,head,direction,time,snakeColor=CLASSIC_COLOR) {
  if (pair.shot || time<pair.readyAt) return false;
  if (time>=pair.endAt) {
    pair.gates=[null,null];
    pair.next=0;
  }
  const from={x:head.x,y:head.y,z:head.z};
  const impact=tracePortalShot(map,blockers,from,direction);
  if (!impact) return false;
  const side=pair.next,id=++pair.serial,color=portalColor(snakeColor,side);
  const mount=mountPortal(map,blockers,impact,pair.gates[1-side],direction);
  pair.shot={from,to:impact.hit,mount:mount ? {...mount,owner:pair.owner,side,id,color} : null,
    start:time,checked:time,arrives:time+impact.distance/PORTAL.speed,side,id,color};
  pair.readyAt=time+PORTAL.recharge;
  return true;
}

export function advancePortalShot(pair,time,occupied) {
  const shot=pair?.shot;
  if (!shot) return null;
  if (occupied) {
    const end=Math.min(time,shot.arrives);
    const steps=Math.ceil((end-shot.checked)*PORTAL.speed/.22);
    for (let i=1;i<=steps;i++) {
      const at=shot.checked+(end-shot.checked)*i/steps;
      const point=offset(shot.from,delta(shot.to,shot.from),(at-shot.start)/Math.max(.001,shot.arrives-shot.start));
      if (occupied(point,at)) {
        pair.shot=null;
        return {point,color:shot.color,placed:false,linked:false};
      }
    }
    shot.checked=end;
  }
  if (time<shot.arrives) return null;
  pair.shot=null;
  if (shot.mount) {
    if (time>=pair.endAt) pair.gates=[null,null];
    pair.gates[shot.side]=shot.mount;
    pair.next=1-shot.side;
    pair.endAt=time+PORTAL.lifetime;
  }
  return {point:shot.to,color:shot.color,placed:!!shot.mount,linked:!!shot.mount && pair.gates.every(Boolean)};
}

export function portalView(pair,time) {
  if (!pair || (!pair.shot && time>=pair.endAt)) return null;
  const remaining=Math.max(0,Math.ceil(pair.endAt-time));
  const shot=pair.shot;
  return {owner:pair.owner,gates:remaining ? pair.gates : [null,null],remaining,next:pair.next,
    ...(shot ? {shot:{from:shot.from,to:shot.to,id:shot.id,side:shot.side,color:shot.color,
      progress:Math.min(1,(time-shot.start)/Math.max(.001,shot.arrives-shot.start))}} : {})};
}

export function portalCrossing(pairs,from,to,direction,time,map,blockers,occupied) {
  let earliest=1, transit=null;
  for (const pair of pairs) {
    if (time>=pair.endAt || !pair.gates[0] || !pair.gates[1]) continue;
    for (let index=0;index<2;index++) {
      const entrance=pair.gates[index], exit=pair.gates[1-index];
      const near=dot(delta(from,entrance),entrance.normal), far=dot(delta(to,entrance),entrance.normal);
      if (near<=0 || far>0) continue;
      const t=near/(near-far);
      if (t>earliest) continue;
      const hit=offset(from,delta(to,from),t);
      const local=delta(hit,entrance);
      if (dot(local,local)>entryRadius**2) continue;
      const before=portalBasis(entrance.normal), after=portalBasis(exit.normal);
      const emerge=offset(offset(exit,rotateThrough(local,before,after)),exit.normal,PORTAL.exitOffset);
      const destination=offset(emerge,rotateThrough(delta(to,hit),before,after));
      if (!clearSpace(map,blockers,destination,.53) || occupied?.(emerge) || occupied?.(destination)) continue;
      earliest=t;
      transit={entry:hit,exit:emerge,destination,fraction:t,direction:rotateThrough(direction,before,after),
        entryGate:entrance,exitGate:exit};
    }
  }
  return transit;
}

// Mark the older sample. The gap itself is zero arc length and draws no mesh.
export function addPortalSeam(trail,transit,makePoint=({x,y,z})=>({x,y,z})) {
  const entry=makePoint(transit.entry), exit=makePoint(transit.exit);
  entry.portalBreak=true;
  entry.portalGates=[transit.entryGate,transit.exitGate];
  trail.splice(0,0,exit,entry);
  trail.length-=2;
}
