import * as THREE from 'three';

/*
 * Sculpts the athlete from smoothly joined rounded shapes, one mesh for each of skin, shirt, shorts and so on, so edges
 * between them are crisp. Everything is in metres. They stand with arms out a little, facing the net at -z.
 */
export const BONES = ['hips', 'spine', 'chest', 'head', 'armL', 'armR', 'foreL', 'foreR', 'handL', 'handR', 'thighL', 'thighR', 'shinL', 'shinR', 'footL', 'footR'] as const;
export type BoneName = (typeof BONES)[number];
type V = readonly [number, number, number];

const DOWN: V = [0.5736, -0.8192, 0];
const along = (from: V, by: number): V => [from[0] + DOWN[0] * by, from[1] + DOWN[1] * by, from[2]];
const SHOULDER: V = [0.185, 1.435, 0.0], ELBOW = along(SHOULDER, 0.285), WRIST = along(ELBOW, 0.255);
/** Where each joint is when standing. Right side; the left is its mirror image. */
export const JOINTS = {
  hips: [0, 0.96, 0], spine: [0, 1.06, 0], chest: [0, 1.2, 0], head: [0, 1.5, 0],
  shoulder: SHOULDER, elbow: ELBOW, wrist: WRIST, knuckles: along(WRIST, 0.09),
  hip: [0.098, 0.92, 0], knee: [0.108, 0.5, -0.006], ankle: [0.112, 0.085, 0.012], toe: [0.118, 0.05, -0.13],
} as const satisfies Record<string, V>;
export const mirror = (v: V): V => [-v[0], v[1], v[2]];

/** A shape: distance to its surface, below 0 inside. */
interface Shape { bone: BoneName; at: (x: number, y: number, z: number) => number }

/** A limb: a ball at each end with different sizes, joined by a cone. */
function limb(bone: BoneName, a: V, b: V, ra: number, rb: number, flat = 1): Shape {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = (b[2] - a[2]) / flat, l2 = bx * bx + by * by + bz * bz, rr = ra - rb, a2 = l2 - rr * rr, il2 = 1 / l2;
  return { bone, at: (x, y, z) => {
    const px = x - a[0], py = y - a[1], pz = (z - a[2]) / flat, along = px * bx + py * by + pz * bz, w = along - l2;
    const cx = px * l2 - bx * along, cy = py * l2 - by * along, cz = pz * l2 - bz * along, x2 = cx * cx + cy * cy + cz * cz, y2 = along * along * l2, z2 = w * w * l2;
    const k = Math.sign(rr) * rr * rr * x2;
    if (Math.sign(w) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - rb;
    if (Math.sign(along) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - ra;
    return (Math.sqrt(x2 * a2 * il2) + along * rr) * il2 - ra;
  } };
}
function egg(bone: BoneName, c: V, r: V): Shape {
  return { bone, at: (x, y, z) => {
    const px = (x - c[0]) / r[0], py = (y - c[1]) / r[1], pz = (z - c[2]) / r[2], k0 = Math.hypot(px, py, pz), k1 = Math.hypot(px / r[0], py / r[1], pz / r[2]);
    return k1 === 0 ? -Math.min(...r) : (k0 * (k0 - 1)) / k1;
  } };
}
/** Cuts off everything beyond a plane, for hems and cuffs. */
const cut = (shape: Shape, point: V, normal: V): Shape => ({ bone: shape.bone, at: (x, y, z) => Math.max(shape.at(x, y, z), (x - point[0]) * normal[0] + (y - point[1]) * normal[1] + (z - point[2]) * normal[2]) });
const grow = (shape: Shape, by: number): Shape => ({ bone: shape.bone, at: (x, y, z) => shape.at(x, y, z) - by });
const SWAP: Partial<Record<BoneName, BoneName>> = { armR: 'armL', foreR: 'foreL', handR: 'handL', thighR: 'thighL', shinR: 'shinL', footR: 'footL' };
/** The shape and its mirror image. */
const both = (shape: Shape): Shape[] => [shape, { bone: SWAP[shape.bone] ?? shape.bone, at: (x, y, z) => shape.at(-x, y, z) }];

interface Part { shapes: Shape[]; blend: number; cell: number; from: V; to: V }

/** A cap's peak: a flat oval that slopes down and curves round the head. */
const peak: Shape = { bone: 'head', at: (x, y, z) => cut(egg('head', [0, 0, 0.135], [0.092, 0.012, 0.115]), [0, 0, 0.1], [0, 0, -1]).at(x, y - 1.69 + (z - 0.12) * 0.42 + x * x * 3.2, z) };

function parts(): Record<string, Part> {
  const { hip, knee, ankle, toe, shoulder, elbow, wrist, knuckles } = JOINTS;
  const torso: Shape[] = [
    limb('hips', [-0.045, 0.985, 0.004], [0.045, 0.985, 0.004], 0.112, 0.112, 0.9), limb('spine', [-0.02, 1.04, 0], [-0.03, 1.22, -0.002], 0.124, 0.13, 0.86), limb('spine', [0.02, 1.04, 0], [0.03, 1.22, -0.002], 0.124, 0.13, 0.86),
    limb('chest', [-0.072, 1.32, 0], [0.072, 1.32, 0], 0.122, 0.122, 0.88), limb('chest', [-0.13, 1.41, 0.008], [0.13, 1.41, 0.008], 0.068, 0.068),
  ];
  const sleeveEnd = along(shoulder, 0.165), hem: V = [0.104, 0.66, 0];
  return {
    skin: { blend: 0.03, cell: 0.0125, from: [-0.62, 0.05, -0.2], to: [0.62, 1.84, 0.2], shapes: [
      limb('chest', [0, 1.42, 0.012], [0, 1.54, 0.002], 0.058, 0.055),
      // The head: skull, jaw, nose and ears.
      egg('head', [0, 1.685, -0.004], [0.108, 0.118, 0.117]), egg('head', [0, 1.632, -0.03], [0.084, 0.082, 0.084]), egg('head', [0, 1.655, -0.119], [0.013, 0.018, 0.017]),
      ...both(egg('head', [0.104, 1.668, 0.008], [0.016, 0.031, 0.024])),
      ...both(limb('armR', along(shoulder, 0.05), elbow, 0.05, 0.043)), ...both(egg('armR', along(shoulder, 0.15), [0.05, 0.075, 0.05])), ...both(limb('foreR', elbow, wrist, 0.044, 0.028)), ...both(egg('foreR', along(elbow, 0.075), [0.045, 0.06, 0.044])),
      ...both(limb('handR', along(wrist, 0.025), knuckles, 0.032, 0.036, 0.8)), ...both(limb('handR', along(wrist, 0.04), [knuckles[0] - 0.035, knuckles[1] + 0.012, -0.035], 0.016, 0.014)),
      ...both(limb('thighR', hip, knee, 0.086, 0.054)), ...both(limb('shinR', knee, ankle, 0.052, 0.034)), ...both(egg('shinR', [0.112, 0.37, 0.022], [0.051, 0.115, 0.052])),
    ] },
    shirt: { blend: 0.035, cell: 0.0125, from: [-0.46, 0.84, -0.22], to: [0.46, 1.54, 0.22], shapes: [
      ...torso.map((s) => cut(grow(s, 0.012), [0, 0.885, 0], [0, -1, 0])), limb('chest', [0, 1.45, 0.012], [0, 1.468, 0.01], 0.068, 0.064),
      // Hangs loose over the shorts.
      ...both(cut(limb('hips', [0.062, 0.8, 0.005], [0.042, 1.04, 0.004], 0.152, 0.118, 0.93), [0, 0.885, 0], [0, -1, 0])),
      ...both(cut(limb('armR', [shoulder[0] - 0.02, shoulder[1] - 0.002, 0], along(shoulder, 0.3), 0.08, 0.088), sleeveEnd, DOWN)),
    ] },
    shorts: { blend: 0.02, cell: 0.0125, from: [-0.3, 0.6, -0.22], to: [0.3, 1.02, 0.22], shapes: [
      cut(limb('hips', [-0.045, 0.9, 0.006], [0.045, 0.9, 0.006], 0.118, 0.118, 0.92), [0, 0.95, 0], [0, 1, 0]),
      ...both(cut(cut(limb('thighR', [hip[0] - 0.008, 0.9, 0.002], [knee[0] + 0.008, 0.5, 0], 0.098, 0.126), hem, [0.03, -1, 0]), [0, 0.95, 0], [0, 1, 0])),
    ] },
    socks: { blend: 0.01, cell: 0.011, from: [-0.2, 0.04, -0.1], to: [0.2, 0.26, 0.1], shapes: both(cut(limb('shinR', [0.1115, 0.3, 0.012], ankle, 0.049, 0.043), [0, 0.2, 0], [0, 1, 0])) },
    shoes: { blend: 0.028, cell: 0.0115, from: [-0.22, -0.02, -0.24], to: [0.22, 0.17, 0.12], shapes: both(egg('footR', [0.114, 0.058, 0.028], [0.05, 0.056, 0.062])).concat(
      both(limb('footR', [0.113, 0.055, 0.0], [toe[0], 0.042, -0.135], 0.05, 0.043)), both(egg('footR', [0.113, 0.1, 0.012], [0.05, 0.035, 0.056])),
    ).map((s) => cut(s, [0, 0.012, 0], [0, -1, 0])) },
    soles: { blend: 0.01, cell: 0.0115, from: [-0.24, -0.02, -0.24], to: [0.24, 0.07, 0.13], shapes: both(limb('footR', [0.114, 0.03, 0.035], [toe[0] + 0.001, 0.03, -0.14], 0.061, 0.056)).map((s) => cut(cut(s, [0, 0.032, 0], [0, 1, 0]), [0, 0.0, 0], [0, -1, 0])) },
    // What shows under a cap.
    nape: { blend: 0.02, cell: 0.0105, from: [-0.16, 1.52, -0.12], to: [0.16, 1.76, 0.18], shapes: [cut(cut(egg('head', [0, 1.7, 0.012], [0.119, 0.131, 0.128]), [0, 1.7, -0.052], [0, -0.78, -0.62]), [0, 1.73, 0], [0, 1, 0])] },
    hair: { blend: 0.02, cell: 0.0105, from: [-0.16, 1.52, -0.16], to: [0.16, 1.87, 0.18], shapes: [
      // A short cut: full at the back and sides, clear of the face.
      cut(egg('head', [0, 1.706, 0.012], [0.119, 0.131, 0.128]), [0, 1.7, -0.052], [0, -0.78, -0.62]),
      cut(egg('head', [0, 1.655, 0.052], [0.098, 0.1, 0.082]), [0, 1.6, 0.03], [0, -0.7, -0.71]),
      egg('head', [0.02, 1.8, -0.058], [0.074, 0.034, 0.054]),
    ] },
    cap: { blend: 0.01, cell: 0.0105, from: [-0.17, 1.6, -0.2], to: [0.17, 1.89, 0.3], shapes: [
      cut(egg('head', [0, 1.708, 0.01], [0.129, 0.142, 0.141]), [0, 1.735, -0.1], [0, -0.96, -0.26]),
      // Worn backwards, with the peak down over the neck, and a button on top.
      peak, egg('head', [0, 1.85, 0.01], [0.014, 0.01, 0.014]),
    ] },
    band: { blend: 0.004, cell: 0.008, from: [-0.16, 1.66, -0.16], to: [0.16, 1.8, 0.18], shapes: [cut(cut(egg('head', [0, 1.704, 0.012], [0.1275, 0.14, 0.139]), [0, 1.757, 0], [0, 1, 0.14]), [0, 1.721, 0], [0, -1, -0.14])] },
    cuffs: { blend: 0.004, cell: 0.009, from: [-0.6, 0.9, -0.08], to: [0.6, 1.12, 0.08], shapes: both(cut(cut(limb('foreR', along(elbow, 0.1), along(elbow, 0.3), 0.044, 0.037), along(elbow, 0.232), DOWN), along(elbow, 0.172), [-DOWN[0], -DOWN[1], 0])) },
    face: { blend: 0.002, cell: 0.0055, from: [-0.08, 1.62, -0.14], to: [0.08, 1.75, -0.07], shapes: [...both(egg('head', [0.039, 1.684, -0.107], [0.0125, 0.0195, 0.0105]))] },
    brows: { blend: 0.002, cell: 0.0055, from: [-0.08, 1.58, -0.15], to: [0.08, 1.75, -0.07], shapes: [limb('head', [-0.026, 1.6165, -0.1085], [0, 1.608, -0.1155], 0.0034, 0.0044), limb('head', [0.026, 1.6165, -0.1085], [0, 1.608, -0.1155], 0.0034, 0.0044), ...both(limb('head', [0.022, 1.7175, -0.1125], [0.056, 1.7205, -0.0985], 0.0058, 0.0048))] },
  };
}

/** Turns joined shapes into a smooth skin, each point following the bones nearest to it. */
function sculpt({ shapes, blend, cell, from, to }: Part): THREE.BufferGeometry {
  const field = (x: number, y: number, z: number): number => {
    let d = shapes[0].at(x, y, z);
    for (let i = 1; i < shapes.length; i++) {
      const e = shapes[i].at(x, y, z), h = Math.max(blend - Math.abs(d - e), 0) / blend;
      d = Math.min(d, e) - (h * h * blend) / 4;
    }
    return d;
  };
  const n = [0, 1, 2].map((k) => Math.ceil((to[k] - from[k]) / cell) + 1), [nx, ny, nz] = n, values = new Float32Array(nx * ny * nz);
  const id = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) values[id(i, j, k)] = field(from[0] + i * cell, from[1] + j * cell, from[2] + k * cell);
  // Surface nets: one point in every cell the surface passes through, at the average of its crossings.
  const points = new Int32Array(nx * ny * nz).fill(-1), position: number[] = [], index: number[] = [];
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let sx = 0, sy = 0, sz = 0, count = 0;
    for (let e = 0; e < 12; e++) {
      const axis = e >> 2, u = e & 1, v = (e >> 1) & 1, a = axis === 0 ? [0, u, v] : axis === 1 ? [u, 0, v] : [u, v, 0], b = [...a];
      b[axis] = 1;
      const va = values[id(i + a[0], j + a[1], k + a[2])], vb = values[id(i + b[0], j + b[1], k + b[2])];
      if (va < 0 === vb < 0) continue;
      const t = va / (va - vb);
      sx += a[0] + (b[0] - a[0]) * t; sy += a[1] + (b[1] - a[1]) * t; sz += a[2] + (b[2] - a[2]) * t;
      count++;
    }
    if (!count) continue;
    points[id(i, j, k)] = position.length / 3;
    position.push(from[0] + (i + sx / count) * cell, from[1] + (j + sy / count) * cell, from[2] + (k + sz / count) * cell);
  }
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const inside = values[id(i, j, k)] < 0;
    for (let axis = 0; axis < 3; axis++) {
      const next = axis === 0 ? id(i + 1, j, k) : axis === 1 ? id(i, j + 1, k) : id(i, j, k + 1);
      if (inside === values[next] < 0) continue;
      const q = axis === 0 ? [id(i, j - 1, k - 1), id(i, j, k - 1), id(i, j, k), id(i, j - 1, k)] : axis === 1 ? [id(i - 1, j, k - 1), id(i - 1, j, k), id(i, j, k), id(i, j, k - 1)] : [id(i - 1, j - 1, k), id(i, j - 1, k), id(i, j, k), id(i - 1, j, k)];
      const [a, b, c, d] = q.map((p) => points[p]);
      if (inside) index.push(a, b, c, a, c, d); else index.push(a, c, b, a, d, c);
    }
  }
  const total = position.length / 3, normal = new Float32Array(total * 3), bones = new Uint8Array(total * 4), weights = new Float32Array(total * 4), e = cell * 0.5;
  for (let p = 0; p < total; p++) {
    const x = position[p * 3], y = position[p * 3 + 1], z = position[p * 3 + 2];
    const gx = field(x + e, y, z) - field(x - e, y, z), gy = field(x, y + e, z) - field(x, y - e, z), gz = field(x, y, z + e) - field(x, y, z - e), length = Math.hypot(gx, gy, gz) || 1;
    normal.set([gx / length, gy / length, gz / length], p * 3);
    const pull = new Map<number, number>();
    for (const shape of shapes) {
      const bone = BONES.indexOf(shape.bone), w = Math.exp(-Math.max(-0.02, shape.at(x, y, z)) * 46);
      pull.set(bone, Math.max(pull.get(bone) ?? 0, w));
    }
    const best = [...pull].sort((a, b) => b[1] - a[1]).slice(0, 4), sum = best.reduce((s, [, w]) => s + w, 0);
    best.forEach(([bone, w], i) => { bones[p * 4 + i] = bone; weights[p * 4 + i] = w / sum; });
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  geometry.setAttribute('skinIndex', new THREE.BufferAttribute(bones, 4));
  geometry.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4));
  geometry.setIndex(index);
  return geometry;
}

let sculpted: Record<string, THREE.BufferGeometry> | null = null;
/** Every part of the athlete. Sculpted once and shared. */
export function bodyParts(): Record<string, THREE.BufferGeometry> {
  return (sculpted ??= Object.fromEntries(Object.entries(parts()).map(([name, part]) => [name, sculpt(part)])));
}
