import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createArenaBackdrop, createLightPools } from './arena-backdrop.js';
import { createStationLasers } from './station-lasers.js';
import { createStationLaserEffects } from './station-laser-effects.js';
import {
  STATION_BOUNDS, SLIPSTREAM, SLIPSTREAM_LANES, CARGO, CARGO_RAILS, stationPoint, stationCargoPose,
} from './station-rules.js';

const {inner,outer,floor,roof} = STATION_BOUNDS;
const turn = Math.PI*2;
const bays = 18;

function sweep(segments,point) {
  const positions=[], uv=[], indices=[];
  for (let i=0;i<=segments;i++) {
    const t=i/segments;
    for (const v of [0,1]) {
      const {x,y,z}=point(t,v);
      positions.push(x,y,z);
      uv.push(t,v);
    }
    if (i<segments) {
      const a=i*2;
      indices.push(a,a+1,a+2,a+1,a+3,a+2);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

let panelFinish;
function metalFinish() {
  if (panelFinish) return panelFinish;
  const canvas=document.createElement('canvas');
  canvas.width=256;
  canvas.height=128;
  const ctx=canvas.getContext('2d');
  const pixels=ctx.createImageData(canvas.width,canvas.height);
  let seed=48125;
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  for (let y=0;y<canvas.height;y++) {
    const brushing=random()*13-7;
    for (let x=0;x<canvas.width;x++) {
      const edge=Math.min(x,y,canvas.width-1-x,canvas.height-1-y);
      const grey=232+brushing+(random()-.5)*24+(edge===2?15:edge<2?-62:0);
      const i=(y*canvas.width+x)*4;
      pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=grey;
      pixels.data[i+3]=255;
    }
  }
  ctx.putImageData(pixels,0,0);
  ctx.fillStyle='#a3b0b5';
  for (const x of [9,247]) for (const y of [9,119]) {
    ctx.beginPath();ctx.arc(x,y,2.1,0,Math.PI*2);ctx.fill();
  }
  panelFinish=new THREE.CanvasTexture(canvas);
  panelFinish.colorSpace=THREE.SRGBColorSpace;
  panelFinish.anisotropy=2;
  return panelFinish;
}

const skyHeading=.005, skyHorizon=.53;

function starGlints() {
  // Bright stars marked in the sky artwork. Their diffraction spikes stay
  // sharp at the window even when the panorama is magnified on a phone.
  const sites=[
    [.113,.254,16,0xc3edff],[.307,.079,15,0xc7d5ff],[.707,.101,19,0xcaf0ff],
    [.738,.561,15,0xc7e9ff],[.595,.798,16,0x9be1ff],[.216,.685,16,0xffdfae],
    [.932,.340,13,0xffdda1],[.409,.232,13,0xd5d5ff],[.337,.433,12,0x99ddff],
    [.652,.400,12,0xb8e6ff],[.563,.261,11,0xe1e6ff],[.422,.505,10,0xd8e5ff],
    [.621,.629,11,0xb0f4ff],[.172,.473,10,0xffd5b7],[.820,.744,11,0xc9ecff],
  ];
  const positions=[], colors=[], diameters=[];
  for (const [u,v,size,color] of sites) {
    const azimuth=((u-.007)/.986-skyHeading)*turn;
    const altitude=(1-v-skyHorizon)*Math.PI;
    const plane=Math.cos(altitude);
    positions.push(plane*Math.cos(azimuth),Math.sin(altitude),plane*Math.sin(azimuth));
    new THREE.Color(color).toArray(colors,colors.length);
    diameters.push(size);
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geometry.setAttribute('diameter',new THREE.Float32BufferAttribute(diameters,1));
  const glints=new THREE.Points(geometry,new THREE.ShaderMaterial({
    vertexColors:true,transparent:true,depthWrite:false,toneMapped:false,blending:THREE.AdditiveBlending,
    vertexShader:/* glsl */`
      attribute float diameter;
      varying vec3 tint;
      void main() {
        tint=color;
        vec4 clip=projectionMatrix*vec4(mat3(viewMatrix)*position,1.0);
        gl_Position=clip.xyww;
        gl_PointSize=diameter;
      }
    `,
    fragmentShader:/* glsl */`
      varying vec3 tint;
      void main() {
        vec2 p=abs(gl_PointCoord*2.0-1.0);
        float r2=dot(p,p);
        float core=exp(-23.0*r2);
        float haze=exp(-8.0*r2)*.19;
        float rays=.30*(exp(-36.0*p.x-4.9*p.y)+exp(-36.0*p.y-4.9*p.x));
        float edge=1.0-smoothstep(.70,1.0,length(p));
        gl_FragColor=vec4(tint,clamp((core+haze+rays)*edge,0.0,1.0));
        #include <colorspace_fragment>
      }
    `,
  }));
  glints.name='Sharp starlight diffraction';
  glints.frustumCulled=false;
  glints.renderOrder=-9;
  return glints;
}

function cargoFleets(root,mobile) {
  const panels=[], fixtures=[];
  const radial=mobile ? 16 : 24;
  function paint(geometry,color,parts=panels) {
    const tint=new THREE.Color(color), buffer=[];
    for (let i=0;i<geometry.attributes.position.count;i++) buffer.push(tint.r,tint.g,tint.b);
    geometry.setAttribute('color',new THREE.Float32BufferAttribute(buffer,3));
    parts.push(geometry);
  }
  const cylinder=(top,bottom,height,y)=>new THREE.CylinderGeometry(top,bottom,height,radial).translate(0,y,0);
  paint(cylinder(2.06,2.06,2.32,0),0x485969);
  paint(cylinder(1.80,2.06,.36,1.33),0xe9b458);
  paint(cylinder(2.06,1.72,.34,-1.329),0x75604a);
  paint(cylinder(2.17,2.17,.18,.79),0x272e3a);
  paint(cylinder(2.17,2.17,.18,-.78),0x272e3a);
  paint(cylinder(2.125,2.125,.08,.98),0xafbac2);
  paint(cylinder(2.125,2.125,.08,-.98),0xafbac2);
  paint(cylinder(1.29,1.52,.08,1.507),0x435665);
  paint(cylinder(.94,1.29,.058,1.568),0xa7b4c2);

  for (const face of [-1,1]) {
    paint(new THREE.BoxGeometry(2.0,.99,.23).translate(0,.12,face*1.86),0xd29d53);
    paint(new THREE.BoxGeometry(1.68,.50,.22).translate(0,.25,face*2.015),0x263743);
    for (const y of [.12,.36]) {
      paint(new THREE.BoxGeometry(1.45,.048,.028).translate(0,y,face*2.142),0xbdc9d0);
    }
    for (const side of [-1,1]) {
      paint(new THREE.BoxGeometry(.30,1.52,.21).translate(face*1.99,0,side*.59),0xb1bbc1);
      paint(new THREE.BoxGeometry(.24,.135,.07).translate(side*.70,-.28,face*2.114),0xffae59,fixtures);
      paint(new THREE.TorusGeometry(.205,.028,6,14).rotateX(Math.PI/2).translate(side*.77,-1.51,face*.64),0x82fff1,fixtures);
    }
    paint(new THREE.BoxGeometry(.81,.10,.074).translate(0,-.32,face*2.117),0xf8d79c);
  }
  const hull=new THREE.InstancedMesh(mergeGeometries(panels),new THREE.MeshStandardMaterial({
    vertexColors:true,roughness:.48,metalness:.31,
  }),CARGO_RAILS.length);
  const lamps=new THREE.InstancedMesh(mergeGeometries(fixtures),new THREE.MeshBasicMaterial({
    vertexColors:true,toneMapped:false,
  }),CARGO_RAILS.length);
  [...panels,...fixtures].forEach(part=>part.dispose());
  root.add(hull,lamps);
  hull.frustumCulled=lamps.frustumCulled=false;
  const object=new THREE.Object3D();
  return time=>{
    for (const [index,rail] of CARGO_RAILS.entries()) {
      stationCargoPose(rail,time,object.position);
      object.rotation.y=-rail.angle;
      object.updateMatrix();
      hull.setMatrixAt(index,object.matrix);
      lamps.setMatrixAt(index,object.matrix);
    }
    hull.instanceMatrix.needsUpdate=lamps.instanceMatrix.needsUpdate=true;
  };
}

export function createStationScenery(blockers,mobile,reducedMotion,seed,panorama,openings) {
  const root = new THREE.Group();
  root.name='Kepler Ring';
  const lasers=createStationLasers(seed);
  const laserEffects=createStationLaserEffects(lasers,reducedMotion);
  root.add(laserEffects.root);
  root.add(createArenaBackdrop('Kepler sky panorama',panorama,{heading:skyHeading,horizon:skyHorizon,exposure:1.12}),starGlints());
  const finish = metalFinish();
  const hull = new THREE.MeshStandardMaterial({color:0xbfcdd1,map:finish,metalness:.24,roughness:.56,side:THREE.DoubleSide});
  const deck = new THREE.MeshStandardMaterial({color:0x647989,map:finish,metalness:.27,roughness:.53,side:THREE.DoubleSide});
  const braces = new THREE.MeshStandardMaterial({color:0x223543,metalness:.30,roughness:.63,side:THREE.DoubleSide});
  const amber = new THREE.MeshBasicMaterial({color:0xffbd57,side:THREE.DoubleSide,toneMapped:false});
  const cool = new THREE.MeshBasicMaterial({color:0x8affec,side:THREE.DoubleSide,toneMapped:false});
  const light = new THREE.MeshBasicMaterial({color:0xd7ecff,side:THREE.DoubleSide,toneMapped:false});
  const laneMaterial = new THREE.MeshBasicMaterial({color:0x1d7f82,side:THREE.DoubleSide});
  const glass = new THREE.ShaderMaterial({
    side:THREE.DoubleSide,transparent:true,depthWrite:false,forceSinglePass:true,
    vertexShader:/* glsl */`
      varying vec2 pane;
      varying float angle;
      void main() {
        pane=uv;
        vec4 eye=modelViewMatrix*vec4(position,1.0);
        angle=abs(dot(normalize(-eye.xyz),normalize(normalMatrix*normal)));
        gl_Position=projectionMatrix*eye;
      }
    `,
    fragmentShader:/* glsl */`
      varying vec2 pane;
      varying float angle;
      void main() {
        float rim=pow(1.0-angle,3.0);
        float frame=smoothstep(.38,.50,abs(pane.y-.5));
        float band=exp(-38.0*abs(pane.y+.16*pane.x-.86));
        gl_FragColor=vec4(.27,.57,.88,min(.24,.027+rim*.13+frame*.09+band*.055));
        #include <colorspace_fragment>
      }
    `,
  });
  const hullBatches = new Map();
  const pools=[];
  const sectorLights=[
    new THREE.MeshBasicMaterial({color:0x64e7df,side:THREE.DoubleSide,toneMapped:false}),
    new THREE.MeshBasicMaterial({color:0xffcc88,side:THREE.DoubleSide,toneMapped:false}),
    new THREE.MeshBasicMaterial({color:0x9cc7ff,side:THREE.DoubleSide,toneMapped:false}),
    new THREE.MeshBasicMaterial({color:0xc9aeff,side:THREE.DoubleSide,toneMapped:false}),
  ];
  for (const material of [hull,deck,braces,glass,cool,light,...sectorLights]) openings.attach(material);
  const steps = mobile ? 6 : 8;
  function add(material,geometry) {
    if (!hullBatches.has(material)) hullBatches.set(material,[]);
    hullBatches.get(material).push(geometry);
  }
  function wall(material,r,a0,a1,y0,y1,segments=steps) {
    add(material,sweep(segments,(u,v)=>stationPoint(THREE.MathUtils.lerp(a0,a1,u),r,THREE.MathUtils.lerp(y0,y1,v))));
  }
  function deckPanel(material,r0,r1,a0,a1,y,segments=steps) {
    add(material,sweep(segments,(u,v)=>stationPoint(THREE.MathUtils.lerp(a0,a1,u),THREE.MathUtils.lerp(r0,r1,v),y)));
  }
  function fitting(material,a,r,y,x,height,z) {
    const position=stationPoint(a,r,y);
    add(material,new THREE.BoxGeometry(x,height,z).rotateY(-a).translate(position.x,y,position.z));
  }

  for (let index=0;index<bays;index++) {
    const a0=index*turn/bays, a1=(index+1)*turn/bays;
    const mid=(a0+a1)/2;
    const sectorLight=sectorLights[Math.floor(index*sectorLights.length/bays)];
    deckPanel(deck,inner,outer,a0,a1,floor);
    deckPanel(braces,inner,outer,a0,a1,roof);
    deckPanel(hull,inner+.85,outer-.85,a0+.018,a1-.018,roof-.064);
    deckPanel(braces,inner+1.3,outer-1.3,a0+.013,a1-.013,floor+.042);
    deckPanel(deck,inner+1.6,outer-1.6,a0+.026,a1-.026,floor+.078);
    for (const radius of [inner,outer]) {
      const inward=radius===inner ? 1 : -1;
      const liner=radius+.12*inward;
      const side=radius+.19*inward;
      wall(braces,radius,a0,a1,floor,floor+2.4);
      wall(hull,radius,a0,a1,roof-2.3,roof);
      wall(glass,radius,a0,a1,floor+2.4,roof-2.3);
      wall(hull,liner,a0+.014,a1-.014,floor+.43,floor+1.88);
      wall(braces,side,a0,a1,floor+2.02,floor+2.42);
      wall(light,side,a0+.025,a1-.025,floor+2.16,floor+2.28);
      wall(cool,side,a0+.028,a1-.028,roof-2.70,roof-2.57);
      wall(braces,side,a0,a0+.018,floor+.02,roof,1);
      wall(braces,side,a1-.018,a1,floor+.02,roof,1);
      wall(braces,side,mid-.004,mid+.004,floor+2.42,roof-2.3,1);
      fitting(hull,a0,radius+inward*.11,(floor+roof)/2,.46,roof-floor,radius===outer?1.86:1.18);
      deckPanel(cool,radius+inward*.60,radius+inward*.75,a0+.031,a1-.031,floor+.10);
      deckPanel(light,radius+inward*2.9,radius+inward*3.11,a0+.032,a1-.032,roof-.085);
      wall(sectorLight,side,a0+.039,a0+.09,floor+.96,floor+1.13,2);
      wall(sectorLight,side,a1-.09,a1-.039,floor+.96,floor+1.13,2);
      for (const y of [floor+.56,floor+.63,floor+1.63]) {
        wall(braces,side,a0+.12,a1-.12,y,y+.042,4);
      }
      if (index%3===0) {
        fitting(braces,mid,side,floor+1.16,.12,.64,1.61);
        for (let slot=-2;slot<=2;slot++) {
          const grille=stationPoint(mid+slot*.017,side+inward*.071,floor+1.16);
          add(hull,new THREE.BoxGeometry(.028,.46,radius===outer?.17:.10).rotateY(-mid)
            .translate(grille.x,grille.y,grille.z));
        }
        fitting(sectorLight,mid-.046,side+inward*.075,floor+1.42,.032,.075,.34);
      }
      // Dark inset mullions and pale trim frame the views through both sides.
      wall(hull,liner,a0+.016,a0+.029,floor+2.42,roof-2.3,1);
      wall(hull,liner,a1-.029,a1-.016,floor+2.42,roof-2.3,1);
      pools.push({...stationPoint(mid,radius+inward*3.4,floor+.166),width:8.8,depth:radius===outer?12.5:7.0,
        color:sectorLight.color,intensity:.27,angle:-mid});

    }
    for (const r of [inner+8,outer-8]) {
      deckPanel(light,r,r+.14,mid-.041,mid+.042,floor+.105,2);
    }
    fitting(braces,a0,(inner+outer)/2,roof-.19,outer-inner,.38,.65);
    fitting(light,a0,(inner+outer)/2,roof-.389,outer-inner-2,.025,.18);
    const midRadius=(inner+outer)/2;
    fitting(braces,mid,midRadius,roof-.151,6.8,.20,.89);
    fitting(sectorLight,mid,midRadius,roof-.259,5.85,.022,.28);
    fitting(braces,mid,midRadius,floor+.085,4.5,.025,.12);

  }

  for (const {angle} of SLIPSTREAM_LANES) {
    const {inner:r0,outer:r1,halfAngle:h}=SLIPSTREAM;
    deckPanel(laneMaterial,r0,r1,angle-h,angle+h,floor+.11);
    deckPanel(cool,r0,r0+.14,angle-h,angle+h,floor+.135);
    deckPanel(cool,r1-.14,r1,angle-h,angle+h,floor+.135);
    for (let offset=-2;offset<=2;offset++) {
      const a=angle+offset*.062;
      const half=.025;
      // Paired luminous chevrons are readable when circling in either direction.
      for (const sign of [-1,1]) {
        add(cool,sweep(4,(u,v)=>{
          const r=THREE.MathUtils.lerp(r0+.8,r1-.8,u);
          const bend=sign*half*(1-Math.abs(2*u-1));
          return stationPoint(a+sign*.012+bend+v*.009,r,floor+.153);
        }));
      }
    }
  }

  for (const {angle} of CARGO_RAILS) {
    deckPanel(braces,CARGO.inner-.7,CARGO.outer+.7,angle-.058,angle+.058,floor+.11);
    deckPanel(amber,CARGO.inner-.72,CARGO.outer+.72,angle-.058,angle-.051,floor+.135);
    deckPanel(amber,CARGO.inner-.72,CARGO.outer+.72,angle+.051,angle+.058,floor+.135);
    for (let r=CARGO.inner-.5;r<CARGO.outer;r+=1.4) {
      fitting(amber,angle,r,floor+.146,.36,.018,1.15);
    }
    for (const r of [CARGO.inner,CARGO.outer]){
      fitting(braces,angle,r,roof-.16,2.2,.32,2.2);
      fitting(amber,angle,r,roof-.334,1.65,.024,1.65);
    }
  }

  const column = new THREE.CylinderGeometry(1,1,1,16);
  const proxy = new THREE.InstancedMesh(column,new THREE.MeshBasicMaterial({visible:false}),blockers.length);
  const object=new THREE.Object3D();
  blockers.forEach(({center:{x,y,z},radius,verticalRadius},i)=>{
    object.position.set(x,y,z);
    object.scale.set(radius,verticalRadius*2,radius);
    object.updateMatrix();
    proxy.setMatrixAt(i,object.matrix);
    add(deck,new THREE.CylinderGeometry(radius*.94,radius*.94,verticalRadius*2-.3,16).translate(x,y-.15,z));
    add(hull,new THREE.CylinderGeometry(radius*.82,radius, .46,16).translate(x,y+verticalRadius-.23,z));
    add(braces,new THREE.CylinderGeometry(radius,radius,.23,16).translate(x,y+.12,z));
    add(cool,new THREE.CylinderGeometry(radius*.39,radius*.39,.04,16).translate(x,y+verticalRadius+.006,z));
  });
  root.add(proxy,createLightPools('Station lighting on the deck',pools));
  for (const [material,parts] of hullBatches) {
    root.add(new THREE.Mesh(mergeGeometries(parts),material));
    parts.forEach(piece=>piece.dispose());
  }
  const moveCargo=cargoFleets(root,mobile);
  function update(time,listener) {
    moveCargo(time);
    laneMaterial.color.setHex(0x1d7f82).multiplyScalar(reducedMotion.matches ? 1 : 1+.16*Math.sin(time*3));
    return laserEffects.update(time,listener);
  }
  update(0);
  return {root,solids:[proxy],update,hitLaser:lasers.hit};
}
