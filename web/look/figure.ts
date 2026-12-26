import * as THREE from 'three';
import { bodyParts, BONES, JOINTS, mirror, type BoneName } from './body.ts';
import { createRacket } from './racket.ts';

const v = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const from = (p: readonly number[]) => v(p[0], p[1], p[2]);
const LEFT = Object.fromEntries(Object.entries(JOINTS).map(([name, p]) => [name, from(mirror(p))])) as Record<keyof typeof JOINTS, THREE.Vector3>;
const RIGHT = Object.fromEntries(Object.entries(JOINTS).map(([name, p]) => [name, from(p)])) as Record<keyof typeof JOINTS, THREE.Vector3>;

/**
 * How a figure stands. Metres and radians, in its own space: it faces -z, its right is +x. A few numbers and places say it
 * all; the joints in between are worked out.
 */
export interface Pose {
  /** The hips: across, height and depth, then turn (positive to the left), forward lean and sideways lean. */
  hipX: number; hipY: number; hipZ: number; hipTurn: number; lean: number; tilt: number;
  /** How far the chest turns beyond the hips, and how far it bends forward. */
  chestTurn: number; bend: number;
  headTurn: number; headNod: number;
  handR: THREE.Vector3; handL: THREE.Vector3;
  /** Where the racket points, from hand to tip, and which way its face looks. */
  racket: THREE.Vector3; face: THREE.Vector3;
  /** 1 when the left hand holds the racket too. */
  twoHands: number;
  footR: THREE.Vector3; footL: THREE.Vector3; toeR: number; toeL: number; footTurn: number;
}
export function stand(): Pose {
  return {
    hipX: 0, hipY: 0.96, hipZ: 0, hipTurn: 0, lean: 0, tilt: 0, chestTurn: 0, bend: 0, headTurn: 0, headNod: 0, handR: v(0.36, 0.95, -0.12), handL: v(-0.36, 0.95, -0.1),
    racket: v(0.1, -0.7, -0.7), face: v(1, 0, 0), twoHands: 0, footR: v(0.15, 0, 0), footL: v(-0.15, 0, 0), toeR: 0, toeL: 0, footTurn: 0,
  };
}
const NUMBERS = ['hipX', 'hipY', 'hipZ', 'hipTurn', 'lean', 'tilt', 'chestTurn', 'bend', 'headTurn', 'headNod', 'twoHands', 'toeR', 'toeL', 'footTurn'] as const;
const PLACES = ['handR', 'handL', 'racket', 'face', 'footR', 'footL'] as const;
/** Moves a pose part of the way towards another. */
export function ease(pose: Pose, to: Pose, share: number): void {
  for (const key of NUMBERS) pose[key] += (to[key] - pose[key]) * share;
  for (const key of PLACES) pose[key].lerp(to[key], share);
}
export function copyPose(to: Pose, pose: Pose): void { for (const key of NUMBERS) to[key] = pose[key]; for (const key of PLACES) to[key].copy(pose[key]); }

export interface Outfit { skin: number; shirt: number; trim: number; shorts: number; hair: number; racket: number; head: 'band' | 'cap'; shoes: number }

const X = v(1, 0, 0), Y = v(0, 1, 0), Z = v(0, 0, 1);
const basis = new THREE.Matrix4(), side = v(), up = v(), forward = v();
/** The turn that points y along `direction` with z near `pole`. */
function aim(out: THREE.Quaternion, direction: THREE.Vector3, pole: THREE.Vector3): THREE.Quaternion {
  up.copy(direction).normalize();
  side.crossVectors(up, pole);
  if (side.lengthSq() < 1e-6) side.crossVectors(up, X);
  side.normalize();
  forward.crossVectors(side, up);
  return out.setFromRotationMatrix(basis.makeBasis(side, up, forward));
}

interface Limb { upper: BoneName; lower: BoneName; end: BoneName; a: THREE.Vector3; b: THREE.Vector3; c: THREE.Vector3; pole: THREE.Vector3; restUpper: THREE.Quaternion; restLower: THREE.Quaternion; l1: number; l2: number }
const limb = (upper: BoneName, lower: BoneName, end: BoneName, a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, pole: THREE.Vector3): Limb => ({
  upper, lower, end, a, b, c, pole, restUpper: aim(new THREE.Quaternion(), v().subVectors(b, a), pole).invert(), restLower: aim(new THREE.Quaternion(), v().subVectors(c, b), pole).invert(), l1: a.distanceTo(b), l2: b.distanceTo(c),
});
const ARM_R = limb('armR', 'foreR', 'handR', RIGHT.shoulder, RIGHT.elbow, RIGHT.wrist, Z), ARM_L = limb('armL', 'foreL', 'handL', LEFT.shoulder, LEFT.elbow, LEFT.wrist, Z);
const LEG_R = limb('thighR', 'shinR', 'footR', RIGHT.hip, RIGHT.knee, RIGHT.ankle, v(0, 0, -1)), LEG_L = limb('thighL', 'shinL', 'footL', LEFT.hip, LEFT.knee, LEFT.ankle, v(0, 0, -1));

/** A light edge against the sky, and a pattern on the shirt that stays sharp at any size. */
function cloth(colour: number, trim: number | null, roughness = 0.8): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ color: colour, roughness });
  // Otherwise the plain and the patterned ones would share a shader.
  material.customProgramCacheKey = () => (trim === null ? 'plain cloth' : 'patterned cloth');
  material.onBeforeCompile = (shader) => {
    shader.uniforms.trim = { value: new THREE.Color(trim ?? colour) };
    shader.vertexShader = `varying vec3 vRest;\n${shader.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\n vRest = position;');
    shader.fragmentShader = `varying vec3 vRest; uniform vec3 trim;\n${shader.fragmentShader}`
      .replace('#include <color_fragment>', `#include <color_fragment>
        ${trim === null ? '' : `
        float acrossBody = abs(vRest.x), soft = fwidth(vRest.y) + fwidth(vRest.x);
        // Side panels that curve in at the waist, a yoke across the shoulders, and piping on the sleeves.
        float panel = smoothstep(-soft, soft, acrossBody - 0.105 - 0.55 * (vRest.y - 1.12) * (vRest.y - 1.12) * 10.0) * step(acrossBody, 0.2) * step(vRest.y, 1.33);
        float yoke = smoothstep(-soft, soft, 0.012 - abs(vRest.y - 1.385 + acrossBody * 0.16)) * step(acrossBody, 0.21);
        float down = (acrossBody - 0.185) * 0.5736 - (vRest.y - 1.435) * 0.8192;
        float cuff = smoothstep(-soft, soft, down - 0.142) * step(0.215, acrossBody);
        diffuseColor.rgb = mix(diffuseColor.rgb, trim, clamp(max(max(panel, yoke), cuff), 0.0, 1.0));`}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float edge = 1.0 - max(dot(normalize(vViewPosition), normal), 0.0);
        totalEmissiveRadiance += diffuseColor.rgb * pow(edge, 3.0) * vec3(0.42, 0.38, 0.42) * (1.0 - 0.7 * dot(diffuseColor.rgb, vec3(0.333)));`);
  };
  return material;
}

/** An athlete that can take any pose. */
export class Figure {
  readonly root = new THREE.Group();
  readonly racket: THREE.Group;
  /** The middle of the strings, in the figure's own space, after the last pose. */
  readonly strings = v();
  private readonly bones: Record<BoneName, THREE.Bone>;
  private readonly hips = new THREE.Quaternion();
  private readonly chest = new THREE.Quaternion();

  constructor(outfit: Outfit, withRacket = true) {
    const bones = BONES.map(() => new THREE.Bone()), rest: Record<BoneName, THREE.Vector3> = {
      hips: RIGHT.hips, spine: RIGHT.spine, chest: RIGHT.chest, head: RIGHT.head, armL: LEFT.shoulder, armR: RIGHT.shoulder, foreL: LEFT.elbow, foreR: RIGHT.elbow, handL: LEFT.wrist, handR: RIGHT.wrist,
      thighL: LEFT.hip, thighR: RIGHT.hip, shinL: LEFT.knee, shinR: RIGHT.knee, footL: LEFT.ankle, footR: RIGHT.ankle,
    };
    BONES.forEach((name, i) => bones[i].position.copy(rest[name]));
    this.bones = Object.fromEntries(BONES.map((name, i) => [name, bones[i]])) as Record<BoneName, THREE.Bone>;
    this.root.add(...bones);
    this.root.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton(bones), parts = bodyParts();
    const add = (part: string, material: THREE.Material) => {
      const mesh = new THREE.SkinnedMesh(parts[part], material);
      mesh.bind(skeleton, new THREE.Matrix4());
      mesh.frustumCulled = false;
      mesh.castShadow = !['face', 'brows', 'cuffs', 'band'].includes(part);
      mesh.receiveShadow = true;
      this.root.add(mesh);
    };
    add('skin', cloth(outfit.skin, null, 0.62));
    add('shirt', cloth(outfit.shirt, outfit.trim));
    add('shorts', cloth(outfit.shorts, null));
    add('socks', cloth(0xf7f4ec, null, 0.95));
    add('shoes', cloth(outfit.shoes, null, 0.55));
    add('soles', cloth(0xf7f4ec, null, 0.7));
    add('cuffs', cloth(0xf7f4ec, null, 0.95));
    add('face', new THREE.MeshStandardMaterial({ color: 0x1e1a1c, roughness: 0.25 }));
    add('brows', cloth(outfit.hair, null, 0.9));
    add(outfit.head === 'cap' ? 'nape' : 'hair', cloth(outfit.hair, null, 0.9));
    add(outfit.head, cloth(outfit.head === 'band' ? 0xf7f4ec : outfit.shirt, null, 0.9));
    this.racket = createRacket(outfit.racket);
    this.racket.visible = withRacket;
    this.root.add(this.racket);
  }

  private readonly t = Array.from({ length: 10 }, () => v());
  private readonly q = Array.from({ length: 4 }, () => new THREE.Quaternion());

  apply(p: Pose): void {
    const { bones, hips, chest, t, q } = this;
    // The trunk, from the hips up. Turning to the left is positive around y.
    hips.setFromAxisAngle(Y, p.hipTurn).multiply(q[0].setFromAxisAngle(X, -p.lean)).multiply(q[1].setFromAxisAngle(Z, -p.tilt));
    bones.hips.position.set(p.hipX, p.hipY, p.hipZ);
    bones.hips.quaternion.copy(hips);
    const link = (bone: THREE.Bone, parent: THREE.Bone, a: THREE.Vector3, b: THREE.Vector3) => bone.position.copy(t[0].subVectors(b, a).applyQuaternion(parent.quaternion)).add(parent.position);
    link(bones.spine, bones.hips, RIGHT.hips, RIGHT.spine);
    bones.spine.quaternion.copy(hips).multiply(q[0].setFromAxisAngle(Y, p.chestTurn * 0.45)).multiply(q[1].setFromAxisAngle(X, -p.bend * 0.5));
    link(bones.chest, bones.spine, RIGHT.spine, RIGHT.chest);
    chest.copy(hips).multiply(q[0].setFromAxisAngle(Y, p.chestTurn)).multiply(q[1].setFromAxisAngle(X, -p.bend));
    bones.chest.quaternion.copy(chest);
    link(bones.head, bones.chest, RIGHT.chest, RIGHT.head);
    // The head keeps its own mind: it looks where it is told, however the body turns.
    bones.head.quaternion.setFromAxisAngle(Y, p.headTurn).multiply(q[0].setFromAxisAngle(X, p.headNod));

    // The racket, and the hands on it.
    aim(this.racket.quaternion, p.racket, p.face);
    this.racket.position.copy(p.handR);
    this.strings.copy(t[1].copy(p.racket).normalize()).multiplyScalar(0.5).add(p.handR);
    const second = t[2].copy(t[1]).multiplyScalar(0.095).add(p.handR).lerp(p.handL, 1 - p.twoHands);
    this.reach(ARM_R, p.handR, bones.chest, RIGHT.chest, t[3].set(0.55, -0.75, 0.42).applyQuaternion(chest));
    this.reach(ARM_L, second, bones.chest, LEFT.chest, t[3].set(-0.55, -0.75, 0.42).applyQuaternion(chest));

    // The feet, with knees bending the way they point.
    const knees = t[4].set(Math.sin(-p.footTurn), 0, -Math.cos(p.footTurn));
    for (const [leg, foot, toe] of [[LEG_R, p.footR, p.toeR], [LEG_L, p.footL, p.toeL]] as const) {
      const ankle = t[5].set(foot.x, foot.y + JOINTS.ankle[1] + Math.max(0, toe) * 0.08, foot.z), out = leg === LEG_R ? 0.1 : -0.1;
      this.reach(leg, ankle, bones.hips, RIGHT.hips, t[6].copy(knees).add(t[7].set(out, 0, 0)));
      bones[leg.end].quaternion.setFromAxisAngle(Y, p.footTurn - out * 1.6).multiply(q[0].setFromAxisAngle(X, -toe));
    }
  }

  /** Bends an arm or leg so that its end is at `target`. */
  private reach(l: Limb, target: THREE.Vector3, parent: THREE.Bone, parentRest: THREE.Vector3, pole: THREE.Vector3): void {
    const { bones, t, q } = this;
    const a = bones[l.upper].position.copy(t[7].subVectors(l.a, parentRest).applyQuaternion(parent.quaternion)).add(parent.position);
    const to = t[8].subVectors(target, a), far = Math.min(to.length(), (l.l1 + l.l2) * 0.999), d = to.normalize();
    const bent = t[9].copy(pole).addScaledVector(d, -pole.dot(d)).normalize();
    const along = (l.l1 * l.l1 - l.l2 * l.l2 + far * far) / (2 * far), out = Math.sqrt(Math.max(0, l.l1 * l.l1 - along * along));
    const middle = bones[l.lower].position.copy(a).addScaledVector(d, along).addScaledVector(bent, out), end = bones[l.end].position.copy(a).addScaledVector(d, far);
    // Elbows bend backwards and knees forwards, which is what each limb's rest pole says.
    const upperWay = t[7].subVectors(middle, a), lowerWay = t[8].subVectors(end, middle);
    const front = l.pole.z > 0 ? bent : bent;
    aim(q[2], upperWay, front);
    bones[l.upper].quaternion.copy(q[2]).multiply(l.restUpper);
    aim(q[3], lowerWay, front);
    bones[l.lower].quaternion.copy(q[3]).multiply(l.restLower);
    if (l.end === 'handR' || l.end === 'handL') bones[l.end].quaternion.copy(bones[l.lower].quaternion);
  }
}
