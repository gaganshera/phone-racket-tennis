import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { ARENA } from './ground.ts';
import { randomFrom } from './noise.ts';
import { board, TITLE } from './paint.ts';

const ROW = { depth: 0.82, height: 0.42 } as const;
const SIDE = { rows: 8, from: ARENA.x + 0.35, wall: 1.05, half: 15.4 } as const;
const END = { rows: 6, from: ARENA.z + 0.35, wall: 2.3, half: 9.2 } as const;
/** Shared by everything that waves or bobs. */
export const wind = { value: 0 };
/** How excited the crowd is, 0 to 1. */
export const cheer = { value: 0 };

interface Seat { x: number; y: number; z: number; turn: number }

/** White stands on all four sides, full of people, the same seen from both ends. */
export function createStadium(): THREE.Group {
  const group = new THREE.Group(), seats: Seat[] = [];
  const concrete: THREE.BufferGeometry[] = [], trim: THREE.BufferGeometry[] = [], navy: THREE.BufferGeometry[] = [];
  const box = (list: THREE.BufferGeometry[], w: number, h: number, d: number, x: number, y: number, z: number, turn = 0) =>
    list.push(new THREE.BoxGeometry(w, h, d).translate(x, y, z).rotateY(turn));

  // Built once facing +z from behind, then turned to each side.
  const stand = (rows: number, from: number, wall: number, half: number, turn: number) => {
    const sin = Math.sin(turn), cos = Math.cos(turn);
    box(navy, half * 2 + 0.3, wall, 0.16, 0, wall / 2, -from + 0.08, turn);
    box(trim, half * 2 + 0.34, 0.07, 0.24, 0, wall + 0.035, -from + 0.08, turn);
    for (let row = 0; row < rows; row++) {
      const top = wall - 0.25 + row * ROW.height, z = -from - 0.35 - row * ROW.depth;
      box(concrete, half * 2, top, ROW.depth + 0.01, 0, top / 2, z - ROW.depth / 2, turn);
      // Stairs split the rows into blocks.
      const count = Math.floor((half * 2) / 0.56);
      for (let i = 0; i < count; i++) {
        const x = -half + 0.28 + i * 0.56, block = Math.abs(((x + 100.2) % 5.6) - 2.8);
        if (block > 2.35) continue;
        const sz = z - 0.46;
        seats.push({ x: x * cos + sz * sin, y: top, z: -x * sin + sz * cos, turn });
      }
    }
    const back = -from - 0.35 - rows * ROW.depth, high = wall - 0.25 + rows * ROW.height;
    box(concrete, half * 2 + 0.6, high + 0.75, 0.3, 0, (high + 0.75) / 2, back - 0.15, turn);
    box(trim, half * 2 + 0.7, 0.12, 0.44, 0, high + 0.8, back - 0.15, turn);
    for (const side of [-1, 1]) box(concrete, 0.3, high * 0.55 + 0.4, rows * ROW.depth + 0.6, side * (half + 0.15), (high * 0.55 + 0.4) / 2, back / 2 - from / 2 - 0.15, turn);
    return { back, high };
  };
  const side = stand(SIDE.rows, SIDE.from, SIDE.wall, SIDE.half, Math.PI / 2);
  stand(SIDE.rows, SIDE.from, SIDE.wall, SIDE.half, -Math.PI / 2);
  const end = stand(END.rows, END.from, END.wall, END.half, 0);
  stand(END.rows, END.from, END.wall, END.half, Math.PI);

  const solid = (list: THREE.BufferGeometry[], material: THREE.Material) => {
    const mesh = new THREE.Mesh(mergeGeometries(list), material);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  };
  solid(concrete, new THREE.MeshStandardMaterial({ color: 0xe9e0d2, roughness: 0.9 }));
  solid(trim, new THREE.MeshStandardMaterial({ color: 0xfbf7ec, roughness: 0.6 }));
  // Dark behind the players, as on real courts, so the ball stands out.
  solid(navy, new THREE.MeshStandardMaterial({ color: 0x12333b, roughness: 0.75 }));

  const sign = (width: number, height: number, words: string[], x: number, y: number, z: number, turn: number) => {
    const map = board(2048, Math.round((2048 * height) / width), '#12333b', '#f4efe2', words);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshStandardMaterial({ map, roughness: 0.75 }));
    mesh.position.set(x, y, z);
    mesh.rotation.y = turn;
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  for (const s of [-1, 1]) {
    // Names sit to the sides of the end walls, never behind the ball.
    for (const x of [-6.6, 6.6]) sign(4.4, 0.62, [TITLE], x, 1.62, -s * (END.from - 0.175), s === 1 ? 0 : Math.PI);
    sign(29, 0.72, [TITLE, '', TITLE, '', TITLE, '', TITLE], s * (SIDE.from - 0.175), 0.56, 0, (-s * Math.PI) / 2);
  }
  group.add(createAwnings(side), createFlags(side, end), createCrowd(seats), createCourtside());
  return group;
}

/** Striped awnings over the top rows of the long sides. */
function createAwnings({ back, high }: { back: number; high: number }): THREE.Group {
  const group = new THREE.Group(), cloth: THREE.BufferGeometry[] = [], poles: THREE.BufferGeometry[] = [];
  const cream = new THREE.Color(0xfbf1de), coral = new THREE.Color(0xe8623f);
  for (const side of [-1, 1]) for (let i = 0; i < 26; i++) {
    const width = 1.16, z = -14.5 + i * width, colour = i % 2 ? cream : coral;
    // Hangs in a gentle curve from the back rim out over the seats.
    const strip = new THREE.PlaneGeometry(width, 3.1, 1, 8);
    const at = strip.attributes.position;
    for (let v = 0; v < at.count; v++) {
      const across = at.getX(v), out = at.getY(v) / 3.1 + 0.5;
      at.setXYZ(v, side * (-back - 0.1 - out * 3.0), high + 3.2 - out * 0.75 - Math.sin(out * Math.PI) * 0.14, z + across);
    }
    const tint = new Float32Array(at.count * 3);
    for (let v = 0; v < at.count; v++) colour.toArray(tint, v * 3);
    strip.setAttribute('color', new THREE.BufferAttribute(tint, 3));
    strip.computeVertexNormals();
    cloth.push(strip);
    if (i % 5 === 0) {
      poles.push(new THREE.CylinderGeometry(0.045, 0.045, 3, 10).translate(side * (-back - 0.15), high + 1.7, z));
    }
  }
  const sail = new THREE.Mesh(mergeGeometries(cloth), new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.85 }));
  const frame = new THREE.Mesh(mergeGeometries(poles), new THREE.MeshStandardMaterial({ color: 0xf4efe4, roughness: 0.5 }));
  sail.castShadow = sail.receiveShadow = frame.castShadow = true;
  group.add(sail, frame);
  return group;
}

/** Pennants on tall poles behind the ends and at the corners. */
function createFlags(side: { back: number; high: number }, end: { back: number; high: number }): THREE.Group {
  const group = new THREE.Group(), cloth: THREE.BufferGeometry[] = [], poles: THREE.BufferGeometry[] = [];
  const colours = [0xe8623f, 0xfbf1de, 0x2f7fd0, 0xf2b23c].map((c) => new THREE.Color(c));
  const flag = (x: number, base: number, z: number, i: number) => {
    const tall = 4.6;
    poles.push(new THREE.CylinderGeometry(0.03, 0.05, tall, 8).translate(x, base + tall / 2, z), new THREE.SphereGeometry(0.08, 10, 8).translate(x, base + tall, z));
    const sheet = new THREE.PlaneGeometry(1.9, 1.05, 12, 3).translate(0.95, 0, 0);
    const at = sheet.attributes.position, tint = new Float32Array(at.count * 3), loose = new Float32Array(at.count);
    for (let v = 0; v < at.count; v++) {
      loose[v] = at.getX(v) / 1.9;
      colours[i % colours.length].toArray(tint, v * 3);
      at.setXYZ(v, x + at.getX(v), base + tall - 0.62 + at.getY(v) * (1 - loose[v] * 0.35), z);
    }
    sheet.setAttribute('color', new THREE.BufferAttribute(tint, 3));
    sheet.setAttribute('loose', new THREE.BufferAttribute(loose, 1));
    cloth.push(sheet);
  };
  let n = 0;
  for (const s of [-1, 1]) {
    for (let i = 0; i < 7; i++) flag(s * (-9 + i * 3), end.high + 0.8, s * (end.back - 0.15), n++);
    for (const z of [-14.8, 14.8]) flag(s * (-side.back + 0.3), side.high + 0.8, s * z, n++);
  }
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.8 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.wind = wind;
    shader.vertexShader = `uniform float wind; attribute float loose;\n${shader.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>
      transformed.z += loose * 0.22 * sin(loose * 7.0 - wind * 5.5 + position.x * 0.7);
      transformed.y -= loose * 0.10 * (1.0 + sin(wind * 2.1 + position.x));`);
  };
  const sheets = new THREE.Mesh(mergeGeometries(cloth), material), masts = new THREE.Mesh(mergeGeometries(poles), new THREE.MeshStandardMaterial({ color: 0xf7f3ea, roughness: 0.4 }));
  masts.castShadow = true;
  group.add(sheets, masts);
  return group;
}

/** A seated crowd that sways, claps and jumps. One draw call for bodies, one each for heads and hair. */
function createCrowd(seats: Seat[]): THREE.Group {
  const group = new THREE.Group(), random = randomFrom(77), taken = seats.filter(() => random() < 0.9);
  const shirts = [0xf7f1e3, 0xf7f1e3, 0xe8623f, 0xf2b23c, 0x3a86d6, 0x2b5f8f, 0xe9d8c3, 0xd8e6ee, 0x8fbf9a, 0xc4486a, 0x445166].map((c) => new THREE.Color(c));
  const skins = [0xf0c8a4, 0xe0aa80, 0xc98a5e, 0x9a6440, 0x6e452c].map((c) => new THREE.Color(c));
  const hairs = [0x2a1d16, 0x4a3122, 0x7a5230, 0xc79a5a, 0x1b1716, 0xf5efe0, 0xe8623f].map((c) => new THREE.Color(c));
  // Knees, lap and body in one simple shape, arms resting forward.
  const body = mergeGeometries([
    new THREE.CapsuleGeometry(0.17, 0.3, 2, 8).scale(1.12, 1, 0.8).translate(0, 0.46, 0),
    new THREE.CapsuleGeometry(0.09, 0.3, 1, 5).rotateX(1.35).translate(-0.1, 0.24, 0.2),
    new THREE.CapsuleGeometry(0.09, 0.3, 1, 5).rotateX(1.35).translate(0.1, 0.24, 0.2),
    new THREE.CapsuleGeometry(0.05, 0.24, 1, 4).rotateX(1.0).rotateZ(-0.2).translate(-0.2, 0.46, 0.14),
    new THREE.CapsuleGeometry(0.05, 0.24, 1, 4).rotateX(1.0).rotateZ(0.2).translate(0.2, 0.46, 0.14),
  ].map((part, i) => {
    const whole = part.toNonIndexed();
    // Which corners belong to an arm, and to which side, so the arms can swing up from the shoulder.
    whole.setAttribute('arm', new THREE.Float32BufferAttribute(new Float32Array(whole.attributes.position.count).fill(i === 3 ? -1 : i === 4 ? 1 : 0), 1));
    return whole;
  }));
  const head = new THREE.SphereGeometry(0.115, 9, 6).scale(0.92, 1.1, 1).translate(0, 0.86, 0.01);
  const hair = new THREE.SphereGeometry(0.127, 9, 4, 0, Math.PI * 2, 0, 1.75).scale(0.95, 1.05, 1.02).rotateX(-0.32).translate(0, 0.875, 0);
  const alive = (material: THREE.MeshStandardMaterial) => {
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { wind, cheer });
      shader.vertexShader = `uniform float wind, cheer; attribute float mood;\n#ifdef HAS_ARMS\nattribute float arm;\n#endif\n${shader.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>
        float eager = smoothstep(mood * 0.75, mood * 0.75 + 0.25, cheer);
        float sway = sin(wind * (1.1 + mood) + mood * 40.0);
        transformed.x += sway * 0.018 * position.y;
        transformed.z += cos(wind * 0.7 + mood * 23.0) * 0.012 * position.y;
        #ifdef HAS_ARMS
        if (arm != 0.0) {
          float lift = eager * (1.85 + 0.35 * sin(wind * 8.0 + mood * 30.0)), c = cos(lift), s = sin(lift);
          vec3 fromShoulder = transformed - vec3(arm * 0.17, 0.58, 0.05);
          transformed.y = 0.6 + (fromShoulder.y * c + fromShoulder.z * s) * (1.0 + eager * 0.5);
          transformed.z = 0.03 + fromShoulder.z * c - fromShoulder.y * s;
        }
        #endif
        transformed.y += eager * (0.16 + 0.15 * abs(sin(wind * (7.0 + 3.0 * mood) + mood * 30.0)));`);
    };
    return material;
  };
  const mood = new THREE.InstancedBufferAttribute(new Float32Array(taken.length).map(() => random()), 1);
  const make = (geometry: THREE.BufferGeometry, pick: () => THREE.Color, shadow: boolean) => {
    geometry.setAttribute('mood', mood);
    const material = alive(new THREE.MeshStandardMaterial({ roughness: 0.9 }));
    if (geometry.hasAttribute('arm')) material.defines = { ...material.defines, HAS_ARMS: '' };
    const mesh = new THREE.InstancedMesh(geometry, material, taken.length);
    taken.forEach((_, i) => mesh.setColorAt(i, pick()));
    mesh.castShadow = false;
    mesh.receiveShadow = shadow;
    mesh.frustumCulled = false;
    group.add(mesh);
    return mesh;
  };
  const any = <T>(list: T[]) => list[Math.floor(random() * list.length)];
  const parts = [make(body, () => any(shirts), true), make(head, () => any(skins), false), make(hair, () => any(hairs), false)];
  const place = new THREE.Object3D();
  taken.forEach(({ x, y, z, turn }, i) => {
    place.position.set(x, y, z);
    place.rotation.y = turn + (random() - 0.5) * 0.5;
    place.scale.setScalar(0.92 + random() * 0.2);
    place.updateMatrix();
    for (const part of parts) part.setMatrixAt(i, place.matrix);
  });
  return group;
}

/** The umpire's chair, benches and parasols beside the net. Turned round for the other side, so both ends see the same. */
function createCourtside(): THREE.Group {
  const group = new THREE.Group();
  const white = new THREE.MeshStandardMaterial({ color: 0xf6f1e6, roughness: 0.55 }), teal = new THREE.MeshStandardMaterial({ color: 0x17424b, roughness: 0.6 });
  const coral = new THREE.MeshStandardMaterial({ color: 0xe8623f, roughness: 0.8, side: THREE.DoubleSide }), wood = new THREE.MeshStandardMaterial({ color: 0xb07a4a, roughness: 0.7 });
  const add = (parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number, tilt = 0, lean = 0) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.rotation.set(lean, 0, tilt);
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const chair = new THREE.Group();
  for (const z of [-0.42, 0.42]) {
    add(chair, new THREE.CylinderGeometry(0.03, 0.03, 2.1, 10), white, -0.28, 1.0, z, 0.16);
    add(chair, new THREE.CylinderGeometry(0.03, 0.03, 2.1, 10), white, 0.42, 1.0, z, -0.16);
  }
  for (let i = 0; i < 5; i++) add(chair, new THREE.BoxGeometry(0.05, 0.05, 0.84), white, -0.44 + i * 0.065, 0.3 + i * 0.38, 0);
  add(chair, new RoundedBoxGeometry(0.74, 0.08, 0.92, 3, 0.03), white, 0.08, 1.98, 0);
  add(chair, new RoundedBoxGeometry(0.09, 0.8, 0.84, 3, 0.04), teal, 0.42, 2.38, 0, -0.1);
  for (const z of [-0.44, 0.44]) add(chair, new RoundedBoxGeometry(0.56, 0.06, 0.08, 2, 0.02), wood, 0.12, 2.32, z);
  add(chair, new RoundedBoxGeometry(0.05, 0.62, 1.0, 2, 0.02), teal, -0.42, 1.75, 0, 0.1);
  chair.position.set(6.7, 0, 0);
  group.add(chair);
  // One pair of benches on each side, placed by a half turn.
  for (const s of [-1, 1]) {
    const area = new THREE.Group();
    area.rotation.y = s === 1 ? 0 : Math.PI;
    const bench = new THREE.Group();
    for (let i = 0; i < 4; i++) add(bench, new RoundedBoxGeometry(0.1, 0.035, 1.9, 2, 0.012), wood, -0.18 + i * 0.12, 0.44, 0);
    for (let i = 0; i < 3; i++) add(bench, new RoundedBoxGeometry(0.03, 0.1, 1.9, 2, 0.012), wood, 0.29 + i * 0.02, 0.6 + i * 0.13, 0);
    for (const z of [-0.75, 0.75]) add(bench, new THREE.BoxGeometry(0.5, 0.44, 0.05), white, 0.02, 0.22, z);
    bench.position.set(9.2, 0, 3.4);
    const parasol = new THREE.Group();
    add(parasol, new THREE.CylinderGeometry(0.03, 0.03, 2.7, 10), white, 0, 1.35, 0);
    const cover = new THREE.ConeGeometry(1.5, 0.55, 8, 1, true);
    add(parasol, cover, coral, 0, 2.6, 0);
    add(parasol, new THREE.SphereGeometry(0.05, 10, 8), white, 0, 2.92, 0);
    parasol.position.set(9.6, 0, 4.7);
    const cooler = add(area, new RoundedBoxGeometry(0.5, 0.42, 0.72, 3, 0.05), teal, 9.3, 0.21, 5.1);
    cooler.castShadow = true;
    area.add(bench, parasol);
    group.add(area);
  }
  return group;
}
