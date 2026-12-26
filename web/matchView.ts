import * as THREE from 'three';
import type { Spot } from '../shared/flight.ts';
import type { Match } from '../shared/match.ts';
import type { Player } from '../shared/messages.ts';
import { turn } from '../shared/strokes.ts';
import { Person, Ring, setCourt, Shadowed } from './pieces.ts';

/** High enough to see the ball coming over the player's head. */
const EYE = 3.5;
/** The ring starts closing this long before the ball arrives, in milliseconds. */
const RING_FROM = 700;
const MARK_FOR = 1200;
const PLAYERS = [1, 2] as const;

/** A match on one court, seen from behind one player or from behind both at once. */
export class MatchView {
  private readonly scene = new THREE.Scene();
  private readonly renderer: THREE.WebGLRenderer;
  private readonly canvas: HTMLCanvasElement;
  private readonly cameras: Record<Player, THREE.PerspectiveCamera>;
  private readonly people: Record<Player, Person> = { 1: new Person(1), 2: new Person(2) };
  private readonly rings: Record<Player, Ring>;
  private readonly ball: Shadowed;
  private readonly mark: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly right: Record<Player, boolean> = { 1: true, 2: true };
  private markedAt = -Infinity;
  private lastDraw = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setScissorTest(true);
    const { scene } = this;
    setCourt(scene);
    this.mark = new THREE.Mesh(new THREE.RingGeometry(0.12, 0.2, 28), new THREE.MeshBasicMaterial({ transparent: true }));
    this.mark.rotation.x = -Math.PI / 2;
    // The far player's end is the near end turned round, so both are placed with their own numbers.
    const farEnd = new THREE.Group();
    farEnd.rotation.y = Math.PI;
    farEnd.add(this.people[2].body);
    scene.add(this.mark, this.people[1].body, farEnd);
    this.ball = new Shadowed(scene);
    // Each ring is only for its own player's eyes.
    this.rings = { 1: new Ring(scene, 1), 2: new Ring(scene, 2) };
    const camera = (player: Player) => {
      const made = new THREE.PerspectiveCamera(50, 1, 0.1, 200);
      made.layers.enable(player);
      made.position.set(0, EYE, player === 1 ? 17.4 : -17.4);
      return made;
    };
    this.cameras = { 1: camera(1), 2: camera(2) };
  }

  startSwing(player: Player, now: number, overhead: boolean): void { this.people[player].startSwing(now, this.right[player], overhead); }
  cancelSwing(player: Player): void { this.people[player].cancelSwing(); }
  markSpot({ x, z }: Spot, now: number, good: boolean): void {
    this.mark.position.set(x, 0.035, z);
    this.mark.material.color.set(good ? 0xffffff : 0xff5a4d);
    this.markedAt = now;
  }

  draw(now: number, match: Match, shown: readonly Player[]): void {
    const { clientWidth: width, clientHeight: height } = this.canvas, sharp = Math.min(2, devicePixelRatio);
    if (!width || !height) return;
    if (this.canvas.width !== Math.floor(width * sharp) || this.canvas.height !== Math.floor(height * sharp)) {
      this.renderer.setPixelRatio(sharp);
      this.renderer.setSize(width, height, false);
    }
    const ball = match.ball(now);
    if (ball) this.ball.place(ball.x, ball.y, ball.z); else this.ball.hide();
    const age = (now - this.markedAt) / MARK_FOR;
    this.mark.visible = age < 1;
    this.mark.material.opacity = 1 - age;
    const share = 1 - Math.exp(-Math.min(100, now - this.lastDraw) / 220);
    this.lastDraw = now;

    for (const player of PLAYERS) {
      const coming = match.coming(player), serving = match.isServing(player), me = match.place(player, now);
      if (coming) this.right[player] = (coming.side === 'forehand') !== match.isLeftHanded(player);
      this.people[player].update(now, me.x, me.z, this.right[player], serving);
      const left = coming ? (coming.arrival - now) / RING_FROM : -1;
      if (coming && left > 0 && left < 1) { const { x, y, z } = player === 1 ? coming.spot : turn(coming.spot); this.rings[player].show(x, y, z, left); }
      else this.rings[player].hide();
      // Follows gently and always looks straight ahead: turning would make the lines seem to tilt.
      const end = player === 1 ? 1 : -1, { position } = this.cameras[player];
      position.x += (end * me.x * 0.7 - position.x) * share;
      position.z += (end * (me.z + 4.4) - position.z) * share;
      this.cameras[player].lookAt(position.x, 0.4, 0);
    }
    shown.forEach((player, i) => {
      const part = width / shown.length, camera = this.cameras[player];
      this.renderer.setViewport(i * part, 0, part, height);
      this.renderer.setScissor(i * part, 0, part, height);
      camera.aspect = part / height;
      // Wide enough for a narrow half, and to keep the feet in view.
      camera.fov = 58;
      camera.updateProjectionMatrix();
      this.renderer.render(this.scene, camera);
    });
  }
}
