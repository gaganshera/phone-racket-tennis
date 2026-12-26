import * as THREE from 'three';
import { paint } from './paint.ts';

const dot = () => paint(64, 64, (g) => {
  const fade = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  fade.addColorStop(0, 'rgba(255,255,255,1)');
  fade.addColorStop(0.35, 'rgba(255,255,255,0.7)');
  fade.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = fade;
  g.fillRect(0, 0, 64, 64);
});
const star = () => paint(256, 256, (g) => {
  g.translate(128, 128);
  const fade = g.createRadialGradient(0, 0, 0, 0, 0, 126);
  fade.addColorStop(0, 'rgba(255,255,255,1)');
  fade.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = fade;
  for (let i = 0; i < 10; i++) {
    g.rotate(Math.PI / 5);
    g.beginPath();
    g.moveTo(-9, 0); g.lineTo(0, i % 2 ? -78 : -126); g.lineTo(9, 0);
    g.fill();
  }
  g.beginPath(); g.arc(0, 0, 40, 0, 7); g.fill();
});
const hoop = () => paint(256, 256, (g) => {
  g.strokeStyle = '#fff';
  g.lineWidth = 14;
  g.beginPath(); g.arc(128, 128, 112, 0, 7); g.stroke();
});

interface Bit { sprite: THREE.Sprite; from: number; life: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; fall: number; size: number; grow: number; strength: number }
const BITS = 90, SCRAPS = 320;

/** Short-lived extras: the burst of a hit, dust from a bounce, marks on the court and confetti. */
export class Effects {
  readonly group = new THREE.Group();
  private readonly bits: Bit[] = [];
  private next = 0;
  private readonly maps = { dot: dot(), star: star(), hoop: hoop() };
  private readonly marks: { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>; at: number; good: boolean }[] = [];
  private nextMark = 0;
  private readonly confetti = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.075, 0.11), new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.7 }), SCRAPS);
  private readonly scraps: { x: number; y: number; z: number; phase: number; from: number; life: number; size: number }[] = [];
  private readonly dummy = new THREE.Object3D();

  constructor() {
    for (let i = 0; i < BITS; i++) {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false, fog: false }));
      sprite.visible = false;
      this.group.add(sprite);
      this.bits.push({ sprite, from: -Infinity, life: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, fall: 0, size: 1, grow: 0, strength: 1 });
    }
    for (let i = 0; i < 6; i++) {
      const mesh = new THREE.Mesh(new THREE.RingGeometry(0.13, 0.19, 36).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
      mesh.visible = false;
      this.group.add(mesh);
      this.marks.push({ mesh, at: -Infinity, good: true });
    }
    const colours = [0xfbf4e6, 0xe8623f, 0xf2b23c, 0x35a3e8, 0xd9ee3f].map((c) => new THREE.Color(c));
    for (let i = 0; i < SCRAPS; i++) this.confetti.setColorAt(i, colours[i % colours.length]);
    this.confetti.frustumCulled = this.confetti.visible = false;
    this.group.add(this.confetti);
  }

  private add(now: number, map: keyof Effects['maps'], colour: number, glow: boolean, change: Partial<Bit>): void {
    const bit = this.bits[this.next];
    this.next = (this.next + 1) % BITS;
    Object.assign(bit, { from: now, life: 300, vx: 0, vy: 0, vz: 0, fall: 0, size: 0.2, grow: 0, strength: 1 }, change);
    const { material } = bit.sprite;
    material.map = this.maps[map];
    material.color.set(colour);
    if (glow) material.color.multiplyScalar(1.8);
    material.blending = glow ? THREE.AdditiveBlending : THREE.NormalBlending;
    material.rotation = Math.random() * 6.3;
    material.needsUpdate = true;
  }

  /** Strings on ball. A perfect hit bursts in gold. */
  hit(x: number, y: number, z: number, power: number, perfect: boolean, away: 1 | -1, now: number): void {
    const place = { x, y, z };
    this.add(now, 'star', perfect ? 0xffd35a : 0xffffff, true, { ...place, life: perfect ? 260 : 150, size: (perfect ? 0.7 : 0.42) + power * 0.25, grow: 0.6, strength: 0.85 });
    this.add(now, 'hoop', perfect ? 0xffe08a : 0xffffff, true, { ...place, life: perfect ? 420 : 260, size: 0.25, grow: (perfect ? 1.25 : 0.8) + power * 0.35, strength: perfect ? 0.7 : 0.4 });
    for (let i = 0; i < (perfect ? 16 : 7); i++) {
      const a = Math.random() * 6.3, out = 0.8 + Math.random() * 2.4;
      this.add(now, 'dot', perfect ? 0xffd35a : 0xeef7a0, perfect, { ...place, life: 240 + Math.random() * 260, size: 0.05 + Math.random() * 0.05, vx: Math.cos(a) * out, vy: Math.sin(a) * out + 0.6, vz: -away * (1 + Math.random() * 4 * power), fall: 5 });
    }
  }

  /** A puff of dust and a mark where the ball touched the court. */
  bounce(x: number, z: number, good: boolean, now: number): void {
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * 6.3 + Math.random();
      this.add(now, 'dot', 0xe8ddd0, false, { x, y: 0.05, z, life: 330 + Math.random() * 200, size: 0.1 + Math.random() * 0.09, grow: 0.35, strength: 0.32, vx: Math.cos(a) * 0.7, vy: 0.35 + Math.random() * 0.3, vz: Math.sin(a) * 0.7, fall: 0.8 });
    }
    const mark = this.marks[this.nextMark];
    this.nextMark = (this.nextMark + 1) % this.marks.length;
    Object.assign(mark, { at: now, good });
    mark.mesh.position.set(x, 0.018, z);
    mark.mesh.material.color.set(good ? 0xffffff : 0xff3b24);
    mark.mesh.material.blending = THREE.NormalBlending;
  }

  /** Coloured paper over the winner for a few seconds. */
  celebrate(x: number, z: number, now: number): void {
    this.scraps.length = 0;
    for (let i = 0; i < SCRAPS; i++) this.scraps.push({ x: x + (Math.random() - 0.5) * 9, y: 4.2 + Math.random() * 2.5, z: z + (Math.random() - 0.5) * 9, phase: Math.random() * 6.3, from: now + Math.random() * 3600, life: 3400 + Math.random() * 1200, size: 0.7 + Math.random() * 0.8 });
  }
  clear(): void { this.scraps.length = 0; }

  update(now: number): void {
    for (const bit of this.bits) {
      const t = (now - bit.from) / bit.life, live = t >= 0 && t < 1, s = (now - bit.from) / 1000;
      bit.sprite.visible = live;
      if (!live) continue;
      bit.sprite.position.set(bit.x + bit.vx * s, Math.max(0.03, bit.y + bit.vy * s - (bit.fall * s * s) / 2), bit.z + bit.vz * s);
      bit.sprite.scale.setScalar(bit.size + bit.grow * (1 - (1 - t) ** 2));
      bit.sprite.material.opacity = bit.strength * (1 - t) ** 1.4;
    }
    for (const { mesh, at, good } of this.marks) {
      const t = (now - at) / (good ? 900 : 2200);
      mesh.visible = t < 1;
      mesh.material.opacity = (1 - t) * (good ? 0.75 : 1);
      mesh.scale.setScalar(good ? 0.7 + 0.5 * Math.min(1, t * 4) : 1 + 0.35 * Math.abs(Math.sin((now - at) / 130)) * (1 - t));
    }
    let live = 0;
    this.scraps.forEach((scrap, i) => {
      const age = (now - scrap.from) / 1000, t = (now - scrap.from) / scrap.life, d = this.dummy, spin = age * 5 + scrap.phase;
      if (t < 1) live++;
      d.position.set(scrap.x + Math.sin(spin) * 0.22, Math.max(0.03, scrap.y - Math.max(0, age) * 1.45), scrap.z + Math.cos(spin * 0.8) * 0.22);
      d.rotation.set(spin * 1.3, spin * 0.7, Math.sin(spin) * 0.8);
      d.scale.setScalar(t < 0 || t >= 1 ? 0.0001 : scrap.size * Math.min(1, age * 6, (1 - t) * 5));
      d.updateMatrix();
      this.confetti.setMatrixAt(i, d.matrix);
    });
    this.confetti.count = this.scraps.length;
    this.confetti.visible = live > 0;
    if (live) this.confetti.instanceMatrix.needsUpdate = true;
  }
}

/** A fixed circle where to hit, and a bright one that closes on it as the ball arrives. */
export class Ring {
  private readonly group = new THREE.Group();
  private readonly closing: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly target: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;

  constructor(scene: THREE.Scene, layer: number) {
    const make = (thick: number, opacity: number) => {
      const mesh = new THREE.Mesh(new THREE.TorusGeometry(0.19, thick, 10, 56), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity, depthTest: false, depthWrite: false, fog: false }));
      mesh.layers.set(layer);
      mesh.renderOrder = 5;
      this.group.add(mesh);
      return mesh;
    };
    this.target = make(0.006, 0.55);
    this.closing = make(0.012, 1);
    scene.add(this.group);
    this.hide();
  }
  hide(): void { this.group.visible = false; }
  /** `left` is the share of the closing still to come, 1 to 0. */
  show(x: number, y: number, z: number, left: number): void {
    this.group.visible = true;
    this.group.position.set(x, y, z);
    this.closing.scale.setScalar(1 + left * 2.6);
    // Turns from white to the ball's own yellow just as it closes.
    const ripe = Math.max(0, 1 - left * 4);
    this.closing.material.color.setRGB(1.25 + ripe * 0.6, 1.25 + ripe * 0.75, 1.25 - ripe * 0.85);
    this.closing.material.opacity = Math.min(1, (1 - left) * 2.2);
    this.target.material.opacity = 0.6 * Math.min(1, (1 - left) * 3);
  }
}
