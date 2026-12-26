import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fbm, randomFrom, smooth } from './noise.ts';
import { windows } from './paint.ts';

/** Height of the hillside. Flat under the stadium, rising behind both ends, falling to the sea at the sides. */
function hill(x: number, z: number): number {
  const beyond = Math.abs(z) - 32, turn = z < 0 ? 1 : -1;
  const rise = smooth(8, 150, beyond) * 17 + smooth(90, 290, beyond) * 36;
  const rough = (fbm((x * turn) / 46 + 9, (z * turn) / 46 + 3, 4) - 0.5) * 11 * smooth(10, 80, beyond);
  return -0.35 + (rise + rough) * (1 - smooth(120, 330, Math.abs(x)) * 0.75) - smooth(60, 300, Math.abs(x)) * 7;
}

const tint = (geometry: THREE.BufferGeometry, colour: (x: number, y: number, z: number) => THREE.Color) => {
  const at = geometry.attributes.position, out = new Float32Array(at.count * 3);
  for (let i = 0; i < at.count; i++) colour(at.getX(i), at.getY(i), at.getZ(i)).toArray(out, i * 3);
  geometry.setAttribute('color', new THREE.BufferAttribute(out, 3));
  return geometry;
};

/** The town on the hill behind each end: tiled roofs, a bell tower, cypresses and pines. Turned round for the far end. */
export function createVillage(): THREE.Group {
  const group = new THREE.Group();
  const land = new THREE.PlaneGeometry(760, 760, 150, 150).rotateX(-Math.PI / 2), at = land.attributes.position;
  for (let i = 0; i < at.count; i++) at.setY(i, hill(at.getX(i), at.getZ(i)));
  land.computeVertexNormals();
  const grass = new THREE.Color(0x7d8a45), dry = new THREE.Color(0xb79a5e), deep = new THREE.Color(0x4f6a3a), mixed = new THREE.Color();
  tint(land, (x, _y, z) => {
    const t = z < 0 ? 1 : -1, patch = fbm((x * t) / 24, (z * t) / 24, 4);
    return mixed.copy(grass).lerp(dry, smooth(0.42, 0.66, patch)).lerp(deep, smooth(0.6, 0.35, fbm((x * t) / 60 + 40, (z * t) / 60, 3)) * 0.6);
  });
  const ground = new THREE.Mesh(land, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
  group.add(ground);
  for (const turn of [0, Math.PI]) {
    const side = new THREE.Group();
    side.rotation.y = turn;
    side.add(houses(), trees());
    group.add(side);
  }
  return group;
}

function houses(): THREE.Group {
  const group = new THREE.Group(), random = randomFrom(31), walls: THREE.BufferGeometry[] = [], roofs: THREE.BufferGeometry[] = [];
  const paints = [0xf7ead6, 0xf3d9b8, 0xf0c39c, 0xf6e3cf, 0xe9b48e, 0xf9f1e4].map((c) => new THREE.Color(c)), tiles = [0xc9603a, 0xb9532f, 0xd4734a].map((c) => new THREE.Color(c));
  const house = (x: number, z: number, w: number, d: number, h: number, turn: number) => {
    const y = hill(x, z) - 1.2, wall = paints[Math.floor(random() * paints.length)], tile = tiles[Math.floor(random() * tiles.length)];
    const box = new THREE.BoxGeometry(w, h, d), uv = box.attributes.uv, normal = box.attributes.normal;
    for (let i = 0; i < uv.count; i++) {
      const wide = Math.abs(normal.getX(i)) > 0.5 ? d : w;
      uv.setXY(i, uv.getX(i) * Math.max(1, Math.round(wide / 5)), uv.getY(i) * Math.max(1, Math.round(h / 6)));
    }
    walls.push(tint(box, () => wall).rotateY(turn).translate(x, y + h / 2, z));
    // A hipped roof with a small overhang.
    const roof = new THREE.CylinderGeometry(0.001, Math.SQRT1_2, 1, 4, 1).rotateY(Math.PI / 4).scale(w + 1.1, Math.min(w, d) * 0.3, d + 1.1);
    roofs.push(tint(roof, () => tile).rotateY(turn).translate(x, y + h + Math.min(w, d) * 0.15, z));
  };
  const spots: [number, number][] = [];
  for (let tries = 0; tries < 1200 && spots.length < 74; tries++) {
    const x = (random() - 0.5) * 250, z = -84 - random() ** 1.2 * 105;
    if (spots.some(([a, b]) => Math.hypot(a - x, (b - z) * 0.9) < 12) || Math.hypot(x - 27, z + 118) < 12) continue;
    // Thick around the bell tower, thinning out along the hill.
    if (random() < Math.abs(x - 22) / 105) continue;
    spots.push([x, z]);
    house(x, z, 8 + random() * 6, 7 + random() * 4, 5.2 + Math.floor(random() * 2.4) * 2.8, (random() - 0.5) * 0.7);
  }
  // The bell tower.
  const [tx, tz] = [27, -118], base = hill(tx, tz), cream = new THREE.Color(0xfaf0de), tile = new THREE.Color(0xc9603a), dark = new THREE.Color(0x3a4050);
  const plain: THREE.BufferGeometry[] = [];
  plain.push(tint(new THREE.BoxGeometry(6, 26, 6), () => cream).translate(tx, base + 12, tz), tint(new THREE.BoxGeometry(6.9, 0.8, 6.9), () => cream).translate(tx, base + 19, tz), tint(new THREE.BoxGeometry(6.9, 0.8, 6.9), () => cream).translate(tx, base + 25.2, tz));
  for (const turn of [0, Math.PI / 2]) plain.push(tint(new THREE.BoxGeometry(2, 3.6, 6.1), () => dark).rotateY(turn).translate(tx, base + 22.2, tz));
  roofs.push(tint(new THREE.CylinderGeometry(0.001, Math.SQRT1_2, 1, 4, 1).rotateY(Math.PI / 4).scale(7.4, 6, 7.4), () => tile).translate(tx, base + 28.6, tz));
  const solid = (list: THREE.BufferGeometry[], material: THREE.Material) => group.add(new THREE.Mesh(mergeGeometries(list), material));
  solid(walls, new THREE.MeshStandardMaterial({ vertexColors: true, map: windows(), roughness: 0.92 }));
  solid(roofs, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, flatShading: true }));
  solid(plain, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }));
  return group;
}

/** A lumpy ball of leaves: lighter on top, darker underneath. */
function puff(radius: number, seed: number, detail: number, low: THREE.Color, high: THREE.Color): THREE.BufferGeometry {
  // Joined corners, so it is shaded as one soft shape.
  const whole = new THREE.IcosahedronGeometry(1, detail + 1);
  whole.deleteAttribute('uv');
  whole.deleteAttribute('normal');
  const ball = mergeVertices(whole), at = ball.attributes.position, mixed = new THREE.Color();
  for (let i = 0; i < at.count; i++) {
    const x = at.getX(i), y = at.getY(i), z = at.getZ(i), lump = 0.8 + 0.42 * fbm(x * 2.3 + seed, y * 2.3 + z * 2.3 + seed * 1.7, 3);
    at.setXYZ(i, x * radius * lump, y * radius * lump, z * radius * lump);
  }
  ball.computeVertexNormals();
  return tint(ball, (x, y, z) => mixed.copy(low).lerp(high, smooth(-0.7, 0.9, y / radius) * (0.75 + 0.5 * fbm(x * 3 + seed, z * 3 + y * 2, 2))));
}

function trees(): THREE.Group {
  const group = new THREE.Group(), random = randomFrom(8), dark = new THREE.Color(0x21402c), green = new THREE.Color(0x4f7a3c), olive = new THREE.Color(0x8c9a4c);
  const cypress = puff(1, 3, 2, dark, green).scale(0.72, 3.1, 0.72).translate(0, 2.9, 0);
  const canopy = mergeGeometries([
    puff(1.9, 5, 1, dark, olive).scale(1.25, 0.5, 1.25).translate(0, 5.6, 0), puff(1.4, 9, 1, dark, olive).scale(1.2, 0.5, 1.2).translate(1.7, 5.2, 0.5),
    puff(1.4, 13, 1, dark, olive).scale(1.2, 0.5, 1.2).translate(-1.6, 5.3, -0.4), puff(1.2, 17, 1, dark, olive).scale(1.1, 0.5, 1.1).translate(0.2, 5.1, 1.6),
  ]);
  const trunk = new THREE.CylinderGeometry(0.14, 0.26, 5.2, 7).translate(0, 2.5, 0), bush = puff(1, 21, 1, dark, olive).scale(1.2, 0.8, 1.2).translate(0, 0.5, 0);
  const leaf = () => {
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
    // Speckled light and dark, like leaves.
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = `varying vec3 vLeaf;\n${shader.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\n vLeaf = position;');
      shader.fragmentShader = `varying vec3 vLeaf;
        float leafHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }\n${shader.fragmentShader}`.replace('#include <color_fragment>', `#include <color_fragment>
        float leafA = leafHash(floor(vLeaf * 7.0)), leafB = leafHash(floor(vLeaf * 13.0 + 4.0));
        diffuseColor.rgb *= 0.78 + 0.26 * leafA + 0.2 * leafB;`);
    };
    return material;
  };
  const place = new THREE.Object3D();
  const scatter = (geometry: THREE.BufferGeometry, material: THREE.Material, spots: [x: number, z: number, size: number][], shadow = false) => {
    const mesh = new THREE.InstancedMesh(geometry, material, spots.length);
    spots.forEach(([x, z, size], i) => {
      place.position.set(x, hill(x, z) - 0.2, z);
      place.rotation.y = i * 2.4;
      place.scale.set(size, size * (0.92 + ((i * 7) % 5) * 0.05), size);
      place.updateMatrix();
      mesh.setMatrixAt(i, place.matrix);
    });
    mesh.castShadow = shadow;
    mesh.frustumCulled = false;
    group.add(mesh);
  };
  // Tall rows frame the end stand; more stand among the houses.
  const rows: [number, number, number][] = [];
  for (const side of [-1, 1]) for (let i = 0; i < 7; i++) rows.push([side * (12.6 + i * 2.3), -25.5 - i * 0.7 - random() * 1.2, 1.1 + random() * 0.4]);
  scatter(cypress, leaf(), rows, true);
  const wild: [number, number, number][] = [], pines: [number, number, number][] = [], bushes: [number, number, number][] = [];
  for (let i = 0; i < 70; i++) wild.push([(random() - 0.5) * 230, -46 - random() * 120, 1.1 + random() * 1.3]);
  for (let i = 0; i < 46; i++) pines.push([(random() - 0.5) * 210, -40 - random() * 90, 1 + random() * 0.8]);
  for (let i = 0; i < 26; i++) pines.push([(random() < 0.5 ? -1 : 1) * (32 + random() * 60), -36 + random() * 34, 1.1 + random() * 0.6]);
  for (let i = 0; i < 160; i++) bushes.push([(random() - 0.5) * 200, -36 - random() * 95, 0.8 + random() * 1.5]);
  scatter(cypress, leaf(), wild);
  scatter(canopy, leaf(), pines);
  scatter(trunk, new THREE.MeshStandardMaterial({ color: 0x7a5a42, roughness: 1 }), pines);
  scatter(bush, leaf(), bushes);
  return group;
}
