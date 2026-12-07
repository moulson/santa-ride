import type { Scene } from "@babylonjs/core/scene";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import type { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { SceneLoader } from "@babylonjs/core/Loading/sceneLoader";
import "@babylonjs/loaders/glTF";

const MODEL_DIR = "/assets/models/";
const BIKE_GLB = "bmw_gs_lean_draco.glb"; // lean BMW R 1300 GS, 9.7k tris
const SANTA_GLB = "santa_v2_meshopt.glb"; // Santa, 18-bone rig; ride clips are posed in bike space
const DEG = Math.PI / 180;
const WHEEL_R_FRONT = 0.345, WHEEL_R_REAR = 0.325; // metres (from the Blender build)
const MAX_STEER_DEG = 18;

/** Santa riding the GS, parented under the controller's visual node (which takes the lean roll). */
export class RiderModel {
  private wheelF?: TransformNode; private wheelR?: TransformNode; private steerNode?: TransformNode;
  private qF?: Quaternion; private qR?: Quaternion; private qS?: Quaternion;
  private spinF = 0; private spinR = 0;
  private ride?: AnimationGroup; private rideIdle?: AnimationGroup; private current?: AnimationGroup;
  private crash: AnimationGroup[] = [];
  crashed = false;

  static async load(scene: Scene, parent: TransformNode, shadows?: ShadowGenerator): Promise<RiderModel> {
    const r = new RiderModel();
    const [bike, santa] = await Promise.all([
      SceneLoader.ImportMeshAsync("", MODEL_DIR, BIKE_GLB, scene),
      SceneLoader.ImportMeshAsync("", MODEL_DIR, SANTA_GLB, scene),
    ]);
    // The glTF __root__ handedness flip leaves the bike facing -Z; the road runs +Z, so turn it round.
    const flip = new TransformNode("riderFacing", scene);
    flip.parent = parent; flip.rotation.y = Math.PI;
    for (const res of [bike, santa]) {
      res.meshes[0].parent = flip;
      res.meshes[0].name = res === bike ? "bike_gltf_root" : "santa_gltf_root";
      for (const m of res.meshes) {
        if (m.getTotalVertices() > 0) { shadows?.addShadowCaster(m); m.receiveShadows = true; }
        m.alwaysSelectAsActiveMesh = true; // skinned Santa leaves his bind-pose bounds
      }
    }
    const node = (n: string) => scene.getTransformNodeByName(n) ?? (scene.getMeshByName(n) as unknown as TransformNode | null) ?? undefined;
    r.wheelF = node("Wheel_Front"); r.wheelR = node("Wheel_Rear"); r.steerNode = node("Bike_Steer");
    for (const n of [r.wheelF, r.wheelR, r.steerNode]) if (n && !n.rotationQuaternion) n.rotationQuaternion = Quaternion.FromEulerVector(n.rotation);
    r.qF = r.wheelF?.rotationQuaternion?.clone(); r.qR = r.wheelR?.rotationQuaternion?.clone(); r.qS = r.steerNode?.rotationQuaternion?.clone();

    // Bike clips drive the wheels/steer nodes; we drive those procedurally instead, so keep only Santa's.
    bike.animationGroups.forEach((g) => g.stop());
    r.crash = bike.animationGroups.filter((g) => g.name === "Bike_Crash");
    santa.animationGroups.forEach((g) => g.stop());
    const sg = (n: string) => santa.animationGroups.find((g) => g.name === n);
    r.ride = sg("Santa_Ride"); r.rideIdle = sg("Santa_RideIdle");
    const sc = sg("Santa_Crash"); if (sc) r.crash.push(sc);
    r.play(r.rideIdle);
    return r;
  }

  private play(g?: AnimationGroup) {
    if (!g || g === this.current || this.crashed) return;
    this.current?.stop();
    g.start(true);
    this.current = g;
  }

  /** speed m/s, steer -1..1 (right +). rearLocked holds the rear wheel still (skids). */
  update(dt: number, speed: number, steer: number, rearLocked = false) {
    if (this.crashed) return;
    this.play(speed > 1 ? this.ride : this.rideIdle);
    this.spinF -= (speed / WHEEL_R_FRONT) * dt; if (!rearLocked) this.spinR -= (speed / WHEEL_R_REAR) * dt;
    // Node-local axes (glTF): X = axle, Y = steering axis (tilted 27deg rake in the rig).
    if (this.wheelF && this.qF) this.wheelF.rotationQuaternion = this.qF.multiply(Quaternion.RotationAxis(Vector3.Right(), this.spinF));
    if (this.wheelR && this.qR) this.wheelR.rotationQuaternion = this.qR.multiply(Quaternion.RotationAxis(Vector3.Right(), this.spinR));
    if (this.steerNode && this.qS) this.steerNode.rotationQuaternion = this.qS.multiply(Quaternion.RotationAxis(Vector3.Up(), -steer * MAX_STEER_DEG * DEG));
  }

  /** Restore ride pose after a crash so Retry can continue without reloading GLBs. */
  reset() {
    this.crash.forEach((g) => {
      g.stop();
      try { g.goToFrame(0); } catch { /* */ }
      try { (g as unknown as { reset?: () => void }).reset?.(); } catch { /* */ }
    });
    this.current?.stop();
    // Force play() to restart even if current was already rideIdle (crash leaves bones posed).
    this.current = undefined;
    this.crashed = false;
    this.spinF = 0;
    this.spinR = 0;
    if (this.wheelF && this.qF) this.wheelF.rotationQuaternion = this.qF.clone();
    if (this.wheelR && this.qR) this.wheelR.rotationQuaternion = this.qR.clone();
    if (this.steerNode && this.qS) this.steerNode.rotationQuaternion = this.qS.clone();
    if (import.meta.env.DEV) (window as unknown as { __riderCrashed?: boolean }).__riderCrashed = false;
    this.play(this.rideIdle);
    // Ensure the idle clip has applied frame 0 this tick.
    try { this.rideIdle?.goToFrame(0); } catch { /* */ }
  }

  playCrash() {
    this.current?.stop(); this.crashed = true;
    this.current = undefined;
    if (import.meta.env.DEV) (window as unknown as { __riderCrashed?: boolean }).__riderCrashed = true;
    this.crash.forEach((g) => g.start(false));
  }
}