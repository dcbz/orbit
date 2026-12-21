import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SUN_WARDS, TOMB_BOUNDS, TOMB_UPDRAFTS, sunWardState } from './tomb-rules.js';
import { createLightPools } from './arena-backdrop.js';
import { TOMB_POOL, createReflectingPool, createSunShafts } from './tomb-atmosphere.js';
import { createTombDesert } from './tomb-desert.js';

const {halfX,halfZ,floor,roof} = TOMB_BOUNDS;
const width = 2*halfX, depth = 2*halfZ, height = roof-floor;

function stoneTexture() {
  const canvas = document.createElement('canvas');
  const size = canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d');
  let seed = 0xd283f;
  const random = () => ((seed = (Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  ctx.fillStyle = '#57412f';
  ctx.fillRect(0,0,size,size);
  for (let row=0;row<4;row++) {
    for (let col=-1;col<4;col++) {
      const x = col*128 + row%2*64, y = row*128;
      const value = 149+Math.floor(random()*44);
      const shade = delta=>`rgb(${value+delta},${value-21+delta},${value-43+delta})`;
      const stone = ctx.createLinearGradient(x,y,x+95,y+128);
      stone.addColorStop(0,shade(22));
      stone.addColorStop(.36,shade(3));
      stone.addColorStop(.88,shade(-8));
      stone.addColorStop(1,shade(-31));
      ctx.fillStyle = stone;
      ctx.fillRect(x+1,y+1,125,125);
      ctx.save();
      ctx.beginPath();
      ctx.rect(x+4,y+4,120,120);
      ctx.clip();
      for (let i=0;i<240;i++) {
        const startX = x+random()*128, startY = y+random()*128;
        ctx.strokeStyle = random()>.48 ? '#ffe4c327' : '#2a180c24';
        ctx.lineWidth = .45+random()*1.6;
        ctx.beginPath();
        ctx.moveTo(startX,startY);
        ctx.lineTo(startX+random()*37,startY+random()*3.5);
        ctx.stroke();
      }
      ctx.restore();
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

function friezeTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#203e48';
  ctx.fillRect(0,0,512,128);
  ctx.fillStyle = '#a56825';
  ctx.fillRect(0,0,512,8);
  ctx.fillRect(0,120,512,8);
  ctx.fillStyle = '#e6bb71';
  ctx.fillRect(0,10,512,2);
  ctx.fillRect(0,116,512,2);

  const marks = [
    [[[0,17],[49,17],[53,23],[36,35],[19,39],[0,36]],[[5,35],[0,43],[48,44]],[[43,9],[43,23]]],
    [[[23,3],[23,48]],[[7,26],[39,26]],[[23,3],[14,6],[12,14],[23,23],[34,14],[32,6],[23,3]]],
    [[[3,43],[24,4],[45,43],[3,43]],[[15,36],[23,19],[33,36]]],
    [[[1,26],[15,16],[35,16],[50,26],[34,34],[13,35],[1,26]],[[24,21],[24,29]],[[31,34],[36,46],[46,43]]],
    [[[1,27],[11,20],[20,28],[31,21],[40,28],[50,21]],[[1,39],[11,32],[20,40],[31,33],[40,40],[50,33]]],
    [[[9,47],[16,9],[22,5],[29,10],[26,22],[45,21]],[[37,15],[37,46]],[[24,35],[24,47]]],
  ];
  for (let row=0;row<2;row++) {
    for (let i=0;i<8;i++) {
      ctx.save();
      ctx.translate(8+i*64,13+row*52);
      ctx.lineCap = ctx.lineJoin = 'round';
      for (const line of marks[(i+row*3)%marks.length]) {
        ctx.beginPath();
        line.forEach(([x,y],j)=>j ? ctx.lineTo(x,y) : ctx.moveTo(x,y));
        ctx.lineWidth = 4;
        ctx.strokeStyle = '#142b36';
        ctx.stroke();
        ctx.translate(0,-1);
        ctx.lineWidth = 2.4;
        ctx.strokeStyle = i%3===0 ? '#83baad' : '#d6a458';
        ctx.stroke();
        ctx.translate(0,1);
      }
      ctx.restore();
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  return texture;
}

const fxVertex = /* glsl */`
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0);
  }
`;

function wardMaterial(clock) {
  return new THREE.ShaderMaterial({
    uniforms:{clock,strength:{value:0}},
    vertexShader:fxVertex,
    fragmentShader:/* glsl */`
      uniform float clock, strength;
      varying vec2 vUv;
      void main() {
        vec2 uv = vUv;
        float upper = smoothstep(.73,.99,uv.y)*(1.0-smoothstep(.96,1.0,uv.y));
        float lower = exp(-uv.y*18.0);
        float frame = pow(abs(uv.x*2.0-1.0),18.0)+lower+upper*.44;
        float bands = pow(.5+.5*cos(uv.y*83.0+sin(uv.x*32.0)-clock*11.0),9.0);
        float ribbons = pow(.5+.5*cos(uv.x*68.0+2.0*sin(uv.y*8.0-clock*2.0)),9.0);
        float power = mix(.32+.18*sin(clock*8.0),1.0,strength);
        float alpha = power*(frame*.64+strength*(.16+bands*.34)+ribbons*(.15+strength*.19));
        vec3 amber = mix(vec3(1.0,.24,.035),vec3(1.0,.77,.28),min(1.0,frame+bands*strength));
        gl_FragColor = vec4(amber,clamp(alpha,0.0,1.0));
        #include <colorspace_fragment>
      }
    `,
    side:THREE.DoubleSide,forceSinglePass:true,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
  });
}

function flameMaterial(clock) {
  return new THREE.ShaderMaterial({
    uniforms:{clock},
    vertexShader:fxVertex,
    fragmentShader:/* glsl */`
      uniform float clock;
      varying vec2 vUv;
      void main() {
        float y = vUv.y;
        float x = (vUv.x-.5)*2.0;
        float tail = sin(y*11.0-clock*8.0)*y*.15+sin(y*18.0+clock*3.0)*y*.11;
        float flame = 1.0-length(vec2((x+tail)*mix(2.3,4.2,y),(y-.18)*1.68));
        float wisps = .13*sin(x*22.0+y*20.0-clock*13.0);
        float core = smoothstep(.15,.48,flame+wisps);
        float halo = exp(-3.8*length(vec2(x,(y-.28)*1.3)));
        float edges = smoothstep(0.0,.08,y)*(1.0-smoothstep(.72,1.0,y))*(1.0-smoothstep(.6,.98,abs(x)));
        vec3 color = mix(vec3(.92,.17,.014),vec3(1.0,.86,.43),smoothstep(.13,.65,flame));
        gl_FragColor = vec4(color,edges*(core*.92+halo*.6));
        #include <colorspace_fragment>
      }
    `,
    side:THREE.DoubleSide,forceSinglePass:true,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
  });
}

function addDust(root,clock,mobile) {
  const spots = [];
  for (let i=0;i<(mobile ? 45 : 88);i++) {
    spots.push(Math.sin(i*91.49)*30, floor+1+height*(.5+.46*Math.sin(i*113.88)),Math.cos(i*61.14)*30);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(spots,3));
  const material = new THREE.ShaderMaterial({
    uniforms:{clock},
    vertexShader:/* glsl */`
      uniform float clock;
      varying float glow;
      void main() {
        float phase = position.x*.5+position.z*.32;
        vec3 pos = position+vec3(.47*sin(phase+clock*.64),.55*cos(phase-clock*.65),.65*sin(phase-clock*.35));
        vec4 eye = modelViewMatrix*vec4(pos,1.0);
        glow = (.5+.5*sin(phase+clock*1.1))*(1.0-smoothstep(8.0,58.0,-eye.z));
        gl_Position = projectionMatrix*eye;
        gl_PointSize = clamp(46.0/max(-eye.z,1.0),1.0,4.0);
      }
    `,
    fragmentShader:/* glsl */`
      varying float glow;
      void main() {
        float alpha = (1.0-smoothstep(.12,.5,length(gl_PointCoord-.5)))*glow;
        gl_FragColor = vec4(1.0,.57,.23,alpha*.72);
        #include <colorspace_fragment>
      }
    `,
    transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
  });
  root.add(new THREE.Points(geometry,material));
}

export function createTombScenery(blockers,mobile,reducedMotion,muralTexture,sandTexture,limestoneTexture,openings) {
  const root = new THREE.Group();
  root.name = 'Tomb of the Sun';
  const clock = {value:0};
  const stoneMap=stoneTexture();
  const stone = new THREE.MeshStandardMaterial({map:stoneMap,bumpMap:mobile ? null : stoneMap,
    bumpScale:.115,vertexColors:true,roughness:.87});
  stone.userData.ownsMap = true;
  const relief = new THREE.MeshStandardMaterial({map:friezeTexture(),roughness:.78,
    emissive:0x45321b,emissiveIntensity:.28});
  relief.userData.ownsMap = true;
  openings.attach(stone);
  openings.attach(relief);
  const bronze = new THREE.MeshStandardMaterial({color:0x976034,roughness:.37,metalness:.52});
  const gold = new THREE.MeshStandardMaterial({color:0xe4a44f,roughness:.39,metalness:.42,
    emissive:0x723804,emissiveIntensity:.21});
  const lapis = new THREE.MeshStandardMaterial({color:0x256983,roughness:.51,metalness:.17,
    emissive:0x0d354a,emissiveIntensity:.20});
  const amber = new THREE.MeshBasicMaterial({color:0xffb75f});
  const solar = new THREE.MeshBasicMaterial({color:0xffd793});
  const obsidian = new THREE.MeshStandardMaterial({color:0x3b303b,roughness:.53,metalness:.18});
  const papyrus = new THREE.MeshStandardMaterial({color:0x657442,roughness:.87,side:THREE.DoubleSide});
  const mural = new THREE.MeshStandardMaterial({map:muralTexture,roughness:.94,
    emissive:0x6e4b37,emissiveIntensity:.34});
  const windowZ=1, windowY=-3, windowWidth=28.8, windowHeight=10.6, revealDepth=3.2;
  const jambs=[windowZ-windowWidth/2,windowZ+windowWidth/2];
  const sill=windowY-windowHeight/2, lintel=windowY+windowHeight/2;
  const brazierPositions = [[-32,-22],[-32,22],[32,-22],[32,22],[-20,-32],[20,-32],[-20,32],[20,32]];
  const shadedStone = new THREE.Color(0x969080), litStone = new THREE.Color(0xffce8e);
  const poolTint = new THREE.Color(0x6eafb4), tint = new THREE.Color();
  const batches = new Map();
  function add(material,geometry) {
    if (material===stone) {
      const positions = geometry.attributes.position;
      const colors = [];
      for (let i=0;i<positions.count;i++) {
        const x=positions.getX(i), y=positions.getY(i), z=positions.getZ(i);
        let light = .07 + .45*Math.exp(-(x*x+(z-2)**2)/430)*(1-.47*(y-floor)/height);
        for (const [bx,bz] of brazierPositions) {
          light += .91*Math.exp(-((x-bx)**2+(z-bz)**2+(y+5)**2)/74);
        }
        for (const shaft of TOMB_UPDRAFTS)
          light += .67*Math.exp(-((x-shaft.x)**2+(z-shaft.z)**2)/48);
        light += .64*Math.exp(-((x+halfX)**2+(y-windowY)**2+.16*(z-windowZ)**2)/94);
        const pondDistance = (x-TOMB_POOL.x)**2+(z-TOMB_POOL.z)**2+(y-floor)**2;
        tint.copy(shadedStone).lerp(litStone,Math.min(1,light)).lerp(poolTint,.66*Math.exp(-pondDistance/115));
        colors.push(tint.r,tint.g,tint.b);
      }
      geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
    }
    if (!batches.has(material)) batches.set(material,[]);
    batches.get(material).push(geometry);
  }
  function box(material,x,y,z,sx,sy,sz) {
    const geometry = new THREE.BoxGeometry(sx,sy,sz).translate(x,y,z);
    if (material===stone) {
      const uv = geometry.attributes.uv;
      // The stone grid follows each face's physical dimensions.
      const dimensions = [[sz,sy],[sz,sy],[sx,sz],[sx,sz],[sx,sy],[sx,sy]];
      for (let i=0;i<uv.count;i++) {
        const [u,v] = dimensions[Math.floor(i/4)];
        uv.setXY(i,uv.getX(i)*u/10+.13,uv.getY(i)*v/10+.26);
      }
    }
    add(material,geometry);
  }
  function plane(material,w,h,x,y,z,rx,ry,tilesX=1,tilesY=1) {
    const step = mobile ? 5 : 3.5;
    const divisions = material===stone ? [Math.ceil(w/step),Math.ceil(h/step)] : [1,1];
    const geometry = new THREE.PlaneGeometry(w,h,...divisions);
    const uv = geometry.attributes.uv;
    for (let i=0;i<uv.count;i++) uv.setXY(i,uv.getX(i)*tilesX,uv.getY(i)*tilesY);
    geometry.rotateX(rx).rotateY(ry).translate(x,y,z);
    add(material,geometry);
  }
  function oval(material,x,y,z,sx,sy,sz) {
    add(material,new THREE.SphereGeometry(1,16,10).scale(sx,sy,sz).translate(x,y,z));
  }
  function profile(material,x,y,z,points) {
    add(material,new THREE.LatheGeometry(points.map(([r,h])=>new THREE.Vector2(r,h)),mobile?10:18).translate(x,y,z));
  }

  plane(stone,width,depth,0,floor,0,-Math.PI/2,0,7,7);
  plane(stone,width,depth,0,roof,0,Math.PI/2,0,7,7);
  for (const side of [-1,1]) {
    plane(stone,width,height,0,(floor+roof)/2,side*halfZ,0,side===1?Math.PI:0,6,3);
    if (side===1) plane(stone,depth,height,halfX,(floor+roof)/2,0,0,-Math.PI/2,6,3);
    for (const y of [-5.8,9.5]) {
      plane(relief,width,2.4,0,y,side*(halfZ-.02),0,side===1?Math.PI:0,6);
      if (side===1 || y>lintel) plane(relief,depth,2.4,side*(halfX-.02),y,0,0,-side*Math.PI/2,6);
    }
    for (const y of [floor+.66,roof-.84]) {
      box(stone,0,y,side*(halfZ-.12),width,1.28,.24);
      box(stone,side*(halfX-.12),y,0,.24,1.28,depth);
    }
  }

  // The stone reveal separates the chamber from the exterior geometry.
  // The analytic arena boundary still closes the opening.
  const sidePanels=[[-halfZ,jambs[0]],[jambs[1],halfZ]];
  for (const [start,end,bottom,top] of [
    ...sidePanels.map(([start,end])=>[start,end,floor,roof]),
    [...jambs,floor,sill], [...jambs,lintel,roof],
  ]) {
    plane(stone,end-start,top-bottom,-halfX,(bottom+top)/2,(start+end)/2,0,Math.PI/2,
      6*(end-start)/depth,3*(top-bottom)/height);
  }
  for (const [start,end] of sidePanels) {
    plane(relief,end-start,2.4,-halfX+.02,-5.8,(start+end)/2,0,Math.PI/2,6*(end-start)/depth);
  }

  const revealX=-halfX-revealDepth/2;
  for (const [i,z] of jambs.entries()) {
    const outward=i===0 ? -1 : 1;
    box(stone,revealX+.06,windowY,z+outward*.44,revealDepth+.36,windowHeight,.88);
    box(lapis,-halfX+.065,windowY,z+outward*.62,.22,windowHeight,.32);
  }
  box(stone,revealX+.05,sill-.33,windowZ,revealDepth+.38,.66,windowWidth+1.76);
  box(stone,revealX+.05,lintel+.55,windowZ,revealDepth+.38,1.1,windowWidth+1.76);
  plane(relief,windowWidth+1.57,.81,-halfX+.252,lintel+.55,windowZ,0,Math.PI/2,2.8);
  box(gold,-halfX+.19,sill-.23,windowZ,.10,.08,windowWidth+1.27);

  const barsX=-halfX-1.23;
  for (let bar=-4;bar<=4;bar++) {
    const z=windowZ+bar*2.88;
    add(bronze,new THREE.CylinderGeometry(.14,.17,windowHeight,8)
      .rotateY(Math.PI/8).translate(barsX,windowY,z));
    for (const y of [sill+.37,lintel-.37]) box(obsidian,barsX,y,z,.41,.52,.41);
  }
  for (const y of [sill+.66,lintel-.66]) box(bronze,barsX-.06,y,windowZ,.24,.20,windowWidth+.12);

  root.add(createTombDesert(mobile,sandTexture,limestoneTexture));

  for (const side of [-1,1]) {
    plane(relief,depth-10,.84,side*9.6,floor+.018,0,-Math.PI/2,Math.PI/2,8);
    plane(relief,width-10,.84,0,floor+.018,side*29.25,-Math.PI/2,0,8);
  }

  const muralZ=-halfZ+.24, muralY=2.15;
  plane(mural,30,15,0,muralY,muralZ,0,0);
  for (const side of [-1,1]) {
    box(stone,side*15.35,muralY,muralZ-.03,.71,15.75,.20);
    box(gold,side*15.01,muralY,muralZ+.015,.11,15.05,.10);
    box(stone,0,muralY+side*7.79,muralZ-.03,31.41,.60,.20);
    box(gold,0,muralY+side*7.53,muralZ+.015,30.12,.10,.10);
  }

  // Low glazed edging, a band of papyrus and water rippling under the west aisle.
  const {x:poolX,z:poolZ,width:poolW,depth:poolD}=TOMB_POOL;
  root.add(createReflectingPool(clock));
  for (const side of [-1,1]) {
    box(lapis,poolX+side*(poolW*.5+.09),floor+.082,poolZ,.20,.165,poolD+.35);
    box(lapis,poolX,floor+.082,poolZ+side*(poolD*.5+.09),poolW+.35,.165,.20);
    box(gold,poolX+side*(poolW*.5+.09),floor+.172,poolZ,.055,.022,poolD+.25);
  }
  for (let bunch=0;bunch<5;bunch++) {
    const z=poolZ-4.8+bunch*2.4;
    for (let leaf=0;leaf<5;leaf++) {
      const blade=new THREE.ConeGeometry(.094,.74+(leaf%3)*.22,5,1)
        .rotateZ((leaf-2)*.23).rotateY(bunch*1.9).translate(poolX-poolW*.5-.51,floor+.46,z+(leaf-2)*.072);
      add(papyrus,blade);
      oval(papyrus,poolX-poolW*.5-.51-(leaf-2)*.09,floor+.88+(leaf%3)*.1,z+(leaf-2)*.1,.102,.039,.09);
    }
  }

  for (const {x,z,radius} of TOMB_UPDRAFTS) {
    add(gold,new THREE.TorusGeometry(radius*.57,.115,7,36).rotateX(Math.PI/2).translate(x,roof-.10,z));
    add(solar,new THREE.CircleGeometry(radius*.53,36).rotateX(Math.PI/2).translate(x,roof-.07,z));
    for (const side of [-1,1]) {
      box(bronze,x+side*.66,roof-.17,z,.10,.045,radius*.96);
      box(bronze,x,roof-.17,z+side*.66,radius*.96,.045,.10);
    }
    add(gold,new THREE.RingGeometry(radius*.88,radius*.91,40).rotateX(-Math.PI/2).translate(x,floor+.06,z));
    for (const side of [-1,1]) {
      box(lapis,x+side*radius*.70,floor+.084,z,.27,.16,.45);
      box(gold,x+side*radius*.70,floor+.174,z,.13,.022,.29);
    }
  }
  for (const x of [-25,-13,0,13,25]) {
    box(stone,x,roof-.14,0,1.65,.28,depth);
    box(lapis,x,roof-.282,0,.42,.022,depth);
  }

  // The visible piers, pedestal and ward posts share dimensions with the
  // collision layout. An invisible instanced proxy keeps the camera outside.
  const solidGeometry = new THREE.BoxGeometry(1,1,1);
  const solidMaterial = new THREE.MeshBasicMaterial({visible:false});
  const solids = new THREE.InstancedMesh(solidGeometry,solidMaterial,blockers.length);
  const object = new THREE.Object3D();
  blockers.forEach(({center:{x,y,z},halfX:hx,halfZ:hz,verticalRadius:hy,kind},index)=>{
    object.position.set(x,y,z);
    object.scale.set(2*hx,2*hy,2*hz);
    object.updateMatrix();
    solids.setMatrixAt(index,object.matrix);
    if (kind==='column') {
      box(stone,x,y,z,2*hx-.12,2*hy,2*hz-.12);
      for (const level of [y-hy+.42,y+hy-2.3,y+hy-.39]) {
        box(stone,x,level,z,2*hx,.78,2*hz);
      }
      box(lapis,x,roof-1.22,z,2*hx,1.15,2*hz);
      box(gold,x,roof-.91,z,2*hx+.016,.10,2*hz+.016);
      box(gold,x,roof-1.68,z,2*hx+.016,.08,2*hz+.016);
      for (const side of [-1,1]) {
        for (const offset of [-.83,-.42,0,.42,.83]) {
          box(gold,x+offset,roof-1.27,z+side*(hz+.015),.073,.61,.06);
          box(gold,x+side*(hx+.015),roof-1.27,z+offset,.06,.61,.073);
        }
      }
      for (const side of [-1,1]) {
        for (const level of [-8,6.8,roof-1.35]) {
          plane(relief,2.92,level>13?1:1.4,x,level,z+side*(level>13 ? hz+.016 : hz-.05),0,side===1?0:Math.PI);
          plane(relief,2.92,level>13?1:1.4,x+side*(level>13 ? hx+.016 : hx-.05),level,z,0,side*Math.PI/2);
        }
      }
    } else if (kind==='dais') {
      box(stone,x,y-.39,z,2*hx,2*hy-.78,2*hz);
      box(stone,x,y+hy-.54,z,2*hx-.14,1.08,2*hz-.14);
      box(lapis,x,y+hy-.56,z,2*hx-.08,.43,2*hz-.08);
      box(gold,x,y+hy-.26,z,2*hx-.1,.075,2*hz-.1);
    } else if (kind==='sarcophagus') {
      box(lapis,x,y-.54,z,2*hx,2*hy-1.08,2*hz);
      for (const side of [-1,1]) {
        plane(relief,2*hz-.16,1.85,x+side*(hx+.012),y-.54,z,0,side*Math.PI/2,1.4);
        plane(relief,2*hx-.1,1.85,x,y-.54,z+side*(hz+.012),0,side===1?0:Math.PI);
      }
      box(gold,x,y+.51,z,2*hx-.02,.39,2*hz-.02);
      oval(gold,x,y+.57,z-.3,hx-.04,1.03,hz-.33);
      oval(lapis,x,y+1.13,z-3.3,1.31,.73,1.18);
      oval(gold,x,y+1.42,z-3.51,.85,.67,.78);
      for (let i=0;i<6;i++) box(lapis,x,y+.99-i*.014,z-.43+i*.73,3.24,.085,.23);
      for (const side of [-1,1]) {
        oval(obsidian,x+side*.29,y+1.78,z-3.78,.10,.038,.084);
        oval(gold,x+side*.20,y+1.66,z-3.55,.13,.10,.21);
        box(gold,x+side*.63,y+1.61,z-2.37,.25,.18,1.33);
        box(bronze,x+side*.63,y+1.71,z-2.07,.30,.047,.31);
      }
    } else if (kind==='gateway-post') {
      box(stone,x,y,z,2*hx,2*hy,2*hz);
      box(lapis,x,y+hy-1.12,z,2*hx+.014,1.23,2*hz+.014);
      box(gold,x,y+hy-1.68,z,2*hx+.025,.12,2*hz+.025);
      box(obsidian,x,y-hy+.42,z,2*hx+.02,.84,2*hz+.02);
      for (const side of [-1,1]) {
        plane(relief,1.65,1.06,x,y+.87,z+side*(hz+.024),0,side===1?0:Math.PI);
      }
    } else if (kind==='gateway-lintel') {
      box(stone,x,y,z,2*hx,2*hy,2*hz);
      box(lapis,x,y+.43,z,2*hx,1.23,2*hz+.016);
      box(gold,x,y+hy-.16,z,2*hx+.05,.19,2*hz+.04);
      for (const side of [-1,1]) {
        plane(relief,2*hx-.48,1.18,x,y+.40,z+side*(hz+.028),0,side===1?0:Math.PI,1.25);
        oval(gold,x,y+.36,z+side*(hz+.06),.54,.49,.11);
      }
    } else if (kind==='guardian') {
      box(stone,x,y-hy+.88,z,2*hx,1.76,2*hz);
      box(lapis,x,y-hy+1.77,z,2*hx-.15,.31,2*hz-.15);
      oval(obsidian,x,y-.52,z,1.23,3.58,1.23);
      oval(obsidian,x,y+2.58,z,1.55,1.11,1.22);
      oval(gold,x,y+2.81,z+.15,1.42,.46,1.12);
      oval(obsidian,x,y+3.76,z+.24,.89,1.08,1.01);
      oval(obsidian,x,y+3.53,z+.94,.64,.40,.67);
      for (const side of [-1,1]) {
        add(obsidian,new THREE.ConeGeometry(.38,1.96,5).scale(1,1,.76)
          .rotateZ(-side*.14).translate(x+side*.54,y+4.89,z+.07));
        oval(gold,x+side*.38,y+3.93,z+1.04,.15,.099,.12);
        oval(obsidian,x+side*1.04,y-.35,z+.94,.38,2.41,.49);
        oval(gold,x+side*1.04,y-2.48,z+1.05,.40,.16,.43);
      }
    } else if (kind==='relic-altar') {
      box(stone,x,y-hy+1.24,z,2*hx,2.48,2*hz);
      box(lapis,x,y-hy+2.45,z,2*hx-.15,.27,2*hz-.15);
      for (const [dx,dz,s] of [[-1.05,-.68,1],[.94,-.63,.83],[.08,.98,.73]]) {
        profile(bronze,x+dx,y-hy+2.58,z+dz,
          [[0,0],[.36*s,0],[.65*s,.54*s],[.54*s,1.08*s],[.30*s,1.27*s],[.32*s,1.51*s],[0,1.51*s]]);
        profile(gold,x+dx,y-hy+2.58,z+dz,[[.52*s,.89*s],[.56*s,.94*s],[.54*s,.99*s]]);
      }
    } else {
      box(stone,x,y,z,2*hx,2*hy,2*hz);
      box(lapis,x,y+hy-.44,z,2*hx,.84,2*hz);
      box(gold,x,y+hy-.85,z,2*hx,.13,2*hz);
    }
  });
  root.add(solids);

  const fire = flameMaterial(clock);
  for (const [x,z] of brazierPositions) {
    profile(bronze,x,floor,z,[[0,0],[.77,0],[.77,.17],[.31,.32],[.23,3.47],[.48,3.62],[.96,3.95],[1.02,4.13],[.89,4.2],[.62,3.99],[0,3.98]]);
    profile(gold,x,floor,z,[[.88,4.1],[1.04,4.1],[1.04,4.23],[.88,4.23]]);
    oval(amber,x,floor+4.16,z,.68,.07,.68);
    for (const rotation of [0,Math.PI/2]) plane(fire,3.8,4.2,x,floor+6.12,z,0,rotation);
  }

  for (const [material,parts] of batches) {
    root.add(new THREE.Mesh(mergeGeometries(parts),material));
    parts.forEach(part=>part.dispose());
  }

  addDust(root,clock,mobile);
  root.add(createSunShafts(clock,mobile));
  root.add(createLightPools('Warm light on the tomb floor',[
    {x:-halfX+5.2,y:floor+.065,z:windowZ,width:15,depth:windowWidth+4,color:0xffd093,intensity:.34},
    ...TOMB_UPDRAFTS.map(({x,z,radius})=>({x,y:floor+.11,z,width:radius*2.9,depth:radius*2.9,color:0xffc66f,intensity:.51})),
    ...brazierPositions.map(([x,z])=>({x,y:floor+.055,z,width:8.8,depth:8.8,color:0xff9c49,intensity:.25})),
  ]));
  const wardGroup = new THREE.Group();
  root.add(wardGroup);
  const wards = SUN_WARDS.map(data=>{
    const {x,z,top,bottom,halfX} = data;
    const material = wardMaterial(clock);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(halfX*2,top-bottom),material);
    mesh.position.set(x,(top+bottom)/2,z);
    mesh.renderOrder = 1;
    wardGroup.add(mesh);
    return {data,mesh,state:null};
  });
  function update(time,listener) {
    clock.value = reducedMotion.matches ? 0 : time;
    let nearbyWarning = false;
    for (const ward of wards) {
      const {data,mesh} = ward;
      const state = sunWardState(data,time);
      if (state===ward.state) continue;
      ward.state = state;
      mesh.visible = state!=='idle';
      mesh.material.uniforms.strength.value = Number(state==='active');
      if (listener && state==='warning' && Math.hypot(listener.x-data.x,listener.z-data.z)<21)
        nearbyWarning = true;
    }
    return nearbyWarning;
  }
  update(0);
  return {root,solids:[solids],update,warm: (renderer,camera,scene)=>renderer.compile(wardGroup,camera,scene)};
}
