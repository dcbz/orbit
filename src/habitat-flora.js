import * as THREE from "three";
import { floorY } from "./habitat.js";
import { scatterMeadowFlowers } from "./garden-meadow.js";
import { softSprite } from "./particles.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// A gradient along each rock's height bakes contact shade into the lower ledges.
// The surface profile differs by habitat, even where collision volumes are shared.
export function landform(key, subdivisions=2) {
  const geo = new THREE.IcosahedronGeometry(1, subdivisions);
  const p = geo.attributes.position,
    colors = [];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i);
    const wave = Math.sin(3 * x + 2 * z) + 0.5 * Math.cos(6 * z - 3 * y + x);
    const band = Math.tanh(2 * Math.sin(y * 10 + 0.7 * wave));
    let radius = 1 + 0.09 * wave + (key === "reef" ? 0.09 : 0.045) * band;
    if (key === "garden") radius *= 1.03 - 0.1 * y;
    const elevation = key === "crystal" ? y + 0.085 * wave : y + 0.045 * wave;
    p.setXYZ(i, x * radius, elevation, z * radius);
    const shade = 0.53 + (0.4 * (y + 1)) / 2 + 0.06 * band;
    colors.push(
      shade,
      shade * (key === "garden" ? 1.08 : 1),
      shade * (key === "reef" ? 1.05 : 0.95),
    );
  }
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

// A crooked stem forks into the same spreading crown that the collision volume encloses.
export function gardenTreeGeometry(mobile=false) {
  const branchParts = [];
  function branch(start, end, baseRadius, tipRadius) {
    const axis = end.clone().sub(start);
    const piece = new THREE.CylinderGeometry(tipRadius, baseRadius, axis.length(), 7, 2, true);
    const pos = piece.attributes.position;
    const colors = [];
    for (let i = 0; i < pos.count; i++) {
      const rib = .72 + .18 * Math.sin(5 * Math.atan2(pos.getZ(i), pos.getX(i)) + pos.getY(i) * .3);
      colors.push(rib, rib * .9, rib * .76);
    }
    piece.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    piece.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0), axis.normalize()));
    piece.translate(...start.clone().lerp(end, .5).toArray());
    branchParts.push(piece);
  }
  const foot = new THREE.Vector3(0, -.25, 0);
  const fork = new THREE.Vector3(.12, 4.6, -.12);
  branch(foot, fork, .43, .26);
  for (let i = 0; i < 5; i++) {
    const a = 2.4 * i;
    const elbow = new THREE.Vector3(.76 * Math.cos(a), 5.72 + .16*i, .76*Math.sin(a));
    const tip = new THREE.Vector3(1.42*Math.cos(a+.23), 7.64 + .3*Math.sin(a), 1.42*Math.sin(a+.23));
    branch(fork, elbow, .23, .15);
    branch(elbow, tip, .155, .062);
  }
  const trunk = mergeGeometries(branchParts);
  branchParts.forEach(g => g.dispose());
  trunk.scale(1, 1/8, 1);
  trunk.translate(0, -.5, 0);

  // Faceted inner foliage gives the tree volume at a distance. Small folded
  // leaves around its perimeter break up the silhouette in a close pass.
  const positions = [], colors = [];
  const leafGreen = new THREE.Color(0x54853a);
  const litLeaf = new THREE.Color(0xa9b750);
  const spruce = new THREE.Color(0x345d43);
  const shade = new THREE.Color();
  let seed = 93415;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  function vertex(v, color, light) {
    positions.push(v.x, v.y, v.z);
    colors.push(color.r*light, color.g*light, color.b*light);
  }
  const lobes = [new THREE.Vector3(.08, .32, -.05)];
  for (let i = 0; i < 9; i++) {
    const a = TAU*i/9;
    const radius = .49 + .12*random();
    lobes.push(new THREE.Vector3(radius*Math.cos(a), (random()-.4)*.4, radius*Math.sin(a)));
  }
  const core = new THREE.IcosahedronGeometry(1, 0);
  const pos = core.attributes.position;
  const v = new THREE.Vector3();
  for (const lobe of lobes) {
    const width = .39 + random()*.13;
    const height = .31 + random()*.09;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos,i);
      const up = (v.y+1)*.5;
      shade.copy(spruce).lerp(leafGreen, .26+.65*up);
      v.multiply(new THREE.Vector3(width,height,width)).add(lobe);
      vertex(v,shade,.69+.28*up);
    }
    for (let i = 0; i < 30; i++) {
      const a = random()*TAU, y = random()*2-1, r = Math.sqrt(1-y*y);
      const dx=Math.cos(a), dz=Math.sin(a);
      const base=new THREE.Vector3(lobe.x+width*r*dx,lobe.y+height*y,lobe.z+width*r*dz);
      const reach=.13+.105*random(), halfWidth=.05+.04*random();
      const tip=base.clone().add(new THREE.Vector3(dx*reach,reach*(.3+.85*y),dz*reach));
      const mid=base.clone().lerp(tip,.48);
      const ridge=mid.clone(); ridge.y+=halfWidth*.45;
      const left=mid.clone().add(new THREE.Vector3(-dz*halfWidth,0,dx*halfWidth));
      const right=mid.clone().add(new THREE.Vector3(dz*halfWidth,0,-dx*halfWidth));
      shade.copy(leafGreen).lerp(litLeaf, Math.max(0,.43*y+.52*random()));
      const facets=mobile ? [[base,.64],[left,.86],[tip,1.03],[base,.64],[tip,1.03],[right,.78]] :
        [[base,.64],[left,.86],[ridge,1.08],[ridge,1.08],[left,.86],[tip,1.03],
          [base,.64],[ridge,1.08],[right,.78],[right,.78],[ridge,1.08],[tip,1.03]];
      for(const [pt,light] of facets) vertex(pt,shade,light);
    }
  }
  core.dispose();
  const crown = new THREE.BufferGeometry();
  crown.setAttribute("position",new THREE.Float32BufferAttribute(positions,3));
  crown.setAttribute("color",new THREE.Float32BufferAttribute(colors,3));
  crown.computeVertexNormals();
  return { trunk, crown };
}

function sprig() {
  const pieces = [];
  // Curled blades bend away from the central stalk and catch the skylight.
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4,
      base = i * 0.09,
      w = 0.1 + 0.04 * Math.sin(i);
    const leaf = new THREE.PlaneGeometry(1, 1, 2, 5),
      p = leaf.attributes.position;
    for (let j = 0; j < p.count; j++) {
      const u = p.getY(j) + 0.5,
        side = p.getX(j) * 2;
      const width = w * (0.04 + Math.sin(u * Math.PI) ** 0.64);
      const reach = (0.42 + 0.12 * Math.cos(i)) * u;
      p.setXYZ(
        j,
        Math.cos(a) * reach - Math.sin(a) * side * width,
        base + 0.53 * u - 0.24 * u * u + 0.028 * (1 - Math.abs(side)),
        Math.sin(a) * reach + Math.cos(a) * side * width,
      );
    }
    leaf.computeVertexNormals();
    pieces.push(leaf);
  }
  const result = mergeGeometries(pieces);
  pieces.forEach((g) => g.dispose());
  return result;
}

function flowers() {
  const parts = [];
  // An open poppy has a shallow bowl of overlapping petals and a visible centre.
  for (let i = 0; i < 5; i++) {
    const petal = new THREE.PlaneGeometry(1, 1, 3, 4);
    const pos = petal.attributes.position;
    const colors = [];
    for (let j = 0; j < pos.count; j++) {
      const u = pos.getY(j) + .5, side = 2 * pos.getX(j);
      const width = .018 + .16 * Math.sin((.12 + .76*u)*Math.PI);
      pos.setXYZ(j, side*width, .14*u*u + .037*side*side, .025 + .23*u);
      colors.push(.56+.44*u, .39+.61*u, .39+.61*u);
    }
    petal.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    petal.rotateY(i*TAU/5);
    petal.computeVertexNormals();
    parts.push(petal);
  }
  const centre = new THREE.SphereGeometry(.066, 8, 4);
  centre.scale(1, .62, 1);
  centre.translate(0, .055, 0);
  const colors = [];
  for (let i = 0; i < centre.attributes.position.count; i++) colors.push(.42, .21, .04);
  centre.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  parts.push(centre);
  const merged = mergeGeometries(parts);
  parts.forEach(g => g.dispose());
  return merged;
}

const TAU = Math.PI * 2;
function mineralCluster() {
  const vertices = [], colors = [];
  const palette = [0x567d96, 0x6c79bc, 0x77a9ac].map(hex => new THREE.Color(hex));
  function facet(a, b, c, color, values) {
    for (const [i,p] of [a,b,c].entries()) {
      vertices.push(...p);
      colors.push(color.r*values[i], color.g*values[i], color.b*values[i]);
    }
  }
  for (let k=0;k<6;k++) {
    const a=k*2.4, main=k===0, h=main ? 1.4 : .59+.34*Math.sin(k*1.73)**2;
    const radius=main ? .24 : .16, spread=main ? 0 : .27;
    const cx=spread*Math.cos(a), cz=spread*Math.sin(a);
    const ring=(j,y,r)=>{
      const b=a+j*TAU/6;
      return [cx*(1+y*.85)+r*Math.cos(b),y,cz*(1+y*.85)+r*Math.sin(b)];
    };
    for (let j=0;j<6;j++) {
      const b0=ring(j,-.16,radius), b1=ring(j+1,-.16,radius);
      const shoulder=h*(.67+.06*Math.sin(j*1.79+k));
      const t0=ring(j,shoulder,radius), t1=ring(j+1,h*(.67+.06*Math.sin((j+1)%6*1.79+k)),radius);
      const tip=ring(0,h,0);
      const face=.67+.33*Math.cos(a+(j+.5)*TAU/6);
      const color=palette[k%3];
      facet(b0,t0,b1,color,[.22,face,.22]);
      facet(b1,t0,t1,color,[.22,face,face]);
      facet(t0,tip,t1,color,[face*1.15,1.55,face*1.15]);
    }
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute("position",new THREE.Float32BufferAttribute(vertices,3));
  geo.setAttribute("color",new THREE.Float32BufferAttribute(colors,3));
  geo.computeVertexNormals();
  return geo;
}

function addMineralClusters(add, clusters, roughness, metalness) {
  const skin = new THREE.MeshStandardMaterial({
    vertexColors:true, roughness, metalness, emissive:0x3468af, emissiveIntensity:.20,
  });
  add(mineralCluster(),skin,clusters,entry=>entry);
  // Reuse the baked facet colors to make the crystal glow strongest at its tips.
  const rockDetail = skin.onBeforeCompile;
  const rockProgram = skin.customProgramCacheKey();
  skin.onBeforeCompile = shader => {
    rockDetail(shader);
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `
      #include <emissivemap_fragment>
      totalEmissiveRadiance *= .16 + .84 * min(1.,vColor.b);
    `);
  };
  skin.customProgramCacheKey = () => rockProgram + '-mineral';
}

// Low scalloped plates grow in overlapping tiers. Their pale outer lip is
// baked into the mesh, so even far colonies keep a distinct silhouette.
function tableCoral() {
  const vertices=[], colors=[], indices=[];
  const rings=[[.07,0,.37],[.13,.45,.52],[.63,.42,.65],[1,.53,1.28],[.92,.59,1.12],[.53,.53,.86],[0,.48,.72]];
  const sides=16;
  for (let tier=0;tier<3;tier++) {
    const start=vertices.length/3, a=tier*2.4;
    const size=tier===0?1:.49+.11*Math.sin(tier);
    for (const [r,y,light] of rings) {
      for(let i=0;i<sides;i++) {
        const b=i*TAU/sides;
        const fold=Math.sin(b*5+a)+.49*Math.cos(b*3-a);
        const edge=size*r*(1+.077*fold);
        vertices.push(size*(tier ? .85 : 0)*Math.cos(a)+edge*Math.cos(b),
          tier*.13+size*y+size*.075*r*r*fold,
          size*(tier ? .85 : 0)*Math.sin(a)+edge*Math.sin(b));
        colors.push(light,light*(.78+.16*r),light*(.69+.18*r));
      }
    }
    for(let j=0;j<rings.length-1;j++)for(let i=0;i<sides;i++){
      const v=start+j*sides+i, next=start+j*sides+(i+1)%sides;
      indices.push(v,v+sides,next,next,v+sides,next+sides);
    }
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute("position",new THREE.Float32BufferAttribute(vertices,3));
  g.setAttribute("color",new THREE.Float32BufferAttribute(colors,3));
  g.setIndex(indices);g.computeVertexNormals();
  return g;
}

function fan() {
  // One cutout for the fine branches of an entire sea fan.
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext("2d");
  ctx.lineCap = "round";
  function branch(x, y, length, angle, width, depth, seed) {
    const ex = x + Math.sin(angle) * length,
      ey = y - Math.cos(angle) * length;
    ctx.lineWidth = width;
    ctx.strokeStyle = depth > 3 ? "#ffd8b5" : "#fff9e8";
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(
      x + length * Math.sin(angle) * 0.35,
      y - length * 0.6,
      ex,
      ey,
    );
    ctx.stroke();
    if (!depth) return;
    for (const side of [-1, 1]) {
      const tilt = 0.29 + 0.14 * Math.sin(seed * 9 + side);
      branch(
        ex,
        ey,
        length * (0.71 + 0.07 * Math.cos(seed + side)),
        angle * 0.85 + side * tilt,
        width * 0.73,
        depth - 1,
        seed * 1.7 + side,
      );
    }
  }
  for (let i = -3; i <= 3; i++) branch(128, 253, 45, i * 0.36, 7, 6, 12 + i);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function floorPatch() {
  const positions = [], colors = [];
  const deep = new THREE.Color(0x254c40);
  const tip = new THREE.Color(0x71b186);
  const shade = new THREE.Color();
  for (let i = 0; i < 28; i++) {
    const angle = i * 2.39996, radius = Math.sqrt(i / 28);
    const x = radius * Math.cos(angle), z = radius * Math.sin(angle);
    const height = .15 + .53 * Math.sin(i * 2.17)**2;
    const dx = Math.cos(angle + .8), dz = Math.sin(angle + .8);
    const width = .04 + .04 * Math.cos(i)**2;
    const root = [x, -.04, z], left = [x-dz*width+dx*.09, height*.48, z+dx*width+dz*.09];
    const right = [x+dz*width+dx*.09, height*.48, z-dx*width+dz*.09];
    const middle = [x+dx*.14, height*.49, z+dz*.14];
    const top = [x+dx*.28,height,z+dz*.28];
    for (const [v, value] of [[root,0],[left,.37],[middle,.58],[left,.37],[top,1],[middle,.58],
      [root,0],[middle,.58],[right,.41],[right,.41],[middle,.58],[top,1]]) {
      positions.push(...v);
      shade.copy(deep).lerp(tip,value).multiplyScalar(.77+.23*Math.sin(i*3.5)**2);
      colors.push(shade.r,shade.g,shade.b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position",new THREE.Float32BufferAttribute(positions,3));
  g.setAttribute("color",new THREE.Float32BufferAttribute(colors,3));
  g.computeVertexNormals();
  return g;
}

function scatterFloor(key, add, mobile, rand) {
  const patches = [], accents = [];
  const count = mobile ? 52 : 77;
  for (let i=0; i<count; i++) {
    const angle = i * 2.39996, radius = Math.sqrt((i+.45)/count)*35;
    const x = Math.cos(angle)*radius + (rand()-.5)*1.6;
    const z = Math.sin(angle)*radius + (rand()-.5)*1.6;
    const height = floorY(x,z);
    const rotation = rand()*TAU;
    const spread = .9 + rand() * 1.75;
    const stretch = .73 + rand()*.7;
    patches.push({
      position: new THREE.Vector3(x,height,z), rotation,
      scale: new THREE.Vector3(spread,stretch,spread*.73),
    });
    for (let j=0; j<(mobile?2:3); j++) {
      const a = rotation + j*2.4, reach = spread * (.15+.7*rand());
      const px=x+reach*Math.cos(a), pz=z+reach*Math.sin(a);
      const size = .31+rand()*.62;
      accents.push({ position:new THREE.Vector3(px,floorY(px,pz)-.04,pz),
        rotation:a, scale:size, color:new THREE.Color([0xc59a7e,0xe19c92,0xab91d2][(i+j)%3]) });
    }
  }
  if (key === "crystal") {
    const gravel = patches.map(({position,rotation,scale}) => ({
      position,rotation,scale:scale.multiply(new THREE.Vector3(.5,.57,.54)),
    }));
    addMineralClusters(add,gravel,.42,.13);
    // Ground-level spill uses one batched, depth-tested decal.
    const spill = new THREE.MeshBasicMaterial({
      map:softSprite, color:0x3d77b7, transparent:true, opacity:.13,
      depthWrite:false, blending:THREE.AdditiveBlending,
    });
    const patch = new THREE.PlaneGeometry(2,2).rotateX(-Math.PI/2).translate(0,.065,0);
    add(patch,spill,gravel,({position,rotation,scale})=>({
      position,rotation,scale: Math.max(.68,Math.max(scale.x,scale.z)*1.20),
    }));
    return;
  }
  add(floorPatch(),new THREE.MeshStandardMaterial({
    vertexColors:true,side:THREE.DoubleSide,roughness:.93,
  }),patches,e=>e);
  add(tableCoral(),new THREE.MeshStandardMaterial({
    vertexColors:true,side:THREE.DoubleSide,roughness:.83,
  }),accents,e=>e);
}

export function scatterHabitat(key, beds, add, clock, mobile) {
  let seed = 123419;
  const rand = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  if (key === "garden") scatterMeadowFlowers(add,floorY,mobile,rand);
  else scatterFloor(key,add,mobile,rand);
  if (!beds.length) return;
  const leaf = [],
    bloom = [],
    fans = [],
    sponges = [], colonies = [];
  if (key === "crystal") {
    const clusters = beds.filter((bed,i) => i%2===0).map(bed => {
      const scale=.86+rand()*.75;
      const p=bed.position.clone();
      const facing = Math.atan2(-p.z, -p.x);
      const radius = .72*Math.min(bed.scale.x, bed.scale.z);
      p.x+=radius*Math.cos(facing);
      p.z+=radius*Math.sin(facing);
      p.y+=bed.scale.y*.72-.12;
      return { position:p, scale, rotation:rand()*TAU };
    });
    addMineralClusters(add,clusters,.38,.16);
    return;
  }
  for (const bed of beds) {
    for (let i = 0; i < 7; i++) {
      const dx = (rand() - 0.5) * 1.3,
        dz = (rand() - 0.5) * 1.3;
      const p = bed.position.clone();
      p.x += dx * bed.scale.x;
      p.z += dz * bed.scale.z;
      p.y += bed.scale.y * Math.sqrt(Math.max(0, 1 - dx * dx - dz * dz)) - 0.18;
      const h = 0.8 + rand() * 1.1;
      const entry = {
        position: p,
        rotation: rand() * 6.28,
        scale: new THREE.Vector3(h, h, h),
      };
      if (key === "garden") {
        leaf.push({
          ...entry,
          color: new THREE.Color().setHSL(
            0.24 + rand() * 0.08,
            0.54,
            0.17 + rand() * 0.13,
          ),
        });
        if (i % 2 === 0)
          bloom.push({
            ...entry,
            position: p.clone().add(new THREE.Vector3(0, 0.68 * h, 0)),
            color: new THREE.Color(i % 4 === 0 ? 0xffb638 : 0xf5797a),
          });
      } else if (i === 0) {
        const size=.73+rand()*.84;
        colonies.push({...entry,scale:new THREE.Vector3(size,size,size),
          color:new THREE.Color(rand()>.52?0xd7846d:0xbe7499)});
      } else if (i % 3 === 0) {
        const height = 2.5 + rand() * 2.2;
        fans.push({
          ...entry,
          scale: new THREE.Vector3(height * 1.2, height, 1),
          color: new THREE.Color(rand() > 0.48 ? 0xfc8066 : 0xbb74c7),
        });
      } else {
        const r = 0.2 + rand() * 0.33;
        sponges.push({
          ...entry,
          scale: new THREE.Vector3(r, r * (1.7 + rand()), r),
          color: new THREE.Color(rand() > 0.5 ? 0xf8b569 : 0xce8076),
        });
      }
    }
  }
  if (key === "garden") {
    const material = new THREE.MeshStandardMaterial({
      side: THREE.DoubleSide,
      roughness: 0.85,
    });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.windTime = clock;
      shader.vertexShader =
        "uniform float windTime;\n" +
        shader.vertexShader.replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\ntransformed.x+=.085*position.y*position.y*sin(windTime*1.6+instanceMatrix[3].x);",
        );
    };
    add(sprig(), material, leaf, (e) => e);
    add(
      flowers(),
      new THREE.MeshStandardMaterial({ roughness: 0.72, vertexColors:true, side:THREE.DoubleSide }),
      bloom,
      (e) => e,
    );
  } else {
    add(tableCoral(),new THREE.MeshStandardMaterial({vertexColors:true,roughness:.94}),colonies,e=>e);
    const card = new THREE.PlaneGeometry(1, 1);
    card.translate(0, 0.5, 0);
    const mat = new THREE.MeshStandardMaterial({
      map: fan(),
      alphaTest: 0.32,
      side: THREE.DoubleSide,
      roughness: 0.9,
    });
    mat.userData.ownsMap = true;
    add(card, mat, fans, (e) => e);
    const tube = new THREE.LatheGeometry(
      [
        [0.46, 0],
        [0.66, 0.34],
        [0.8, 0.88],
        [0.75, 1],
        [0.53, 1.04],
        [0.46, 0.82],
        [0.21, 0.45],
      ].map((v) => new THREE.Vector2(...v)),
      10,
    );
    add(
      tube,
      new THREE.MeshStandardMaterial({
        roughness: 0.9,
        side: THREE.DoubleSide,
      }),
      sponges,
      (e) => e,
    );
  }
}
