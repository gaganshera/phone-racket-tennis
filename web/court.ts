import * as THREE from 'three';
import type { Player } from '../shared/messages.ts';
import type { Side } from '../shared/swing.ts';
import { Person, Ring, setCourt, Shadowed } from './pieces.ts';

/** Metres. The player stands near z = 0 and looks towards -z, where the ball comes from. */
const COURT = { net: -11.9, far: -23.8 };
const HIT_HEIGHT = 0.95;
const REACH = 0.95;
/** Share of the flight at which the ball bounces. */
export const BOUNCE_AT = 0.68;
const BALL_SIZE = 0.09;

/** One player's half of the screen: a court of their own, with one ball. */
export class CourtView {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(55, 1, 0.1, 200);
  private readonly coming: Shadowed;
  /** Its own ball, since a slow return can still be in the air when the next one comes. */
  private readonly returned: Shadowed;
  private readonly person: Person;
  private readonly ring: Ring;
  private across = REACH;
  private flight: { from: THREE.Vector3; to: THREE.Vector3; at: number; length: number; height: number } | null = null;

  constructor(player: Player) {
    const { scene } = this;
    setCourt(scene).position.z = COURT.net;
    const machine = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.2, 0.7), new THREE.MeshLambertMaterial({ color: 0x33414e }));
    machine.position.set(0, 0.6, COURT.far - 0.6);
    this.person = new Person(player);
    scene.add(machine, this.person.body);
    this.coming = new Shadowed(scene);
    this.returned = new Shadowed(scene);
    this.ring = new Ring(scene);
    this.camera.position.set(0, 2.35, 4.3);
    this.camera.lookAt(0, 0.9, -7);
  }

  /** The ball comes to the right for a right-hander's forehand and a left-hander's backhand. */
  setSide(side: Side, leftHanded: boolean): void { this.across = (side === 'forehand') !== leftHanded ? REACH : -REACH; }

  startSwing(now: number): void { this.person.startSwing(now, this.across > 0); }
  cancelSwing(): void { this.person.cancelSwing(); }

  /** The ball leaves the racket. Early (aim 1) goes cross-court, late (aim -1) down the line. */
  hitBall(at: number, aim: number, power: number): void {
    const line = Math.sign(this.across) * 3.2;
    this.flight = {
      from: new THREE.Vector3(this.across, HIT_HEIGHT, 0), to: new THREE.Vector3(-aim * line, BALL_SIZE, COURT.far + 1.5),
      at, length: 1250 - 650 * power, height: 2.6 - 1.5 * power,
    };
  }

  /** `sinceLaunch` and `flightTime` place the coming ball; null hides it. */
  update(now: number, coming: { sinceLaunch: number; flightTime: number } | null): void {
    this.ring.hide();
    const flown = this.flight ? (now - this.flight.at) / this.flight.length : Infinity;
    if (this.flight && flown < 1.25) {
      const { from, to, height } = this.flight, along = Math.max(0, flown);
      const y = along < 1 ? from.y + (to.y - from.y) * along + 4 * height * along * (1 - along) : Math.sin((along - 1) * 4 * Math.PI) * 0.6 + BALL_SIZE;
      this.returned.place(from.x + (to.x - from.x) * along, y, from.z + (to.z - from.z) * along);
    } else this.returned.hide();

    if (coming) {
      const along = coming.sinceLaunch / coming.flightTime;
      let y: number;
      if (along < BOUNCE_AT) {
        const share = along / BOUNCE_AT;
        y = 1.2 * (1 - share) + BALL_SIZE * share + 4 * 1.7 * share * (1 - share);
      } else {
        // Still rising a little when it reaches the player, then carries on past.
        const share = (along - BOUNCE_AT) / (1 - BOUNCE_AT);
        y = Math.max(BALL_SIZE, BALL_SIZE + (HIT_HEIGHT - BALL_SIZE) * (1.6 * share - 0.6 * share * share));
      }
      this.coming.place(this.across * along, y, COURT.far * (1 - along));
      const left = 1 - along;
      if (left > 0 && left < 0.45) this.ring.show(this.across, HIT_HEIGHT, 0, left / 0.45);
    } else this.coming.hide();

    this.person.update(now, 0, 0, this.across > 0);
  }
}

/** Draws both players' courts side by side. */
export class SplitScreen {
  readonly views: Record<Player, CourtView> = { 1: new CourtView(1), 2: new CourtView(2) };
  private readonly renderer: THREE.WebGLRenderer;
  private readonly canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setScissorTest(true);
  }

  draw(): void {
    const { clientWidth: width, clientHeight: height } = this.canvas, sharp = Math.min(2, devicePixelRatio);
    if (!width || !height) return;
    if (this.canvas.width !== Math.floor(width * sharp) || this.canvas.height !== Math.floor(height * sharp)) {
      this.renderer.setPixelRatio(sharp);
      this.renderer.setSize(width, height, false);
    }
    ([1, 2] as const).forEach((player, i) => {
      const view = this.views[player], half = width / 2;
      this.renderer.setViewport(i * half, 0, half, height);
      this.renderer.setScissor(i * half, 0, half, height);
      view.camera.aspect = half / height;
      view.camera.updateProjectionMatrix();
      this.renderer.render(view.scene, view.camera);
    });
  }
}
