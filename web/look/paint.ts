import * as THREE from 'three';
import { fbm, randomFrom } from './noise.ts';

/** Draws on a canvas and hands it over as a texture. */
export function paint(width: number, height: number, draw: (g: CanvasRenderingContext2D) => void, { colour = true, repeat = false } = {}): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d', { willReadFrequently: true })!);
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 16;
  if (repeat) texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  if (colour) texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Fine grain and soft patches for a painted hard court. Multiplied over the paint, so it is nearly white. */
export function grain(): THREE.CanvasTexture {
  const S = 512;
  return paint(S, S, (g) => {
    const image = g.createImageData(S, S), random = randomFrom(9);
    for (let y = 0, p = 0; y < S; y++) for (let x = 0; x < S; x++, p += 4) {
      const v = 214 + 34 * (fbm(x / 64, y / 64, 4, 8) - 0.5) + (random() - 0.5) * 26;
      image.data[p] = image.data[p + 1] = image.data[p + 2] = v + 14;
      image.data[p + 3] = 255;
    }
    g.putImageData(image, 0, 0);
  }, { repeat: true });
}

/** Where shoes and balls have worn the paint: behind each baseline and along the middle. Transparent elsewhere. */
export function wear(): THREE.CanvasTexture {
  const W = 1024, H = 2048;
  return paint(W, H, (g) => {
    const random = randomFrom(4);
    const patch = (x: number, y: number, rx: number, ry: number, strength: number) => {
      g.save();
      g.translate(x * W, y * H);
      g.scale(rx * W, ry * H);
      const soft = g.createRadialGradient(0, 0, 0, 0, 0, 1);
      soft.addColorStop(0, `rgba(235,240,255,${strength})`);
      soft.addColorStop(1, 'rgba(235,240,255,0)');
      g.fillStyle = soft;
      g.fillRect(-1, -1, 2, 2);
      g.restore();
    };
    for (const end of [0, 1]) {
      const y = (v: number) => (end ? 1 - v : v);
      patch(0.5, y(0.05), 0.36, 0.045, 0.06);
      patch(0.34, y(0.06), 0.14, 0.03, 0.05);
      patch(0.66, y(0.06), 0.14, 0.03, 0.05);
      patch(0.5, y(0.24), 0.3, 0.09, 0.03);
    }
    // Scuffs and old ball marks.
    for (let i = 0; i < 420; i++) {
      const near = random() < 0.65, y = near ? random() ** 2 * 0.16 : random() * 0.5, end = random() < 0.5;
      g.save();
      g.translate((0.1 + random() * 0.8) * W, (end ? 1 - y : y) * H);
      g.rotate((random() - 0.5) * 1.4);
      g.fillStyle = random() < 0.4 ? `rgba(20,30,60,${0.03 + random() * 0.07})` : `rgba(240,244,255,${0.03 + random() * 0.06})`;
      g.beginPath();
      g.ellipse(0, 0, 0.5 + random() * 0.8, 1 + random() * (near ? 6 : 2), 0, 0, 7);
      g.fill();
      g.restore();
    }
  });
}

export const FONT = "'Saira Variable', 'Avenir Next', sans-serif";
/** The tournament's name, on the boards and in the menu. */
export const TITLE = 'Phantom Open';

/** A long painted board with the tournament's name between small balls. */
export function board(width: number, height: number, background: string, ink: string, words: string[]): THREE.CanvasTexture {
  return paint(width, height, (g) => {
    g.fillStyle = background;
    g.fillRect(0, 0, width, height);
    g.fillStyle = ink;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `800 ${height * 0.62}px ${FONT}`;
    words.forEach((word, i) => {
      const x = ((i + 0.5) / words.length) * width;
      if (word) g.fillText(word, x, height * 0.54);
      else { g.beginPath(); g.arc(x, height * 0.5, height * 0.16, 0, 7); g.fill(); }
    });
  });
}

/** Netting: thin dark strings on nothing. */
export function netting(): THREE.CanvasTexture {
  const S = 128;
  return paint(S, S, (g) => {
    g.clearRect(0, 0, S, S);
    g.strokeStyle = 'rgba(14,20,30,0.95)';
    g.lineWidth = 7;
    for (let i = 0; i <= 4; i++) {
      g.beginPath(); g.moveTo((i * S) / 4, 0); g.lineTo((i * S) / 4, S); g.stroke();
      g.beginPath(); g.moveTo(0, (i * S) / 4); g.lineTo(S, (i * S) / 4); g.stroke();
    }
  }, { repeat: true });
}

/** House fronts: rows of shuttered windows. */
export function windows(): THREE.CanvasTexture {
  const S = 256;
  return paint(S, S, (g) => {
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, S, S);
    for (let row = 0; row < 2; row++) for (let column = 0; column < 2; column++) {
      const x = 32 + column * 128, y = 26 + row * 128;
      g.fillStyle = '#d9cfc0'; g.fillRect(x + 8, y - 8, 48, 84);
      g.fillStyle = '#33394a'; g.fillRect(x + 14, y, 36, 70);
      g.fillStyle = '#f3ecdf'; g.fillRect(x + 30, y, 4, 70); g.fillRect(x + 14, y + 32, 36, 4);
      g.fillStyle = '#4d7d7e'; g.fillRect(x - 6, y, 18, 70); g.fillRect(x + 52, y, 18, 70);
    }
  }, { repeat: true });
}
