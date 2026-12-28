import { MeasuredAt, type BrowserMotion } from '../../shared/browser-motion.ts';

const DEGREES = 180 / Math.PI;
/** Ordinary events count only when there has been no exact reading for this long. */
const PATIENCE = 200;

interface Sensor extends EventTarget { readonly timestamp: number | null; readonly x: number | null; readonly y: number | null; readonly z: number | null; start(): void }
type SensorType = new (options: { frequency: number }) => Sensor;

/**
 * Passes on how the phone moves. Every browser has motion events, but they don't say when the phone measured, only when the
 * page heard, which can be 10 ms later. Every hit would be judged that much too late. Chrome on Android has sensors that do say.
 * The events stay on even then: with them, the owner's Samsung measures every 8 ms instead of every 16.
 */
export function listenToMotion(heard: (motion: BrowserMotion) => void): void {
  let exact = -Infinity;
  addEventListener('devicemotion', ({ timeStamp, rotationRate: r, accelerationIncludingGravity: g }) => {
    const now = performance.now();
    if (now - exact < PATIENCE || r?.alpha == null || r.beta == null || r.gamma == null || g?.x == null || g.y == null || g.z == null) return;
    heard({ t: Math.abs(timeStamp - now) < 500 ? timeStamp : now, rotation: { alpha: r.alpha, beta: r.beta, gamma: r.gamma }, gravity: { x: g.x, y: g.y, z: g.z } });
  });

  const { Gyroscope, Accelerometer } = window as unknown as { Gyroscope?: SensorType; Accelerometer?: SensorType };
  if (!Gyroscope || !Accelerometer) return;
  try {
    const gyroscope = new Gyroscope({ frequency: 60 }), accelerometer = new Accelerometer({ frequency: 60 }), measured = new MeasuredAt();
    gyroscope.addEventListener('reading', () => {
      const { x, y, z, timestamp } = gyroscope, g = accelerometer;
      if (x === null || y === null || z === null || timestamp === null || g.x === null || g.y === null || g.z === null) return;
      exact = performance.now();
      heard({ t: measured.at(timestamp, exact), rotation: { alpha: x * DEGREES, beta: y * DEGREES, gamma: z * DEGREES }, gravity: { x: g.x, y: g.y, z: g.z } });
    });
    gyroscope.start();
    accelerometer.start();
  } catch { /* Not allowed here. The events are enough to play. */ }
}
