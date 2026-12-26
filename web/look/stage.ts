import '@fontsource-variable/saira';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { createGround } from './ground.ts';
import { Sharpness } from './sharpness.ts';
import { createMountains, createSky, installHaze, SUN } from './sky.ts';
import { cheer, createStadium, wind } from './stadium.ts';
import { createVillage } from './village.ts';

/** Most pixels to draw per picture. Beyond this, extra sharpness costs more than it shows. */
const MAX_PIXELS = 2.6e6;

/** Draws one or two views side by side with smooth edges, then passes on a plain picture for the cheap effects. */
class ScenePass extends Pass {
  cameras: THREE.PerspectiveCamera[] = [];
  shadowsPerView = false;
  private readonly smooth = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  private readonly copy = new FullScreenQuad(new THREE.MeshBasicMaterial({ map: this.smooth.texture, toneMapped: false, fog: false, depthTest: false, depthWrite: false }));
  private readonly scene: THREE.Scene;

  constructor(scene: THREE.Scene) {
    super();
    this.scene = scene;
    this.needsSwap = false;
  }
  override setSize(width: number, height: number): void { this.smooth.setSize(width, height); }

  override render(renderer: THREE.WebGLRenderer, _write: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget): void {
    const { width, height } = this.smooth, part = width / this.cameras.length;
    renderer.setRenderTarget(this.smooth);
    renderer.clear();
    this.cameras.forEach((camera, i) => {
      // The shadows are usually the same for every view, so draw them once.
      if (i === 0 || this.shadowsPerView) renderer.shadowMap.needsUpdate = true;
      this.smooth.viewport.set(i * part, 0, part, height);
      this.smooth.scissor.set(i * part, 0, part, height);
      this.smooth.scissorTest = true;
      renderer.setRenderTarget(this.smooth);
      renderer.render(this.scene, camera);
    });
    this.smooth.viewport.set(0, 0, width, height);
    this.smooth.scissorTest = false;
    renderer.setRenderTarget(read);
    this.copy.render(renderer);
  }
}

/** Darkens the corners of each view and enriches the colours slightly. */
const GRADE = {
  uniforms: { tDiffuse: { value: null }, views: { value: 1 } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float views; varying vec2 vUv;
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      vec2 p = vec2(fract(vUv.x * views), vUv.y) - 0.5;
      c *= 1.0 - smoothstep(0.2, 0.8, dot(p, p) * 1.6) * 0.42;
      float grey = dot(c, vec3(0.2126, 0.7152, 0.0722));
      gl_FragColor = vec4(max(mix(vec3(grey), c, 1.07), 0.0), 1.0);
    }`,
};

/** The stadium at golden hour. One is shared by every page, since building it takes a moment. */
export class Stage {
  readonly scene = new THREE.Scene();
  readonly canvas = document.createElement('canvas');
  readonly renderer: THREE.WebGLRenderer;
  private readonly composer: EffectComposer;
  private readonly views: ScenePass;
  private readonly grade = new ShaderPass(GRADE);
  private readonly sharpness = new Sharpness();
  private readonly sky = createSky();
  private readonly hills = createMountains();
  private size = { width: 0, height: 0 };
  private last = 0;
  private excitement = 0;

  constructor() {
    installHaze();
    this.canvas.className = 'stage';
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.92;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.autoUpdate = false;
    const { scene } = this;
    scene.fog = new THREE.FogExp2(0xffffff, 0.0044);

    const skyOnly = new THREE.Scene(), pmrem = new THREE.PMREMGenerator(this.renderer);
    skyOnly.add(this.sky);
    scene.environment = pmrem.fromScene(skyOnly, 0.01, 0.1, 1000).texture;
    scene.environmentIntensity = 0.75;
    pmrem.dispose();

    const sun = new THREE.DirectionalLight(0xffcf9a, 4.6);
    sun.position.copy(SUN).multiplyScalar(60);
    sun.castShadow = true;
    sun.shadow.mapSize.set(3072, 3072);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
    sun.shadow.radius = 2.2;
    Object.assign(sun.shadow.camera, { left: -29, right: 29, top: 20, bottom: -20, near: 10, far: 110 });
    const above = new THREE.HemisphereLight(0xc6d6f2, 0xa8765a, 0.9);
    scene.add(sun, sun.target, above, this.sky, this.hills, createGround(), createStadium(), createVillage());

    this.composer = new EffectComposer(this.renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false }));
    this.views = new ScenePass(scene);
    this.composer.addPass(this.views);
    const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.22, 0.5, 1.0), setBloomSize = bloom.setSize.bind(bloom);
    bloom.setSize = (w, h) => setBloomSize(w / 2, h / 2); // A glow is soft anyway.
    this.composer.addPass(bloom);
    this.composer.addPass(this.grade);
    this.composer.addPass(new OutputPass());
  }

  /** For when the players can't see each other. */
  set shadowsPerView(apart: boolean) { this.views.shadowsPerView = apart; }

  /** Puts the picture into a page, behind whatever else is there. */
  attach(host: HTMLElement): void { if (this.canvas.parentElement !== host) host.prepend(this.canvas); }

  /** Makes the crowd jump and clap for a while. 1 is a match won. */
  excite(amount: number): void { this.excitement = Math.max(this.excitement, amount); }

  render(now: number, cameras: THREE.PerspectiveCamera[]): void {
    const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    wind.value = now / 1000;
    this.excitement = Math.max(0, this.excitement - dt * 0.35);
    cheer.value += (this.excitement - cheer.value) * Math.min(1, dt * 6);

    const { clientWidth: width, clientHeight: height } = this.canvas;
    if (!width || !height) return;
    if (this.sharpness.update(dt) || width !== this.size.width || height !== this.size.height) {
      this.size = { width, height };
      const ratio = Math.min(devicePixelRatio, Math.sqrt(MAX_PIXELS / (width * height))) * this.sharpness.value;
      this.renderer.setPixelRatio(ratio);
      this.renderer.setSize(width, height, false);
      this.composer.setPixelRatio(ratio);
      this.composer.setSize(width, height);
    }
    for (const camera of cameras) {
      camera.aspect = width / cameras.length / height;
      camera.updateProjectionMatrix();
    }
    this.views.cameras = cameras;
    this.grade.uniforms.views.value = cameras.length;
    this.composer.render(dt);
  }
}
