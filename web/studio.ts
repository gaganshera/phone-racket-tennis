/** Shows the stadium from any angle, for working on the looks. Not part of the game: open /studio.html with the dev server. */
import * as THREE from 'three';
import { Stage } from './look/stage.ts';

const stage = new Stage();
document.body.append(stage.canvas);
const views = (new URLSearchParams(location.search).get('views') ?? '0,3.5,17.4,0,0.4,0,58').split(';').map((text) => {
  const [x, y, z, a, b, c, fov] = text.split(',').map(Number), camera = new THREE.PerspectiveCamera(fov, 1, 0.1, 1200);
  camera.layers.enable(1);
  camera.position.set(x, y, z);
  camera.lookAt(a, b, c);
  return camera;
});
const draw = (now: number): void => { stage.render(now, views); requestAnimationFrame(draw); };
await document.fonts.ready;
requestAnimationFrame(draw);
Object.assign(window, { stage, THREE });

// Film strips: ?strip=forehand, backhand, serve or run shows one athlete at several moments, side by side.
import { Athlete, type Situation } from './look/athlete.ts';
const strip = new URLSearchParams(location.search).get('strip'), blue = new URLSearchParams(location.search).has('blue');
if (strip) {
  const moments = strip === 'serve' ? [-950, -560, -250, -20, 0, 90, 240] : strip === 'run' ? [300, 420, 540, 660, 780, 900, 1020] : [-700, -300, -70, -25, 0, 90, 260];
  moments.forEach((moment, i) => {
    const athlete = new Athlete(blue ? 2 : 1), place = (i - 3) * 1.55, side = strip === 'backhand' ? 'backhand' as const : 'forehand' as const, across = side === 'forehand' ? 0.95 : -0.95;
    const spot = strip === 'serve' ? { x: 0.3, y: 2.45, z: -0.4 } : { x: across, y: 1.0, z: 0 };
    let swung = false;
    for (let t = strip === 'run' ? 0 : -1400; t <= moment; t += 4) {
      const x = strip === 'run' ? (t / 1000) * 5 : 0;
      const now: Situation = { x, z: 0, leftHanded: false, serving: strip === 'serve', coming: strip === 'run' ? null : { side, arrival: 10_000, spot }, ball: { x: spot.x, y: spot.y, z: Math.min(0, t / 60) - 0.01 } };
      if (strip !== 'run' && t >= -60 && !swung) { athlete.startSwing(t + 10_000); swung = true; }
      if (t > 0) now.coming = null;
      athlete.update(t + 10_000, now);
    }
    const holder = new THREE.Group();
    holder.position.set(place - (strip === 'run' ? (moment / 1000) * 5 : 0), 0, 13);
    holder.add(athlete.group);
    if (strip !== 'run') { const ball = new THREE.Mesh(new THREE.SphereGeometry(0.07), new THREE.MeshStandardMaterial({ color: 0xd8f34a })); ball.position.set(spot.x, spot.y, spot.z); holder.add(ball); }
    stage.scene.add(holder);
  });
}
