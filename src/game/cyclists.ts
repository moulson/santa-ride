import type { Scene } from "@babylonjs/core/scene";
import type { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import type { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { AssetContainer } from "@babylonjs/core/assetContainer";
import { SceneLoader } from "@babylonjs/core/Loading/sceneLoader";
import "@babylonjs/loaders/glTF";
import { DRIVE, DIFFICULTY, spawnIntervalAt, maxAliveAt } from "./config";
import { attachCyclistFaceBillboard, updateCyclistFaceBillboard, type FaceRig } from "./faceSwap";

const MODEL_DIR = "/assets/models/";
/** meshopt+webp like santa_v2_meshopt.glb — needs Babylon CDN meshopt decoder online. */
const CYCLIST_GLB = "cyclist.glb";
/** Whole-rig arcade scale (body + bike). */
const CYCLIST_SCALE = 1.5;
/** Extra scale on the face disc relative to the (already scaled) head. */
/** World-space plane size in metres (readable at ~30m on a phone). */
const FACE_PLANE = 0.58;

/** World-space oncoming speed (m/s). Closing rate ≈ bike.speed + this. */
const ONCOMING_SPEED = 6.5;
const HIT_X = 0.95; // tight to silhouette; near misses that clear the bike should not hit
const HIT_Z = 2.5;
const RECYCLE_BEHIND = 12;

/** Crash: slow playback + damp Root translation so they tumble near the impact, not past the lens. */
const CRASH_SPEED = 0.42;
const CRASH_DISP_SCALE = 0.38;
const CRASH_HOLD_S = 3.4 / CRASH_SPEED + 0.8;

interface CyclistInstance {
  root: TransformNode;
  gltfRoot: AbstractMesh;
  crashRoot?: TransformNode;
  faceRig?: FaceRig | null;
  ride?: AnimationGroup;
  crash?: AnimationGroup;
  idle?: AnimationGroup;
  face: number;
  x: number;
  z: number;
  state: "ride" | "crash" | "dead";
  crashT: number;
  prevZ: number;
  dispose: () => void;
}

export type BikeSnapshot = { x: number; distance: number; speed: number };

/**
 * Oncoming cyclists: spawn ahead in a random lane, ride straight toward the camera
 * (no lateral move), collide → Santa crash + Cyclist_Crash, then recycle.
 * Dev: ?cyclists=fast, ?cycleshot, ?cyclistfaces=sweep, ?cyclisthit.
 */
export class CyclistField {
  private container: AssetContainer;
  private scene: Scene;
  private shadows?: ShadowGenerator;
  private alive: CyclistInstance[] = [];
  private spawnIn = 0.5;
  private lastFace = -1;
  private seq = 0;
  private hit = false;
  private fast: boolean;
  private freezeShot: boolean;
  private freezeArmed = false;
  private faceSweep: number | null = null;
  private centerHit = false;

  private constructor(scene: Scene, container: AssetContainer, shadows?: ShadowGenerator) {
    this.scene = scene;
    this.container = container;
    this.shadows = shadows;
    const q = new URLSearchParams(location.search);
    this.fast = q.get("cyclists") === "fast";
    this.freezeShot = q.has("cycleshot");
    this.centerHit = q.has("cyclisthit");
    const faces = q.get("cyclistfaces");
    if (faces === "sweep") this.faceSweep = 0;
  }

  static async load(scene: Scene, shadows?: ShadowGenerator): Promise<CyclistField> {
    const container = await SceneLoader.LoadAssetContainerAsync(MODEL_DIR, CYCLIST_GLB, scene);
    return new CyclistField(scene, container, shadows);
  }

  get hitSanta() {
    return this.hit;
  }

  get frozen() {
    return this.freezeArmed;
  }

  get count() {
    return this.alive.length;
  }

  private pickFace(): number {
    if (this.faceSweep !== null) {
      const i = this.faceSweep % 10;
      this.faceSweep++;
      return i;
    }
    let f = Math.floor(Math.random() * 10);
    if (f === this.lastFace) f = (f + 1 + Math.floor(Math.random() * 9)) % 10;
    this.lastFace = f;
    return f;
  }

  private pickLaneX(): number {
    if (this.centerHit) return 0;
    const lanes = 5;
    const i = Math.floor(Math.random() * lanes);
    // Leave a little more edge room for the larger rig.
    const half = DRIVE.roadHalfWidth - 0.45;
    return -half + (i / (lanes - 1)) * 2 * half;
  }

  private findCrashRoot(gltfRoot: AbstractMesh): TransformNode | undefined {
    const nodes = [gltfRoot, ...gltfRoot.getChildTransformNodes(false)];
    return nodes.find(
      (n) => n.name === "Root" || n.name.endsWith(".Root") || /(^|__)Root(__|$)/.test(n.name) || n.name.includes("Root__"),
    );
  }

  private spawn(bike: BikeSnapshot) {
    const cap = maxAliveAt(bike.distance);
    if (this.alive.length >= cap || this.hit) return;
    const id = this.seq++;
    const inst = this.container.instantiateModelsToScene(
      (name) => `${name}__c${id}`,
      false,
      { doNotInstantiate: true },
    );
    const gltfRoot = inst.rootNodes[0] as AbstractMesh;
    if (!gltfRoot) {
      inst.dispose();
      return;
    }
    const root = new TransformNode(`cyclist_${id}`, this.scene);
    gltfRoot.parent = root;
    root.scaling.setAll(CYCLIST_SCALE);
    // Undo glTF __root__ Z-flip so yaw behaves normally, then face the camera (-Z).
    gltfRoot.scaling.z *= -1;
    root.rotation.y = Math.PI;

    const faceIdx = this.pickFace();
    const faceRig = attachCyclistFaceBillboard(this.scene, gltfRoot, faceIdx, FACE_PLANE);

    for (const m of gltfRoot.getChildMeshes(false)) {
      if (m.name.includes("Cyclist_Face")) {
        m.isVisible = false;
        m.setEnabled(false);
        continue;
      }
      if (m.getTotalVertices() > 0) {
        this.shadows?.addShadowCaster(m);
        m.receiveShadows = true;
      }
      m.alwaysSelectAsActiveMesh = true;
    }

    const findAnim = (n: string) =>
      inst.animationGroups.find((g) => g.name === n || g.name.endsWith(n) || g.name.includes(n));
    const ride = findAnim("Cyclist_Ride");
    const crash = findAnim("Cyclist_Crash");
    const idle = findAnim("Cyclist_Idle");
    inst.animationGroups.forEach((g) => g.stop());
    ride?.start(true);

    const x = this.pickLaneX();
    // Scale spawn distance with current bike speed so closing time stays roughly constant.
    const baseMin = this.fast ? DIFFICULTY.spawnAheadFastMin : DIFFICULTY.spawnAheadMin;
    const baseMax = this.fast ? DIFFICULTY.spawnAheadFastMax : DIFFICULTY.spawnAheadMax;
    const closing0 = DRIVE.cruiseSpeed + ONCOMING_SPEED;
    const closing = Math.max(closing0, bike.speed + ONCOMING_SPEED);
    const scale = closing / closing0;
    const amin = baseMin * scale;
    const amax = baseMax * scale;
    const ahead = amin + Math.random() * (amax - amin);
    const z = bike.distance + ahead;
    root.position.set(x, 0, z);

    const entry: CyclistInstance = {
      root,
      gltfRoot,
      crashRoot: this.findCrashRoot(gltfRoot),
      faceRig,
      ride,
      crash,
      idle,
      face: faceIdx,
      x,
      z,
      state: "ride",
      crashT: 0,
      prevZ: z,
      dispose: () => {
        ride?.stop();
        crash?.stop();
        idle?.stop();
        faceRig?.board.dispose();
        inst.dispose();
        root.dispose();
      },
    };
    this.alive.push(entry);
  }

  private recycle(c: CyclistInstance) {
    const i = this.alive.indexOf(c);
    if (i >= 0) this.alive.splice(i, 1);
    c.dispose();
  }

  private beginCrash(c: CyclistInstance, onHit: () => void) {
    if (this.hit) return;
    this.hit = true;
    c.state = "crash";
    c.crashT = 0;
    c.ride?.stop();
    if (c.crash) {
      c.crash.speedRatio = CRASH_SPEED;
      c.crash.start(false);
    }
    // Billboard stays parented to Head through the tumble.
    for (const o of this.alive) {
      if (o === c) continue;
      o.ride?.pause();
      o.state = "dead";
    }
    onHit();
  }

  update(dt: number, bike: BikeSnapshot, onHit: () => void) {
    // Faces always track the camera (including ?cycleshot freeze).
    for (const c of this.alive) {
      if (c.faceRig) updateCyclistFaceBillboard(c.faceRig, this.scene, CYCLIST_SCALE);
    }
    if (this.freezeShot && this.freezeArmed) return;

    if (!this.hit) {
      this.spawnIn -= dt;
      const cap = maxAliveAt(bike.distance);
      if (this.spawnIn <= 0 && this.alive.length < cap) {
        this.spawn(bike);
        if (this.fast) {
          this.spawnIn = 0.35 + Math.random() * 0.35;
        } else {
          const { lo, hi } = spawnIntervalAt(bike.distance);
          this.spawnIn = lo + Math.random() * (hi - lo);
        }
      }
    }

    for (const c of [...this.alive]) {
      if (c.state === "ride") {
        c.prevZ = c.z;
        c.z -= ONCOMING_SPEED * dt;
        c.root.position.z = c.z;
        c.root.position.x = c.x;
        if (c.z < bike.distance - RECYCLE_BEHIND) {
          this.recycle(c);
          continue;
        }
        if (!this.hit) {
          const dx = c.x - bike.x;
          const dzNow = c.z - bike.distance;
          const dzPrev = c.prevZ - (bike.distance - bike.speed * dt);
          const crossed = dzPrev > 0 && dzNow <= HIT_Z && dzNow > -HIT_Z * 0.45;
          if (Math.abs(dx) < HIT_X && (Math.abs(dzNow) < HIT_Z || crossed)) this.beginCrash(c, onHit);
        }
      } else if (c.state === "crash") {
        c.crashT += dt;
        c.root.position.z = c.z;
        c.root.position.x = c.x;
        // Anim has already written Root translation this frame; shrink flight distance.
        if (c.crashRoot) {
          c.crashRoot.position.x *= CRASH_DISP_SCALE;
          c.crashRoot.position.y *= CRASH_DISP_SCALE;
          c.crashRoot.position.z *= CRASH_DISP_SCALE;
        }
        if (c.crashT >= CRASH_HOLD_S) {
          for (const o of [...this.alive]) this.recycle(o);
          break;
        }
      }
    }

    if (this.freezeShot && !this.freezeArmed && this.alive.length >= 3) {
      this.freezeArmed = true;
    }
  }

  /** Clear live instances and spawn state for a Retry without reloading assets. */
  reset() {
    for (const c of this.alive) c.dispose();
    this.alive.length = 0;
    this.hit = false;
    this.spawnIn = 0.8;
    this.lastFace = -1;
    this.seq = 0;
    this.freezeArmed = false;
  }

  dispose() {
    for (const c of this.alive) c.dispose();
    this.alive.length = 0;
    this.container.dispose();
  }
}
