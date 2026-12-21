import * as THREE from 'three';
import { EFFECTS, MAGNET_PULL } from './race-rules.js';
import { softSprite } from './particles.js';

const AXIS_Z = new THREE.Vector3(0, 0, 1);

// Active power-up showmanship: the magnet wraps the head in wavering,
// expanding field rings; double harvest orbits it with gold sparkles.
export function createPowerFx(world) {
  const magnet = new THREE.Group();
  magnet.name = "Magnet effect";
  const rings = [];
  for (let i = 0; i < 3; i++) {
    // Model the full radius so the wire stays thin as the ring expands.
    const geometry = new THREE.TorusGeometry(MAGNET_PULL,.045,3,96);
    // Bake a standing wave into each ring: 5-7 lobes around the circle.
    const pos = geometry.attributes.position;
    for (let v = 0; v < pos.count; v++) {
      const x = pos.getX(v), y = pos.getY(v);
      const k = 1 + .055 * Math.sin(Math.atan2(y, x) * (5 + i) + i * 2.1);
      pos.setX(v, x * k); pos.setY(v, y * k);
    }
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
      color: EFFECTS.magnet.color, transparent: true, opacity: .5, depthWrite: false,
      blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide,
    }));
    mesh.userData.offset = i / 3;
    mesh.userData.spin = (i % 2 ? -1 : 1) * (0.7 + i * .25);
    magnet.add(mesh);
    rings.push(mesh);
  }
  magnet.visible = false;
  world.add(magnet);

  const COUNT = 46;
  const positions = new Float32Array(COUNT * 3);
  const seeds = Float32Array.from({ length: COUNT }, () => Math.random() * 997);
  const geometry = new THREE.BufferGeometry();
  const attribute = new THREE.BufferAttribute(positions, 3);
  attribute.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', attribute);
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 8);
  const doubleFx = new THREE.Points(geometry, new THREE.PointsMaterial({
    map: softSprite, color: EFFECTS.double.color, size: .34, transparent: true,
    opacity: .8, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true,
  }));
  const double = new THREE.Group();
  double.name = "Double harvest effect";
  double.add(doubleFx);
  double.visible = false;
  world.add(double);

  // Sprint: streaks of spray peeling off behind the head.
  const STREAKS = 70;
  const streakPos = new Float32Array(STREAKS * 3);
  const streakSeeds = Float32Array.from({ length: STREAKS }, () => Math.random() * 997);
  const streakGeo = new THREE.BufferGeometry();
  const streakAttr = new THREE.BufferAttribute(streakPos, 3);
  streakAttr.setUsage(THREE.DynamicDrawUsage);
  streakGeo.setAttribute('position', streakAttr);
  streakGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 9);
  const boostGroup = new THREE.Group();
  boostGroup.name = "Boost streaks";
  boostGroup.add(new THREE.Points(streakGeo, new THREE.PointsMaterial({
    map: softSprite, color: 0xff7a4a, size: .3, transparent: true, opacity: .8,
    depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true,
  })));
  boostGroup.visible = false;
  world.add(boostGroup);
  const BACK = new THREE.Vector3();

  return {
    dispose() {
      for (const group of [magnet,double,boostGroup]) {
        group.removeFromParent();
        for (const mesh of group.children) {
          mesh.geometry.dispose();
          mesh.material.dispose();
        }
      }
    },
    update(t, position, direction, kind, boost) {
      magnet.visible = kind === 'magnet';
      double.visible = kind === 'double';
      boostGroup.visible = !!boost;
      if (boostGroup.visible) {
        boostGroup.position.copy(position);
        boostGroup.quaternion.setFromUnitVectors(AXIS_Z, BACK.copy(direction).negate());
        const p = streakAttr.array;
        for (let i = 0; i < STREAKS; i++) {
          const s = streakSeeds[i], j = i * 3;
          const cyc = (t * 2.4 + (s % 1)) % 1;
          const spread = (0.3 + cyc * 0.8) * (0.35 + (s * 0.13) % 1);
          const ang = s * 5 + cyc * 2;
          p[j] = Math.cos(ang) * spread;
          p[j + 1] = Math.sin(ang) * spread;
          p[j + 2] = 0.6 + cyc * 5.2;
        }
        streakAttr.needsUpdate = true;
      }
      if (magnet.visible) {
        magnet.position.copy(position).addScaledVector(direction, .25);
        magnet.quaternion.setFromUnitVectors(AXIS_Z, direction);
        for (const ring of rings) {
          const p = (t * .75 + ring.userData.offset) % 1;
          const s = THREE.MathUtils.lerp(.8 / MAGNET_PULL,1,p);
          ring.scale.set(s, s, 1);
          ring.rotation.z = t * ring.userData.spin;
          // Waver: opacity ripples along the expansion so the field "hums".
          ring.material.opacity = (1 - p) * (.42 + .18 * Math.sin(t * 12 + p * 22));
        }
      }
      if (double.visible) {
        double.position.copy(position);
        const p = attribute.array;
        for (let i = 0; i < COUNT; i++) {
          const s = seeds[i], j = i * 3;
          const orbit = 1.5 + (s % 1) * 1.1;
          const ang = t * (.8 + (s * .07) % 1.4) + s;
          p[j] = Math.cos(ang) * orbit * (1 + .12 * Math.sin(t * 6 + s));
          p[j + 2] = Math.sin(ang) * orbit * (1 + .12 * Math.cos(t * 5 + s));
          p[j + 1] = Math.sin(t * (1.3 + (s * .11) % 1) + s) * 1.15;
        }
        attribute.needsUpdate = true;
      }
    },
  };
}
