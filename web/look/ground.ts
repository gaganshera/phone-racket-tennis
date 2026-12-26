import * as THREE from 'three';
import { COURT, netHeight } from '../../shared/flight.ts';
import { grain, netting, wear } from './paint.ts';

/** Metres from the middle to the walls around the playing area. */
export const ARENA = { x: 10.6, z: 19.4 } as const;
const PAINT = { court: 0x23609f, around: 0xa8654a, line: 0xf4f6fb } as const;

/** The painted court, the lines and the net. */
export function createGround(): THREE.Group {
  const group = new THREE.Group(), { halfWidth, halfLength } = COURT, rough = grain();
  const flat = (width: number, depth: number, y: number, colour: number, tile: number) => {
    const map = rough.clone();
    map.repeat.set(width / tile, depth / tile);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, depth).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: colour, map, roughness: 0.82, metalness: 0 }));
    mesh.position.y = y;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };
  flat(ARENA.x * 2 + 1, ARENA.z * 2 + 1, 0, PAINT.around, 4);
  flat(halfWidth * 2, halfLength * 2, 0.004, PAINT.court, 4);
  const worn = new THREE.Mesh(new THREE.PlaneGeometry(halfWidth * 2.5, halfLength * 2 + 4).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: wear(), transparent: true, roughness: 0.9, depthWrite: false }));
  worn.position.y = 0.007;
  worn.receiveShadow = true;
  group.add(worn);

  const paint = new THREE.MeshStandardMaterial({ color: PAINT.line, roughness: 0.7 });
  const line = (width: number, depth: number, x: number, z: number) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, depth).rotateX(-Math.PI / 2), paint);
    mesh.position.set(x, 0.011, z);
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  for (const side of [-1, 1]) {
    line(0.07, halfLength * 2, side * (halfWidth - 0.035), 0);
    line(halfWidth * 2, 0.11, 0, side * (halfLength - 0.055));
    line(halfWidth * 2, 0.07, 0, side * 6.4);
    line(0.07, 0.18, 0, side * (halfLength - 0.2));
  }
  line(0.07, 12.8, 0, 0);
  group.add(createNet());
  return group;
}

function createNet(): THREE.Group {
  const group = new THREE.Group(), half = COURT.postAt, steps = 40;
  // Follows the real sag: lower in the middle, where a strap holds it down.
  const strip = (bottom: (x: number) => number, top: (x: number) => number, z: number) => {
    const position: number[] = [], uv: number[] = [], index: number[] = [];
    for (let i = 0; i <= steps; i++) {
      const x = -half + (i / steps) * half * 2;
      position.push(x, bottom(x), z, x, top(x), z);
      uv.push(x / 0.36, bottom(x) / 0.36, x / 0.36, top(x) / 0.36);
      if (i < steps) index.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    return geometry;
  };
  const net = new THREE.Mesh(strip(() => 0.02, (x) => netHeight(x) - 0.03, 0), new THREE.MeshStandardMaterial({ map: netting(), transparent: true, side: THREE.DoubleSide, roughness: 1, depthWrite: false }));
  net.renderOrder = 1;
  const white = new THREE.MeshStandardMaterial({ color: 0xf6f7fa, roughness: 0.6, side: THREE.DoubleSide });
  for (const z of [-0.018, 0.018]) {
    const tape = new THREE.Mesh(strip((x) => netHeight(x) - 0.07, netHeight, z), white);
    tape.castShadow = z > 0;
    group.add(tape);
  }
  const edge = new THREE.Mesh(new THREE.BoxGeometry(0.05, netHeight(0) - 0.02, 0.05), white);
  edge.position.set(0, netHeight(0) / 2, 0);
  const dark = new THREE.MeshStandardMaterial({ color: 0x1b2a33, roughness: 0.4, metalness: 0.6 });
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 1.12, 20), dark), cap = new THREE.Mesh(new THREE.SphereGeometry(0.055, 18, 12), dark);
    post.position.set(side * (half + 0.03), 0.56, 0);
    cap.position.set(side * (half + 0.03), 1.13, 0);
    post.castShadow = cap.castShadow = true;
    group.add(post, cap);
  }
  // A faint shadow of the netting, which is too thin for the real one.
  const shade = new THREE.Mesh(new THREE.PlaneGeometry(half * 2, 0.5).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x0a1424, transparent: true, opacity: 0.16, depthWrite: false }));
  shade.position.set(0, 0.013, 0);
  group.add(net, edge, shade);
  return group;
}
