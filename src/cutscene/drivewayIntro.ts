import type { Scene } from "@babylonjs/core/scene";
import type { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { SceneLoader } from "@babylonjs/core/Loading/sceneLoader";
import type { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import type { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import "@babylonjs/loaders/glTF";
import type { Property } from "../game/property";
import { CAMERA, DRIVE } from "../game/config";
import { NIGHT } from "../game/night";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import type { Headlight } from "../game/headlight";
import { SkyPrelude, SKY, type SkyAssets, type Shot } from "./skyPrelude";
import { CrashFx } from "./crashFx";

const MODEL_DIR = "/assets/models/";
const SANTA_GLB = "santa_v2_meshopt.glb";

export interface DrivewayIntroTargets {
  scene: Scene;
  camera: UniversalCamera;
  bikeRoot: TransformNode;
  bikeVisual: TransformNode;
  property: Property;
  setIntroActive: (on: boolean) => void;
  /** Optional: so the sleigh and walking Santa cast shadows like the rider and bike do. */
  shadows?: ShadowGenerator;
  /** Feed the rider model: speed (m/s) and steer (-1..1, right +) so wheels spin and the bars turn during the drive. */
  setIntroMotion?: (speed: number, steer: number) => void;
  /** Bike headlight: off while parked, on when Santa gets on. */
  headlight?: Headlight;
  /** Cessna + reindeer for the sky opening (preloaded at game start). Without them the old fall plays. */
  skyAssets?: Promise<SkyAssets>;
}

function smooth(u: number) {
  const x = Math.max(0, Math.min(1, u));
  return x * x * (3 - 2 * x);
}
function easeInQuad(u: number) {
  const x = Math.max(0, Math.min(1, u));
  return x * x;
}

type IntroDbg = { __introT?: number; __introBeat?: string };
function setDbg(beat: string, t: number) {
  if (!import.meta.env.DEV) return;
  const w = window as unknown as IntroDbg;
  w.__introBeat = beat;
  w.__introT = t;
}

/**
 * Beats (phone-readable):
 * fall (Santa seated in sleigh) → bounce → climb-out → walk → doors open → ENTER garage →
 * mount the GS (parked inside, visible from the start) → drive OUT up the side drive → handoff.
 * fix3: one continuous, smoothed follow camera from sleigh to garage (no hard cuts).
 */
export async function playDrivewayIntro(t: DrivewayIntroTargets): Promise<void> {
  const { scene, camera, bikeRoot, bikeVisual, property } = t;
  t.setIntroActive(true);
  t.headlight?.resetOff();
  await property.garageReady;
  property.syncDoubleDoors(0);

  // fix4: markers live in the rotated back-garden frame → use world positions, and rotate every
  // "garden-local" offset (authored with doors facing +Z) by the garden yaw.
  property.crashMarker.computeWorldMatrix(true);
  property.doubleDoorMarker.computeWorldMatrix(true);
  const crash = property.crashMarker.getAbsolutePosition().clone();
  const doors = property.doubleDoorMarker.getAbsolutePosition().clone();
  const gy = property.yardYaw; // fix5: offsets are authored in the garage-yard frame (doors face +Z)
  const cg = Math.cos(gy), sg = Math.sin(gy);
  /** garden-local offset (ox, oz) → world {x, z} offset */
  const rot = (ox: number, oz: number) => ({ x: ox * cg + oz * sg, z: -ox * sg + oz * cg });
  /** base + rotated garden-local offset */
  const at = (b: { x: number; z: number }, ox: number, oz: number) => {
    const r = rot(ox, oz);
    return { x: b.x + r.x, z: b.z + r.z };
  };
  const landY = crash.y + 0.55;
  const skyY = landY + 24;
  // Walking surfaces: gravel pad / apron / lawn tops sit ~0.04 above garageY, the garage.glb floor slab top at +0.08.
  // (landY is the sleigh's rest height, not a walking surface.)
  const GROUND_Y = crash.y + 0.04;
  const FLOOR_TOP = crash.y + 0.08;
  const alongDrive = rot(0, 1);
  /** Ground height under Santa's soles: pad level outside, garage floor slab inside, eased over the threshold. */
  const groundAt = (x: number, z: number) => {
    const d = (x - doors.x) * alongDrive.x + (z - doors.z) * alongDrive.z; // + outside, - inside
    return GROUND_Y + (FLOOR_TOP - GROUND_Y) * (1 - smooth((d + 0.05) / 0.3)) - SOLE_BIAS;
  };

  // GS parked inside the main bay from the start (rider Santa hidden until mount).
  const park = property.samplePath(0.0);
  // warm garage bulb: the only extra real light, on for the garage beats only (scene stays at 4 lights)
  const bulb = new PointLight("garageBulb", new Vector3(park.x + 0.2, park.y + 2.6, park.z), scene);
  bulb.diffuse = new Color3(1, 0.8, 0.5); bulb.specular = Color3.Black(); bulb.intensity = 0.9; bulb.range = 11;
  bikeRoot.setEnabled(true);
  placeBike(bikeRoot, park.x, park.y, park.z, park.yaw);
  bikeVisual.rotation.z = 0;
  const setRiderVisible = (on: boolean) => scene.getMeshByName("santa_gltf_root")?.setEnabled(on);
  setRiderVisible(false);

  // Proper sleigh model (sleigh_v2_draco.glb); box proxy only if the GLB fails.
  const sleighSeat = await loadSleighGlb(scene, property.sleigh, t.shadows);
  property.sleigh.scaling.setAll(SLEIGH_SCALE);
  const sleighFrom = rot(-5.0, -4.0);
  property.sleigh.position.set(crash.x + sleighFrom.x, skyY, crash.z + sleighFrom.z);
  property.sleigh.rotation.set(1.15, 0.35 + gy, 0.55);
  property.sleigh.setEnabled(true);

  // Sky opening assets (preloaded at game start); give up after a few seconds and play the old fall instead.
  const skyAssets = t.skyAssets
    ? await Promise.race([t.skyAssets, new Promise<null>((r) => setTimeout(() => r(null), 6000))]).catch(() => null)
    : null;

  const walker = new TransformNode("introWalker", scene);
  walker.setEnabled(true);
  let walkerReady = false;
  void loadWalkerSanta(scene, walker, t.shadows).then(() => { walkerReady = true; });
  attachFallbackSanta(scene, walker);
  let seated = true;
  seatWalker(walker, sleighSeat);

  // Waypoints (yard frame): crash pad → doors → beside the parked bike (mount start comes from the clip).
  const outside = at(doors, -0.3, 1.8);
  const doorway = at(doors, 0.9, 0.2);
  const pastBars = at(doors, 0.9, -0.6); // keeps arms clear of the handlebar ends
  const climbTo = at(crash, 1.0, 1.2); // garage side of the pad
  const offs = () => (walker as WalkerExtras).__off ?? DEFAULT_OFFSETS; // measured once the Santa GLB is in

  // Timings (walk/enter/mount lengthened so the real Santa_Walk / Santa_Mount clips run near their native speed)
  const T_FALL = 3.6;
  const T_BOUNCE = 4.7;
  const SEAT_HOLD = 0.5; // dazed beat in the seat before climbing out
  const T_CLIMB = 7.2;
  const T_WALK = 12.0;
  const T_OPEN = 13.8;   // doors swing, Santa waits outside
  const T_ENTER = 17.2;  // Santa walks IN through doors, beside the bike
  const T_TURN = 0.5;    // turns to face the bike's heading before mounting
  const T_MOUNT = 19.5;  // mount clip ends on the ride pose; rider Santa takes over on the bike
  const T_DRIVE = T_MOUNT + 12.6; // fix5: longer drive (garage lower in the garden + swing onto the drive)
  // After braking on the lane the camera holds the churchyard view (wall, gate, signs, lane ahead), then dips to
  // sky colour, swaps to the gameplay start pose, and dips back.
  const SETTLE_CUT = 1.5, SETTLE_DIP = 0.3;
  const T_SETTLE = T_DRIVE + SETTLE_CUT + SETTLE_DIP + 0.35;
  const baseFov = camera.fov;
  // Target view just after the turn onto the lane: churchyard wall/gate/signs on the left, lane ahead.
  // Wide vertical fov so the left-hand wall and gate still fit the portrait frame.
  const LANE_CAM = new Vector3(0.6, 1.75, 1.0), LANE_TGT = new Vector3(-2.6, 0.7, 16), LANE_FOV = 1.4;

  // Walker state (yaw is smoothed so turns never snap)
  let wYaw = 0;
  let climb: { o0: Vector3; o1: Vector3; yaw: number } | null = null;
  const bodyPos = (): Vector3 => {
    const hips = (walker as WalkerExtras).__hips;
    if (hips) { refreshWorld(hips); return hips.getAbsolutePosition().clone(); }
    return walker.getAbsolutePosition().clone();
  };
  const startClimb = () => {
    seated = false;
    const hipsBefore = bodyPos();
    const q = Vector3.TransformNormal(new Vector3(0, 0, 1), sleighSeat.getWorldMatrix());
    const yaw = Math.atan2(q.x, q.z);
    unseatWalker(walker);
    walker.rotation.set(0, yaw, 0);
    const a = offs().climb0, b = offs().climb1;
    const ra = rotY(yaw, a.x, a.z), rb = rotY(yaw, b.x, b.z);
    // Match the hips of the first ClimbOut pose to the seated hips; end with the body standing at climbTo.
    const o0 = new Vector3(hipsBefore.x - ra.x, hipsBefore.y - a.y, hipsBefore.z - ra.z);
    const o1 = new Vector3(climbTo.x - rb.x, groundAt(climbTo.x, climbTo.z), climbTo.z - rb.z);
    climb = { o0, o1, yaw };
    wYaw = yaw;
  };
  const poseFixed = (x: number, z: number, y: number) => walker.position.set(x, y, z);
  const wp3 = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(b.x - a.x, b.z - a.z);
  const walkN = (len: number) => Math.max(1, Math.round(len / WALK_CYCLE_M));

  // Follow rig: behind-left of Santa (lane side), so the walk reads toward the doubles,
  // single-door bay face and log store. Smoothed every frame → one continuous shot.
  const offXZ = rot(-1.6, 7.0);
  const OFF = new Vector3(offXZ.x, 2.5, offXZ.z);
  // ---- sky opening (Cessna near miss, warning light, death spiral) + dramatic impact ----
  const fx = new CrashFx(scene);
  const BOUNCE_ROT = new Vector3(0.46, 0.7 + gy, 0.18);
  const groundCam = new Vector3(crash.x + OFF.x, GROUND_Y + OFF.y + 0.4, crash.z + OFF.z);
  let prelude: SkyPrelude | null = null;
  if (skyAssets && (skyAssets.cessna || skyAssets.reindeer)) {
    try {
      prelude = new SkyPrelude({
        scene, sleigh: property.sleigh, seat: sleighSeat, walker, bulb, crash: new Vector3(crash.x, crash.y, crash.z),
        landY, groundY: GROUND_Y, bounceRot: BOUNCE_ROT, groundCam, assets: skyAssets, fx,
      });
      if (import.meta.env.DEV) (window as unknown as { __skyTris?: unknown }).__skyTris = prelude.tris;
    } catch (e) { console.warn("[intro] sky prelude failed - old fall", e); prelude = null; }
  }
  const T_PRE = prelude ? SKY.END : 0;
  const bulbHome = { pos: bulb.position.clone(), col: bulb.diffuse.clone(), range: bulb.range, i: bulb.intensity };
  let bulbBack = !prelude;
  let impactReal = -1; // real seconds since impact (hit-pause / slow-mo)
  let clock = 0;
  const skip = createSkip();
  const camPos = new Vector3(), camTgt = new Vector3();
  const wantPos = new Vector3(), wantTgt = new Vector3();
  let kPos = 2.4, kTgt = 4.5;
  let first = true;
  const want = (px: number, py: number, pz: number, tx: number, ty: number, tz: number, kp = 2.4, kt = 4.5) => {
    wantPos.set(px, py, pz); wantTgt.set(tx, ty, tz); kPos = kp; kTgt = kt;
  };

  // Drive: ease out of the doors (quadratic ramp), constant-speed run, quadratic brake to a stop on the lane
  // (z ~ 9, past the turn). Speed is continuous throughout; eased = path fraction, m = path fraction per unit u.
  let tStop = 1;
  { let lo = 0.5, hi = 1; for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; const q = property.samplePath(m); if (q.z >= 9) hi = m; else lo = m; } tStop = hi; }
  const U0 = 0.14, U1 = 0.9;
  const slope = tStop / (1 - (U0 + (1 - U1)) / 2);
  const driveFrac = (u: number) => {
    if (u < U0) return (slope * u * u) / (2 * U0);
    if (u < U1) return (slope * U0) / 2 + slope * (u - U0);
    return tStop - (slope * (1 - u) * (1 - u)) / (2 * (1 - U1));
  };
  const lastP = { x: 0, z: 0, yaw: 0, init: false };
  let steerSm = 0;
  const fade = createFade();

  const start = performance.now();
  let last = start;

  return new Promise<void>((resolve) => {
    const obs = scene.onBeforeRenderObservable.add(() => {
      const now = performance.now();
      const dt = Math.min(0.1, Math.max(0.001, (now - last) / 1000));
      last = now;
      // Cutscene clock: real time, slowed for the near-miss slow-mo and the impact hit-pause.
      let k = 1;
      if (impactReal >= 0) {
        impactReal += dt;
        k = impactReal < 0.09 ? 0.02 : impactReal < 0.5 ? 0.25 : impactReal < 0.85 ? 0.25 + 0.75 * smooth((impactReal - 0.5) / 0.35) : 1;
      } else if (prelude && clock < T_PRE) k = prelude.timeScale(clock);
      if (skip.requested) {
        skip.requested = false;
        if (prelude && clock < T_PRE + T_FALL - 0.75) clock = T_PRE + T_FALL - 0.75;
        else if (clock - T_PRE < T_DRIVE + SETTLE_CUT - SETTLE_DIP) {
          clock = T_PRE + T_DRIVE + SETTLE_CUT - SETTLE_DIP;
          walker.setEnabled(false); t.headlight?.setOn(true, { instant: true }); skip.remove();
        }
      }
      clock += dt * k;
      const elapsed = clock - T_PRE;
      fx.update(dt, k);
      if (!bulbBack && elapsed > T_FALL + 0.75) {
        bulbBack = true; fx.releaseLight();
        bulb.position.copyFrom(bulbHome.pos); bulb.diffuse.copyFrom(bulbHome.col); bulb.range = bulbHome.range; bulb.intensity = bulbHome.i;
      }
      camera.rotation.z = 0;
      camera.upVector.set(0, 1, 0);
      void start;
      let directCam = false;
      if (elapsed < T_MOUNT) setRiderVisible(false);

      const applyShot = (s: Shot) => {
        // Roll goes through upVector: changing camera.rotation.z makes Babylon bake the (pitched) rotation into
        // upVector permanently, which tilted every later shot.
        camera.position.copyFrom(s.pos); camera.setTarget(s.tgt); camera.fov = s.fov;
        if (s.up) camera.upVector.copyFrom(s.up);
        else if (s.roll) {
          const d = s.tgt.subtract(s.pos).normalize();
          Vector3.Up().rotateByQuaternionToRef(Quaternion.RotationAxis(d, s.roll), camera.upVector);
        } else camera.upVector.set(0, 1, 0);
        camPos.copyFrom(s.pos); camTgt.copyFrom(s.tgt); first = false;
        directCam = true;
      };
      if (prelude && elapsed < 0) {
        setDbg(prelude.beat(clock), elapsed);
        applyShot(prelude.update(clock, dt * k));
      } else if (prelude && elapsed < T_FALL) {
        setDbg("fall_spiral", elapsed);
        applyShot(prelude.updateFall(elapsed, dt * k));
      } else if (elapsed < T_FALL) {
        setDbg("fall", elapsed);
        const u = Math.min(1, elapsed / T_FALL);
        const e = easeInQuad(u);
        const y = landY + (skyY - landY) * (1 - e) * (1 - e);
        const x = crash.x + sleighFrom.x * (1 - e);
        const z = crash.z + sleighFrom.z * (1 - e);
        property.sleigh.position.set(x, Math.max(landY, y), z);
        property.sleigh.rotation.set(
          0.18 + (1 - e) * 1.0,
          0.35 + e * 0.45 + gy,
          Math.sin(u * Math.PI * 2.4) * 0.6 * (1 - e),
        );
        const camY = Math.max(landY + 3.2, y * 0.55 + landY * 0.45 + 2.5);
        want(crash.x + OFF.x, camY, crash.z + OFF.z, x, Math.max(landY + 0.8, y - 0.2), z, 3.0, 7.0);
      } else if (elapsed < T_BOUNCE) {
        setDbg("bounce", elapsed);
        if (!fx.impacted) {
          // IMPACT: flash, burst, debris, scorch; brief hit-pause then slow-mo back to speed
          fx.impact(new Vector3(crash.x, crash.y, crash.z), new Vector3(Math.sin(BOUNCE_ROT.y), 0, Math.cos(BOUNCE_ROT.y)), crash.y + 0.02, prelude ? bulb : undefined);
          prelude?.endSky();
          impactReal = 0;
          camera.fov = baseFov;
        }
        const u = (elapsed - T_FALL) / (T_BOUNCE - T_FALL);
        const bounce = Math.sin(Math.min(1, u) * Math.PI) * 1.5 * (1 - u);
        property.sleigh.position.set(crash.x, landY + Math.max(0, bounce), crash.z);
        property.sleigh.rotation.set(0.16 + (1 - u) * 0.3, 0.7 + gy, (1 - u) * 0.18);
        want(crash.x + OFF.x, GROUND_Y + OFF.y + 0.4, crash.z + OFF.z, crash.x, landY + 0.9, crash.z);
      } else if (elapsed < T_CLIMB) {
        setDbg("climb", elapsed);
        property.sleigh.position.set(crash.x, landY, crash.z);
        property.sleigh.rotation.set(0.14, 0.72 + gy, 0.06);
        if (seated && elapsed >= T_BOUNCE + SEAT_HOLD) startClimb();
        let wp = walker.getAbsolutePosition();
        if (!seated && climb) {
          if (walkerReady) clearFallbackSanta(walker);
          // Santa_ClimbOut: stands up out of the seat and steps over the side (clip carries the sideways travel)
          const u = Math.max(0, Math.min(1, (elapsed - T_BOUNCE - SEAT_HOLD) / (T_CLIMB - T_BOUNCE - SEAT_HOLD)));
          const s = smooth(u);
          walker.position.set(
            climb.o0.x + (climb.o1.x - climb.o0.x) * s,
            climb.o0.y + (climb.o1.y - climb.o0.y) * smooth((u - 0.25) / 0.75),
            climb.o0.z + (climb.o1.z - climb.o0.z) * s,
          );
          walker.rotation.y = climb.yaw;
          poseClip(walker, "Santa_ClimbOut", u * CLIMB_FRAMES);
          wp = bodyPos();
        }
        want(wp.x + OFF.x, GROUND_Y + OFF.y, wp.z + OFF.z, wp.x, GROUND_Y + 1.1, wp.z);
      } else if (elapsed < T_WALK) {
        setDbg("walk", elapsed);
        if (seated) { startClimb(); }
        if (walkerReady) clearFallbackSanta(walker);
        // Santa_Walk scrubbed by distance travelled (trapezoid speed), so the feet don't skate.
        const u = Math.max(0, Math.min(1, (elapsed - T_CLIMB) / (T_WALK - T_CLIMB)));
        const len = wp3(climbTo, outside);
        const p = trapezoid(u, 0.12);
        const x = climbTo.x + (outside.x - climbTo.x) * p, z = climbTo.z + (outside.z - climbTo.z) * p;
        wYaw = approachYaw(wYaw, Math.atan2(outside.x - climbTo.x, outside.z - climbTo.z), dt, 7);
        walker.position.set(x, groundAt(x, z), z);
        walker.rotation.y = wYaw;
        poseClip(walker, "Santa_Walk", WALK_PASS_FRAME + p * walkN(len) * WALK_FRAMES, true);
        const wp = walker.position;
        const aim = 0.4 * smooth(u / 0.3); // ease the look-ahead toward the doors in (no snap as the walk starts)
        want(wp.x + OFF.x, GROUND_Y + OFF.y, wp.z + OFF.z,
          wp.x * (1 - aim) + doors.x * aim, GROUND_Y + 1.15, wp.z * (1 - aim) + doors.z * aim);
      } else if (elapsed < T_OPEN) {
        setDbg("doors", elapsed);
        const u = smooth((elapsed - T_WALK) / (T_OPEN - T_WALK));
        property.syncDoubleDoors(u);
        if (walkerReady) clearFallbackSanta(walker);
        wYaw = approachYaw(wYaw, Math.atan2(doorway.x - outside.x, doorway.z - outside.z), dt, 6);
        walker.position.set(outside.x, groundAt(outside.x, outside.z), outside.z);
        walker.rotation.y = wYaw;
        poseClip(walker, "Santa_Idle", (elapsed - T_WALK) * CLIP_FPS, true);
        { const t = at(doors, 0, -0.4); want(outside.x + OFF.x, GROUND_Y + OFF.y, outside.z + OFF.z, t.x, GROUND_Y + 1.2, t.z); }
      } else if (elapsed < T_ENTER) {
        setDbg("enter", elapsed);
        property.syncDoubleDoors(1);
        if (walkerReady) clearFallbackSanta(walker);
        const u = Math.max(0, Math.min(1, (elapsed - T_OPEN) / (T_ENTER - T_OPEN)));
        const m0 = rotY(park.yaw, offs().mount0.x, offs().mount0.z);
        const stand = { x: park.x + m0.x, z: park.z + m0.z }; // where Santa_Mount frame 0 puts his body
        const pts = [outside, doorway, pastBars, stand];
        const segs: number[] = [];
        let total = 0;
        for (let i = 0; i < pts.length - 1; i++) { const l = wp3(pts[i], pts[i + 1]); segs.push(l); total += l; }
        let d = trapezoid(u, 0.12) * total, k = 0;
        while (k < segs.length - 1 && d > segs[k]) { d -= segs[k]; k++; }
        const f = segs[k] > 0 ? Math.min(1, d / segs[k]) : 1;
        const x = pts[k].x + (pts[k + 1].x - pts[k].x) * f, z = pts[k].z + (pts[k + 1].z - pts[k].z) * f;
        wYaw = approachYaw(wYaw, Math.atan2(pts[k + 1].x - pts[k].x, pts[k + 1].z - pts[k].z), dt, 9);
        walker.position.set(x, groundAt(x, z), z);
        walker.rotation.y = wYaw;
        poseClip(walker, "Santa_Walk", WALK_PASS_FRAME + trapezoid(u, 0.12) * walkN(total) * WALK_FRAMES, true);
        {
          // camera stands back on the drive axis; target slides with Santa along the axis
          const c = at(doors, -1.4, 7.4), a = rot(-0.3, 0), w = walker.position;
          const along = rot(0, 1); // unit along the drive (garden-local +Z)
          const dd = (w.x - doors.x) * along.x + (w.z - doors.z) * along.z;
          want(c.x, GROUND_Y + 2.4, c.z, doors.x + a.x + along.x * dd, GROUND_Y + 1.1, doors.z + a.z + along.z * dd);
        }
      } else if (elapsed < T_MOUNT) {
        setDbg("mount", elapsed);
        property.syncDoubleDoors(1);
        placeBike(bikeRoot, park.x, park.y, park.z, park.yaw);
        const tm = elapsed - T_ENTER;
        if (tm < T_TURN) {
          // turn on the spot (idle) to face the bike's heading, standing where the mount clip starts
          const m0 = rotY(park.yaw, offs().mount0.x, offs().mount0.z);
          wYaw = approachYaw(wYaw, park.yaw, dt, 9);
          walker.position.set(park.x + m0.x, groundAt(park.x + m0.x, park.z + m0.z), park.z + m0.z);
          walker.rotation.y = wYaw;
          poseClip(walker, "Santa_Idle", tm * CLIP_FPS, true);
        } else {
          // Santa_Mount is authored in bike space: walker origin = bike origin, same heading.
          const u = Math.min(1, (tm - T_TURN) / (T_MOUNT - T_ENTER - T_TURN));
          walker.position.set(park.x, park.y, park.z);
          walker.rotation.y = park.yaw;
          poseClip(walker, "Santa_Mount", u * MOUNT_FRAMES);
          // Headlight comes on as he settles onto the seat (~60% through the clip).
          if (u >= 0.6) t.headlight?.setOn(true);
        }
        { const c = at(doors, -1.0, 7.6), t = at(park, 0, 0.4); want(c.x, GROUND_Y + 2.5, c.z, t.x, park.y + 1.05, t.z); }
      } else if (elapsed < T_DRIVE) {
        setDbg("drive", elapsed);
        property.syncDoubleDoors(1);
        walker.setEnabled(false);
        setRiderVisible(true);
        bulb.intensity = Math.max(0, bulb.intensity - dt * 1.2); // fade the bulb as the bike leaves
        const u = Math.max(0, Math.min(1, (elapsed - T_MOUNT) / (T_DRIVE - T_MOUNT)));
        // Ease out of the doors, cruise up the drive, then brake to a stop on the lane (see driveFrac)
        const eased = driveFrac(u);
        const p = property.samplePath(eased);
        const look = property.samplePath(Math.min(1, eased + 0.07));
        placeBike(bikeRoot, p.x, p.y, p.z, p.yaw);
        // Wheels, handlebars and lean follow the motion (the game loop would otherwise see speed 0)
        const dist = Math.hypot(p.x - lastP.x, p.z - lastP.z);
        const speed = lastP.init ? dist / dt : 0;
        const dyaw = lastP.init ? (p.yaw - lastP.yaw) / dt : 0;
        lastP.x = p.x; lastP.z = p.z; lastP.yaw = p.yaw; lastP.init = true;
        const steerIn = Math.max(-1, Math.min(1, dyaw * 0.5));
        steerSm += (steerIn - steerSm) * (1 - Math.exp(-8 * dt));
        t.setIntroMotion?.(speed, steerSm);
        bikeVisual.rotation.z = -steerSm * 0.5 * DRIVE.maxLeanDeg * (Math.PI / 180) * Math.min(1, speed / 5);
        // One continuous camera: static front shot of the bike leaving the doors, blended into the chase cam
        // (a hard switch here whipped the camera ~800 deg/s as the bike swept past it)
        const back = 6.6;
        // start exactly where the mount shot left the camera, then dolly back so the bike's sweep stays at a distance
        const c0 = at(doors, -1.0, 7.6), c1 = at(doors, -3.2, 13.5);
        const sb = smooth((elapsed - T_MOUNT) / 1.8);
        const sc = { x: c0.x + (c1.x - c0.x) * sb, z: c0.z + (c1.z - c0.z) * sb };
        const sy = GROUND_Y + 2.5 + 0.7 * sb;
        const b = smooth((eased - 0.07) / 0.22);
        const lerp = (x: number, y: number) => x + (y - x) * b;
        // Once the bike is round the turn, ease from the chase view into the churchyard lane view
        const f = smooth((p.z - 3.5) / 5.5);
        const mix = (x: number, y: number) => x + (y - x) * f;
        want(
          mix(lerp(sc.x, p.x - Math.sin(p.yaw) * back), LANE_CAM.x),
          mix(lerp(sy, p.y + CAMERA.height), LANE_CAM.y),
          mix(lerp(sc.z, p.z - Math.cos(p.yaw) * back), LANE_CAM.z),
          mix(p.x + (look.x - p.x) * 0.3 * b, LANE_TGT.x), mix(lerp(p.y + 1.1, look.y + 1.05), LANE_TGT.y), mix(p.z + (look.z - p.z) * 0.3 * b, LANE_TGT.z), // keep the bike in the narrow portrait frame through the turn
          2.4 + 0.8 * b, 6.0,
        );
        camera.fov = baseFov + (LANE_FOV - baseFov) * f;
      } else if (elapsed < T_SETTLE) {
        setDbg("settle", elapsed);
        const ts = elapsed - T_DRIVE;
        setRiderVisible(true);
        bikeRoot.setEnabled(true);
        t.setIntroMotion?.(0, 0);
        bikeVisual.rotation.z = 0;
        if (ts < SETTLE_CUT) {
          // bike has braked to a stop on the lane; hold the chase view, then dip to sky colour
          const p = property.samplePath(tStop);
          placeBike(bikeRoot, p.x, p.y, p.z, p.yaw);
          want(LANE_CAM.x, LANE_CAM.y, LANE_CAM.z, LANE_TGT.x, LANE_TGT.y, LANE_TGT.z, 3.2, 6.0);
          camera.fov = LANE_FOV;
          fade.set(smooth((ts - (SETTLE_CUT - SETTLE_DIP)) / SETTLE_DIP));
        } else {
          // gameplay start pose (stopped, chase cam) — the swap happens under the dip
          directCam = true;
          camera.fov = baseFov;
          placeBike(bikeRoot, 0, 0, 0, 0);
          camera.position.set(0, CAMERA.height, -CAMERA.distance);
          camera.setTarget(new Vector3(0, 0.8, CAMERA.lookAhead));
          camera.rotation.z = 0;
          fade.set(1 - smooth((ts - SETTLE_CUT) / SETTLE_DIP));
        }
      } else {
        setDbg("done", elapsed);
        camera.fov = baseFov;
        scene.onBeforeRenderObservable.remove(obs);
        skip.remove();
        fx.dispose(true); // particles go; scorch, crater and scattered presents stay in the garden
        prelude?.dispose();
        disposeWalker(walker);
        bulb.intensity = 0; // stays in the light list so no shader recompile hitch at gameplay start
        setRiderVisible(true);
        bikeRoot.setEnabled(true);
        property.syncDoubleDoors(0);
        property.sleigh.setEnabled(true);
        placeBike(bikeRoot, 0, 0, 0, 0);
        bikeVisual.rotation.z = 0;
        camera.position.set(0, CAMERA.height, -CAMERA.distance);
        camera.setTarget(new Vector3(0, 0.8, CAMERA.lookAhead));
        camera.rotation.z = 0;
        fade.remove();
        t.setIntroMotion?.(0, 0);
        t.setIntroActive(false);
        resolve();
        return;
      }

      if (seated) holdSeated(walker, sleighSeat);

      if (!directCam) {
        if (first) { camPos.copyFrom(wantPos); camTgt.copyFrom(wantTgt); first = false; }
        else {
          Vector3.LerpToRef(camPos, wantPos, 1 - Math.exp(-kPos * dt), camPos);
          Vector3.LerpToRef(camTgt, wantTgt, 1 - Math.exp(-kTgt * dt), camTgt);
        }
        camera.position.copyFrom(camPos);
        camera.setTarget(camTgt);
        camera.rotation.z = 0;
      }
      if (fx.impacted) camera.position.addInPlace(fx.shake);
    });
  });
}

const SLEIGH_GLB = "sleigh_v2_draco.glb";
const SLEIGH_SCALE = 1.25;

/**
 * Load the proper sleigh under `root`, facing +Z (proxy convention), with its Blender scene offset and
 * crash clip neutralised. Returns a seat node (in sleigh space) for seated Santa.
 */
async function loadSleighGlb(scene: Scene, root: TransformNode, shadows?: ShadowGenerator): Promise<TransformNode> {
  let seat = scene.getTransformNodeByName("sleighSeat");
  if (seat && seat.parent === root) return seat;
  for (const c of root.getChildren()) c.dispose();
  const facing = new TransformNode("sleighFacing", scene);
  facing.parent = root;
  facing.rotation.y = Math.PI; // glTF front (-Z) → +Z
  let seatZ = -0.66, seatY = 0.6;
  try {
    const res = await SceneLoader.ImportMeshAsync("", MODEL_DIR, SLEIGH_GLB, scene);
    res.animationGroups.forEach((g) => { g.stop(); g.dispose(); });
    res.meshes[0].name = "sleigh_gltf_root";
    res.meshes[0].parent = facing;
    const body = res.transformNodes.find((n) => n.name === "Sleigh")
      ?? (res.meshes.find((m) => m.name === "Sleigh") as unknown as TransformNode | undefined);
    if (body) {
      body.position.setAll(0);
      body.rotationQuaternion = null;
      body.rotation.setAll(0);
    }
    for (const m of res.meshes) {
      m.receiveShadows = true; m.alwaysSelectAsActiveMesh = true;
      if (m.getTotalVertices() > 0) shadows?.addShadowCaster(m);
    }
  } catch (e) {
    console.warn("[intro] sleigh_v2 GLB failed — box proxy", e);
    buildProxySleigh(scene, root);
    seatZ = -0.15; seatY = 1.05;
  }
  seat = new TransformNode("sleighSeat", scene);
  seat.parent = root;
  seat.position.set(0, seatY, seatZ);
  seat.scaling.setAll(1 / SLEIGH_SCALE); // Santa stays life-size inside the scaled sleigh
  return seat;
}

/** Santa_Walk: metres of travel per clip cycle (support-foot speed measured from the clip), and the frame where the feet pass. */
const WALK_CYCLE_M = 1.3;
const WALK_PASS_FRAME = 45;
const WALK_FRAMES = 60, CLIMB_FRAMES = 90, MOUNT_FRAMES = 90, CLIP_FPS = 60;
/** Bind-pose sole height above the Santa origin. */
const SOLE_BIAS = 0.005;

/** Hip positions (walker space, mirrored rig) at the clip frames the choreography stitches together. */
interface WalkerOffsets { climb0: Vector3; climb1: Vector3; mount0: Vector3 }
const DEFAULT_OFFSETS: WalkerOffsets = {
  climb0: new Vector3(0, 0.73, -0.62), climb1: new Vector3(1.05, 0.86, -0.4), mount0: new Vector3(0.55, 0.86, -0.4),
};

type WalkerExtras = TransformNode & {
  __anims?: AnimationGroup[];
  __hips?: TransformNode;
  __rest?: { n: TransformNode; p: Vector3; q: Quaternion | null; s: Vector3 }[];
  __seatedAnim?: AnimationGroup;
  __clip?: AnimationGroup;
  __off?: WalkerOffsets;
};

/** Small "Skip" pill: first tap jumps to the crash, a tap after the crash jumps to the gameplay hand-off. */
function createSkip() {
  const b = document.createElement("button");
  b.textContent = "Skip \u203A";
  b.style.cssText = "position:fixed;top:calc(env(safe-area-inset-top) + 12px);right:12px;z-index:7;padding:8px 16px;border:0;border-radius:20px;" +
    "background:rgba(255,255,255,.18);color:#fff;font:800 15px system-ui,sans-serif;letter-spacing:.5px;text-transform:uppercase;" +
    "backdrop-filter:blur(4px);-webkit-tap-highlight-color:transparent;cursor:pointer;opacity:0;transition:opacity .4s";
  document.body.appendChild(b);
  requestAnimationFrame(() => { b.style.opacity = "1"; });
  const api = { requested: false, remove: () => b.remove() };
  b.addEventListener("pointerup", (e) => { e.stopPropagation(); api.requested = true; });
  return api;
}

/** Full-screen sky-coloured veil for the cut into gameplay. */
function createFade() {
  const el = document.createElement("div");
  el.style.cssText = `position:fixed;inset:0;background:${NIGHT.cssHorizon};opacity:0;pointer-events:none;z-index:5`;
  document.body.appendChild(el);
  return { set: (o: number) => { el.style.opacity = String(Math.max(0, Math.min(1, o))); }, remove: () => el.remove() };
}

function rotY(yaw: number, x: number, z: number) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return { x: x * c + z * s, z: -x * s + z * c };
}
function angDiff(a: number, b: number) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2; else if (d < -Math.PI) d += Math.PI * 2;
  return d;
}
function approachYaw(cur: number, target: number, dt: number, k: number) {
  return cur + angDiff(cur, target) * (1 - Math.exp(-k * dt));
}
/** 0..1 → 0..1 distance with constant-speed middle and linear ramps of fraction `a` at each end. */
function trapezoid(u: number, a: number) {
  const x = Math.max(0, Math.min(1, u));
  const d = 2 * a * (1 - a);
  if (x < a) return (x * x) / d;
  if (x > 1 - a) return 1 - ((1 - x) * (1 - x)) / d;
  return (x - a / 2) / (1 - a);
}
function refreshWorld(n: TransformNode) {
  const chain: TransformNode[] = [];
  let c: TransformNode | null = n;
  while (c) { chain.push(c); c = c.parent as TransformNode | null; }
  for (let i = chain.length - 1; i >= 0; i--) chain[i].computeWorldMatrix(true);
}
/** Put one Santa clip on an exact frame (scrubbed, never free-running); only one clip drives the rig at a time. */
function poseClip(walker: TransformNode, name: string, frame: number, wrap = false) {
  const w = walker as WalkerExtras;
  const g = w.__anims?.find((a) => a.name === name);
  if (!g) return;
  if (w.__clip !== g) {
    w.__clip?.stop();
    w.__seatedAnim?.stop();
    w.__seatedAnim = undefined;
    g.start(true, 1, g.from, g.to);
    g.pause();
    w.__clip = g;
  }
  const len = g.to - g.from;
  const f = wrap ? g.from + ((((frame - g.from) % len) + len) % len) : Math.max(g.from, Math.min(g.to, frame));
  g.goToFrame(f);
}
/** Hips position in the walker's own space (so it can be rotated by any yaw). */
function hipsLocal(walker: TransformNode): Vector3 | null {
  const hips = (walker as WalkerExtras).__hips;
  if (!hips) return null;
  refreshWorld(hips);
  walker.computeWorldMatrix(true);
  return Vector3.TransformCoordinates(hips.getAbsolutePosition(), walker.getWorldMatrix().clone().invert());
}

function seatWalker(walker: TransformNode, seat: TransformNode) {
  walker.parent = seat;
  walker.position.setAll(0);
  walker.rotation.setAll(0);
}

/** Keep the seated Santa's hips on the cushion (ride pose is authored in bike space). */
function holdSeated(walker: TransformNode, seat: TransformNode) {
  const w = walker as WalkerExtras;
  if (w.__anims && !w.__seatedAnim) {
    const sit = w.__anims.find((g) => g.name === "Santa_RideIdle");
    if (sit) { sit.start(true); w.__seatedAnim = sit; }
  }
  const hips = w.__hips;
  if (!hips) { walker.position.set(0, 0, 0); return; }
  seat.computeWorldMatrix(true);
  hips.computeWorldMatrix(true);
  const inv = seat.getWorldMatrix().clone().invert();
  const local = Vector3.TransformCoordinates(hips.getAbsolutePosition(), inv);
  // hips just above the cushion, centred
  walker.position.x -= local.x;
  walker.position.y -= local.y - 0.3;
  walker.position.z -= local.z;
}

function unseatWalker(walker: TransformNode) {
  const w = walker as WalkerExtras;
  const abs = walker.getAbsolutePosition().clone();
  walker.parent = null;
  walker.position.copyFrom(abs);
  walker.scaling.setAll(1);
  w.__seatedAnim?.stop();
  w.__seatedAnim = undefined;
  w.__clip?.stop();
  w.__clip = undefined;
  // back to the standing bind pose for the procedural walk
  w.__rest?.forEach((r) => {
    r.n.position.copyFrom(r.p);
    if (r.q) r.n.rotationQuaternion = r.q.clone();
    r.n.scaling.copyFrom(r.s);
  });
}

function faceToward(node: TransformNode, x: number, z: number) {
  node.rotation.y = Math.atan2(x - node.position.x, z - node.position.z);
}

function buildProxySleigh(scene: Scene, root: TransformNode) {
  const red = mat(scene, "sleighRedP", new Color3(0.78, 0.08, 0.08));
  const gold = mat(scene, "sleighGoldP", new Color3(0.82, 0.65, 0.18));
  const wood = mat(scene, "sleighWoodP", new Color3(0.35, 0.22, 0.12));
  const body = CreateBox("sleighBodyP", { width: 1.8, height: 0.7, depth: 3.2 }, scene);
  body.material = red; body.position.y = 0.55; body.parent = root;
  const seat = CreateBox("sleighSeatP", { width: 1.2, height: 0.55, depth: 1.35 }, scene);
  seat.material = gold; seat.position.set(0, 1.05, -0.15); seat.parent = root;
  const railL = CreateBox("railLP", { width: 0.12, height: 0.55, depth: 2.6 }, scene);
  railL.material = gold; railL.position.set(-0.72, 0.95, 0); railL.parent = root;
  const railR = railL.clone("railRP"); railR.position.x = 0.72;
  for (const s of [-1, 1] as const) {
    const runner = CreateBox(`runnerP${s}`, { width: 0.14, height: 0.12, depth: 3.1 }, scene);
    runner.material = wood; runner.position.set(s * 0.55, 0.08, 0); runner.parent = root;
  }
  const nose = CreateBox("sleighNoseP", { width: 1.1, height: 0.35, depth: 0.55 }, scene);
  nose.material = red; nose.position.set(0, 0.7, 1.4); nose.parent = root;
}

function mat(scene: Scene, name: string, c: Color3) {
  const m = new StandardMaterial(name, scene);
  m.diffuseColor = c; m.specularColor = Color3.Black();
  m.emissiveColor = c.scale(0.35);
  return m;
}

function attachFallbackSanta(scene: Scene, walker: TransformNode) {
  const body = CreateBox("introSantaFallback", { width: 0.55, height: 1.7, depth: 0.4 }, scene);
  const m = new StandardMaterial("introSantaMat", scene);
  m.diffuseColor = new Color3(0.85, 0.1, 0.1);
  m.specularColor = Color3.Black();
  body.material = m;
  body.position.y = 0.85;
  body.parent = walker;
  body.metadata = { fallbackSanta: true };
}

function clearFallbackSanta(walker: TransformNode) {
  for (const m of walker.getChildMeshes(false)) {
    if (m.metadata?.fallbackSanta || m.name === "introSantaFallback") m.dispose();
  }
}

async function loadWalkerSanta(scene: Scene, walker: TransformNode, shadows?: ShadowGenerator) {
  try {
    const res = await SceneLoader.ImportMeshAsync("", MODEL_DIR, SANTA_GLB, scene);
    if (!res.meshes[0]) return;
    const flip = new TransformNode("introSantaFlip", scene);
    flip.parent = walker;
    flip.rotation.y = Math.PI;
    // Mirrored: Santa_ClimbOut steps out over the clip's -x side, which faces away from the garage on the crash
    // pad; mirrored, he steps out on the garage side. (Hat pom, face and kit are left/right symmetric.)
    flip.scaling.x = -1;
    // Bind / rest pose — do NOT play RideIdle (that is a seated bike pose).
    res.meshes[0].parent = flip;
    for (const m of res.meshes) if (m.getTotalVertices() > 0) { m.alwaysSelectAsActiveMesh = true; shadows?.addShadowCaster(m); }
    for (const g of res.animationGroups) {
      g.stop();
      try { g.reset(); } catch { /* */ }
      try { g.goToFrame(0); } catch { /* */ }
    }
    // Prefer bind / rest pose (standing). RideIdle is a seated bike pose — never start it for walking.
    for (const m of res.meshes) {
      const sk = (m as { skeleton?: { returnToRest: () => void } }).skeleton;
      try { sk?.returnToRest(); } catch { /* */ }
    }
    // Hips slightly above walker origin so boots meet FEET_Y.
    flip.position.y = 0.0;
    clearFallbackSanta(walker);
    (walker as TransformNode & { __anims?: AnimationGroup[] }).__anims = res.animationGroups;
    const wx = walker as WalkerExtras;
    wx.__hips = res.transformNodes.find((n) => n.name === "Hips");
    wx.__rest = res.transformNodes.map((n) => ({ n, p: n.position.clone(), q: n.rotationQuaternion?.clone() ?? null, s: n.scaling.clone() }));
    (walker as TransformNode & { __flip?: TransformNode }).__flip = flip;
    // Measure where the hips sit at the clip frames we stitch together (walker space), then clear the clip.
    const measure = (clip: string, frame: number) => { poseClip(walker, clip, frame); return hipsLocal(walker); };
    const c0 = measure("Santa_ClimbOut", 0), c1 = measure("Santa_ClimbOut", CLIMB_FRAMES), m0 = measure("Santa_Mount", 0);
    wx.__clip?.stop(); wx.__clip = undefined;
    wx.__rest.forEach((r) => { r.n.position.copyFrom(r.p); if (r.q) r.n.rotationQuaternion = r.q.clone(); r.n.scaling.copyFrom(r.s); });
    if (c0 && c1 && m0) wx.__off = { climb0: c0, climb1: c1, mount0: m0 };
  } catch (e) {
    console.warn("[intro] Santa walker GLB failed — red proxy", e);
  }
}

function disposeWalker(walker: TransformNode) {
  const anims = (walker as TransformNode & { __anims?: AnimationGroup[] }).__anims;
  anims?.forEach((g) => { try { g.stop(); g.dispose(); } catch { /* */ } });
  walker.getChildMeshes(true).forEach((m) => m.dispose());
  walker.dispose();
}

function placeBike(root: TransformNode, x: number, y: number, z: number, yaw: number) {
  root.position.set(x, y, z);
  root.rotation.y = yaw;
}
