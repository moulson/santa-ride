import type { Scene } from "@babylonjs/core/scene";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateDisc } from "@babylonjs/core/Meshes/Builders/discBuilder";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { ParticleSystem } from "@babylonjs/core/Particles/particleSystem";
import "@babylonjs/core/Particles/particleSystemComponent";
import type { PointLight } from "@babylonjs/core/Lights/pointLight";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";

/** Soft round sprite shared by every particle system here. */
function softTex(scene: Scene, name: string, hard = false): DynamicTexture {
  const t = new DynamicTexture(name, { width: 64, height: 64 }, scene, false);
  const c = t.getContext() as CanvasRenderingContext2D;
  const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(hard ? 0.55 : 0.25, hard ? "rgba(255,255,255,.9)" : "rgba(255,255,255,.55)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  c.fillStyle = g; c.fillRect(0, 0, 64, 64);
  t.hasAlpha = true; t.update();
  return t;
}

function scorchTex(scene: Scene): DynamicTexture {
  const t = new DynamicTexture("crashScorchTex", { width: 256, height: 256 }, scene, true);
  const c = t.getContext() as CanvasRenderingContext2D;
  const g = c.createRadialGradient(128, 128, 8, 128, 128, 128);
  g.addColorStop(0, "rgba(12,8,6,.95)"); g.addColorStop(0.45, "rgba(30,20,14,.85)");
  g.addColorStop(0.75, "rgba(60,44,30,.45)"); g.addColorStop(1, "rgba(60,44,30,0)");
  c.fillStyle = g; c.fillRect(0, 0, 256, 256);
  // radial streaks of thrown earth
  let s = 77; const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  c.strokeStyle = "rgba(25,16,10,.55)"; c.lineCap = "round";
  for (let i = 0; i < 26; i++) {
    const a = rnd() * Math.PI * 2, r0 = 40 + rnd() * 30, r1 = 90 + rnd() * 36;
    c.lineWidth = 3 + rnd() * 7; c.beginPath();
    c.moveTo(128 + Math.cos(a) * r0, 128 + Math.sin(a) * r0); c.lineTo(128 + Math.cos(a) * r1, 128 + Math.sin(a) * r1); c.stroke();
  }
  t.hasAlpha = true; t.update();
  return t;
}

/** One noise value per axis for the camera shake (smooth, no per-frame randomness). */
export function shakeOffset(t: number, amp: number, out: Vector3): Vector3 {
  out.set(
    (Math.sin(t * 37.1) * 0.6 + Math.sin(t * 61.7 + 1.3) * 0.4) * amp,
    (Math.sin(t * 43.3 + 2.1) * 0.6 + Math.sin(t * 71.9) * 0.4) * amp,
    (Math.sin(t * 29.7 + 0.7) * 0.6 + Math.sin(t * 53.1 + 2.9) * 0.4) * amp * 0.6,
  );
  return out;
}

interface Debris { m: Mesh | InstancedMesh; v: Vector3; w: Vector3; rest: boolean; ground: number }

/**
 * Smoke trail + sparks behind the falling sleigh, and the impact: flash, snow/earth burst, flying presents and planks,
 * scorch/crater and skid marks, lingering smoke and settling snow. Light budget: borrows the garage bulb for the flash.
 */
export class CrashFx {
  private soft: DynamicTexture;
  private trailSmoke: ParticleSystem;
  private sparks: ParticleSystem;
  private systems: ParticleSystem[] = [];
  private debris: Debris[] = [];
  private decals: Mesh[] = [];
  private flashEl: HTMLDivElement;
  private impactT = -1;
  private flashLight?: PointLight;
  private trailOn = false;
  readonly shake = new Vector3();
  private shakeAmp = 0;

  constructor(private scene: Scene) {
    this.soft = softTex(scene, "crashSoftTex");
    this.trailSmoke = new ParticleSystem("sleighSmokeTrail", 420, scene);
    const ts = this.trailSmoke;
    ts.particleTexture = this.soft; ts.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    ts.minLifeTime = 1.6; ts.maxLifeTime = 2.6; ts.emitRate = 140;
    ts.minSize = 0.5; ts.maxSize = 1.1; ts.addSizeGradient(0, 0.6); ts.addSizeGradient(1, 3.2);
    ts.color1 = new Color4(0.22, 0.22, 0.24, 0.75); ts.color2 = new Color4(0.38, 0.36, 0.36, 0.6); ts.colorDead = new Color4(0.3, 0.3, 0.32, 0);
    ts.minEmitPower = 0.2; ts.maxEmitPower = 0.8; ts.gravity = new Vector3(0, 0.6, 0);
    ts.direction1 = new Vector3(-0.4, 0.2, -0.4); ts.direction2 = new Vector3(0.4, 0.6, 0.4);
    ts.minEmitBox = new Vector3(-0.4, 0, -0.4); ts.maxEmitBox = new Vector3(0.4, 0.3, 0.4);
    ts.isLocal = false;
    this.sparks = new ParticleSystem("sleighSparks", 160, scene);
    const sp = this.sparks;
    sp.particleTexture = softTex(scene, "crashSparkTex", true); sp.blendMode = ParticleSystem.BLENDMODE_ADD;
    sp.minLifeTime = 0.25; sp.maxLifeTime = 0.7; sp.emitRate = 110;
    sp.minSize = 0.06; sp.maxSize = 0.16;
    sp.color1 = new Color4(1, 0.8, 0.35, 1); sp.color2 = new Color4(1, 0.45, 0.1, 1); sp.colorDead = new Color4(0.6, 0.1, 0, 0);
    sp.minEmitPower = 3; sp.maxEmitPower = 8; sp.gravity = new Vector3(0, -9, 0);
    sp.direction1 = new Vector3(-1, 0.2, -1); sp.direction2 = new Vector3(1, 1.2, 1);
    sp.updateSpeed = 0.016;
    this.systems.push(ts, sp);
    this.flashEl = document.createElement("div");
    this.flashEl.style.cssText = "position:fixed;inset:0;background:#fff3d6;opacity:0;pointer-events:none;z-index:6;mix-blend-mode:screen";
    document.body.appendChild(this.flashEl);
  }

  /** Smoke + sparks follow `emitter` (world space trail). */
  startTrail(emitter: TransformNode) {
    if (this.trailOn) return;
    this.trailOn = true;
    this.trailSmoke.emitter = emitter as unknown as Vector3; this.sparks.emitter = emitter as unknown as Vector3;
    this.trailSmoke.start(); this.sparks.start();
  }
  stopTrail() {
    if (!this.trailOn) return;
    this.trailOn = false; this.trailSmoke.stop(); this.sparks.stop();
  }

  /** Impact at `p` (ground point), sleigh travelling along `dir` (unit xz). */
  impact(p: Vector3, dir: Vector3, groundY: number, light?: PointLight) {
    if (this.impactT >= 0) return;
    this.impactT = 0;
    this.stopTrail();
    const scene = this.scene;
    this.shakeAmp = 0.55;
    // flash light (borrowed bulb: no extra light in the scene)
    if (light) {
      this.flashLight = light;
      light.position.set(p.x, groundY + 2.2, p.z); light.diffuse = new Color3(1, 0.7, 0.4); light.range = 22; light.intensity = 6;
    }
    // snow + earth burst
    const burst = (name: string, n: number, c1: Color4, c2: Color4, size: [number, number], power: [number, number], life: [number, number], grav: number, add = false) => {
      const ps = new ParticleSystem(name, n, scene);
      ps.particleTexture = this.soft; ps.blendMode = add ? ParticleSystem.BLENDMODE_ADD : ParticleSystem.BLENDMODE_STANDARD;
      ps.emitter = new Vector3(p.x, groundY + 0.3, p.z);
      ps.minEmitBox = new Vector3(-1, 0, -1); ps.maxEmitBox = new Vector3(1, 0.4, 1);
      ps.direction1 = new Vector3(-1, 1.6, -1); ps.direction2 = new Vector3(1, 3.2, 1);
      ps.minEmitPower = power[0]; ps.maxEmitPower = power[1];
      ps.minLifeTime = life[0]; ps.maxLifeTime = life[1]; ps.minSize = size[0]; ps.maxSize = size[1];
      ps.color1 = c1; ps.color2 = c2; ps.colorDead = new Color4(c2.r, c2.g, c2.b, 0);
      ps.gravity = new Vector3(0, grav, 0); ps.manualEmitCount = n; ps.targetStopDuration = life[1] + 0.2;
      ps.disposeOnStop = false; ps.start();
      this.systems.push(ps);
      return ps;
    };
    burst("crashSnowBurst", 260, new Color4(0.95, 0.97, 1, 0.95), new Color4(0.85, 0.9, 1, 0.8), [0.35, 1.0], [3, 9], [0.9, 2.2], -6);
    burst("crashEarthBurst", 150, new Color4(0.26, 0.18, 0.11, 1), new Color4(0.16, 0.11, 0.07, 1), [0.12, 0.32], [5, 12], [0.7, 1.6], -14);
    burst("crashFireBall", 40, new Color4(1, 0.8, 0.45, 0.9), new Color4(1, 0.35, 0.08, 0.6), [1.2, 2.6], [0.5, 2.5], [0.25, 0.55], 1, true);
    // lingering smoke + settling snow drift
    const smoke = new ParticleSystem("crashSmoke", 220, scene);
    smoke.particleTexture = this.soft; smoke.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    smoke.emitter = new Vector3(p.x, groundY + 0.6, p.z - 0.8);
    smoke.minEmitBox = new Vector3(-0.9, 0, -0.9); smoke.maxEmitBox = new Vector3(0.9, 0.3, 0.9);
    smoke.direction1 = new Vector3(-0.25, 1, -0.25); smoke.direction2 = new Vector3(0.35, 1.4, 0.35);
    smoke.minEmitPower = 0.4; smoke.maxEmitPower = 1.0; smoke.minLifeTime = 3.5; smoke.maxLifeTime = 5.5;
    smoke.minSize = 0.8; smoke.maxSize = 1.6; smoke.addSizeGradient(0, 0.8); smoke.addSizeGradient(1, 4.5);
    smoke.color1 = new Color4(0.3, 0.3, 0.32, 0.36); smoke.color2 = new Color4(0.45, 0.45, 0.47, 0.26); smoke.colorDead = new Color4(0.4, 0.4, 0.42, 0);
    smoke.emitRate = 24; smoke.gravity = new Vector3(0.2, 0.3, -0.35); smoke.start();
    this.systems.push(smoke);
    const drift = new ParticleSystem("crashSnowDrift", 260, scene);
    drift.particleTexture = this.soft; drift.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    drift.emitter = new Vector3(p.x, groundY + 5.5, p.z);
    drift.minEmitBox = new Vector3(-4, -1.5, -4); drift.maxEmitBox = new Vector3(4, 2, 4);
    drift.direction1 = new Vector3(-0.3, -0.4, -0.3); drift.direction2 = new Vector3(0.3, -0.1, 0.3);
    drift.minEmitPower = 0.2; drift.maxEmitPower = 0.6; drift.minLifeTime = 2.5; drift.maxLifeTime = 4;
    drift.minSize = 0.05; drift.maxSize = 0.14; drift.color1 = new Color4(1, 1, 1, 0.95); drift.color2 = new Color4(0.85, 0.9, 1, 0.85);
    drift.colorDead = new Color4(1, 1, 1, 0); drift.emitRate = 120; drift.gravity = new Vector3(0, -0.8, 0); drift.targetStopDuration = 3.2;
    drift.start();
    this.systems.push(drift);
    (smoke as ParticleSystem & { __stopAt?: number }).__stopAt = 9;

    // scorch / crater + two skid gouges back along the approach
    const sm = new StandardMaterial("crashScorchMat", scene);
    sm.diffuseTexture = scorchTex(scene); sm.diffuseTexture.hasAlpha = true; sm.useAlphaFromDiffuseTexture = true;
    sm.specularColor = Color3.Black(); sm.zOffset = -4; sm.backFaceCulling = false;
    const disc = CreateDisc("crashScorch", { radius: 2.9, tessellation: 20 }, scene);
    disc.rotation.x = Math.PI / 2; disc.position.set(p.x, groundY + 0.035, p.z); disc.material = sm; disc.receiveShadows = true;
    this.decals.push(disc);
    const gm = new StandardMaterial("crashGougeMat", scene);
    gm.diffuseColor = new Color3(0.13, 0.09, 0.06); gm.specularColor = Color3.Black(); gm.alpha = 0.85; gm.zOffset = -3;
    const yaw = Math.atan2(dir.x, dir.z);
    for (const s of [-0.62, 0.62]) {
      const g = CreateGround("crashGouge", { width: 0.32, height: 5.5 }, scene);
      g.rotation.y = yaw;
      const rx = Math.cos(yaw) * s, rz = -Math.sin(yaw) * s;
      g.position.set(p.x - dir.x * 3.0 + rx, groundY + 0.04, p.z - dir.z * 3.0 + rz);
      g.material = gm; this.decals.push(g);
    }
    // crater rim: lumps of earth and snow pushed out
    const lumpE = new StandardMaterial("crashLumpEarth", scene); lumpE.diffuseColor = new Color3(0.24, 0.17, 0.11); lumpE.specularColor = Color3.Black();
    const lumpS = new StandardMaterial("crashLumpSnow", scene); lumpS.diffuseColor = new Color3(0.86, 0.9, 0.98); lumpS.specularColor = Color3.Black();
    const le = CreateSphere("crashLumpE", { diameter: 1, segments: 4 }, scene); le.material = lumpE;
    const ls = CreateSphere("crashLumpS", { diameter: 1, segments: 4 }, scene); ls.material = lumpS;
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + Math.sin(i * 7.3) * 0.2, r = 2.3 + Math.sin(i * 3.1) * 0.35;
      const src = i % 3 === 0 ? ls : le;
      const m = i < 2 ? src : src.createInstance("crashLump" + i);
      const sz = 0.28 + (Math.sin(i * 5.7) * 0.5 + 0.5) * 0.3;
      m.scaling.set(sz * 1.5, sz * 0.32, sz);
      m.rotation.y = a;
      m.position.set(p.x + Math.cos(a) * r, groundY + sz * 0.04, p.z + Math.sin(a) * r);
      this.decals.push(m as Mesh);
    }
    // presents + broken planks flung out (mostly away from the garage side, which Santa walks to)
    const cols = [new Color3(0.8, 0.1, 0.12), new Color3(0.1, 0.55, 0.22), new Color3(0.95, 0.75, 0.2), new Color3(0.2, 0.35, 0.8)];
    const srcs = cols.map((c, i) => {
      const m = new StandardMaterial("crashGiftMat" + i, scene); m.diffuseColor = c; m.specularColor = new Color3(0.2, 0.2, 0.2); m.emissiveColor = c.scale(0.12);
      const b = CreateBox("crashGift" + i, { size: 1 }, scene); b.material = m; b.setEnabled(false); return b;
    });
    const wood = new StandardMaterial("crashPlankMat", scene); wood.diffuseColor = new Color3(0.42, 0.26, 0.13); wood.specularColor = Color3.Black();
    const plank = CreateBox("crashPlank", { width: 0.12, height: 0.05, depth: 0.9 }, scene); plank.material = wood; plank.setEnabled(false);
    this.decals.push(...srcs, plank);
    const side = new Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    for (let i = 0; i < 16; i++) {
      const isGift = i < 10;
      const src = isGift ? srcs[i % srcs.length] : plank;
      const m = src.createInstance("crashDebris" + i);
      const s = isGift ? 0.28 + (i % 3) * 0.08 : 1;
      m.scaling.setAll(s);
      m.position.set(p.x, groundY + 0.9, p.z);
      const a = (i / 16) * Math.PI * 2;
      const away = -1 + 2 * ((i * 7) % 16) / 15; // spread sideways
      const v = new Vector3(Math.cos(a) * 3 + side.x * away * 4 + dir.x * 5, 6 + (i % 4) * 1.6, Math.sin(a) * 3 + side.z * away * 4 + dir.z * 5);
      this.debris.push({ m, v, w: new Vector3(3 + i % 5, 4 - i % 3, 2 + i % 4), rest: false, ground: groundY + (isGift ? s * 0.5 : 0.03) });
    }
    this.flashEl.style.transition = "none"; this.flashEl.style.opacity = "0.95";
  }

  /** dt = real seconds; k = cutscene time scale (slow-mo/hit-pause). */
  update(dt: number, k: number) {
    for (const ps of this.systems) ps.updateSpeed = 0.016 * Math.max(0.05, k);
    this.sparks.updateSpeed = 0.016 * Math.max(0.05, k);
    if (this.impactT < 0) return;
    this.impactT += dt * k;
    const t = this.impactT;
    // flash veil + light decay (real time, so the hit-pause holds the white frame)
    const op = Math.max(0, 0.95 * Math.exp(-t * 7));
    this.flashEl.style.opacity = op.toFixed(3);
    if (this.flashLight) {
      this.flashLight.intensity = 6 * Math.exp(-t * 4.5);
    }
    this.shakeAmp = 0.55 * Math.exp(-t * 2.6);
    shakeOffset(performance.now() / 1000, this.shakeAmp, this.shake);
    const sdt = dt * k;
    for (const d of this.debris) {
      if (d.rest) continue;
      d.v.y -= 15 * sdt;
      d.m.position.addInPlace(d.v.scale(sdt));
      d.m.rotation.addInPlace(d.w.scale(sdt));
      if (d.m.position.y <= d.ground) {
        d.m.position.y = d.ground;
        if (Math.abs(d.v.y) < 2.2) { d.rest = true; d.m.rotation.x = Math.round(d.m.rotation.x / (Math.PI / 2)) * (Math.PI / 2); d.m.rotation.z = Math.round(d.m.rotation.z / (Math.PI / 2)) * (Math.PI / 2); }
        else { d.v.y *= -0.32; d.v.x *= 0.5; d.v.z *= 0.5; d.w.scaleInPlace(0.4); }
      }
    }
    for (const ps of this.systems) {
      const stopAt = (ps as ParticleSystem & { __stopAt?: number }).__stopAt;
      if (stopAt !== undefined && t > stopAt && ps.isStarted()) ps.stop();
    }
  }

  get impacted() { return this.impactT >= 0; }
  /** Flash light done: hand the bulb back. */
  releaseLight(): PointLight | undefined { const l = this.flashLight; this.flashLight = undefined; return l; }

  dispose(keepDecals = false) {
    for (const ps of this.systems) { try { ps.stop(); ps.dispose(false); } catch { /* */ } }
    this.systems = [];
    this.soft.dispose();
    this.flashEl.remove();
    if (!keepDecals) {
      this.decals.forEach((m) => m.dispose());
      this.debris.forEach((d) => d.m.dispose());
    }
  }
}

