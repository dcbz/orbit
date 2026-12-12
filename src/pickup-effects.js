import * as THREE from "three";

const palettes = {
  starfruit: [0xffb51c, 0xffed92],
  apple: [0xff4c46, 0xffcab0],
  pear: [0xb4e34c, 0xffef98],
  mandarin: [0xff972d, 0xffdf74],
  magnet: [0x55dcff, 0xc5ffff],
  double: [0xffb126, 0xffefa8],
  sprint: [0xff7a4a, 0xffd2a8],
  collision: [0xff6744, 0xffcc90],
  bomb: [0xff6a24, 0xffdf82],
  fish: [0xff743b, 0xffe286],
  portal: [0x39edc4, 0xf977cc],
  bat: [0xcb79ff, 0xf7dcff],
  bird: [0xffa62b, 0xfff1ac],
  hawk: [0x70caff, 0xeaffff],
};

// All bursts share one draw call. The vertex shader moves and fades live particles.
export function createPickupEffects(scene, mobile) {
  const capacity = mobile ? 144 : 288;
  const geometry = new THREE.BufferGeometry();
  for (const [name, size] of [
    ["position", 3],
    ["velocity", 3],
    ["tint", 3],
    ["life", 3],
  ]) {
    geometry.setAttribute(
      name,
      new THREE.BufferAttribute(
        new Float32Array(capacity * size),
        size,
      ).setUsage(THREE.DynamicDrawUsage),
    );
  }
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { clock: { value: 0 }, pixels: { value: 600 } },
    vertexShader: `
      attribute vec3 velocity, tint, life;
      uniform float clock, pixels;
      varying vec3 ink; varying float fade;
      void main(){
        float age=max(0.,clock-life.x);
        float u=age/max(.001,life.y);
        vec3 p=position+velocity*age;
        p.y-=1.8*age*age;
        vec4 eye=modelViewMatrix*vec4(p,1.);
        gl_Position=projectionMatrix*eye;
        gl_PointSize=clamp(life.z*pixels/max(.2,-eye.z)*(1.-.45*u),1.,48.);
        ink=tint; fade=(1.-smoothstep(.25,1.,u));
        if(life.y<=0. || u>=1.)gl_Position=vec4(2.,2.,2.,1.);
      }`,
    fragmentShader: `
      varying vec3 ink; varying float fade;
      void main(){
        vec2 p=abs(gl_PointCoord*2.-1.);
        float diamond=p.x+p.y;
        float alpha=1.-smoothstep(.65,1.,diamond);
        if(alpha<.01)discard;
        gl_FragColor=vec4(mix(ink,vec3(1.),.5*(1.-diamond)),alpha*fade);
        #include <colorspace_fragment>
      }`,
  });
  const cloud = new THREE.Points(geometry, material);
  cloud.frustumCulled = false;
  cloud.visible = false;
  scene.add(cloud);
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  let cursor = 0,
    clock = 0,
    end = 0;
  const color = new THREE.Color();
  const accent = new THREE.Color(), accentLight = new THREE.Color();
  const pale = new THREE.Color(0xfff5fa);
  return {
    burst(point, kind, spread = 1, customHex) {
      const palette = palettes[kind] || palettes.apple;
      if (customHex!==undefined) {
        accent.setHex(customHex);
        accentLight.copy(accent).lerp(pale,.42);
      }
      const count = motion.matches ? 6 : mobile ? 21 : 32;
      const { position, velocity, tint, life } = geometry.attributes;
      for (let i = 0; i < count; i++) {
        const index = cursor++ % capacity,
          angle = i * 2.39996 + Math.random() * 0.2;
        const ring = i % 3 === 0,
          y = ring ? 0.04 : Math.random() * 1.8 - 0.7;
        const radial = ring
          ? 1
          : Math.sqrt(Math.max(0.05, 1 - Math.min(1, y * y)));
        const speed =
          (ring ? 3.4 : 1.3 + Math.random() * 2.5) *
          (motion.matches ? 0.45 : 1) * spread;
        position.setXYZ(index, point.x, point.y, point.z);
        velocity.setXYZ(
          index,
          Math.cos(angle) * radial * speed,
          y * speed + 0.65,
          Math.sin(angle) * radial * speed,
        );
        if (customHex===undefined) color.setHex(palette[i % 2]);
        else color.copy(i%2 ? accentLight : accent);
        tint.setXYZ(index, color.r, color.g, color.b);
        life.setXYZ(
          index,
          clock,
          0.44 + Math.random() * 0.34,
          (0.065 + Math.random() * 0.095) * Math.sqrt(spread),
        );
      }
      for (const attr of Object.values(geometry.attributes))
        attr.needsUpdate = true;
      end = clock + 0.8;
      cloud.visible = true;
    },
    tick(dt, height) {
      clock += dt;
      cloud.visible = clock < end;
      material.uniforms.clock.value = clock;
      material.uniforms.pixels.value = height;
      return cloud.visible;
    },
    clear() {
      clock += 1;
      end = clock;
      cloud.visible = false;
    },
  };
}

// Depth-tested billboards put the same chain clock on every available fruit.
export function createHarvestMarkers(world, capacity) {
  const geometry = new THREE.PlaneGeometry(1, 1);
  const flags = new Float32Array(capacity);
  geometry.setAttribute("markerFlags", new THREE.InstancedBufferAttribute(flags, 1));
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { remaining: { value: 0 } },
    vertexShader: `
      varying vec2 pos;
      varying float flags;
      attribute float markerFlags;
      void main() {
        flags = markerFlags;
        pos = uv * 2.0 - 1.0;
        vec4 eye = modelViewMatrix * instanceMatrix[3];
        eye.xy += position.xy * clamp(-eye.z * .057, 2.7, 4.4);
        gl_Position = projectionMatrix * eye;
      }`,
    fragmentShader: `
      uniform float remaining;
      varying vec2 pos;
      varying float flags;
      void main() {
        float bonus = step(1.5, flags);
        float focus = step(.5, flags);
        float r = length(pos);
        float angle = fract(atan(pos.x, pos.y) / 6.2831853 + 1.);
        float aa = clamp(fwidth(r), .012, .06);
        float brackets = 1. - smoothstep(.105, .15, abs(fract(angle * (4. + bonus) + .5) - .5));
        float track = (1. - smoothstep(.016, .016 + aa, abs(r - .74))) * brackets;
        float ring = 1. - smoothstep(.032, .032 + aa, abs(r - .88));
        float arc = ring * (1. - smoothstep(remaining - .006, remaining, angle)) * step(.002, remaining);
        float shadow = max((1. - smoothstep(.05, .05 + aa, abs(r - .74))) * brackets * .4 * focus,
          (1. - smoothstep(.065, .065 + aa, abs(r - .88))) * step(.002, remaining) * .72);
        float ink = max(track * .78 * focus, arc);
        float alpha = max(ink, shadow);
        if (alpha < .01) discard;
        vec3 color = mix(mix(vec3(.86, .91, .79), vec3(1., .74, .19), bonus), vec3(1., .65, .15), arc);
        gl_FragColor = vec4(mix(vec3(.05, .12, .13), color, ink / alpha), alpha);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.InstancedMesh(geometry, material, capacity);
  mesh.visible = false;
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  world.add(mesh);
  const transform = new THREE.Matrix4();
  return (fruits, target, remaining, visible) => {
    let count = 0;
    for (const fruit of fruits) {
      if (count === flags.length) break; // a board wider than the buffer draws what fits
      if (!fruit.parent || (remaining <= 0 && fruit !== target) || (visible && !visible(fruit))) continue;
      transform.makeTranslation(fruit.position.x, fruit.position.y, fruit.position.z);
      mesh.setMatrixAt(count, transform);
      flags[count++] = fruit.userData.bonus ? 2 : Number(fruit === target);
    }
    mesh.count = count;
    mesh.visible = count > 0;
    if (!count) return;
    mesh.instanceMatrix.needsUpdate = true;
    geometry.attributes.markerFlags.needsUpdate = true;
    material.uniforms.remaining.value = remaining;
  };
}
