import * as THREE from 'three';
import type { Player } from '../../shared/messages.ts';
import { turn, type Coming } from '../../shared/strokes.ts';
import { WALL } from '../../shared/wall.ts';
import { Athlete, type Mood } from './athlete.ts';
import { BallView } from './ball.ts';
import { Effects, Ring } from './effects.ts';
import { Figure, stand } from './figure.ts';
import { paint, FONT, TITLE } from './paint.ts';
import { Stage } from './stage.ts';

/** The ring starts closing this long before the ball arrives, in milliseconds. */
const RING_FROM = 700;
/** High enough to see the ball coming over the player's head. */
const EYE = 3.25, BEHIND = 4.7, FOV = 56;
export const PLAYERS = [1, 2] as const;
interface Spot { x: number; y: number; z: number }

/** Where a player is and what they are about to hit, as seen from their own end. */
export interface Scene1 { x: number; z: number; leftHanded: boolean; coming: Coming | null; serving: boolean }

/** How the camera is used: behind the players, gliding round the empty court, or on the winner. */
type Shot = { kind: 'play' } | { kind: 'menu' } | { kind: 'winner'; player: Player; since: number };

/** The stadium with everything that moves in it. Every page draws its game through this. */
export class Arena {
  readonly stage = new Stage();
  readonly effects = new Effects();
  readonly ball: BallView;
  /** Balls that only their own player sees, for the warm-up. */
  readonly ownBalls: Record<Player, { coming: BallView; returned: BallView }>;
  private readonly athletes: Record<Player, Athlete> = { 1: new Athlete(1), 2: new Athlete(2) };
  private readonly rings: Record<Player, Ring>;
  private readonly cameras: Record<Player, THREE.PerspectiveCamera>;
  private readonly free = new THREE.PerspectiveCamera(46, 1, 0.1, 1200);
  private readonly wall = createWall();
  private readonly machines: Record<Player, THREE.Group>;
  private readonly kicks: Record<Player, { at: number; power: number }> = { 1: { at: -Infinity, power: 0 }, 2: { at: -Infinity, power: 0 } };
  private readonly target = createTarget();
  private shot: Shot = { kind: 'menu' };
  private playSince = -Infinity;
  private last = 0;
  private readonly from = { position: new THREE.Vector3(), look: new THREE.Vector3() };
  private readonly look = new THREE.Vector3(0, 1, 0);

  constructor() {
    const { scene } = this.stage, farEnd = new THREE.Group();
    // The far player's end is the near end turned round, so both are placed with their own numbers.
    farEnd.rotation.y = Math.PI;
    farEnd.add(this.athletes[2].group);
    this.machines = { 1: createMachine(1), 2: createMachine(2) };
    scene.add(this.athletes[1].group, farEnd, this.effects.group, this.wall, this.target, this.machines[1], this.machines[2]);
    this.ball = new BallView(scene);
    const own = (layer: Player) => ({ coming: new BallView(scene, layer), returned: new BallView(scene, layer) });
    this.ownBalls = { 1: own(1), 2: own(2) };
    this.rings = { 1: new Ring(scene, 1), 2: new Ring(scene, 2) };
    const camera = (player: Player) => {
      const made = new THREE.PerspectiveCamera(FOV, 1, 0.1, 1200);
      made.layers.enable(player);
      made.position.set(0, EYE, (player === 1 ? 1 : -1) * (13 + BEHIND));
      return made;
    };
    this.cameras = { 1: camera(1), 2: camera(2) };
    scene.add(createUmpire());
    this.dress('match', [1, 2]);
  }

  /** Sets out what each kind of game needs. `apart` players can't see each other. */
  dress(game: 'match' | 'wall' | 'warm-up' | 'menu', shown: readonly Player[]): void {
    this.wall.visible = game === 'wall';
    // Always at the far end for whoever is playing.
    this.wall.rotation.y = shown[0] === 2 ? Math.PI : 0;
    for (const player of PLAYERS) {
      this.machines[player].visible = game === 'warm-up';
      const { group } = this.athletes[player];
      group.visible = game === 'match' || game === 'menu' || shown.includes(player);
      group.traverse((o) => o.layers.set(game === 'warm-up' ? player : 0));
    }
    this.stage.shadowsPerView = game === 'warm-up';
    this.target.visible = false;
    this.ball.hide();
    for (const { coming, returned } of [this.ownBalls[1], this.ownBalls[2]]) { coming.hide(); returned.hide(); }
  }

  /** Chooses the camera work. Going from the menu to play swoops down behind the player. */
  film(shot: 'play' | 'menu' | Player, now: number): void {
    if (shot === 'play') {
      if (this.shot.kind !== 'play') {
        this.playSince = now;
        this.from.position.copy(this.free.position);
        this.from.look.copy(this.look);
      }
      this.shot = { kind: 'play' };
    } else this.shot = shot === 'menu' ? { kind: 'menu' } : { kind: 'winner', player: shot, since: now };
  }

  /** A glowing patch to aim at, this far across the court from the player's own end, or none. */
  showTarget(x: number | null, player: Player, z = 0): void {
    this.target.visible = x !== null;
    if (x !== null) this.target.position.set((player === 1 ? 1 : -1) * x, 0.02, (player === 1 ? 1 : -1) * z);
  }
  setMood(player: Player, mood: Mood): void { this.athletes[player].mood = mood; }
  startSwing(player: Player, now: number, toContact?: number): void { this.athletes[player].startSwing(now, toContact); }
  cancelSwing(player: Player): void { this.athletes[player].cancelSwing(); }

  /** The flash of a hit, and a nudge of that player's camera. `spot` is in the court's own numbers. */
  hit(player: Player, spot: Spot, power: number, perfect: boolean, now: number): void {
    this.effects.hit(spot.x, spot.y, spot.z, power, perfect, player === 1 ? 1 : -1, now);
    this.kicks[player] = { at: now, power: power * (perfect ? 1.25 : 0.8) };
  }

  /** Draws the court for these players, side by side. */
  draw(now: number, places: Record<Player, Scene1>, ball: Spot | null, shown: readonly Player[]): void {
    const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    if (ball) this.ball.place(ball.x, ball.y, ball.z, now); else this.ball.hide();
    for (const player of PLAYERS) {
      const { x, z, leftHanded, coming, serving } = places[player];
      this.athletes[player].update(now, {
        x, z, leftHanded, serving, ball: ball && (player === 1 ? ball : turn(ball)),
        coming: coming && { side: coming.side, arrival: coming.arrival, spot: { x: (coming.spot.x - x) * (leftHanded ? -1 : 1), y: coming.spot.y, z: coming.spot.z - z } },
      });
      const left = coming ? (coming.arrival - now) / RING_FROM : -1;
      if (coming && left > 0 && left < 1) { const s = player === 1 ? coming.spot : turn(coming.spot); this.rings[player].show(s.x, s.y, s.z, left); } else this.rings[player].hide();
      this.follow(player, x, z, now, dt);
    }
    if (this.target.visible) for (const o of this.target.children) ((o as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = (o.userData.strength as number) * (0.8 + 0.2 * Math.sin(now / 170));
    this.effects.update(now);
    this.stage.render(now, this.pickCameras(now, places, shown));
  }

  private follow(player: Player, x: number, z: number, now: number, dt: number): void {
    const camera = this.cameras[player], end = player === 1 ? 1 : -1, share = 1 - Math.exp(-dt / 0.22), { at, power } = this.kicks[player];
    camera.position.x += (end * x * 0.7 - camera.position.x) * share;
    camera.position.z += (end * (z + BEHIND) - camera.position.z) * share;
    camera.position.y = EYE;
    // A hit pushes in a touch, then lets go.
    const since = now - at, kick = since < 420 ? Math.sin(Math.min(1, since / 70) * (Math.PI / 2)) * (1 - since / 420) ** 2 * power : 0;
    camera.fov = FOV - kick * 2.6;
    // Always looks straight ahead: turning would make the lines seem to tilt.
    camera.lookAt(camera.position.x, 0.5, 0);
    camera.rotation.z += kick * 0.004 * end;
  }

  private pickCameras(now: number, places: Record<Player, Scene1>, shown: readonly Player[]): THREE.PerspectiveCamera[] {
    const { free, shot, look } = this;
    if (shot.kind === 'play') {
      const t = (now - this.playSince) / 1500, single = shown.length === 1 ? this.cameras[shown[0]] : null;
      if (t >= 1 || !single) return shown.map((p) => this.cameras[p]);
      // The swoop down from the menu, for one player on the whole screen.
      const share = t * t * (3 - 2 * t);
      free.position.lerpVectors(this.from.position, single.position, share);
      free.position.y += Math.sin(share * Math.PI) * 1.5;
      free.fov = 46 + (single.fov - 46) * share;
      look.lerpVectors(this.from.look, new THREE.Vector3(single.position.x, 0.5, 0), share);
      free.lookAt(look);
      free.layers.mask = single.layers.mask;
      return [free];
    }
    free.layers.set(0);
    if (shot.kind === 'menu') {
      // Sways above one corner, inside the stands. Looks left of the net, so the court sits to the right of the menu.
      const a = 0.42 + Math.sin(now / 17_000) * 0.2;
      free.fov = 44;
      free.position.set(Math.sin(a) * 19, 6.6 + Math.sin(now / 11_000) * 0.9, Math.cos(a) * 21.5);
      look.set(-Math.cos(a) * 5.4, 0.2, Math.sin(a) * 5.4);
      free.lookAt(look);
      return [free];
    }
    // Round the winner's front, from low down.
    const { x, z } = places[shot.player], end = shot.player === 1 ? 1 : -1, a = (now - shot.since) / 5200 - 0.7;
    free.fov = 38;
    free.position.set(end * (x + Math.sin(a) * 3.9), 1.15 + (now - shot.since) / 16_000, end * (z - Math.cos(a) * 3.9));
    // To the right of the words.
    look.set(end * (x + Math.cos(a) * 0.95), 1.12, end * (z + Math.sin(a) * 0.95));
    free.lookAt(look);
    return [free];
  }
}

/** The practice wall: painted boards with a net line and targets. */
function createWall(): THREE.Group {
  const group = new THREE.Group(), { halfWidth, height, z } = WALL;
  const map = paint(2048, Math.round((2048 * height) / (halfWidth * 2)), (g) => {
    const { width, height: tall } = g.canvas, metre = width / (halfWidth * 2), y = (m: number) => tall - m * metre;
    g.fillStyle = '#143f49';
    g.fillRect(0, 0, width, tall);
    g.fillStyle = '#0f333c';
    for (let i = 0; i < 7; i += 2) g.fillRect((i * width) / 7, 0, width / 7, tall);
    g.strokeStyle = g.fillStyle = '#f4efe2';
    g.lineWidth = 0.075 * metre;
    g.beginPath(); g.moveTo(0, y(0.95)); g.lineTo(width, y(0.95)); g.stroke();
    g.lineWidth = 0.05 * metre;
    for (const x of [-4, 0, 4]) for (const r of [0.55, 0.28]) { g.beginPath(); g.arc((x + halfWidth) * metre, y(1.85), r * metre, 0, 7); g.stroke(); }
    g.textAlign = 'center';
    g.font = `800 ${0.42 * metre}px ${FONT}`;
    for (const x of [-2, 2]) g.fillText(TITLE, (x + halfWidth) * metre, y(2.72));
  });
  const boards = new THREE.Mesh(new THREE.BoxGeometry(halfWidth * 2, height, 0.24), [0, 1, 2, 3, 4, 5].map((i) => new THREE.MeshStandardMaterial(i === 4 ? { map, roughness: 0.75 } : { color: 0x0f333c, roughness: 0.8 })));
  boards.position.set(0, height / 2, z - 0.19);
  const white = new THREE.MeshStandardMaterial({ color: 0xfbf7ec, roughness: 0.6 });
  const rail = new THREE.Mesh(new THREE.BoxGeometry(halfWidth * 2 + 0.24, 0.12, 0.36), white);
  rail.position.set(0, height + 0.05, z - 0.19);
  group.add(boards, rail);
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, height + 0.1, 0.36), white);
    post.position.set(side * (halfWidth + 0.06), height / 2, z - 0.19);
    group.add(post);
  }
  group.traverse((o) => { o.castShadow = o.receiveShadow = true; });
  group.visible = false;
  return group;
}

/** The patch to aim at: a soft glow with a bright edge. */
function createTarget(): THREE.Group {
  const group = new THREE.Group(), layer = (geometry: THREE.BufferGeometry, strength: number, map: THREE.Texture | null = null) => {
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide, color: new THREE.Color(0xdcf03f).multiplyScalar(1.25), transparent: true, opacity: strength, depthWrite: false, fog: false }));
    mesh.userData.strength = strength;
    group.add(mesh);
  };
  layer(new THREE.CircleGeometry(1.25, 48).rotateX(-Math.PI / 2), 0.42);
  layer(new THREE.RingGeometry(1.25, 1.4, 56).rotateX(-Math.PI / 2), 1);
  // A beam of light, since the net hides most of the patch.
  const fade = paint(4, 128, (g) => {
    const up = g.createLinearGradient(0, 128, 0, 0);
    up.addColorStop(0, 'rgba(255,255,255,0.95)');
    up.addColorStop(0.35, 'rgba(255,255,255,0.5)');
    up.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = up;
    g.fillRect(0, 0, 4, 128);
  });
  layer(new THREE.CylinderGeometry(1.32, 1.32, 3.4, 48, 1, true).translate(0, 1.7, 0), 0.5, fade);
  // Longer than wide, so it looks round from the player's eye.
  group.scale.z = 1.9;
  group.visible = false;
  return group;
}

/** The umpire, high on the chair beside the net. */
function createUmpire(): THREE.Group {
  const figure = new Figure({ skin: 0xe0aa80, shirt: 0xf4efe2, trim: 0x17424b, shorts: 0x17324f, hair: 0x5a4030, racket: 0xffffff, head: 'cap', shoes: 0xfbf4e6 }, false), sit = stand();
  Object.assign(sit, { hipY: 0.1, hipZ: 0.05, lean: 0.06, bend: 0.1, headNod: -0.3 });
  sit.handR.set(0.2, 0.3, -0.36);
  sit.handL.set(-0.2, 0.3, -0.36);
  sit.footR.set(0.13, -0.5, -0.42);
  sit.footL.set(-0.13, -0.5, -0.42);
  figure.apply(sit);
  figure.root.position.set(6.78, 2.03, 0);
  figure.root.rotation.y = Math.PI / 2;
  return figure.root;
}

/** A ball machine at the far end, for the warm-up. */
function createMachine(player: Player): THREE.Group {
  const group = new THREE.Group(), body = new THREE.MeshStandardMaterial({ color: 0xe8623f, roughness: 0.45 }), dark = new THREE.MeshStandardMaterial({ color: 0x1b2a33, roughness: 0.5 });
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number, lean = 0) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.rotation.x = lean;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.layers.set(player);
    group.add(mesh);
  };
  add(new THREE.BoxGeometry(0.62, 0.66, 0.7), body, 0, 0.55, 0);
  add(new THREE.CylinderGeometry(0.44, 0.3, 0.42, 24, 1, true), dark, 0, 1.08, 0);
  add(new THREE.CylinderGeometry(0.11, 0.11, 0.42, 20), dark, 0, 0.78, 0.44, Math.PI / 2.2);
  for (const x of [-0.34, 0.34]) add(new THREE.CylinderGeometry(0.2, 0.2, 0.08, 20).rotateZ(Math.PI / 2), dark, x, 0.2, 0.05);
  group.position.z = player === 1 ? -11.9 : 11.9;
  group.rotation.y = player === 1 ? 0 : Math.PI;
  group.visible = false;
  return group;
}

let arena: Arena | null = null;
/** The one arena, built when first needed. */
export const getArena = (): Arena => (arena ??= new Arena());
