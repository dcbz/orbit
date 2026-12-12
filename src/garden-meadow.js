import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PORTAL_DETAIL_LAYER } from './portal-camera.js';

const GOLDEN_ANGLE = 2.399963;

function grassClump(count, folded, mobile=false) {
  const positions = [], colors = [], indices = [];
  const root = new THREE.Color(0x275321), middle = new THREE.Color(0x559733);
  const tip = new THREE.Color(0x9cb951), color = new THREE.Color();
  const sides = folded ? [-1,0,1] : [-1,1];
  const rows = folded ? (mobile ? [0,.62] : [0,.5,1]) : [0,.68];
  const stride = sides.length;
  for (let blade=0;blade<count;blade++) {
    const angle = blade*GOLDEN_ANGLE + (folded ? 1.17 : 0);
    const radius = .58*Math.sqrt((blade+.5)/count);
    const x = radius*Math.cos(angle), z = radius*Math.sin(angle);
    const tall = Math.sin(blade*1.61+.8)**2;
    const height = folded ? .19+.34*tall : .24+.45*tall;
    const lateral = .034+.027*Math.cos(blade*2.17)**2;
    const dx = Math.cos(angle+.6), dz = Math.sin(angle+.6);
    const bend = .12+.29*radius;
    const base = positions.length/3;
    for (const [row,u] of rows.entries()) {
      for (const side of sides) {
        const edge = lateral*side*(1-u*.54);
        positions.push(x+dx*bend*u*u-dz*edge,height*u+(side===0?.024*u:0),z+dz*bend*u*u+dx*edge);
        color.copy(root).lerp(middle,u).lerp(tip,u*.46)
          .multiplyScalar(.80+.24*Math.abs(Math.sin(blade*3.18))+(side===0?.09:0));
        colors.push(color.r,color.g,color.b);
      }
      if (row===0) continue;
      const previous = base+(row-1)*stride;
      for(let i=previous;i<previous+stride-1;i++) {
        indices.push(i,i+1,i+stride,i+1,i+stride+1,i+stride);
      }
    }
    const end = positions.length/3;
    positions.push(x+dx*bend*1.8,height*1.29,z+dz*bend*1.8);
    color.copy(tip).multiplyScalar(.88+.15*Math.sin(blade*2)**2);
    colors.push(color.r,color.g,color.b);
    for (let i=end-stride;i<end-1;i++) indices.push(i,i+1,end);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function grassMaterial(clock, blendRange) {
  const material = new THREE.MeshLambertMaterial({ vertexColors:true, side:THREE.DoubleSide });
  material.onBeforeCompile = shader => {
    shader.uniforms.meadowTime = clock;
    if (blendRange) shader.uniforms.grassBlend = {value:blendRange};
    const blend = blendRange ? `
      float localDistance = distance(cameraPosition,root);
      float drift = 2.4*sin(dot(root.xz,vec2(1.76,2.57)));
      float fade = 1. - smoothstep(grassBlend.x,grassBlend.y,localDistance+drift);
      transformed.y = mix(-.12,transformed.y,fade);
    ` : '';
    shader.vertexShader = 'uniform float meadowTime; uniform vec2 grassBlend;\n'
      + shader.vertexShader.replace('#include <begin_vertex>',`
        #include <begin_vertex>
        vec3 root = instanceMatrix[3].xyz;
        float gust = sin(meadowTime*1.64+dot(root.xz,vec2(.46,.39))) +
                     .38*sin(meadowTime*2.71-root.z*.68);
        transformed.x += gust * .22 * position.y * position.y;
        ${blend}
      `).replace('#include <color_vertex>',`
        #include <color_vertex>
        vec3 bed = instanceMatrix[3].xyz;
        float shade = sin(bed.x*.21+bed.z*.29)*cos(bed.x*.15-bed.z*.38);
        vColor *= .92+.21*shade;
      `);
  };
  material.customProgramCacheKey = () => blendRange ? 'meadow-detail' : 'meadow-grass';
  return material;
}

// Keep a cheap layer of real blades across the whole lawn. Shorter folded
// blades add density nearby and blend away independently across a wide band.
export function createMeadowGrass(radius, heightAt, clock, mobile) {
  const blendRange = new THREE.Vector2(mobile ? 9 : 12, mobile ? 26 : 33);
  const rebuildDistance = 1.45;
  const detailDistance = blendRange.y+2.4+rebuildDistance;
  const spacing = mobile ? 1.4 : 1.12;
  const sites = [];
  const dummy = new THREE.Object3D();
  const extent = Math.ceil(radius/spacing);
  for (let row=-extent;row<=extent;row++) for (let col=-extent;col<=extent;col++) {
    const seed = row*43.31+col*17.53;
    const offset = (row%2)*spacing*.5;
    const x = col*spacing+offset+Math.sin(seed)*spacing*.28;
    const z = row*spacing+Math.cos(seed*1.89)*spacing*.28;
    if (Math.hypot(x,z)>radius-.42) continue;
    const y = heightAt(x,z)-.044;
    dummy.position.set(x,y,z);
    dummy.rotation.y = seed;
    const width = .91+.36*Math.sin(seed*2.2)**2;
    dummy.scale.set(width,.57+.63*Math.sin(seed*.81)**2,width);
    dummy.updateMatrix();
    sites.push({x,y,z,matrix:dummy.matrix.clone()});
  }
  const lawn = new THREE.InstancedMesh(grassClump(mobile?6:7,false),grassMaterial(clock),sites.length);
  lawn.name = 'Meadow grass';
  lawn.layers.set(PORTAL_DETAIL_LAYER);
  sites.forEach(({matrix},index)=>lawn.setMatrixAt(index,matrix));
  lawn.computeBoundingSphere();
  lawn.boundingSphere.radius += .5; // Allow for the wind moving the blade tips.

  const detail = new THREE.InstancedMesh(
    grassClump(mobile?4:6,true,mobile),grassMaterial(clock,blendRange),sites.length,
  );
  detail.name = 'Meadow grass detail';
  detail.layers.set(PORTAL_DETAIL_LAYER);
  detail.frustumCulled = false;
  detail.count = 0;
  detail.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const mesh = new THREE.Group();
  mesh.add(lawn,detail);

  const previous = new THREE.Vector3(Infinity,0,0);
  function update(cameraPosition) {
    if (previous.distanceToSquared(cameraPosition)<rebuildDistance**2) return;
    previous.copy(cameraPosition);
    let count = 0;
    for (const {x,y,z,matrix} of sites) {
      if ((x-previous.x)**2+(y-previous.y)**2+(z-previous.z)**2>detailDistance**2) continue;
      detail.setMatrixAt(count++,matrix);
    }
    detail.count = count;
    if (!count) return;
    detail.instanceMatrix.clearUpdateRanges();
    detail.instanceMatrix.addUpdateRange(0,count*16);
    detail.instanceMatrix.needsUpdate = true;
  }
  return {mesh,update};
}

function tinted(geometry,paint) {
  const pos=geometry.attributes.position;
  const colors=new Float32Array(pos.count*3);
  for(let i=0;i<pos.count;i++) paint(pos.getX(i),pos.getY(i),pos.getZ(i)).toArray(colors,i*3);
  geometry.setAttribute('color',new THREE.BufferAttribute(colors,3));
  return geometry;
}

const FLOWERS = [
  { petal:0xfff4d3, base:0xe7bc7e, disk:0xe6af29, count:9, length:.236, width:.055, cup:.075 },
  { petal:0xf7996c, base:0xd84f53, disk:0x6f3b37, count:5, length:.263, width:.129, cup:.14 },
  { petal:0xabb5ff, base:0x6763af, disk:0xffd367, count:6, length:.18, width:.064, cup:.105 },
];

function flowerGeometry(spec) {
  const bloomY = .54, parts = [];
  const green = new THREE.Color(0x537b37), disk = new THREE.Color(spec.disk);
  const from = new THREE.Color(spec.base), to = new THREE.Color(spec.petal), tint = new THREE.Color();
  function petal(radius, width, cup) {
    const petal = new THREE.PlaneGeometry(1,1,2,4), p=petal.attributes.position;
    for(let i=0;i<p.count;i++) {
      const u=p.getY(i)+.5, across=2*p.getX(i);
      const spread=.16+.84*Math.sin(Math.PI*(.8*u+.11))**.72;
      p.setXYZ(i,across*width*spread,bloomY+cup*u*u-.035*across*across,.018+u*radius);
    }
    petal.computeVertexNormals();
    return tinted(petal,(_x,_y,z)=>tint.copy(from).lerp(to,THREE.MathUtils.smoothstep(z,.028,radius*.72)));
  }
  for(let n=0;n<spec.count;n++) {
    const fan=petal(spec.length*(.95+.07*Math.cos(n*4.15)),spec.width,spec.cup);
    parts.push(fan.rotateY(n*2*Math.PI/spec.count));
  }
  parts.push(tinted(new THREE.SphereGeometry(.055,9,5).scale(1,.49,1).translate(0,bloomY+.015,0),()=>disk));
  parts.push(tinted(new THREE.CylinderGeometry(.010,.016,bloomY,5,1).translate(0,bloomY/2,0),()=>green));
  for(const side of [-1,1]) {
    const leaflet=new THREE.PlaneGeometry(1,1,2,2), pos=leaflet.attributes.position;
    for(let i=0;i<pos.count;i++) {
      const u=pos.getY(i)+.5, across=2*pos.getX(i);
      pos.setXYZ(i,side*u*.20,.19+u*.11+side*.037-.029*Math.abs(across),across*.066*(.06+Math.sin(Math.PI*u)));
    }
    leaflet.computeVertexNormals();
    parts.push(tinted(leaflet,()=>green));
  }
  const geometry = mergeGeometries(parts);
  parts.forEach(part=>part.dispose());
  return geometry;
}

export function scatterMeadowFlowers(add, heightAt, mobile, rand) {
  const beds = mobile ? 18 : 25;
  const varieties = FLOWERS.map(()=>[]);
  for(let i=0;i<beds;i++) {
    const angle=i*GOLDEN_ANGLE;
    const radius=5+29*Math.sqrt((i+.6)/beds);
    const x=Math.cos(angle)*radius, z=Math.sin(angle)*radius;
    const count=(mobile?9:12)+Math.floor(rand()*5);
    for(let j=0;j<count;j++) {
      const a=j*GOLDEN_ANGLE+i*.31, d=(1.7+.75*rand())*Math.sqrt(j/count);
      const px=x+d*Math.cos(a), pz=z+.73*d*Math.sin(a);
      const group=j%7===0?(i+1)%varieties.length:i%varieties.length;
      varieties[group].push({
        position:new THREE.Vector3(px,heightAt(px,pz)-.037,pz),
        rotation:rand()*Math.PI*2,
        scale:.74+rand()*.59,
      });
    }
  }
  FLOWERS.forEach((flower,index)=>{
    add(flowerGeometry(flower),new THREE.MeshLambertMaterial({
      vertexColors:true,side:THREE.DoubleSide,
    }),varieties[index],entry=>entry);
  });
}
