import { Engine } from "@babylonjs/core/Engines/engine";
import { Scene } from "@babylonjs/core/scene";
import { Camera } from "@babylonjs/core/Cameras/camera";
import { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import "@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { ParticleSystem } from "@babylonjs/core/Particles/particleSystem";
import "@babylonjs/core/Particles/particleSystemComponent";
import { AnimationPropertiesOverride } from "@babylonjs/core/Animations/animationPropertiesOverride";
import { RiderModel } from "../game/riderModel";

const DEG = Math.PI / 180;
/**
 * Akira-style brake slide. Camera low on the road looking down it; the bike comes in from the
 * near right, broadside (nose screen-left), laid right over with its top tipped BACK toward the
 * camera (against travel), and slides away/left down the road, then rights itself.
 * Everything is one continuous function of t (no phase seams).
 */
const T_SLIDE = 2.0;           // position: cubic ease-out, velocity & accel reach 0 together at T_SLIDE
const T_RIGHT = 1.45;          // righting starts (overlaps the end of the slide)
const RIGHT_W = 6.0, RIGHT_Z = 0.72; // under-damped spring (rad/s, damping ratio): ~4% single overshoot
const T_SETTLED = T_RIGHT + 1.25;
export const START_ANIM_SECONDS = T_SETTLED;
const P0 = new Vector3(1.9, 0, 0.1), P1 = new Vector3(-0.35, 0, 2.3);  // near-right -> away-left
const YAW_SLIDE = -96, YAW_END = -152; // heading deg: -90 = nose screen-left, -180 = nose at camera
const LEAN_MAX = 62;           // deg, laid over against travel
const LEAN_SIGN = 1;           // sign chosen so the top tips toward the camera (-Z)
const SEAT_H = 0.8, SANTA_COUNTER = 0.45; // Santa keeps ~60% of the bike's lean
const REAR_LOCAL = new Vector3(0, 0.06, -0.76);

export interface StartScreen {
  scene: Scene;
  loaded: Promise<void>;
  skidDone: Promise<void>;
  dispose(): void;
}

const clamp01 = (u: number) => Math.max(0, Math.min(1, u));
const smooth = (u: number) => u * u * (3 - 2 * u);
/** Unit step response of an under-damped spring, 0 at tau<=0 with zero initial velocity. */
function spring(tau: number): number {
  if (tau <= 0) return 0;
  const wd = RIGHT_W * Math.sqrt(1 - RIGHT_Z * RIGHT_Z);
  return 1 - Math.exp(-RIGHT_Z * RIGHT_W * tau) * (Math.cos(wd * tau) + (RIGHT_Z / Math.sqrt(1 - RIGHT_Z * RIGHT_Z)) * Math.sin(wd * tau));
}

function skyTexture(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture("skyTex", { width: 256, height: 512 }, scene, false);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const g = ctx.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, "#070b26"); g.addColorStop(0.45, "#1b1f5c");
  g.addColorStop(0.75, "#6a1f4f"); g.addColorStop(0.92, "#c8423a"); g.addColorStop(1, "#f08a4b");
  ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 512);
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 90; i++) {
    const y = rnd() * 330, a = 0.35 + rnd() * 0.65 * (1 - y / 330);
    ctx.fillStyle = `rgba(255,255,255,${a.toFixed(2)})`;
    ctx.fillRect(rnd() * 256, y, rnd() < 0.15 ? 2 : 1, rnd() < 0.15 ? 2 : 1);
  }
  tex.update(); return tex;
}

function dotTexture(scene: Scene, name: string, inner: string, mid: string): DynamicTexture {
  const tex = new DynamicTexture(name, { width: 64, height: 64 }, scene, false);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 31);
  g.addColorStop(0, inner); g.addColorStop(0.5, mid); g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
  tex.hasAlpha = true; tex.update(); return tex;
}

export function createStartScreen(engine: Engine): StartScreen {
  const scene = new Scene(engine);
  // Crossfade Santa's ride -> idle clip switch instead of popping (this scene only).
  scene.animationPropertiesOverride = new AnimationPropertiesOverride();
  scene.animationPropertiesOverride.enableBlending = true;
  scene.animationPropertiesOverride.blendingSpeed = 0.04;
  const horizon = new Color3(0.42, 0.16, 0.3);
  scene.clearColor = new Color4(0.03, 0.04, 0.15, 1);
  scene.fogMode = Scene.FOGMODE_LINEAR; scene.fogColor = horizon; scene.fogStart = 14; scene.fogEnd = 60;

  const hemi = new HemisphericLight("hemi", new Vector3(0, 1, 0), scene);
  hemi.intensity = 0.6; hemi.diffuse = new Color3(0.6, 0.65, 1); hemi.groundColor = new Color3(0.3, 0.25, 0.35);
  const key = new DirectionalLight("key", new Vector3(0.4, -0.8, 0.5), scene);
  key.position = new Vector3(-6, 10, -6); key.intensity = 1.5; key.diffuse = new Color3(1, 0.85, 0.7);
  const rim = new DirectionalLight("rim", new Vector3(-0.3, -0.3, -1), scene);
  rim.intensity = 0.7; rim.diffuse = new Color3(1, 0.45, 0.35);
  const shadows = new ShadowGenerator(512, key);
  shadows.useBlurExponentialShadowMap = true; shadows.blurKernel = 8;

  const sky = CreatePlane("sky", { width: 260, height: 120 }, scene);
  sky.position.set(0, 28, 75);
  const skyMat = new StandardMaterial("skyMat", scene);
  skyMat.emissiveTexture = skyTexture(scene); skyMat.disableLighting = true; skyMat.fogEnabled = false;
  sky.material = skyMat;

  const flat = (name: string, c: Color3) => { const m = new StandardMaterial(name, scene); m.diffuseColor = c; m.specularColor = Color3.Black(); return m; };
  const snow = CreateGround("snow", { width: 200, height: 160 }, scene);
  snow.position.z = 70; snow.material = flat("snowMat", new Color3(0.36, 0.4, 0.58)); snow.receiveShadows = true;
  // Road runs straight away from the camera (+Z) to the horizon.
  const ROAD_W = 5.6, ROAD_L = 74;
  const road = CreateGround("road", { width: ROAD_W, height: ROAD_L }, scene);
  road.position.set(0, 0.005, ROAD_L / 2 - 3);
  road.material = flat("roadMat", new Color3(0.2, 0.21, 0.3)); road.receiveShadows = true;
  // Dashed centre line + white edge lines.
  const lineMat = flat("lineMat", new Color3(0.75, 0.78, 0.9));
  const dash = CreateGround("dash", { width: 0.16, height: 1.6 }, scene);
  dash.material = lineMat; dash.position.set(0, 0.01, 2.8);
  for (let i = 1; i < 22; i++) dash.createInstance("dash" + i).position.set(0, 0.01, 2.8 + i * 3.4);
  for (const sx of [-1, 1]) {
    const edge = CreateGround("edge" + sx, { width: 0.12, height: ROAD_L }, scene);
    edge.material = lineMat; edge.position.set(sx * (ROAD_W / 2 - 0.3), 0.01, ROAD_L / 2 - 3);
    // Snow bank along each side.
    const bank = CreateBox("bank" + sx, { width: 1.4, height: 0.45, depth: ROAD_L }, scene);
    bank.material = flat("bankMat" + sx, new Color3(0.55, 0.6, 0.78));
    bank.position.set(sx * (ROAD_W / 2 + 0.9), 0.1, ROAD_L / 2 - 3); bank.rotation.z = sx * 0.25;
  }

  // Pines lining both sides, receding.
  const pine = CreateCylinder("pine", { diameterTop: 0, diameterBottom: 2.2, height: 4.5, tessellation: 7 }, scene);
  pine.material = flat("pineMat", new Color3(0.05, 0.12, 0.12));
  let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  let n = 0;
  for (let z = 6; z < 66; z += 3.2) for (const sx of [-1, 1]) {
    const k = 0.9 + rnd() * 0.7;
    const p = n === 0 ? pine : pine.createInstance("pine" + n);
    p.position.set(sx * (ROAD_W / 2 + 3 + rnd() * 5), 2.25 * k, z + rnd() * 2); p.scaling.setAll(k); n++;
  }

  const root = new TransformNode("startBikeRoot", scene);
  const lean = new TransformNode("startBikeLean", scene);
  lean.parent = root;
  root.position.copyFrom(P0); root.rotation.y = YAW_SLIDE * DEG;
  root.setEnabled(false);

  // Low camera on the road, slightly right of centre, pitched up a touch so the bike sits lower-middle.
  const camBase = new Vector3(0.45, 1.45, -1.6);
  const cam = new UniversalCamera("startCam", camBase.clone(), scene);
  cam.fovMode = Camera.FOVMODE_HORIZONTAL_FIXED; cam.minZ = 0.1; cam.maxZ = 300;
  const baseFov = 62 * DEG, pushFov = 56 * DEG;
  cam.fov = baseFov;
  const camTarget = new Vector3(-0.2, 2.3, 8);
  cam.setTarget(camTarget);
  scene.activeCamera = cam;

  const smoke = new ParticleSystem("tyreSmoke", 200, scene);
  smoke.particleTexture = dotTexture(scene, "smokeTex", "rgba(255,255,255,0.9)", "rgba(240,240,245,0.45)");
  const emitPos = new Vector3().copyFrom(P0);
  smoke.emitter = emitPos;
  smoke.minEmitBox = new Vector3(-0.15, 0, -0.15); smoke.maxEmitBox = new Vector3(0.15, 0.1, 0.15);
  smoke.color1 = new Color4(0.95, 0.95, 1, 0.7); smoke.color2 = new Color4(0.8, 0.8, 0.88, 0.55);
  smoke.colorDead = new Color4(0.6, 0.6, 0.7, 0);
  smoke.minSize = 0.3; smoke.maxSize = 0.7; smoke.minLifeTime = 0.7; smoke.maxLifeTime = 1.4;
  smoke.addSizeGradient(0, 0.5); smoke.addSizeGradient(1, 2.4);
  smoke.direction1 = new Vector3(-0.5, 0.4, -0.5); smoke.direction2 = new Vector3(0.8, 1.0, 0.3);
  smoke.minEmitPower = 0.3; smoke.maxEmitPower = 1.0; smoke.gravity = new Vector3(0, 0.25, 0);
  smoke.minAngularSpeed = -1; smoke.maxAngularSpeed = 1;
  smoke.blendMode = ParticleSystem.BLENDMODE_STANDARD;
  smoke.emitRate = 0; smoke.start();

  // Cheap sparks: tiny additive dots thrown back off the grounded side.
  const sparks = new ParticleSystem("sparks", 120, scene);
  sparks.particleTexture = dotTexture(scene, "sparkTex", "rgba(255,255,220,1)", "rgba(255,200,80,0.6)");
  sparks.emitter = emitPos;
  sparks.minEmitBox = new Vector3(-0.1, 0, -0.1); sparks.maxEmitBox = new Vector3(0.1, 0.05, 0.1);
  sparks.color1 = new Color4(1, 0.95, 0.6, 1); sparks.color2 = new Color4(1, 0.7, 0.25, 1); sparks.colorDead = new Color4(1, 0.3, 0, 0);
  sparks.minSize = 0.03; sparks.maxSize = 0.07; sparks.minLifeTime = 0.15; sparks.maxLifeTime = 0.4;
  sparks.direction1 = new Vector3(0.5, 0.6, -2.5); sparks.direction2 = new Vector3(2.5, 1.6, -0.5);
  sparks.minEmitPower = 2; sparks.maxEmitPower = 4.5; sparks.gravity = new Vector3(0, -9, 0);
  sparks.blendMode = ParticleSystem.BLENDMODE_ADD;
  sparks.emitRate = 0; sparks.start();

  const skidMat = flat("skidMat", new Color3(0.02, 0.02, 0.03)); skidMat.alpha = 0.75;
  const skids: Mesh[] = [];
  let lastSkid: Vector3 | null = null;
  const dropSkid = (p: Vector3) => {
    if (lastSkid && Vector3.Distance(lastSkid, p) < 0.06) return;
    const from = lastSkid ?? p; lastSkid = p.clone();
    const len = Math.max(0.08, Vector3.Distance(from, p));
    const q = CreatePlane("skid", { width: 0.2, height: len + 0.06 }, scene);
    q.rotation.x = Math.PI / 2; q.rotation.y = Math.atan2(p.x - from.x, p.z - from.z);
    q.position.set((p.x + from.x) / 2, 0.012, (p.z + from.z) / 2);
    q.material = skidMat; q.isPickable = false; skids.push(q);
  };

  const qs = new URLSearchParams(location.search);
  const slow = import.meta.env.DEV ? Number(qs.get("startslow")) || 1 : 1;
  smoke.updateSpeed = 0.01 / slow; sparks.updateSpeed = 0.01 / slow;
  let rider: RiderModel | null = null;
  let resolveSkid!: () => void;
  const skidDone = new Promise<void>((r) => (resolveSkid = r));
  let t0 = -1, shook = false, settled = false, shake = 0, last = performance.now();

  // Santa counter-rolls about the seat so he stays upright-ish while the bike lays down (Akira look).
  let santaPivot: TransformNode | null = null;
  const loaded = RiderModel.load(scene, lean, shadows).then((r) => {
    const sr = scene.getMeshByName("santa_gltf_root");
    if (sr?.parent) {
      santaPivot = new TransformNode("santaCounterRoll", scene);
      santaPivot.parent = sr.parent; santaPivot.position.set(0, SEAT_H, 0);
      sr.parent = santaPivot; sr.position.y -= SEAT_H;
    }
    rider = r; root.setEnabled(true); t0 = performance.now();
  });
  loaded.catch((e) => { console.error("[start] rider load failed", e); resolveSkid(); });

  const obs = scene.onBeforeRenderObservable.add(() => {
    const now = performance.now();
    const dt = Math.min((now - last) / 1000, 0.1) / slow; last = now;
    if (!rider || t0 < 0) return;
    const t = (now - t0) / 1000 / slow;
    if (import.meta.env.DEV) (window as unknown as { __startT: number }).__startT = t;
    // Position: cubic ease-out along the slide line; velocity & acceleration both -> 0 at the stop.
    const u = clamp01(t / T_SLIDE);
    const s = 1 - (1 - u) ** 3;
    const speed = (3 * (1 - u) ** 2 / T_SLIDE) * Vector3.Distance(P0, P1);
    Vector3.LerpToRef(P0, P1, s, root.position);
    // Lean: rolls in quickly from a lighter lean at entry, then one spring rights lean + yaw together.
    const r = spring(t - T_RIGHT);
    const leanIn = 0.75 + 0.25 * smooth(clamp01(t / 0.5));
    const roll = LEAN_MAX * leanIn * (1 - r);
    const yaw = YAW_SLIDE + (YAW_END - YAW_SLIDE) * r;
    const bob = -0.03 * Math.sin(Math.PI * clamp01((t - T_RIGHT - 0.35) / 0.6)) ** 2; // suspension dip as weight lands
    const idle = settled ? 0.006 * Math.sin(now / 1000 * 2 * Math.PI * 9) : 0;
    root.rotation.y = yaw * DEG;
    lean.rotation.z = LEAN_SIGN * roll * DEG;
    if (santaPivot) santaPivot.rotation.z = -SANTA_COUNTER * LEAN_SIGN * roll * DEG; // pivot sits under the 180deg facing flip
    lean.position.y = bob + idle + 0.1 * Math.abs(Math.sin(roll * DEG));
    const sliding = u < 0.97;
    rider.update(dt, speed, sliding ? 0.9 : 0, sliding);

    const rear = Vector3.TransformCoordinates(REAR_LOCAL, lean.getWorldMatrix());
    emitPos.copyFrom(rear); emitPos.y = 0.08;
    const k = 1 - u;
    smoke.emitRate = sliding ? 260 * k + 30 : t < T_SETTLED ? 20 : 0;
    sparks.emitRate = roll > 35 && sliding ? 300 * k : 0;
    if (sliding) dropSkid(new Vector3(rear.x, 0, rear.z));

    if (!shook && u > 0.9) { shook = true; shake = 1; }
    if (t >= T_SETTLED && !settled) { settled = true; resolveSkid(); }
    const pushU = smooth(clamp01((t - T_SLIDE * 0.6) / 0.9));
    cam.fov = baseFov + (pushFov - baseFov) * pushU;
    shake *= Math.exp(-6 * dt);
    const sh = shake * 0.04;
    cam.position.set(camBase.x + (Math.random() - 0.5) * sh, camBase.y + (Math.random() - 0.5) * sh, camBase.z);
    cam.setTarget(camTarget);
  });

  return {
    scene, loaded, skidDone,
    dispose() {
      scene.onBeforeRenderObservable.remove(obs);
      smoke.stop(); sparks.stop(); skids.length = 0;
      scene.dispose();
    },
  };
}
