import * as THREE from 'three';
import type { Player } from '../shared/messages.ts';
import type { Side } from '../shared/swing.ts';

/** Metres. The player stands near z = 0 and looks towards -z, where the ball comes from. */
const COURT = { half: 4.1, near: 0, net: -11.9, far: -23.8 };
const HIT_HEIGHT = 0.95;
const REACH = 0.95;
/** Share of the flight at which the ball bounces. */
export const BOUNCE_AT = 0.68;
const BALL_SIZE = 0.09;
const COLOURS = { 1: 0xc62828, 2: 0x1557b0 } as const;

/** A ball and its shadow on the ground. */
class Shadowed {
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

/** One player's half of the screen: a court of their own, with one ball. */
export class CourtView {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(55, 1, 0.1, 200);
  private readonly coming: Shadowed;
  /** Its own ball, since a slow return can still be in the air when the next one comes. */
  private readonly returned: Shadowed;
  private readonly body = new THREE.Group();
  private readonly arm = new THREE.Group();
  private readonly ring: THREE.Mesh;
  private across = REACH;
  private swingStarted = -Infinity;
  private swingFrom = 1;
  private flight: { from: THREE.Vector3; to: THREE.Vector3; at: number; length: number; height: number } | null = null;

  constructor(player: Player) {
    const { scene } = this;
    scene.background = new THREE.Color(0x9fc4e0);
    scene.fog = new THREE.Fog(0x9fc4e0, 45, 110);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x5a7a5a, 1.9));
    const sun = new THREE.DirectionalLight(0xfff4dd, 2);
    sun.position.set(6, 14, 8);
    scene.add(sun);
    const flat = (width: number, depth: number, colour: number, x: number, y: number, z: number) => {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), new THREE.MeshLambertMaterial({ color: colour }));
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(x, y, z);
      scene.add(mesh);
    };
    flat(200, 200, 0x5f8f5a, 0, -0.02, 0);
    flat(16, 36, 0x3d7a5c, 0, 0, COURT.net);
    flat(COURT.half * 2, COURT.near - COURT.far, 0x2f6ba8, 0, 0.01, COURT.net);
    const line = (width: number, depth: number, x: number, z: number) => flat(width, depth, 0xffffff, x, 0.02, z);
    for (const x of [-COURT.half, COURT.half]) line(0.08, COURT.near - COURT.far, x, COURT.net);
    for (const z of [COURT.near, COURT.far, COURT.net - 6.4, COURT.net + 6.4]) line(COURT.half * 2, 0.08, 0, z);
    line(0.08, 12.8, 0, COURT.net);
    const net = new THREE.Mesh(new THREE.PlaneGeometry(10, 0.92), new THREE.MeshBasicMaterial({ color: 0x1b2730, transparent: true, opacity: 0.55, side: THREE.DoubleSide }));
    net.position.set(0, 0.46, COURT.net);
    const tape = new THREE.Mesh(new THREE.BoxGeometry(10, 0.07, 0.04), new THREE.MeshLambertMaterial({ color: 0xffffff }));
    tape.position.set(0, 0.93, COURT.net);
    scene.add(net, tape);

    const machine = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.2, 0.7), new THREE.MeshLambertMaterial({ color: 0x33414e }));
    machine.position.set(0, 0.6, COURT.far - 0.6);
    scene.add(machine);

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
    for (const x of [-0.11, 0.11]) part(new THREE.CapsuleGeometry(0.075, 0.6, 4, 10), white, x, 0.4, 0);
    this.arm.position.set(0, 1.2, 0);
    part(new THREE.CapsuleGeometry(0.05, 0.38, 4, 10), skin, 0.42, -0.1, 0, this.arm).rotation.z = Math.PI / 2;
    part(new THREE.CylinderGeometry(0.018, 0.018, 0.3), white, 0.78, -0.13, 0, this.arm).rotation.z = Math.PI / 2;
    part(new THREE.TorusGeometry(0.15, 0.014, 8, 28), white, 1.07, -0.13, 0, this.arm);
    part(new THREE.CircleGeometry(0.145, 24), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, side: THREE.DoubleSide }), 1.07, -0.13, 0, this.arm);
    this.body.add(this.arm);
    scene.add(this.body);

    this.coming = new Shadowed(scene);
    this.returned = new Shadowed(scene);
    // Closes on the hitting place as the ball arrives, so the moment to swing is easy to see.
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.012, 8, 40), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true }));
    scene.add(this.ring);
    this.camera.position.set(0, 2.35, 4.3);
    this.camera.lookAt(0, 0.9, -7);
  }

  /** The ball comes to the right for a right-hander's forehand and a left-hander's backhand. */
  setSide(side: Side, leftHanded: boolean): void { this.across = (side === 'forehand') !== leftHanded ? REACH : -REACH; }

  startSwing(now: number): void { this.swingStarted = now; this.swingFrom = Math.sign(this.across); }
  cancelSwing(): void { this.swingStarted = -Infinity; }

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
    const { ring } = this;
    ring.visible = false;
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
      if (left > 0 && left < 0.45) {
        ring.visible = true;
        ring.position.set(this.across, HIT_HEIGHT, 0);
        ring.scale.setScalar(1 + left * 5);
        (ring.material as THREE.MeshBasicMaterial).opacity = 1 - left * 2;
      }
    } else this.coming.hide();

    // The arm points to the ball's side: drawn back, swept across the body, then brought back again.
    const since = now - this.swingStarted, ready = -0.75, through = 3.2;
    const swept = 1 - (1 - Math.min(1, Math.max(0, since / 260))) ** 3, returned = Math.min(1, Math.max(0, (since - 480) / 300));
    const angle = ready + through * swept * (1 - returned * returned * (3 - 2 * returned));
    const right = (since < 780 ? this.swingFrom : Math.sign(this.across)) > 0;
    this.arm.position.x = right ? 0.12 : -0.12;
    this.arm.rotation.y = right ? angle : Math.PI - angle;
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
