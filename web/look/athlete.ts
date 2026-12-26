import * as THREE from 'three';
import type { Player } from '../../shared/messages.ts';
import type { Side } from '../../shared/swing.ts';
import { copyPose, ease, Figure, stand, type Pose } from './figure.ts';
import { OUTFITS } from './outfits.ts';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const smooth = (a: number, b: number, t: number) => { const s = Math.max(0, Math.min(1, (t - a) / (b - a))); return s * s * (3 - 2 * s); };
const clamp = (t: number, least: number, most: number) => Math.max(least, Math.min(most, t));
const pose = (change: Partial<Pose>): Pose => ({ ...stand(), ...change });

/** Everything an athlete needs to know, in its own space: it stands at its end facing -z. Times in milliseconds. */
export interface Situation {
  x: number; z: number; leftHanded: boolean;
  coming: { side: Side; arrival: number; spot: { x: number; y: number; z: number } } | null;
  serving: boolean;
  ball: { x: number; y: number; z: number } | null;
}
export type Mood = 'play' | 'won' | 'lost';
type Stroke = 'forehand' | 'backhand' | 'serve';

/*
 * Key poses for a right-hander. A left-hander is the same figure seen in a mirror. The hand at contact is placed so the
 * middle of the strings meets the ball: 0.95 m to the side for a ground stroke.
 */
const READY = pose({ hipY: 0.87, lean: 0.24, bend: 0.16, handR: v(0.1, 1.0, -0.4), racket: v(-0.42, 0.62, -0.62), face: v(0.7, 0.2, -0.6), twoHands: 1, footR: v(0.29, 0, 0.02), footL: v(-0.29, 0, 0.02) });
const FOREHAND = {
  back: pose({ hipY: 0.85, lean: 0.16, bend: 0.1, hipTurn: -0.75, chestTurn: -0.62, handR: v(0.46, 1.12, 0.48), handL: v(0.3, 1.2, -0.4), racket: v(0.25, 0.72, 0.62), face: v(0.8, -0.3, 0.2), footR: v(0.28, 0, 0.2), footL: v(-0.18, 0, -0.26), footTurn: -0.6 }),
  contact: pose({ hipX: -0.03, hipY: 0.88, lean: 0.14, bend: 0.06, hipTurn: -0.08, chestTurn: 0.12, tilt: 0.06, handR: v(0.455, 1.02, -0.06), handL: v(-0.34, 1.16, -0.2), racket: v(0.98, -0.04, 0.12), face: v(0.1, 0.12, -1), footR: v(0.27, 0, 0.24), footL: v(-0.2, 0, -0.26), toeR: 0.45, footTurn: -0.25 }),
  through: pose({ hipX: -0.04, hipY: 0.9, lean: 0.12, hipTurn: 0.3, chestTurn: 0.4, handR: v(0.12, 1.34, -0.5), handL: v(-0.38, 1.2, 0.02), racket: v(0.12, 0.42, -0.86), face: v(-0.85, 0.3, -0.1), footR: v(0.25, 0, 0.22), footL: v(-0.2, 0, -0.26), toeR: 0.75, footTurn: 0 }),
  finish: pose({ hipX: -0.04, hipY: 0.91, lean: 0.08, hipTurn: 0.55, chestTurn: 0.6, handR: v(-0.3, 1.5, -0.2), handL: v(-0.24, 1.32, -0.12), racket: v(-0.5, -0.1, 0.8), face: v(-0.6, 0.6, -0.4), footR: v(0.22, 0, 0.14), footL: v(-0.2, 0, -0.24), toeR: 0.9, footTurn: 0.2 }),
};
const BACKHAND = {
  back: pose({ hipY: 0.85, lean: 0.18, bend: 0.12, hipTurn: 0.8, chestTurn: 0.72, handR: v(-0.42, 1.0, 0.24), racket: v(-0.34, 0.55, 0.74), face: v(-0.8, -0.3, 0.2), twoHands: 1, footL: v(-0.28, 0, 0.18), footR: v(0.16, 0, -0.28), footTurn: 0.65 }),
  contact: pose({ hipX: 0.02, hipY: 0.88, lean: 0.16, bend: 0.06, hipTurn: 0.35, chestTurn: 0.12, tilt: -0.05, handR: v(-0.46, 1.02, -0.1), racket: v(-0.97, -0.02, 0.2), face: v(-0.2, 0.12, -1), twoHands: 1, footL: v(-0.26, 0, 0.22), footR: v(0.16, 0, -0.28), toeL: 0.45, footTurn: 0.35 }),
  through: pose({ hipX: 0.03, hipY: 0.9, lean: 0.12, hipTurn: 0.02, chestTurn: -0.3, handR: v(-0.04, 1.3, -0.5), racket: v(-0.14, 0.42, -0.86), face: v(0.85, 0.3, -0.1), twoHands: 1, footL: v(-0.24, 0, 0.2), footR: v(0.17, 0, -0.28), toeL: 0.75, footTurn: 0.1 }),
  finish: pose({ hipX: 0.03, hipY: 0.91, lean: 0.08, hipTurn: -0.3, chestTurn: -0.55, handR: v(0.27, 1.5, -0.24), racket: v(0.52, 0.12, 0.76), face: v(0.6, 0.6, -0.4), twoHands: 1, footL: v(-0.21, 0, 0.12), footR: v(0.18, 0, -0.26), toeL: 0.9, footTurn: -0.1 }),
};
const SERVE = {
  hold: pose({ hipY: 0.93, lean: 0.1, bend: 0.08, hipTurn: -0.95, chestTurn: -0.35, handR: v(0.2, 1.06, -0.3), handL: v(0.2, 1.12, -0.42), racket: v(0.05, 0.35, -0.94), face: v(1, 0.2, 0), footR: v(0.2, 0, 0.26), footL: v(-0.04, 0, -0.18), footTurn: -0.9 }),
  toss: pose({ hipY: 0.9, lean: -0.02, bend: -0.06, hipTurn: -0.95, chestTurn: -0.45, handR: v(0.45, 1.12, 0.42), handL: v(0.16, 1.98, -0.42), racket: v(0.35, 0.3, 0.86), face: v(1, 0.2, 0), footR: v(0.19, 0, 0.24), footL: v(-0.04, 0, -0.18), footTurn: -0.9 }),
  trophy: pose({ hipX: 0.02, hipY: 0.84, hipZ: -0.05, lean: -0.14, bend: -0.16, hipTurn: -0.9, chestTurn: -0.5, handR: v(0.46, 1.5, 0.3), handL: v(0.1, 2.0, -0.46), racket: v(-0.3, 0.92, 0.16), face: v(0.5, 0, -0.8), footR: v(0.12, 0, 0.08), footL: v(-0.04, 0, -0.18), toeR: 0.7, toeL: 0.25, footTurn: -0.9 }),
  contact: pose({ hipX: 0.04, hipY: 1.06, hipZ: -0.16, lean: 0.14, tilt: -0.16, hipTurn: -0.1, chestTurn: 0.12, handR: v(0.27, 1.98, -0.36), handL: v(-0.18, 1.2, -0.22), racket: v(0.06, 0.98, -0.1), face: v(0, 0.08, -1), footR: v(0.16, 0.12, 0.06), footL: v(-0.04, 0.1, -0.2), toeR: 1.1, toeL: 0.9, footTurn: -0.3 }),
  through: pose({ hipX: 0.03, hipY: 0.98, hipZ: -0.24, lean: 0.42, bend: 0.2, hipTurn: 0.25, chestTurn: 0.3, handR: v(0.12, 1.3, -0.78), handL: v(-0.24, 1.08, -0.16), racket: v(-0.05, -0.5, -0.86), face: v(0, 0.86, -0.5), footR: v(0.16, 0.16, 0.26), footL: v(-0.04, 0, -0.34), toeR: 1.0, footTurn: 0 }),
  finish: pose({ hipY: 0.88, hipZ: -0.26, lean: 0.46, bend: 0.24, hipTurn: 0.45, chestTurn: 0.42, handR: v(-0.32, 0.92, -0.62), handL: v(-0.14, 1.12, -0.36), racket: v(-0.6, -0.66, 0.3), face: v(0.3, 0.3, -0.8), footR: v(0.18, 0.02, 0.02), footL: v(-0.08, 0, -0.42), toeR: 0.4, footTurn: 0.1 }),
};
const STROKES = { forehand: FOREHAND, backhand: BACKHAND, serve: SERVE };
const WON = pose({ hipY: 0.95, lean: -0.1, bend: -0.08, chestTurn: 0.1, handR: v(0.34, 1.98, -0.12), handL: v(-0.3, 1.42, -0.24), racket: v(0.1, 0.98, 0.1), face: v(0, 0, -1), headNod: 0.25, footR: v(0.2, 0, 0.05), footL: v(-0.2, 0, -0.02) });
const LOST = pose({ hipY: 0.93, lean: 0.1, bend: 0.32, handR: v(0.27, 0.86, -0.1), handL: v(-0.2, 1.0, -0.02), racket: v(0.12, -0.86, -0.45), face: v(1, 0, 0), headNod: -0.6, footR: v(0.15, 0, 0.02), footL: v(-0.15, 0, -0.02) });

/** From the swing being noticed to the racket meeting the ball, then on to the end of the stroke. */
const TO_CONTACT = 60, TO_THROUGH = 95, TO_FINISH = 150, HOLD = 170;

/** A player on court: an athlete that runs, gets ready and swings. */
export class Athlete {
  readonly group = new THREE.Group();
  readonly figure: Figure;
  mood: Mood = 'play';
  private readonly now = stand();
  private readonly aim = stand();
  private readonly held = stand();
  private readonly hit = stand();
  private readonly velocity = { x: 0, z: 0 };
  private last = { x: 0, z: 0, at: -1 };
  private stride = 0;
  private swing: { at: number; stroke: Stroke; toContact: number } | null = null;
  private stroke: Stroke = 'forehand';
  private height = 1;

  constructor(player: Player) {
    this.figure = new Figure(OUTFITS[player === 1 ? 'red' : 'blue']);
    this.group.add(this.figure.root);
    copyPose(this.now, READY);
  }

  /** `toContact`: how long until the racket meets the ball, if known. */
  startSwing(now: number, toContact = TO_CONTACT): void {
    copyPose(this.held, this.now);
    this.swing = { at: now, stroke: this.stroke, toContact };
  }
  cancelSwing(): void { this.swing = null; }

  update(now: number, { x, z, leftHanded, coming, serving, ball }: Situation): void {
    const { velocity, last, aim } = this, dt = last.at < 0 ? 0 : Math.min(0.1, (now - last.at) / 1000), mirror = leftHanded ? -1 : 1;
    if (dt > 0) {
      // A jump, such as a new point, isn't a run.
      const far = Math.hypot(x - last.x, z - last.z) > 0.9 ? 0 : 1, soft = 1 - Math.exp(-dt * 16);
      velocity.x += (((x - last.x) / dt) * far - velocity.x) * soft;
      velocity.z += (((z - last.z) / dt) * far - velocity.z) * soft;
    }
    this.last = { x, z, at: now };
    this.group.position.set(x, 0, z);
    this.group.scale.x = mirror;
    const vx = velocity.x * mirror, vz = velocity.z, speed = Math.hypot(vx, vz);
    if (coming && !this.swing) {
      this.stroke = serving ? 'serve' : coming.side;
      this.height = clamp(coming.spot.y, 0.55, 1.6);
    }

    if (this.swing && now > this.swing.at + this.swing.toContact + TO_THROUGH + TO_FINISH + HOLD) this.swing = null;
    if (this.swing) this.swingAt(now);
    else {
      this.choose(now, coming?.arrival ?? null, serving, speed);
      this.walk(vx, vz, speed, dt, now);
      const quick = serving ? 13 : coming ? 12 : 8;
      ease(this.now, aim, 1 - Math.exp(-dt * quick));
    }
    const p = this.now, head = p.hipY + 0.62;
    if (ball && this.mood === 'play') {
      const bx = (ball.x - x) * mirror, by = ball.y - head, bz = ball.z - z, share = 1 - Math.exp(-dt * 14);
      p.headTurn += (clamp(Math.atan2(-bx, -bz || -0.01), -1.35, 1.35) - p.headTurn) * share;
      p.headNod += (clamp(Math.atan2(by, Math.hypot(bx, bz)), -0.55, 0.75) - p.headNod) * share;
    }
    this.figure.apply(p);
  }

  /** Picks the pose to move towards when not swinging. */
  private choose(now: number, arrival: number | null, serving: boolean, speed: number): void {
    const { aim, mood } = this;
    if (mood === 'won') {
      copyPose(aim, WON);
      const hop = Math.abs(Math.sin(now / 170));
      aim.hipY += hop * 0.1;
      aim.footR.y = aim.footL.y = Math.max(0, hop - 0.35) * 0.16;
      return;
    }
    if (mood === 'lost') return copyPose(aim, LOST);
    if (serving && arrival !== null) {
      const left = arrival - now;
      copyPose(aim, SERVE.hold);
      ease(aim, SERVE.toss, smooth(900, 640, left));
      ease(aim, SERVE.trophy, smooth(620, 330, left));
      return;
    }
    copyPose(aim, READY);
    // Little hops on the toes while waiting, and a breath.
    const spring = Math.abs(Math.sin(now / 210)) * (1 - smooth(0.4, 1.5, speed));
    aim.hipY += spring * 0.028 - 0.01;
    aim.toeR = aim.toeL = spring * 0.35;
    aim.chestTurn = Math.sin(now / 620) * 0.05;
    if (arrival !== null) ease(aim, STROKES[this.stroke === 'serve' ? 'forehand' : this.stroke].back, smooth(880, 380, arrival - now));
  }

  /** Lays running legs, and a body turned into the run, over the chosen pose. */
  private walk(vx: number, vz: number, speed: number, dt: number, now: number): void {
    const moving = smooth(0.35, 1.6, speed), { aim } = this;
    if (moving <= 0) return;
    const beat = 1.55 + 0.3 * speed, step = speed / (2 * beat), dx = vx / (speed || 1), dz = vz / (speed || 1);
    this.stride = (this.stride + dt * beat) % 1;
    let turn = Math.atan2(-dx, -dz);
    // Backing away keeps the front to the net.
    if (Math.abs(turn) > 1.9) turn = (turn - Math.sign(turn) * Math.PI) * 0.6;
    turn = clamp(turn, -1.25, 1.25) * smooth(0.8, 3, speed);
    const foot = (offset: number, out: number, place: THREE.Vector3): number => {
      const u = (this.stride + offset) % 1, ground = u < 0.5, t = ground ? u * 2 : (u - 0.5) * 2, reach = ground ? 1 - 2 * t : -1 + 2 * t * t * (3 - 2 * t);
      const lift = ground ? 0 : Math.sin(t * Math.PI) * (0.06 + 0.045 * speed), sideX = Math.cos(turn) * out, sideZ = -Math.sin(turn) * out;
      place.lerp(new THREE.Vector3(sideX + dx * step * reach, lift, sideZ + dz * step * reach + 0.02), moving);
      return (ground ? smooth(0.55, 1, t) * 0.7 : (1 - t) * 0.7) * moving;
    };
    aim.toeR = foot(0, 0.1, aim.footR);
    aim.toeL = foot(0.5, -0.1, aim.footL);
    aim.footTurn += (turn - aim.footTurn) * moving;
    aim.hipTurn += (turn * 0.85 - aim.hipTurn) * moving;
    aim.chestTurn += -turn * 0.35 * moving;
    aim.hipY += Math.abs(Math.sin(this.stride * Math.PI * 2)) * 0.035 * moving;
    aim.lean += clamp(speed * 0.035, 0, 0.2) * moving;
    aim.tilt += clamp(vx * 0.03, -0.14, 0.14) * moving;
    if (aim.twoHands > 0 && now) {
      // Carries the racket in front with one hand, and pumps with the other.
      const pump = Math.sin(this.stride * Math.PI * 2), free = smooth(2, 4, speed) * (this.stroke === 'backhand' ? 0.2 : 0.8);
      aim.twoHands *= 1 - free;
      aim.handL.set(-0.3 * Math.cos(turn) - pump * 0.05, 1.12 + pump * 0.1, 0.3 * Math.sin(turn) - 0.1 - pump * 0.22);
    }
  }

  private swingAt(now: number): void {
    const { at, stroke, toContact } = this.swing!, keys = STROKES[stroke], since = now - at, { hit, held } = this, p = this.now;
    copyPose(hit, keys.contact);
    if (stroke !== 'serve') {
      // Bends or reaches so the strings meet the ball at its height.
      hit.handR.y = this.height - hit.racket.y * 0.5;
      hit.hipY += clamp((this.height - 1) * 0.16, -0.1, 0.04);
      hit.bend += clamp((1 - this.height) * 0.4, -0.05, 0.2);
    }
    const headTurn = p.headTurn, headNod = p.headNod;
    if (since < toContact) { copyPose(p, held); const t = since / toContact; ease(p, hit, t * t * (1.6 - 0.6 * t)); }
    else if (since < toContact + TO_THROUGH) { copyPose(p, hit); ease(p, keys.through, (since - toContact) / TO_THROUGH); }
    else { copyPose(p, keys.through); const t = Math.min(1, (since - toContact - TO_THROUGH) / TO_FINISH); ease(p, keys.finish, 1 - (1 - t) ** 2); }
    p.headTurn = headTurn;
    p.headNod = headNod;
  }
}
