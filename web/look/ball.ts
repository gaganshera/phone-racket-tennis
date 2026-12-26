import * as THREE from 'three';
import { BALL } from '../../shared/flight.ts';
import { paint } from './paint.ts';

const SEGMENTS = 18, SIDES = 6;
/** How long the trail behind the ball lasts, in milliseconds. */
const TRAIL = 190;

const felt = () => paint(256, 128, (g) => {
  g.fillStyle = '#d9ee3f';
  g.fillRect(0, 0, 256, 128);
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = i % 2 ? 'rgba(255,255,190,0.16)' : 'rgba(120,140,10,0.14)';
    g.fillRect((i * 97.3) % 256, (i * 41.7) % 128, 2, 2);
  }
  // The seam, one wave round the middle.
  g.strokeStyle = '#fbfdf0';
  g.lineWidth = 7;
  g.beginPath();
  for (let x = -4; x <= 260; x += 4) g.lineTo(x, 64 + Math.sin((x / 256) * Math.PI * 4) * 34);
  g.stroke();
}, { repeat: true });
const soft = () => paint(64, 64, (g) => {
  const fade = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  fade.addColorStop(0, 'rgba(6,12,26,0.75)');
  fade.addColorStop(0.45, 'rgba(6,12,26,0.42)');
  fade.addColorStop(1, 'rgba(6,12,26,0)');
  g.fillStyle = fade;
  g.fillRect(0, 0, 64, 64);
});

/** The ball: felt with a seam, a soft shadow straight below so its place is easy to read, and a trail when it is fast. */
export class BallView {
  private readonly ball: THREE.Mesh;
  private readonly below: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly trail: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly path: { x: number; y: number; z: number; at: number }[] = [];

  constructor(scene: THREE.Scene, layer = 0) {
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(BALL * 1.2, 28, 20), new THREE.MeshStandardMaterial({ map: felt(), roughness: 0.9, emissive: 0xb8d420, emissiveIntensity: 0.38 }));
    this.ball.castShadow = true;
    this.below = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: soft(), transparent: true, depthWrite: false }));
    const geometry = new THREE.BufferGeometry(), index: number[] = [], colour = new Float32Array((SEGMENTS + 1) * SIDES * 4);
    for (let i = 0; i <= SEGMENTS; i++) for (let s = 0; s < SIDES; s++) {
      const fade = (1 - i / SEGMENTS) ** 1.6;
      colour.set([0.95, 1, 0.55, fade * 0.5], (i * SIDES + s) * 4);
      if (i < SEGMENTS) { const a = i * SIDES + s, b = i * SIDES + ((s + 1) % SIDES); index.push(a, a + SIDES, b, b, a + SIDES, b + SIDES); }
    }
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array((SEGMENTS + 1) * SIDES * 3), 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('color', new THREE.BufferAttribute(colour, 4));
    geometry.setIndex(index);
    this.trail = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, fog: false }));
    this.trail.frustumCulled = false;
    for (const mesh of [this.ball, this.below, this.trail]) mesh.layers.set(layer);
    scene.add(this.ball, this.below, this.trail);
    this.hide();
  }

  hide(): void {
    this.ball.visible = this.below.visible = this.trail.visible = false;
    this.path.length = 0;
  }

  place(x: number, y: number, z: number, now: number): void {
    const { ball, below, trail, path } = this, before = path[0];
    // A new ball, or one struck back a moment ago, starts a new trail.
    if (before && Math.hypot(x - before.x, y - before.y, z - before.z) > 2.2) path.length = 0;
    path.unshift({ x, y, z, at: now });
    while (path.length > 2 && now - path[path.length - 1].at > TRAIL) path.pop();
    ball.visible = below.visible = true;
    ball.position.set(x, y, z);
    if (before) ball.rotation.set(ball.rotation.x + (z - before.z) * 2.4, ball.rotation.y, ball.rotation.z - (x - before.x) * 2.4);
    const low = Math.max(0, 1 - y / 5);
    below.position.set(x, 0.016, z);
    below.scale.setScalar(0.34 + y * 0.09);
    below.material.opacity = 0.25 + 0.75 * low;

    const last = path[path.length - 1], length = Math.hypot(x - last.x, y - last.y, z - last.z), seconds = Math.max(0.001, (now - last.at) / 1000);
    trail.visible = path.length > 3;
    trail.material.opacity = Math.min(1, Math.max(0, length / seconds - 5) / 14);
    if (!trail.visible) return;
    const at = trail.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i <= SEGMENTS; i++) {
      const when = now - ((now - last.at) * i) / SEGMENTS;
      let k = 1;
      while (k < path.length - 1 && path[k].at > when) k++;
      const a = path[k - 1], b = path[k], share = a.at === b.at ? 0 : (a.at - when) / (a.at - b.at), radius = BALL * 1.05 * (1 - i / SEGMENTS) ** 0.7;
      const px = a.x + (b.x - a.x) * share, py = a.y + (b.y - a.y) * share, pz = a.z + (b.z - a.z) * share;
      for (let s = 0; s < SIDES; s++) {
        const turn = (s / SIDES) * Math.PI * 2;
        at.setXYZ(i * SIDES + s, px + Math.cos(turn) * radius, py + Math.sin(turn) * radius, pz);
      }
    }
    at.needsUpdate = true;
  }
}
