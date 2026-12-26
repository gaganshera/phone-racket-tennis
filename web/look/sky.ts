import * as THREE from 'three';
import { fbm } from './noise.ts';

/*
 * One golden evening, taken from Phantom Wheel (commit be890ec) and lit for a court. The sun stands level with the net,
 * so neither end looks into it.
 */
type Rgb = readonly [number, number, number];
const AZIMUTH = -Math.PI / 2, ELEVATION = 0.6;
export const SUN = new THREE.Vector3(Math.sin(AZIMUTH) * Math.cos(ELEVATION), Math.sin(ELEVATION), -Math.cos(AZIMUTH) * Math.cos(ELEVATION));
const LOOK: Record<string, Rgb> = {
  hazeAway: [0.62, 0.6, 0.72], hazeSun: [1.12, 0.74, 0.46], low: [0.4, 0.55, 0.82], high: [0.06, 0.2, 0.54],
  glow: [0.2, 0.12, 0.06], cloudDark: [0.6, 0.55, 0.68], cloudLit: [1.28, 0.92, 0.7], hills: [0.24, 0.31, 0.46],
};
const vec = (c: Rgb) => `vec3(${c.map((v) => v.toFixed(4)).join(',')})`;
const SUN_FLAT = SUN.clone().setY(0).normalize();

/** One set of colours shared by sky, haze and hills, so they always meet seamlessly. */
const SKY_GLSL = /* glsl */ `
  const vec3 SUN = ${vec(SUN.toArray())};
  vec3 hazeColor(vec3 d) {
    float toSun = dot(normalize(vec3(d.x, 0.0, d.z) + 1e-5), ${vec(SUN_FLAT.toArray())}) * 0.5 + 0.5;
    return mix(${vec(LOOK.hazeAway)}, ${vec(LOOK.hazeSun)}, 0.12 + 0.88 * toSun * toSun);
  }
  vec3 skyColor(vec3 d) {
    float h = max(d.y, 0.0);
    vec3 c = mix(hazeColor(d), ${vec(LOOK.low)}, smoothstep(0.0, 0.26, h));
    c = mix(c, ${vec(LOOK.high)}, smoothstep(0.12, 0.8, h));
    float s = max(dot(d, SUN), 0.0);
    return c + ${vec(LOOK.glow)} * (pow(s, 6.0) + 6.0 * pow(s, 200.0));
  }`;

/** Makes distance haze glow towards the sun. Must run before any material is compiled. */
export function installHaze(): void {
  const chunk = THREE.ShaderChunk;
  chunk.fog_pars_vertex = '#ifdef USE_FOG\n varying float vFogDepth;\n varying vec3 vFogView;\n#endif';
  chunk.fog_vertex = '#ifdef USE_FOG\n vFogDepth = -mvPosition.z;\n vFogView = mvPosition.xyz;\n#endif';
  chunk.fog_pars_fragment = `#ifdef USE_FOG
    uniform vec3 fogColor; uniform float fogDensity; varying float vFogDepth; varying vec3 vFogView;
    ${SKY_GLSL}
  #endif`;
  chunk.fog_fragment = `#ifdef USE_FOG
    vec3 hazeDir = normalize((vec4(vFogView, 0.0) * viewMatrix).xyz);
    float hazeAmount = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, hazeColor(hazeDir), hazeAmount);
  #endif`;
}

export function createSky(): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(900, 48, 32), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      ${SKY_GLSL}
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
      }
      float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + 7.1; a *= 0.5; } return s; }
      void main() {
        vec3 d = normalize(vDir), c = skyColor(d);
        float s = max(dot(d, SUN), 0.0);
        if (d.y > 0.0) {
          // Both ends of the court see the same clouds.
          vec2 e = d.z < 0.0 ? d.xz : -d.xz;
          vec2 p = e / (d.y + 0.16) * vec2(0.75, 1.5) + 11.0;
          float body = fbm(p), cover = smoothstep(0.46, 0.78, body) * smoothstep(0.015, 0.14, d.y);
          float lit = smoothstep(-0.02, 0.26, body - fbm(p + vec2(d.z < 0.0 ? -0.22 : 0.22, 0.0)) + 0.1);
          vec3 cloud = mix(${vec(LOOK.cloudDark)}, ${vec(LOOK.cloudLit)}, lit);
          c = mix(c, cloud + ${vec(LOOK.glow)} * pow(s, 4.0) * 1.5, cover * 0.86);
        }
        c += vec3(6.0, 5.2, 3.9) * smoothstep(0.99940, 0.99970, s);
        gl_FragColor = vec4(c, 1.0);
      }`,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = -2;
  return mesh;
}

/** Hazy ranges on the horizon. The same from both ends. */
export function createMountains(): THREE.Group {
  const group = new THREE.Group();
  for (const { r, high, seed, tint } of [{ r: 820, high: 190, seed: 3, tint: 0.36 }, { r: 740, high: 120, seed: 41, tint: 0.6 }]) {
    const n = 260, position = new Float32Array((n + 1) * 6), index: number[] = [];
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2, x = Math.sin(a), z = -Math.cos(a), turn = z < 0 ? 1 : -1;
      // Low where the sun is, and out at sea on the other side; highest behind each end.
      const ridge = fbm(z * turn * 4 + seed, x * turn * 4 + seed, 5);
      const h = high * (0.16 + 0.84 * z * z) * Math.max(0.03, ridge * 1.9 - 0.42);
      position.set([x * r, -6, z * r, x * r, h, z * r], i * 6);
      if (i < n) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geometry.setIndex(index);
    const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
      side: THREE.DoubleSide, depthWrite: false,
      vertexShader: 'varying vec3 vP; void main() { vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec3 vP; ${SKY_GLSL}
        void main() {
          float up = smoothstep(-10.0, 110.0, vP.y);
          gl_FragColor = vec4(mix(hazeColor(normalize(vP)), ${vec(LOOK.hills)}, ${tint.toFixed(2)} * (0.35 + 0.65 * up)), 1.0);
        }`,
    }));
    mesh.frustumCulled = false;
    mesh.renderOrder = -1;
    group.add(mesh);
  }
  return group;
}
