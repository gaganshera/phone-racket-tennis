import * as THREE from 'three';
import { COURT } from '../shared/flight.ts';
import type { Player } from '../shared/messages.ts';

const COLOURS = { 1: 0xc62828, 2: 0x1557b0 } as const;
const BALL_SIZE = 0.09;

/** A ball and its shadow on the ground. */
export class Shadowed {
  private readonly ball = new THREE.Mesh(new THREE.SphereGeometry(BALL_SIZE, 18, 14), new THREE.MeshLambertMaterial({ color: 0xd8f34a, emissive: 0x66730f }));
  private readonly shadow = new THREE.Mesh(new THREE.CircleGeometry(0.12, 20), new THREE.MeshBasicMaterial({ color: 0, transparent: true, opacity: 0.35 }));

  constructor(scene: THREE.Scene) {
    this.shadow.rotation.x = -Math.PI / 2;
    scene.add(this.ball, this.shadow);
    this.hide();
  }
  hide(): void { this.ball.visible = this.shadow.visible = false; }
  place(x: number, y: number, z: number): void {
    this.ball.visible = this.shadow.visible = true;
    this.ball.position.set(x, y, z);
    this.shadow.position.set(x, 0.03, z);
  }
}

/** Closes on the hitting place as the ball arrives, so the moment to swing is easy to see. */
export class Ring {
  private readonly material = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true });
  private readonly mesh = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.012, 8, 40), this.material);
  /** On a layer of its own, only cameras that look at that layer see it. */
  constructor(scene: THREE.Scene, layer = 0) { this.mesh.layers.set(layer); scene.add(this.mesh); this.hide(); }
  hide(): void { this.mesh.visible = false; }
  /** `left` is the share of the closing still to come, 1 to 0. */
  show(x: number, y: number, z: number, left: number): void {
    this.mesh.visible = true;
    this.mesh.position.set(x, y, z);
    this.mesh.scale.setScalar(1 + left * 2.3);
    this.material.opacity = 1 - left * 0.9;
  }
}

/** Sky, light, ground, court lines and net. The middle of the net is at the group's own 0. */
export function setCourt(scene: THREE.Scene): THREE.Group {
  const sky = 0x9fc4e0;
  scene.background = new THREE.Color(sky);
  scene.fog = new THREE.Fog(sky, 45, 110);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x5a7a5a, 1.9));
  const sun = new THREE.DirectionalLight(0xfff4dd, 2);
  // Level with the net, so both ends are lit the same.
  sun.position.set(6, 14, 0);
  const court = new THREE.Group();
  scene.add(sun, court);
  const flat = (width: number, depth: number, colour: number, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), new THREE.MeshLambertMaterial({ color: colour }));
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y, z);
    court.add(mesh);
  };
  const { halfWidth, halfLength } = COURT;
  flat(200, 200, 0x5f8f5a, 0, -0.02, 0);
  flat(16, 36, 0x3d7a5c, 0, 0, 0);
  flat(halfWidth * 2, halfLength * 2, 0x2f6ba8, 0, 0.01, 0);
  const line = (width: number, depth: number, x: number, z: number) => flat(width, depth, 0xffffff, x, 0.02, z);
  for (const x of [-halfWidth, halfWidth]) line(0.08, halfLength * 2, x, 0);
  for (const z of [-halfLength, halfLength, -6.4, 6.4]) line(halfWidth * 2, 0.08, 0, z);
  line(0.08, 12.8, 0, 0);
  const net = new THREE.Mesh(new THREE.PlaneGeometry(10, 0.92), new THREE.MeshBasicMaterial({ color: 0x1b2730, transparent: true, opacity: 0.55, side: THREE.DoubleSide }));
  net.position.set(0, 0.46, 0);
  const tape = new THREE.Mesh(new THREE.BoxGeometry(10, 0.07, 0.04), new THREE.MeshLambertMaterial({ color: 0xffffff }));
  tape.position.set(0, 0.93, 0);
  court.add(net, tape);
  return court;
}

/** A simple player, seen from behind, with a racket. */
export class Person {
  readonly body = new THREE.Group();
  private readonly arm = new THREE.Group();
  private readonly legs: THREE.Object3D[] = [];
  private swungAt = -Infinity;
  private swungRight = true;
  private overhead = false;
  private stride = 0;
  private last = { x: 0, z: 0, at: 0 };

  constructor(player: Player) {
    const shirt = new THREE.MeshLambertMaterial({ color: COLOURS[player] }), skin = new THREE.MeshLambertMaterial({ color: 0xc99a76 });
    const white = new THREE.MeshLambertMaterial({ color: 0xf4f4f4 });
    const part = (geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = this.body) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      parent.add(mesh);
      return mesh;
    };
    part(new THREE.CapsuleGeometry(0.2, 0.42, 6, 14), shirt, 0, 1.15, 0);
    part(new THREE.SphereGeometry(0.14, 18, 14), skin, 0, 1.68, 0);
    for (const x of [-0.11, 0.11]) {
      const hip = new THREE.Group();
      hip.position.set(x, 0.78, 0);
      part(new THREE.CapsuleGeometry(0.075, 0.6, 4, 10), white, 0, -0.38, 0, hip);
      this.body.add(hip);
      this.legs.push(hip);
    }
    this.arm.position.set(0, 1.2, 0);
    part(new THREE.CapsuleGeometry(0.05, 0.38, 4, 10), skin, 0.42, -0.1, 0, this.arm).rotation.z = Math.PI / 2;
    part(new THREE.CylinderGeometry(0.018, 0.018, 0.3), white, 0.78, -0.13, 0, this.arm).rotation.z = Math.PI / 2;
    part(new THREE.TorusGeometry(0.15, 0.014, 8, 28), white, 1.07, -0.13, 0, this.arm);
    part(new THREE.CircleGeometry(0.145, 24), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, side: THREE.DoubleSide }), 1.07, -0.13, 0, this.arm);
    this.body.add(this.arm);
  }

  /** `right`: the racket is on the player's right. */
  startSwing(now: number, right: boolean, overhead = false): void { this.swungAt = now; this.swungRight = right; this.overhead = overhead; }
  cancelSwing(): void { this.swungAt = -Infinity; }

  /** `serving`: waiting with the racket up, to hit a tossed ball. */
  update(now: number, x: number, z: number, right: boolean, serving = false): void {
    // Drawn back on the ball's side, swept across the body, then brought back again.
    const since = now - this.swungAt, ready = -0.75, through = 3.2;
    const swept = 1 - (1 - Math.min(1, Math.max(0, since / 260))) ** 3, returned = Math.min(1, Math.max(0, (since - 480) / 300));
    const angle = ready + through * swept * (1 - returned * returned * (3 - 2 * returned));
    const side = since < 780 ? this.swungRight : right;
    this.arm.position.x = side ? 0.12 : -0.12;
    if (since < 780 ? this.overhead : serving) {
      // Racket up and back, then over the head and forward.
      this.arm.rotation.set(0.75 - (2.2 * (angle - ready)) / through, 0, side ? 1.35 : Math.PI - 1.35);
    } else this.arm.rotation.set(0, side ? angle : Math.PI - angle, 0);

    const moved = Math.hypot(x - this.last.x, z - this.last.z), seconds = (now - this.last.at) / 1000;
    const pace = seconds > 0 && seconds < 0.2 ? Math.min(1, moved / seconds / 4) : 0;
    this.last = { x, z, at: now };
    this.stride += moved * 3.2;
    this.legs.forEach((leg, i) => { leg.rotation.x = Math.sin(this.stride + i * Math.PI) * 0.75 * pace; });
    this.body.position.set(x, Math.abs(Math.sin(this.stride)) * 0.05 * pace, z);
  }
}
