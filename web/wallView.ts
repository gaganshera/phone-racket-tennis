import * as THREE from 'three';
import type { Player } from '../shared/messages.ts';
import type { Spot } from '../shared/flight.ts';
import { WALL, type Coming, type WallRally } from '../shared/wall.ts';
import { Person, Ring, setCourt, Shadowed } from './pieces.ts';

/** The ring starts closing this long before the ball arrives, in milliseconds. */
const RING_FROM = 700;
const MARK_FOR = 1200;

/** The practice wall, seen from behind the player on the whole screen. */
export class WallView {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(50, 1, 0.1, 200);
  private readonly renderer: THREE.WebGLRenderer;
  private readonly canvas: HTMLCanvasElement;
  private readonly people: Record<Player, Person> = { 1: new Person(1), 2: new Person(2) };
  private readonly ball: Shadowed;
  private readonly ring: Ring;
  private readonly mark: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private markedAt = -Infinity;
  private player: Player = 1;
  private right = true;
  private lastDraw = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    const { scene } = this;
    setCourt(scene);
    const wall = new THREE.Mesh(new THREE.BoxGeometry(WALL.halfWidth * 2, WALL.height, 0.3), new THREE.MeshLambertMaterial({ color: 0x24543f }));
    wall.position.set(0, WALL.height / 2, WALL.z - 0.22);
    const stripe = new THREE.Mesh(new THREE.PlaneGeometry(WALL.halfWidth * 2, 0.07), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    stripe.position.set(0, 0.95, WALL.z - 0.06);
    this.mark = new THREE.Mesh(new THREE.RingGeometry(0.12, 0.2, 28), new THREE.MeshBasicMaterial({ transparent: true }));
    this.mark.rotation.x = -Math.PI / 2;
    scene.add(wall, stripe, this.mark, this.people[1].body, this.people[2].body);
    this.ball = new Shadowed(scene);
    this.ring = new Ring(scene);
    this.camera.position.set(0, 2.7, 17.4);
  }

  choose(player: Player): void { this.player = player; }
  startSwing(now: number): void { this.people[this.player].startSwing(now, this.right); }
  cancelSwing(): void { this.people[this.player].cancelSwing(); }
  /** Shows where the ball touched the ground. */
  markSpot({ x, z }: Spot, now: number, good: boolean): void {
    this.mark.position.set(x, 0.035, z);
    this.mark.material.color.set(good ? 0xffffff : 0xff5a4d);
    this.markedAt = now;
  }

  draw(now: number, rally: WallRally, ball: Spot | null, coming: Coming | null): void {
    const { clientWidth: width, clientHeight: height } = this.canvas, sharp = Math.min(2, devicePixelRatio);
    if (!width || !height) return;
    if (this.canvas.width !== Math.floor(width * sharp) || this.canvas.height !== Math.floor(height * sharp)) {
      this.renderer.setPixelRatio(sharp);
      this.renderer.setSize(width, height, false);
      this.camera.aspect = width / height;
      this.camera.updateProjectionMatrix();
    }
    const me = rally.player(now);
    if (coming) this.right = (coming.side === 'forehand') !== rally.leftHanded;
    for (const player of [1, 2] as const) this.people[player].body.visible = player === this.player;
    this.people[this.player].update(now, me.x, me.z, this.right);
    if (ball) this.ball.place(ball.x, ball.y, ball.z); else this.ball.hide();
    const left = coming ? (coming.arrival - now) / RING_FROM : -1;
    if (coming && left > 0 && left < 1) this.ring.show(coming.spot.x, coming.spot.y, coming.spot.z, left); else this.ring.hide();
    const age = (now - this.markedAt) / MARK_FOR;
    this.mark.visible = age < 1;
    this.mark.material.opacity = 1 - age;

    // Follows the player gently, so the court doesn't swing about.
    const share = 1 - Math.exp(-Math.min(100, now - this.lastDraw) / 220);
    this.lastDraw = now;
    this.camera.position.x += (me.x * 0.7 - this.camera.position.x) * share;
    this.camera.position.z += (me.z + 4.4 - this.camera.position.z) * share;
    // Always looks straight ahead: turning would make the lines seem to tilt.
    this.camera.lookAt(this.camera.position.x, 0.55, 0);
    this.renderer.render(this.scene, this.camera);
  }
}
