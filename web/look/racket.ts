import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { paint } from './paint.ts';

/** From the hand to the middle of the strings, in metres. */
export const SWEET_SPOT = 0.5;

/** A racket pointing along +y, held at 0, with its face towards ±z. */
export function createRacket(colour: number): THREE.Group {
  const group = new THREE.Group(), across = 0.132, tall = 0.175;
  const ring = new THREE.CatmullRomCurve3(Array.from({ length: 28 }, (_, i) => {
    const a = (i / 28) * Math.PI * 2, narrow = 1 - 0.1 * Math.max(0, -Math.sin(a));
    return new THREE.Vector3(Math.cos(a) * across * narrow, SWEET_SPOT + Math.sin(a) * tall, 0);
  }), true);
  const throat = [-1, 1].map((s) => new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(new THREE.Vector3(s * 0.012, 0.18, 0), new THREE.Vector3(s * 0.03, 0.28, 0), new THREE.Vector3(s * 0.085, 0.385, 0)), 12, 0.0095, 8));
  const frame = new THREE.Mesh(mergeGeometries([new THREE.TubeGeometry(ring, 64, 0.0115, 10, true), ...throat]), new THREE.MeshStandardMaterial({ color: colour, roughness: 0.28, metalness: 0.25 }));
  const strings = paint(256, 320, (g) => {
    g.strokeStyle = 'rgba(255,255,255,0.95)';
    g.lineWidth = 3.4;
    g.beginPath();
    g.ellipse(128, 160, 126, 158, 0, 0, 7);
    g.clip();
    g.beginPath();
    for (let x = 8; x < 256; x += 16) { g.moveTo(x, 0); g.lineTo(x, 320); }
    for (let y = 8; y < 320; y += 16) { g.moveTo(0, y); g.lineTo(256, y); }
    g.stroke();
  });
  const bed = new THREE.Mesh(new THREE.PlaneGeometry(across * 2, tall * 2), new THREE.MeshStandardMaterial({ map: strings, transparent: true, side: THREE.DoubleSide, roughness: 0.5, depthWrite: false }));
  bed.position.y = SWEET_SPOT;
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.0145, 0.0165, 0.27, 12).translate(0, 0.05, 0), new THREE.MeshStandardMaterial({ color: 0xf6f2e8, roughness: 0.85 }));
  const butt = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.02, 0.022, 12).translate(0, -0.088, 0), new THREE.MeshStandardMaterial({ color: 0x1b2430, roughness: 0.6 }));
  frame.castShadow = grip.castShadow = true;
  group.add(frame, bed, grip, butt);
  return group;
}
