import type { Scene } from "@babylonjs/core/scene";
import { Scene as BabylonScene } from "@babylonjs/core/scene";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { LinesMesh } from "@babylonjs/core/Meshes/linesMesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreateLineSystem } from "@babylonjs/core/Meshes/Builders/linesBuilder";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import type { PointLight } from "@babylonjs/core/Lights/pointLight";
import { SceneLoader } from "@babylonjs/core/Loading/sceneLoader";
import type { AssetContainer } from "@babylonjs/core/assetContainer";
import "@babylonjs/loaders/glTF";
import { NIGHT, createGlow } from "../game/night";
import { buildCountryside, type Countryside } from "./countryside";
import { CrashFx, shakeOffset } from "./crashFx";

const MODEL_DIR = "/assets/models/";
const CESSNA_GLB = "cessna172_garys_draco.glb";
const REINDEER_GLB = "reindeer_draco.glb";

/**
 * Sky opening (before the existing crash): establishing flight past the moon, close on Santa, chase cam,
 * near miss with Cessna 172 G-ARYS, wake turbulence, dash warning light, harness snaps, death spiral.
 * The last part of the spiral replaces the old 3.6 s fall so the landing/bounce/climb-out timings are unchanged.
 *
 * Beat times (seconds from the tap, sky clock):
 */
export const SKY = {
  ESTABLISH: 0, CLOSE: 3.4, CHASE: 5.6, APPROACH: 7.8, PASS: 9.0, PASS_T: 9.35, WAKE: 9.9, DASH: 11.4, FACE: 12.6,
  SPIRAL_SHOT: 13.2, SNAP: 13.45, END: 15.0,
  /** old fall beat, now the end of the spiral: 0..3.6 s of the driveway intro clock */
  FALL: 3.6,
  SLOWMO: [9.2, 9.62] as const,
};
const V = 13;           // sleigh cruise speed m/s
const R0 = 26;          // spiral start radius around the crash point
const ALT0 = 46;        // spiral start height above the landing height
const PLANE_V = 32;     // Cessna speed at the near miss (m/s)
/** Along-track distance (m) in front of the pass at the moment sky_chase begins.
 *  Far enough to read as a horizon speck with blinking lights, inside a raised maxZ and the high-altitude fog. */
const CESSNA_START_DIST = 260;
const CESSNA_OFF = 13.0;
const CAM_MAXZ_SKY = 500;
const CAM_MAXZ = 300;

export interface SkyAssets { cessna: AbstractMesh[] | null; reindeer: AssetContainer | null }

/** Kick off as soon as the game scene exists so the intro does not wait on the tap. */
export function preloadSkyAssets(scene: Scene): Promise<SkyAssets> {
  const c = SceneLoader.ImportMeshAsync("", MODEL_DIR, CESSNA_GLB, scene)
    .then((r) => { r.meshes.forEach((m) => m.setEnabled(false)); r.meshes[0].setEnabled(false); r.animationGroups.forEach((g) => g.dispose()); return r.meshes; })
    .catch((e) => { console.warn("[sky] cessna failed", e); return null; });
  const d = SceneLoader.LoadAssetContainerAsync(MODEL_DIR, REINDEER_GLB, scene)
    .catch((e) => { console.warn("[sky] reindeer failed", e); return null; });
  return Promise.all([c, d]).then(([cessna, reindeer]) => ({ cessna, reindeer }));
}

/** roll (rad) about the view axis; `up` (world) overrides it, e.g. the sleigh's own up for on-board shots. */
export interface Shot { pos: Vector3; tgt: Vector3; fov: number; roll: number; up?: Vector3 }

export interface SkyOpts {
  scene: Scene;
  sleigh: TransformNode;
  seat: TransformNode;
  walker: TransformNode;
  bulb: PointLight;
  crash: Vector3;      // ground point of the crash pad
  landY: number;       // sleigh rest height
  groundY: number;
  bounceRot: Vector3;  // sleigh rotation at the start of the old bounce beat
  groundCam: Vector3;  // the bounce camera position (final fall shot ends here)
  assets: SkyAssets;
  fx: CrashFx;
}

const smooth = (u: number) => { const x = Math.max(0, Math.min(1, u)); return x * x * (3 - 2 * x); };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const fwdOf = (yaw: number) => new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
const rightOf = (yaw: number) => new Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
function angDiff(a: number, b: number) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2; else if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

interface PathPt { p: Vector3; yaw: number; pitch: number; roll: number }
interface Deer { node: TransformNode; legs: TransformNode[]; vel: Vector3; spin: Vector3; free: boolean; off: Vector3 }

export class SkyPrelude {
  private path: PathPt[] = [];
  private readonly HZ = 60;
  private yawE = 0; private posE = new Vector3();
  private moonYaw: number;
  private country: Countryside;
  private deer: Deer[] = [];
  private reins: LinesMesh;
  private reinPts: Vector3[][];
  private cessna: TransformNode | null = null;
  private prop: TransformNode | null = null;
  private glows: { beacon?: Mesh; strobes: Mesh[]; land?: Mesh; navs: Mesh[] } = { strobes: [], navs: [] };
  private beaconMesh: AbstractMesh | null = null; private strobeMeshes: AbstractMesh[] = [];
  private pass = { p: new Vector3(), hp: new Vector3(), side: new Vector3() };
  private dash: TransformNode;
  private lampMat: StandardMaterial;
  private lampGlow: Mesh;
  private trailEmitter: TransformNode;
  private bones: Record<string, TransformNode> = {};
  private boneBase = new Map<TransformNode, { base: Quaternion; last: Quaternion | null }>();
  private s1Cam = new Vector3();
  private s5Cam = new Vector3();
  private s9Cam = new Vector3();
  private shakeV = new Vector3();
  private lastT = 0;
  readonly tris: { country: number; deer: number; cessna: number };

  constructor(private o: SkyOpts) {
    const scene = o.scene;
    const m = NIGHT.moonDir;
    this.moonYaw = Math.atan2(m.x, m.z);
    this.buildPath();
    this.country = buildCountryside(scene, o.crash, o.groundY - 2.0);
    // --- dash on the sleigh (sleigh units; the sleigh root is scaled 1.25) ---
    this.dash = new TransformNode("sleighDash", scene);
    this.dash.parent = o.sleigh;
    this.dash.position.set(0, 0.9, 0.28);
    this.dash.rotation.x = 0.55;
    const dm = new StandardMaterial("sleighDashMat", scene);
    dm.diffuseColor = new Color3(0.16, 0.09, 0.05); dm.specularColor = new Color3(0.25, 0.2, 0.15);
    const panel = CreateBox("sleighDashPanel", { width: 0.66, height: 0.22, depth: 0.05 }, scene);
    panel.material = dm; panel.parent = this.dash;
    const rim = new StandardMaterial("sleighDashRim", scene); rim.diffuseColor = new Color3(0.85, 0.65, 0.2); rim.specularColor = new Color3(0.6, 0.5, 0.3);
    const gm = new StandardMaterial("sleighGaugeMat", scene); gm.diffuseColor = Color3.Black(); gm.emissiveColor = new Color3(0.75, 0.82, 0.7); gm.disableLighting = true;
    for (const x of [-0.2, 0.2]) {
      const bez = CreateCylinder("sleighGaugeRim", { height: 0.03, diameter: 0.13, tessellation: 12 }, scene);
      bez.rotation.x = Math.PI / 2; bez.position.set(x, 0, -0.03); bez.material = rim; bez.parent = this.dash;
      const face = CreateCylinder("sleighGauge", { height: 0.035, diameter: 0.1, tessellation: 12 }, scene);
      face.rotation.x = Math.PI / 2; face.position.set(x, 0, -0.035); face.material = gm; face.parent = this.dash;
      const needle = CreateBox("sleighNeedle", { width: 0.008, height: 0.045, depth: 0.01 }, scene);
      needle.position.set(x, 0.012, -0.056); needle.rotation.z = x < 0 ? 0.6 : -0.9; needle.material = dm; needle.parent = this.dash;
    }
    this.lampMat = new StandardMaterial("sleighWarnLampMat", scene);
    this.lampMat.diffuseColor = Color3.Black(); this.lampMat.emissiveColor = new Color3(0.25, 0.02, 0.01); this.lampMat.disableLighting = true;
    const lamp = CreateCylinder("sleighWarnLamp", { height: 0.05, diameter: 0.075, tessellation: 12 }, scene);
    lamp.rotation.x = Math.PI / 2; lamp.position.set(0, 0, -0.04); lamp.material = this.lampMat; lamp.parent = this.dash;
    const lrim = CreateCylinder("sleighWarnRim", { height: 0.04, diameter: 0.1, tessellation: 12 }, scene);
    lrim.rotation.x = Math.PI / 2; lrim.position.set(0, 0, -0.03); lrim.material = rim; lrim.parent = this.dash;
    this.lampGlow = createGlow(scene, "sleighWarnGlow", 0.55, new Color3(1, 0.08, 0.04), 1);
    this.lampGlow.parent = this.dash; this.lampGlow.position.set(0, 0, -0.08); this.lampGlow.isVisible = false;
    for (const mm of this.dash.getChildMeshes()) mm.alwaysSelectAsActiveMesh = true;
    // smoke / spark emitter at the back of the sleigh
    this.trailEmitter = new TransformNode("sleighTrailEmitter", scene);
    this.trailEmitter.parent = o.sleigh; this.trailEmitter.position.set(0, 0.6, -1.4);

    // --- reindeer team ---
    const offs = [new Vector3(-0.72, 0.95, 3.7), new Vector3(0.72, 0.95, 3.7), new Vector3(-0.72, 0.98, 5.5), new Vector3(0.72, 0.98, 5.5), new Vector3(0, 1.02, 7.3)];
    let deerTris = 0;
    if (o.assets.reindeer) {
      const cont = o.assets.reindeer;
      cont.addAllToScene();
      const entries: { root: TransformNode; nodes: TransformNode[] }[] = [];
      entries.push({ root: cont.meshes[0] as unknown as TransformNode, nodes: [...cont.transformNodes] });
      for (let i = 1; i < offs.length; i++) {
        const e = cont.instantiateModelsToScene((n) => `deer${i}_${n}`, false);
        const r = e.rootNodes[0] as TransformNode;
        entries.push({ root: r, nodes: r.getChildTransformNodes(false) });
      }
      entries.forEach((e, i) => {
        const node = new TransformNode("deer" + i, scene);
        const facing = new TransformNode("deerFacing" + i, scene);
        facing.parent = node; facing.rotation.y = Math.PI;
        e.root.parent = facing;
        const legs = ["Leg_FL", "Leg_FR", "Leg_BL", "Leg_BR"].map((n) => e.nodes.find((t) => t.name.endsWith(n)) as TransformNode);
        node.getChildMeshes().forEach((mm) => { mm.alwaysSelectAsActiveMesh = true; mm.isPickable = false; });
        if (i === 4) {
          // Rudolph: red glowing nose
          node.getChildMeshes().filter((mm) => /NoseTip/.test(mm.name)).forEach((mm) => mm.setEnabled(false));
          const nm = new StandardMaterial("rudolphNoseMat", scene); nm.diffuseColor = Color3.Black(); nm.emissiveColor = new Color3(1, 0.1, 0.06); nm.disableLighting = true;
          const nose = CreateSphere("rudolphNose", { diameter: 0.11, segments: 6 }, scene); nose.material = nm; nose.parent = node; nose.position.set(0, 0.56, 1.05);
          const g = createGlow(scene, "rudolphGlow", 0.9, new Color3(1, 0.15, 0.08), 0.9); g.parent = node; g.position.set(0, 0.56, 1.1);
        }
        node.setEnabled(false);
        this.deer.push({ node, legs, vel: new Vector3(), spin: new Vector3(), free: false, off: offs[i] });
      });
      deerTris = 682 * offs.length;
    }
    this.reinPts = Array.from({ length: 7 }, () => [new Vector3(), new Vector3()]);
    this.reins = CreateLineSystem("sleighReins", { lines: this.reinPts, updatable: true }, scene);
    this.reins.color = new Color3(0.55, 0.32, 0.12); this.reins.alwaysSelectAsActiveMesh = true; this.reins.isPickable = false;

    // --- Cessna 172 G-ARYS ---
    let cTris = 0;
    if (o.assets.cessna) {
      const meshes = o.assets.cessna;
      const node = new TransformNode("cessna", scene);
      const facing = new TransformNode("cessnaFacing", scene); facing.parent = node; facing.rotation.y = Math.PI;
      meshes[0].parent = facing;
      meshes.forEach((mm) => { mm.setEnabled(true); mm.alwaysSelectAsActiveMesh = true; mm.isPickable = false; cTris += (mm.getTotalIndices?.() ?? 0) / 3; });
      const disc = meshes.find((mm) => mm.name.startsWith("PropDisc"));
      if (disc?.material) { disc.material.backFaceCulling = false; (disc.material as unknown as { alpha: number }).alpha = 1; }
      this.prop = scene.getTransformNodeByName("Prop");
      this.beaconMesh = meshes.find((mm) => mm.name.startsWith("Beacon")) ?? null;
      this.strobeMeshes = meshes.filter((mm) => mm.name.startsWith("Strobe"));
      // fog-free glows so the lights read from far away (Blender coords (x,y,z) -> here (x,z,y))
      const tipY = 1.05 + 5.5 * Math.tan((1.7 * Math.PI) / 180);
      const add = (n: string, size: number, c: Color3, a: number, p: Vector3) => { const g = createGlow(scene, n, size, c, a); g.parent = node; g.position.copyFrom(p); return g; };
      this.glows.navs.push(add("cNavL", 1.8, new Color3(1, 0.1, 0.06), 0.95, new Vector3(-5.55, tipY, 1.08)));
      this.glows.navs.push(add("cNavR", 1.8, new Color3(0.1, 1, 0.3), 0.95, new Vector3(5.55, tipY, 1.08)));
      this.glows.navs.push(add("cNavT", 1.4, new Color3(1, 1, 1), 0.8, new Vector3(0, 0.55, -5.0)));
      this.glows.beacon = add("cBeacon", 3.2, new Color3(1, 0.12, 0.06), 1, new Vector3(0, 1.55, -4.62));
      this.glows.strobes.push(add("cStrobeL", 7, new Color3(1, 1, 1), 1, new Vector3(-5.56, tipY, 0.55)));
      this.glows.strobes.push(add("cStrobeR", 7, new Color3(1, 1, 1), 1, new Vector3(5.56, tipY, 0.55)));
      this.glows.land = add("cLanding", 6, new Color3(1, 0.95, 0.85), 1, new Vector3(0, -0.2, 3.4));
      node.getChildMeshes().forEach((mm) => { mm.alwaysSelectAsActiveMesh = true; });
      node.setEnabled(false);
      this.cessna = node;
    }
    this.tris = { country: this.country.tris, deer: deerTris, cessna: Math.round(cTris) };

    // pass geometry: the plane crosses just above/in front of the team at PASS_T
    const ps = this.sample(SKY.PASS_T);
    const f = fwdOf(ps.yaw);
    this.pass.p.copyFrom(ps.p).addInPlace(f.scale(2.0)).addInPlace(new Vector3(0, 3.0, 0));
    const a = ps.yaw + Math.PI + 0.42; // head-on from ahead-right, crossing to the left
    this.pass.hp = fwdOf(a);
    this.pass.side = rightOf(a);
    // establishing camera: behind/right/below the start so the sleigh climbs away into the moon
    const p0 = this.sample(0);
    this.s1Cam.copyFrom(p0.p).addInPlace(fwdOf(p0.yaw).scale(-10)).addInPlace(rightOf(p0.yaw).scale(2.2)).addInPlace(new Vector3(0, -2.4, 0));
    // pass camera: downstream on the plane's track, off to its left side (the reg reads on that side)
    this.s5Cam.copyFrom(this.pass.p).addInPlace(this.pass.hp.scale(12)).addInPlace(this.pass.side.scale(-4.6)).addInPlace(new Vector3(0, -1.0, 0));
    // spiral wide: outside the turn, a little below
    const pe = this.sample(SKY.SPIRAL_SHOT);
    this.s9Cam.copyFrom(this.posE).addInPlace(fwdOf(this.yawE).scale(-4)).addInPlace(rightOf(this.yawE).scale(15)).addInPlace(new Vector3(0, -4, 0));
    void pe;
    this.findBones();
  }

  // ------------------------------------------------------------------ flight path
  private buildPath() {
    const n = Math.ceil(SKY.SNAP * this.HZ) + 2;
    let yaw = this.moonYaw, x = 0, y = 0, z = 0;
    const raw: PathPt[] = [];
    for (let i = 0; i <= n; i++) {
      const t = i / this.HZ;
      const { w, vy, wob } = this.schedule(t);
      raw.push({ p: new Vector3(x, y, z), yaw, pitch: -vy * 0.035 + wob * 0.5, roll: -w * 0.85 + wob });
      yaw += w / this.HZ;
      x += Math.sin(yaw) * V / this.HZ; z += Math.cos(yaw) * V / this.HZ; y += vy / this.HZ;
    }
    // place the path so that at SNAP the sleigh is on the spiral's start circle, tangent, turning left round the crash point
    const iE = Math.round(SKY.SNAP * this.HZ);
    const e = raw[iE];
    this.yawE = e.yaw;
    const want = this.o.crash.clone().addInPlace(rightOf(e.yaw).scale(R0));
    want.y = this.o.landY + ALT0;
    const off = want.subtract(e.p);
    for (const r of raw) r.p.addInPlace(off);
    this.posE.copyFrom(raw[iE].p);
    this.path = raw;
  }
  /** turn rate (rad/s, + = right), climb rate (m/s), turbulence roll (rad) */
  private schedule(t: number) {
    let w = 0, vy = 0, wob = 0;
    if (t < SKY.CLOSE) { vy = 3.1; }
    else if (t < SKY.CHASE) { w = 0.1; vy = 0.3; }
    else if (t < 8.85) { w = -0.04; }
    else if (t < 9.45) { w = -0.95 * Math.sin(((t - 8.85) / 0.6) * Math.PI); vy = -4.5; }
    else if (t < SKY.WAKE + 0.2) { w = 0.45; vy = -1; }
    else if (t < SKY.DASH) {
      const u = (t - SKY.WAKE) / (SKY.DASH - SKY.WAKE), k = 1 - u * 0.6;
      w = 0.4 * Math.sin(t * 5.1) * k; vy = 2.2 * Math.sin(t * 6.3) * k; wob = 0.32 * Math.sin(t * 8.7) * k;
    } else { w = 0.25 * Math.sin(t * 3.2); vy = -0.8 + 0.8 * Math.sin(t * 4.1); wob = 0.1 * Math.sin(t * 7.3); }
    return { w, vy, wob };
  }
  private sample(t: number): PathPt {
    const f = Math.max(0, Math.min(this.path.length - 1.001, t * this.HZ));
    const i = Math.floor(f), u = f - i, a = this.path[i], b = this.path[i + 1];
    return { p: Vector3.Lerp(a.p, b.p, u), yaw: lerp(a.yaw, b.yaw, u), pitch: lerp(a.pitch, b.pitch, u), roll: lerp(a.roll, b.roll, u) };
  }
  /** Spiral state, s in 0..1 over (SNAP..END) + FALL. */
  private spiral(s: number): PathPt {
    const o = this.o, D = SKY.END - SKY.SNAP + SKY.FALL;
    const a = (V / R0) * D, b = 11.5 - a;
    const om = a * s + b * s * s * s;
    const yaw = this.yawE - om;
    const r = R0 * Math.pow(1 - s, 0.85);
    const p = o.crash.clone().addInPlace(rightOf(yaw).scale(r));
    p.y = o.landY + ALT0 * (1 - s * s);
    let pitch = 0.12 + 0.95 * smooth(s * 1.6) + 0.12 * Math.sin(s * 37);
    let roll = 0.35 + 0.75 * smooth(s * 2) + 0.15 * Math.sin(s * 23);
    let yawOut = yaw - 0.35 * smooth(s * 3);
    // last 0.35 s: settle onto the bounce pose the old cutscene starts from
    const k = smooth((s - (1 - 0.35 / D)) / (0.35 / D));
    if (k > 0) {
      pitch = lerp(pitch, o.bounceRot.x, k); roll = lerp(roll, o.bounceRot.z, k);
      yawOut = yawOut + angDiff(yawOut, o.bounceRot.y) * k;
    }
    return { p, yaw: yawOut, pitch, roll };
  }

  private setSleigh(s: PathPt) {
    const sl = this.o.sleigh;
    sl.position.copyFrom(s.p);
    sl.rotation.set(s.pitch, s.yaw, s.roll);
    sl.computeWorldMatrix(true);
  }
  /** Sleigh up blended toward world up by w (0 = sleigh up). */
  private localUp(w: number) {
    const u = Vector3.TransformNormal(new Vector3(0, 1, 0), this.o.sleigh.getWorldMatrix()).normalize();
    return Vector3.Lerp(u, new Vector3(0, 1, 0), w).normalize();
  }
  private local(x: number, y: number, z: number) { return Vector3.TransformCoordinates(new Vector3(x, y, z), this.o.sleigh.getWorldMatrix()); }

  // ------------------------------------------------------------------ santa reaction (on top of the seated clip)
  private findBones() {
    for (const n of this.o.walker.getChildTransformNodes(false)) {
      if (/^(UpperArm\.[LR]|ForeArm\.[LR]|Head|Chest|Spine)$/.test(n.name)) this.bones[n.name] = n;
    }
  }
  private pose(offs: Record<string, [number, number, number]>, w: number) {
    if (!Object.keys(this.bones).length) this.findBones();
    for (const [name, e] of Object.entries(offs)) {
      const b = this.bones[name];
      if (!b || !b.rotationQuaternion) continue;
      let st = this.boneBase.get(b);
      const cur = b.rotationQuaternion;
      if (!st) { st = { base: cur.clone(), last: null }; this.boneBase.set(b, st); }
      if (!st.last || !cur.equalsWithEpsilon(st.last, 1e-6)) st.base.copyFrom(cur); // clip wrote a new value this frame
      const q = st.base.multiply(Quaternion.RotationYawPitchRoll(e[1] * w, e[0] * w, e[2] * w));
      b.rotationQuaternion = q;
      st.last = q.clone();
    }
  }
  private react(t: number) {
    const W = (window as unknown as { __skyPose?: Record<string, [number, number, number]> }).__skyPose;
    if (W) { this.pose(W, 1); return; }
    // near miss: arms up in shock, lean back, head follows the plane; spiral: flailing
    const shock = smooth((t - 9.3) / 0.25) * (1 - smooth((t - 10.9) / 0.5));
    const fear = t > SKY.SNAP ? 1 : smooth((t - 12.7) / 0.4) * 0.5;
    const fl = Math.sin(t * 9) * fear;
    this.pose({
      "UpperArm.L": [-1.9 * shock - (1.2 + 0.5 * fl) * fear, 0, 0.5 * shock],
      "UpperArm.R": [-1.9 * shock - (1.2 - 0.5 * fl) * fear, 0, -0.5 * shock],
      "ForeArm.L": [-0.5 * shock - 0.4 * fear, 0, 0],
      "ForeArm.R": [-0.5 * shock - 0.4 * fear, 0, 0],
      Chest: [-0.35 * shock - 0.15 * fear, 0, 0],
      Head: [-0.25 * shock + 0.3 * fear * (t < SKY.SNAP ? 1 : 0), 0.9 * shock, 0],
    }, 1);
  }

  // ------------------------------------------------------------------ per-frame
  /** Slow motion around the closest pass so the registration can be read. */
  timeScale(t: number): number {
    const [a, b] = SKY.SLOWMO;
    if (t < a - 0.15 || t > b + 0.15) return 1;
    if (t < a) return lerp(1, 0.3, (t - (a - 0.15)) / 0.15);
    if (t > b) return lerp(0.3, 1, (t - b) / 0.15);
    return 0.3;
  }

  /** Sky beats, 0 <= t < SKY.END. */
  update(t: number, dt: number): Shot {
    const st = t < SKY.SNAP ? this.sample(t) : this.spiral((t - SKY.SNAP) / (SKY.END - SKY.SNAP + SKY.FALL));
    this.setSleigh(st);
    this.common(t, dt, st);
    return this.shotFor(t, st);
  }
  /** The old fall beat, 0 <= e < SKY.FALL: last part of the spiral into the garden. */
  updateFall(e: number, dt: number): Shot {
    const t = SKY.END + e;
    const st = this.spiral((t - SKY.SNAP) / (SKY.END - SKY.SNAP + SKY.FALL));
    this.setSleigh(st);
    this.common(t, dt, st);
    const P = st.p, o = this.o;
    const toC = o.crash.subtract(P); toC.y = 0;
    const tc = toC.length() > 0.01 ? toC.normalize() : fwdOf(st.yaw);
    let shot: Shot;
    if (e < 1.4) {
      // looking down on the spinning sleigh, the garden rushing up
      const pos = P.add(new Vector3(0, 9, 0)).subtract(tc.scale(4));
      shot = { pos, tgt: P.add(tc.scale(2)).add(new Vector3(0, -4, 0)), fov: 0.95, roll: e * 1.2 };
    } else if (e < 2.4) {
      // on board behind Santa, rolling with the sleigh
      shot = { pos: this.local(0, 2.5, -3.3), tgt: this.local(0, 0.6, 2.2), fov: 1.0, roll: 0, up: this.localUp(0.45) };
    } else {
      // ground camera (the bounce camera spot): watch it come in
      const lead = P.add(fwdOf(st.yaw).scale(0.5));
      shot = { pos: o.groundCam.clone(), tgt: Vector3.Lerp(lead, new Vector3(o.crash.x, o.landY + 0.9, o.crash.z), smooth((e - 3.2) / 0.4)), fov: 0.8, roll: 0 };
    }
    const amp = e < 2.4 ? 0.05 + e * 0.02 : 0.03 + smooth((e - 2.8) / 0.8) * 0.12;
    shakeOffset(t, amp, this.shakeV); shot.pos.addInPlace(this.shakeV);
    return shot;
  }

  private common(t: number, dt: number, st: PathPt) {
    const o = this.o;
    this.lastT = t;
    // countryside + long fog only while we are up high
    const cam = o.scene.activeCamera;
    const alt = (cam ? cam.position.y : st.p.y) - o.groundY;
    this.country.setEnabled(alt > 9);
    const fk = smooth((alt - 10) / 22);
    o.scene.fogStart = lerp(NIGHT.fogStart, 95, fk); o.scene.fogEnd = lerp(NIGHT.fogEnd, 290, fk);
    o.scene.fogMode = BabylonScene.FOGMODE_LINEAR;
    // team + reins
    this.updateDeer(t, dt, st);
    // Cessna
    this.updateCessna(t);
    // dash warning lamp (+ borrowed bulb, red, at the dash)
    const warn = t >= SKY.DASH - 0.3;
    const on = warn && ((t * 3.1) % 1) < 0.55;
    this.lampMat.emissiveColor.set(on ? 1 : 0.22, on ? 0.06 : 0.02, on ? 0.03 : 0.01);
    this.lampGlow.isVisible = on;
    if (!o.fx.impacted) {
      const lp = this.local(0, 1.0, 0.0);
      o.bulb.position.copyFrom(lp); o.bulb.diffuse.set(1, 0.08, 0.05); o.bulb.range = 3.6;
      o.bulb.intensity = on ? 2.4 : 0;
    }
    // smoke trail + sparks once the spiral starts
    if (t >= SKY.SNAP + 0.1 && !o.fx.impacted) o.fx.startTrail(this.trailEmitter);
    this.react(t);
  }

  private updateDeer(t: number, dt: number, st: PathPt) {
    if (!this.deer.length) { this.reins.isVisible = false; return; }
    const sl = this.o.sleigh;
    const yawQ = Quaternion.RotationYawPitchRoll(st.yaw, st.pitch * 0.35, st.roll * 0.4);
    const rot = new Matrix(); yawQ.toRotationMatrix(rot);
    const hitch = this.local(0, 0.55, 1.45);
    const sinceSnap = t - SKY.SNAP;
    const collars: Vector3[] = [];
    this.deer.forEach((d, i) => {
      const n = d.node;
      if (sinceSnap > 4) { n.setEnabled(false); return; }
      n.setEnabled(true);
      const ph = t * Math.PI * 2 * 2.1 + i * 0.9;
      if (sinceSnap < 0 || !d.free) {
        if (sinceSnap >= 0) {
          // harness snaps: each reindeer peels away, tumbling for a moment
          d.free = true;
          const f = fwdOf(st.yaw), r = rightOf(st.yaw);
          const side = d.off.x === 0 ? 0 : Math.sign(d.off.x);
          d.vel = f.scale(V + 2).add(r.scale(side * (3 + i))).add(new Vector3(0, 4 + i * 1.3, 0));
          d.spin.set((i % 2 ? 1 : -1) * 2.5, (i - 2) * 1.2, (i % 2 ? -1 : 1) * 3.0);
        } else {
          const bob = Math.sin(ph) * 0.07;
          const wob = t > SKY.WAKE && t < SKY.SNAP ? Math.sin(t * 7 + i) * (t > SKY.DASH ? 0.25 : 0.12) : 0;
          const lp = Vector3.TransformCoordinates(d.off, rot).addInPlace(st.p).addInPlace(new Vector3(0, bob, 0));
          n.position.copyFrom(lp);
          n.rotation.set(st.pitch * 0.35 - 0.08 + Math.sin(ph) * 0.05, st.yaw + wob * 0.6, st.roll * 0.4 + wob);
        }
      }
      if (d.free) {
        n.position.addInPlace(d.vel.scale(dt));
        d.vel.y += 0.6 * dt;
        const k = Math.exp(-sinceSnap * 1.6);
        n.rotation.x += d.spin.x * k * dt; n.rotation.y += d.spin.y * k * dt; n.rotation.z += d.spin.z * k * dt;
      }
      // gallop (faster, wilder once loose)
      const g = d.free ? 1.7 : 1;
      const lf = Math.sin(ph * g), lb = Math.sin(ph * g + 2.1);
      const qs = [0.6 + 0.55 * lf, 0.6 + 0.55 * Math.sin(ph * g + 0.4), -0.55 + 0.5 * lb, -0.55 + 0.5 * Math.sin(ph * g + 2.5)];
      d.legs.forEach((leg, k2) => { if (leg) leg.rotationQuaternion = Quaternion.RotationAxis(Vector3.Right(), qs[k2]); });
      n.computeWorldMatrix(true);
      collars.push(Vector3.TransformCoordinates(new Vector3(0, 0.25, 0.45), n.getWorldMatrix()));
    });
    // reins: hitch -> pair 1 -> pair 2 -> Rudolph; after the snap two broken ends flap from the hitch
    const L = this.reinPts;
    const set = (k: number, a: Vector3, b: Vector3) => { L[k][0].copyFrom(a); L[k][1].copyFrom(b); };
    if (sinceSnap < 0 && collars.length === 5) {
      set(0, hitch, collars[0]); set(1, hitch, collars[1]); set(2, collars[0], collars[2]); set(3, collars[1], collars[3]);
      set(4, collars[2], collars[4]); set(5, collars[3], collars[4]); set(6, hitch, Vector3.Lerp(collars[0], collars[1], 0.5));
    } else {
      const back = fwdOf(st.yaw).scale(-1);
      for (let k = 0; k < 7; k++) set(k, hitch, hitch);
      if (!this.o.fx.impacted) {
        const fl = (k: number) => hitch.add(new Vector3(Math.sin(t * 13 + k) * 0.5, -0.9 + Math.sin(t * 9 + k) * 0.3, 0)).add(back.scale(0.6 + k * 0.4));
        set(0, hitch, fl(0)); set(1, hitch, fl(1));
      }
    }
    void sl;
    CreateLineSystem("sleighReins", { lines: L, instance: this.reins });
  }

  private updateCessna(t: number) {
    const c = this.cessna;
    if (!c) return;
    // Visible from the first frame of sky_chase, and for as long as a camera might still see it.
    const vis = t >= SKY.CHASE && t < CESSNA_OFF;
    if (c.isEnabled() !== vis) c.setEnabled(vis);
    const cam = this.o.scene.activeCamera;
    if (cam) cam.maxZ = vis ? CAM_MAXZ_SKY : CAM_MAXZ;
    if (!vis) return;
    const dtp = t - SKY.PASS_T;
    // After the pass, keep the original constant-speed climb-out. Before it, a quadratic
    // approach starts further out at CHASE and arrives at the same point, time and speed
    // at PASS_T so the near-miss and slow-mo are unchanged. Speed stays positive (never hangs).
    let along: number;
    if (dtp >= 0) {
      along = PLANE_V * dtp;
    } else {
      const T = SKY.PASS_T - SKY.CHASE;
      const A = (PLANE_V * T - CESSNA_START_DIST) / (T * T);
      along = PLANE_V * dtp + A * dtp * dtp;
    }
    const P = this.pass.p.add(this.pass.hp.scale(along));
    P.y += Math.max(0, dtp) * 2.2 - Math.max(0, -dtp) * 0.4; // slight climb-out after the miss
    const bank = -0.85 * smooth((t - 8.75) / 0.6) * (1 - smooth((t - 10.6) / 1.2));
    const pitch = -0.1 * smooth((t - 9.0) / 0.5);
    c.position.copyFrom(P);
    c.rotation.set(pitch, Math.atan2(this.pass.hp.x, this.pass.hp.z) + 0.15 * smooth((t - 9.0) / 1.2), bank);
    if (this.prop) this.prop.rotationQuaternion = Quaternion.RotationAxis(Vector3.Forward(), t * 57);
    // beacon 1 Hz, strobes double-flash every 1.1 s
    const bOn = (t % 1) < 0.12;
    if (this.glows.beacon) this.glows.beacon.isVisible = bOn;
    if (this.beaconMesh) this.beaconMesh.visibility = bOn ? 1 : 0.35;
    const sp = t % 1.1, sOn = sp < 0.05 || (sp > 0.12 && sp < 0.17);
    this.glows.strobes.forEach((g) => { g.isVisible = sOn; });
    this.strobeMeshes.forEach((m) => { m.visibility = sOn ? 1 : 0.4; });
    // landing light glows hardest when it points at the camera
    if (cam && this.glows.land) {
      const toCam = cam.position.subtract(P).normalize();
      const k = Math.max(0, Vector3.Dot(toCam, this.pass.hp));
      this.glows.land.scaling.setAll(0.4 + 1.6 * k * k);
      this.glows.land.isVisible = k > 0.05;
    }
    // Distant nav/strobe glows need a little more size so they read as a speck on a phone
    const dist = cam ? Vector3.Distance(cam.position, P) : 80;
    const far = Math.min(2.4, Math.max(0, (dist - 60) / 140));
    const gs = 1 + far;
    this.glows.navs.forEach((g) => { g.scaling.setAll(gs); });
    if (this.glows.beacon) this.glows.beacon.scaling.setAll(gs);
    this.glows.strobes.forEach((g) => { g.scaling.setAll(gs * (1 + 0.35 * far)); });
  }

  private shotFor(t: number, st: PathPt): Shot {
    const P = st.p, f = fwdOf(st.yaw), r = rightOf(st.yaw), up = new Vector3(0, 1, 0);
    const seatW = (() => { this.o.seat.computeWorldMatrix(true); return this.o.seat.getAbsolutePosition(); })();
    let s: Shot;
    if (t < SKY.CLOSE) {
      const m = NIGHT.moonDir;
      const toS = P.subtract(this.s1Cam).normalize();
      const look = Vector3.Lerp(toS, m, 0.35 * smooth(t / SKY.CLOSE)).normalize();
      s = { pos: this.s1Cam.clone(), tgt: this.s1Cam.add(look.scale(40)), fov: 0.95, roll: 0 };
    } else if (t < SKY.CHASE) {
      const u = (t - SKY.CLOSE) / (SKY.CHASE - SKY.CLOSE);
      s = { pos: P.add(f.scale(2.0 - 0.4 * u)).add(r.scale(-2.1 + 0.4 * u)).add(up.scale(1.55)), tgt: seatW.add(up.scale(0.72)), fov: 0.75, roll: 0 };
    } else if (t < SKY.APPROACH) {
      s = { pos: P.add(f.scale(-10)).add(up.scale(3.6)).add(r.scale(1.2)), tgt: P.add(f.scale(9)).add(up.scale(0.8)), fov: 0.85, roll: -st.roll * 0.3 };
    } else if (t < SKY.PASS) {
      s = { pos: P.add(f.scale(-3.4)).add(up.scale(1.95)).add(r.scale(0.7)), tgt: P.add(f.scale(25)).add(up.scale(2.4)), fov: 0.85, roll: -st.roll * 0.55 };
    } else if (t < SKY.WAKE) {
      const pl = this.cessna ? this.cessna.position : this.pass.p;
      const tg = Vector3.Lerp(this.pass.p.subtract(new Vector3(0, 1.5, 0)), pl, smooth((t - SKY.PASS) / 0.35) * 0.85);
      s = { pos: this.s5Cam.clone(), tgt: tg, fov: 0.95, roll: 0.05 };
    } else if (t < SKY.DASH) {
      const k = 1 - smooth((t - SKY.WAKE) / 1.5);
      s = { pos: P.add(f.scale(1.35)).add(r.scale(-1.45)).add(up.scale(1.45)), tgt: seatW.add(up.scale(0.7)), fov: 0.8, roll: Math.sin(t * 11) * 0.06 * k };
      shakeOffset(t, 0.03 + 0.12 * k, this.shakeV); s.pos.addInPlace(this.shakeV);
    } else if (t < SKY.FACE) {
      s = { pos: this.local(0.42, 1.6, -0.98), tgt: this.local(0, 0.92, 0.3), fov: 0.72, roll: -st.roll * 0.5 };
      shakeOffset(t, 0.015, this.shakeV); s.pos.addInPlace(this.shakeV);
    } else if (t < SKY.SPIRAL_SHOT) {
      s = { pos: this.local(0.18, 1.4, 1.05), tgt: this.local(0, 1.2, -0.62), fov: 0.8, roll: -st.roll * 0.5 };
      shakeOffset(t, 0.012, this.shakeV); s.pos.addInPlace(this.shakeV);
    } else {
      const u = (t - SKY.SPIRAL_SHOT) / (SKY.END - SKY.SPIRAL_SHOT);
      s = { pos: this.s9Cam.clone(), tgt: P.add(new Vector3(0, 0.6, 0)), fov: lerp(1.0, 0.62, smooth(u)), roll: 0 };
      shakeOffset(t, 0.02 + u * 0.05, this.shakeV); s.pos.addInPlace(this.shakeV);
    }
    return s;
  }

  /** Beat name for the dev overlay / capture scripts. */
  beat(t: number): string {
    if (t < SKY.CLOSE) return "sky_establish";
    if (t < SKY.CHASE) return "sky_close";
    if (t < SKY.APPROACH) return "sky_chase";
    if (t < SKY.PASS) return "sky_approach";
    if (t < SKY.WAKE) return "sky_nearmiss";
    if (t < SKY.DASH) return "sky_wake";
    if (t < SKY.FACE) return "sky_dash";
    if (t < SKY.SPIRAL_SHOT) return "sky_face";
    return "sky_spiral";
  }

  /** After the crash: drop everything that only lived in the sky. */
  endSky() {
    this.country.setEnabled(false);
    this.cessna?.setEnabled(false);
    this.deer.forEach((d) => d.node.setEnabled(false));
    this.reins.isVisible = false;
    this.lampGlow.isVisible = false;
    this.o.scene.fogStart = NIGHT.fogStart; this.o.scene.fogEnd = NIGHT.fogEnd;
    const cam = this.o.scene.activeCamera;
    if (cam) cam.maxZ = CAM_MAXZ;
  }

  dispose() {
    this.endSky();
    this.country.dispose();
    this.cessna?.getChildMeshes().forEach((m) => m.dispose());
    this.cessna?.dispose();
    this.deer.forEach((d) => { d.node.getChildMeshes().forEach((m) => m.dispose()); d.node.dispose(); });
    this.reins.dispose();
    this.trailEmitter.dispose();
    // the dash stays on the crashed sleigh (it is part of the prop now)
  }
}
