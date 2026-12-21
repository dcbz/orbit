// Shell profiles are sampled both by the visible mesh and the camera/arena bounds.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { createReefSurface, reefWaterline } from "./reef-surface.js";
import { createMeadowGrass } from "./garden-meadow.js";
import { floorY, roofY, wallR, IGLOO_EAVES, RADIUS, HEIGHT } from "./arena-shape.js";
import { iglooMaterial } from "./igloo.js";
import { createSealPups } from "./seal-pups.js";
import { PORTAL_DETAIL_LAYER, PORTAL_PREVIEW_LAYER } from "./portal-camera.js";

export { floorY, roofY, wallR, RADIUS, HEIGHT };

const TAU = Math.PI * 2;
function panelGeometry(map, face, mobile, preview = false) {
  const n = preview ? 48 : mobile ? 80 : 112;
  const m = map === "garden" && face === "wall" ? 1 :
    preview ? 12 : face === "wall" ? (mobile ? 32 : 40) : (mobile ? 22 : 32);
  const p = [],
    uv = [],
    indices = [];
  for (let j = 0; j <= m; j++)
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * TAU,
        t = j / m;
      const y = map === "ice" ? -HEIGHT + (IGLOO_EAVES + HEIGHT)*t : (2 * t - 1)*HEIGHT;
      const r = face === "wall" ? wallR(map,a,y) : RADIUS *
        (map === "ice" && face === "ceiling" ? Math.sin(t*Math.PI/2) : t);
      const x = r * Math.cos(a),
        z = r * Math.sin(a);
      p.push(
        x,
        face === "wall"
          ? y
          : face === "floor"
            ? floorY(x, z)
            : roofY(map, x, z),
        z,
      );
      uv.push(
        ...(face === "wall" || (map === "ice" && face === "ceiling")
          ? [i / n, t]
          : [0.5 + x / (2 * RADIUS), 0.5 + z / (2 * RADIUS)]),
      );
      if (i === n || j === m) continue;
      const k = j * (n + 1) + i,
        l = k + n + 1;
      if (face === "ceiling") indices.push(k, l, k + 1, k + 1, l, l + 1);
      else indices.push(k, k + 1, l, k + 1, l + 1, l);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

// World-space patterns stay on the surface as the player turns.
export function detail(material, map, face, clock) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.habitatTime = clock;
    shader.vertexShader =
      "varying vec3 site;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
      vec4 siteVertex=vec4(position,1.);
      #ifdef USE_INSTANCING
        siteVertex=instanceMatrix*siteVertex;
      #endif
      site=(modelMatrix*siteVertex).xyz;`,
      );
    const reefWall = map === "reef" && face === "wall";
    shader.fragmentShader =
      "varying vec3 site; uniform float habitatTime;\n" +
      (reefWall ? reefWaterline + "\n" : "") + shader.fragmentShader;
    const reef = `
      vec2 p=(site.xz+site.y*vec2(.36,.18))*.89;
      p+=vec2(sin(p.y*.92+habitatTime*.42),cos(p.x*.84-habitatTime*.35))*.64;
      vec2 ripple=sin(p*vec2(1.2,.92)+habitatTime*vec2(.2,-.23));
      float thread=abs(ripple.x+.88*ripple.y+.17*sin(p.x*2.1+p.y*1.4));
      float caustic=1.-smoothstep(.013,.10+fwidth(thread)*.55,thread);
      float pool=smoothstep(-.85,.7,sin(site.x*.21+site.z*.14)+.42*cos(site.z*.38));
      outgoingLight*=mix(vec3(.71,.86,.91),vec3(1.08,1.07,.98),pool);
      outgoingLight+=vec3(.094,.24,.17)*caustic*mix(.24,.95,pool);
    `;
    const contact = reefWall ? `
      float drop = ${HEIGHT.toFixed(1)} - site.y;
      float footprint = fwidth(drop);
      if (drop < 2.2) {
        vec2 shore = normalize(site.xz);
        float wet = 1. - smoothstep(.10,1.50,drop-.18*tidePhase(shore,habitatTime));
        outgoingLight *= 1. - wet*.37;
        outgoingLight += vec3(.098,.34,.31)*tideFoam(shore,drop,habitatTime,footprint);
      }
    ` : "";
    const cave = `
      float fault=site.y*.92+site.x*.24-site.z*.17+
        1.25*sin(site.z*.34+site.x*.18)+.38*sin(site.x*.83-site.z*.56);
      float layer=sin(fault*2.2);
      float stratum=smoothstep(-.48,.58,layer);
      outgoingLight*=mix(vec3(.69,.72,.83),vec3(1.03,.98,.94),stratum);
      float seam=abs(layer+.27*sin(site.x*1.5+site.z*.54));
      float vein=(1.-smoothstep(.015,.065+fwidth(seam)*.38,seam))*
        smoothstep(.38,.94,sin(site.z*.48+site.x*.21)+.24*cos(site.y*.72));
      outgoingLight*=1. + vein*vec3(.20,.35,.42);
    `;
    const ice = `
      float basin = sin(site.x*.17+site.z*.15) + .65*cos(site.z*.26-site.x*.20);
      outgoingLight *= mix(vec3(.63,.85,.96),vec3(1.13,1.08,1.01),smoothstep(-1.3,1.15,basin));
      float seams = abs(sin(site.x*.73+site.z*.92+1.5*sin(site.z*.31)+site.y*.72));
      float fracture = (1.-smoothstep(.012,.044+fwidth(seams),seams))
        * smoothstep(.21,.95,sin(site.x*.23-site.z*.38+site.y*.57));
      outgoingLight = mix(outgoingLight,outgoingLight*vec3(.46,.67,.83),fracture*.57);
    `;
    const lawn = face === "floor" ? `
      float meadow = .50+.50*sin(site.x*.33 + site.z*.17)*cos(site.z*.36-site.x*.18);
      float sunlight = smoothstep(.09,.91,meadow);
      outgoingLight *= mix(vec3(.79,.91,.87),vec3(1.08,1.05,.78),sunlight);
    ` : "";
    const garden = `
      float leaf=sin(site.x*1.2+site.z*.7)+.67*sin(site.x*2.15-site.z*1.48+habitatTime*.21);
      float shade=smoothstep(-.36,.7,leaf)*smoothstep(-.15,.74,sin(site.z*.25+site.x*.16));
      // Project the glazing frame along the direction of the afternoon sun.
      vec2 overhead=site.xz+vec2(-.77,-.57)*(16.-site.y);
      float r=length(overhead);
      float radial=abs(sin(12.*atan(overhead.y,overhead.x)))*r/12.;
      float bars=min(radial,min(abs(r-17.),abs(r-30.)));
      float frame=(1.-smoothstep(.10,.41,bars))*smoothstep(2.,5.,r)*(1.-smoothstep(38.,40.,r));
      outgoingLight*=mix(vec3(1.12,1.07,.93),vec3(.55,.73,.69),max(.74*shade,.64*frame));
    `;
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <opaque_fragment>",
      (map === "reef" ? reef + contact : map === "crystal" ? cave : map === "ice" ? ice : garden + lawn) +
        "\n#include <opaque_fragment>",
    );
  };
  material.customProgramCacheKey = () => map + "-" + face;
}
// Curved glazing bars give the glasshouse roof and its perimeter a physical scale.
function glasshouse(preview=false) {
  const bars = [];
  const pipe = (points, r) =>
    bars.push(
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3(points),
        Math.max(2, preview ? points.length-1 : points.length * 2),
        r,
        preview ? 3 : 5,
        false,
      ),
    );
  const at = (a, r, y) =>
    new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * TAU;
    pipe([at(a, 39.82, -13), at(a, 39.82, 0), at(a, 39.82, 12.9)], 0.115);
    const panel = TAU / 24;
    const crown = [];
    for (let j = 0; j <= 12; j++) {
      const t = j / 12;
      crown.push(at(a + panel * t, 39.7, 4.05 + 6.95 * Math.pow(Math.sin(Math.PI*t), .72)));
    }
    pipe(crown, .135);
    pipe([at(a + panel/2, 39.7, 11), at(a + panel/2, 39.77, 12.86)], .105);
    const arch = [];
    for (let j = 0; j <= 9; j++) {
      const r = 39.82 - (37.5 * j) / 9;
      arch.push(at(a, r, roofY("garden", r, 0) - 0.18));
    }
    pipe(arch, i % 3 === 0 ? 0.17 : 0.084);
  }
  for (const [radius, y] of [
    [39.82, -5],
    [39.82, 4],
    [39.82, 12.85],
    [30, roofY("garden", 30, 0) - 0.2],
    [17, roofY("garden", 17, 0) - 0.2],
    [2.4, roofY("garden", 2.4, 0) - 0.2],
  ]) {
    const ring = new THREE.TorusGeometry(radius, 0.105, preview ? 3 : 5, preview ? 56 : 112);
    ring.rotateX(Math.PI / 2);
    ring.translate(0, y, 0);
    bars.push(ring);
  }
  const geometry = mergeGeometries(bars);
  bars.forEach((g) => g.dispose());
  return new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({
      color: 0x698c7c,
      roughness: 0.52,
      metalness: 0.24,
    }),
  );
}

export function createHabitat(scene, world, surface, mobile, textureLoader, openings) {
  const clock = { value: 0 };
  let current, panorama, activeLayout, grass, seals;
  function rebuild(key, data, retiredMaterials) {
    const layout = key;
    if (activeLayout === layout) return;
    activeLayout = layout;
    if (current) {
      world.remove(current);
      const materials=new Set();
      current.traverse((o) => {
        if (o.isInstancedMesh) o.dispose();
        o.geometry?.dispose();
        if (o.material) materials.add(o.material);
        if (o.customDepthMaterial) materials.add(o.customDepthMaterial);
      });
      for (const material of materials) {
        if (retiredMaterials) retiredMaterials.add(material);
        else material.dispose();
      }
    }
    current = new THREE.Group();
    grass = seals = null;
    world.add(current);
    scene.background = new THREE.Color(data.color);
    if (key === "city" || key === "tomb" || key === "station" || key === "cube") return;
    if ((key === "garden" || key === "reef") && !panorama) {
      panorama = textureLoader.load(
        import.meta.env.BASE_URL + "textures/garden-sky.webp",
      );
      panorama.colorSpace = THREE.SRGBColorSpace;
      panorama.wrapS = THREE.RepeatWrapping;
      panorama.mapping = THREE.EquirectangularReflectionMapping;
    }
    if (key === "garden") {
      scene.background = panorama;
      const frame=glasshouse();
      current.add(frame);
      if (mobile) {
        const preview=glasshouse(true);
        frame.layers.set(PORTAL_DETAIL_LAYER);
        preview.layers.set(PORTAL_PREVIEW_LAYER);
        current.add(preview);
      }
    }
    for (const face of ["floor", "wall", "ceiling"]) {
      const roof = face === "ceiling",
        wall = face === "wall";
      const repeat = wall ? [8, 1.6] : roof ? [4, 4] : [6, 6];
      const water = roof && key === "reef";
      const lawn = key === "garden" && face === "floor";
      const frost = key === "ice";
      const tex = frost ? surface("ice-frost",11,11) : water ? surface("reef", 6, 6)
        : lawn ? surface("garden-lawn", 18, 18) : surface(key, ...repeat);
      let mat;
      if (frost && (roof || wall)) mat = iglooMaterial(tex,clock,wall);
      else if (water) mat = createReefSurface(clock, panorama, tex, mobile, RADIUS, HEIGHT);
      else if (key === "garden" && (roof || wall)) {
        mat = new THREE.MeshBasicMaterial({
          color: 0xc6f2e2,
          transparent: true,
          opacity: roof ? 0.045 : 0.065,
          depthWrite: false,
          side: THREE.FrontSide,
        });
      } else {
        mat = new THREE.MeshStandardMaterial({
          map: tex,
          color: lawn ? 0xc5eda8 : roof ? data.ceilTint : wall ? data.wallTint : data.floorTint,
          roughness: frost ? 0.62 : key === "crystal" ? 0.66 : 0.86,
          side: THREE.DoubleSide, // relief lobes can face either way at close range
          bumpMap: mobile || lawn ? null : tex,
          bumpScale: frost ? .08 : wall ? 0.31 : 0.19,
        });
        detail(mat, key, face, clock);
      }
      const panel = new THREE.Mesh(panelGeometry(key, face, mobile), mat);
      panel.receiveShadow = key === "crystal";
      panel.castShadow = key === "crystal";
      if (wall || (frost && roof)) openings.attach(mat,{cave:key==="crystal"});
      if (key === "crystal" && wall) {
        panel.customDepthMaterial = new THREE.MeshDepthMaterial({depthPacking:THREE.RGBADepthPacking});
        openings.attach(panel.customDepthMaterial);
      }
      current.add(panel);
      if (mobile) {
        const preview=new THREE.Mesh(panelGeometry(key,face,true,true),mat);
        preview.receiveShadow=panel.receiveShadow;
        preview.layers.set(PORTAL_PREVIEW_LAYER);
        panel.layers.set(PORTAL_DETAIL_LAYER);
        current.add(preview);
      }
    }
    if (key === "ice") {
      seals = createSealPups(floorY,mobile);
      seals.object.traverse(part=>part.layers.set(PORTAL_DETAIL_LAYER));
      current.add(seals.object);
    }
    if (key === "garden") {
      grass = createMeadowGrass(RADIUS,floorY,clock,mobile);
      current.add(grass.mesh);
      const plinth = new THREE.Mesh(
        new THREE.CylinderGeometry(39.93, 39.93, 6.7, 112, 1, true),
        new THREE.MeshStandardMaterial({
          map: surface("garden", 13, 1),
          color: 0x91aa73,
          roughness: 0.94,
          side: THREE.BackSide,
        }),
      );
      openings.attach(plinth.material);
      plinth.position.y = -9.65;
      current.add(plinth);
    }
  }
  return {
    clock,
    rebuild,
    update(t, cameraPosition) {
      clock.value = t;
      if (grass && cameraPosition) grass.update(cameraPosition);
      seals?.update(t);
    },
  };
}
