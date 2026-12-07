import type { Scene } from "@babylonjs/core/scene";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { SpotLight } from "@babylonjs/core/Lights/spotLight";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { createGlow } from "./night";

/** On intensity of the bike spot light. Starts at 0 until Santa mounts. */
export const HEADLIGHT_INTENSITY = 2.3;

/** Fallback lens position in bikeVisual space (forward = +Z) if the GLB node is missing. */
const FALLBACK_LENS = new Vector3(0, 0.918, 0.86);

export type Headlight = {
  lamp: SpotLight;
  flare: Mesh;
  /** Instant on/off, or a short flicker+ramp when turning on. Idempotent. */
  setOn: (on: boolean, opts?: { instant?: boolean }) => void;
  /** Parked / intro start / replay: lamp, flare and lens emissive all off. */
  resetOff: () => void;
  /** Re-seat the emitter on the GLB lens once the bike model is in the scene. */
  bindToBike: (scene: Scene, bikeVisual: TransformNode) => void;
  /** Drive a pending flicker/ramp. Safe to call every frame. */
  update: (dt: number) => void;
  isOn: () => boolean;
};

/**
 * One warm spot light on the bike, aimed down the lane, plus a small additive flare at the lens.
 * Both sit on a mount under `bikeVisual` so they follow position, heading and lean. The mount is
 * snapped to the Headlight mesh's lens once the GLB loads — a hardcoded offset was too far forward
 * and, from the side-on intro camera, the flare looked like it was floating beside the bike.
 */
export function attachHeadlight(scene: Scene, bikeVisual: TransformNode): Headlight {
  const mount = new TransformNode("headlampMount", scene);
  mount.parent = bikeVisual;
  mount.position.copyFrom(FALLBACK_LENS);

  const lamp = new SpotLight("bikeHeadlight", Vector3.Zero(), new Vector3(0, -0.14, 1), 1.4, 20, scene);
  lamp.parent = mount;
  lamp.position.set(0, 0, 0);
  lamp.direction.set(0, -0.14, 1);
  lamp.diffuse = new Color3(1.0, 0.92, 0.75);
  lamp.specular = new Color3(0.4, 0.38, 0.3);
  lamp.intensity = 0;
  lamp.range = 34;

  const flare = createGlow(scene, "headlampFlare", 0.22, new Color3(1, 0.95, 0.8), 0.85);
  flare.parent = mount;
  flare.position.set(0, 0, 0.03);
  flare.setEnabled(false);

  let wantOn = false;
  let age = 0;
  let ramping = false;
  const lensMats: { set: (k: number) => void; rest: number }[] = [];
  const ON_RAMP = 0.22;

  const applyLevel = (k: number) => {
    const u = Math.max(0, Math.min(1, k));
    lamp.intensity = HEADLIGHT_INTENSITY * u;
    flare.setEnabled(u > 0.04);
    for (const m of lensMats) m.set(u);
  };

  const api: Headlight = {
    lamp,
    flare,
    setOn(on, opts) {
      if (on) {
        if (wantOn && !opts?.instant) return;
        wantOn = true;
        if (opts?.instant) { ramping = false; applyLevel(1); }
        else { ramping = true; age = 0; applyLevel(0); }
      } else {
        wantOn = false;
        ramping = false;
        applyLevel(0);
      }
    },
    resetOff() { api.setOn(false); },
    bindToBike(sc, visual) {
      bindLampToLens(sc, visual, mount, lensMats);
      applyLevel(wantOn && !ramping ? 1 : 0);
    },
    update(dt) {
      if (!ramping) return;
      age += dt;
      // Tiny flicker, then a short ramp, ~0.25 s total.
      let k: number;
      if (age < 0.04) k = 0.7;
      else if (age < 0.07) k = 0;
      else if (age < 0.07 + ON_RAMP) k = Math.min(1, (age - 0.07) / ON_RAMP);
      else { k = 1; ramping = false; }
      applyLevel(k);
    },
    isOn: () => wantOn,
  };
  return api;
}

function bindLampToLens(
  scene: Scene,
  bikeVisual: TransformNode,
  mount: TransformNode,
  lensMats: { set: (k: number) => void; rest: number }[],
) {
  lensMats.length = 0;
  const hl = findHeadlightMesh(scene);
  bikeVisual.computeWorldMatrix(true);
  const inv = new Matrix();
  bikeVisual.getWorldMatrix().invertToRef(inv);

  let local = FALLBACK_LENS.clone();
  if (hl) {
    hl.computeWorldMatrix(true);
    const bb = hl.getBoundingInfo().boundingBox;
    const world = bb.centerWorld.clone();
    // Bike forward in world (+Z of bikeVisual): sit on the front glass, not the housing centre.
    const fwd = Vector3.TransformNormal(Vector3.Forward(), bikeVisual.getWorldMatrix()).normalize();
    const halfDepth = Math.abs(Vector3.Dot(bb.maximumWorld.subtract(bb.minimumWorld), fwd)) * 0.5;
    world.addInPlace(fwd.scale(halfDepth * 0.85));
    local = Vector3.TransformCoordinates(world, inv);
    collectLensMats(hl, scene, lensMats);
  }
  mount.position.copyFrom(local);
}

function findHeadlightMesh(scene: Scene): Mesh | null {
  const hits = scene.meshes.filter((m) => /headlight/i.test(m.name) && m.getTotalVertices() > 0);
  // v8 bike: Headlight has 4 primitives (paint, recess, chrome, M_Emissive X-DRL + lens) - target the emissive one.
  const lens = hits.find((m) => m.material && /^m_emissive$/i.test(m.material.name))
    ?? hits.find((m) => m.material && /emissive/i.test(m.material.name))
    ?? hits.find((m) => /primitive1/i.test(m.name))
    ?? (scene.getMeshByName("Headlight") as Mesh | null);
  if (lens && lens.getTotalVertices() > 0) return lens as Mesh;
  return (hits[0] as Mesh | undefined) ?? null;
}

function collectLensMats(
  hl: Mesh,
  scene: Scene,
  out: { set: (k: number) => void; rest: number }[],
) {
  const mats: { emissiveColor?: Color3; emissiveIntensity?: number; name?: string }[] = [];
  const push = (m: unknown) => { if (m) mats.push(m as (typeof mats)[number]); };
  const multi = hl.material as { subMaterials?: unknown[] } | null;
  if (multi && Array.isArray(multi.subMaterials)) multi.subMaterials.forEach(push);
  else push(hl.material);
  for (const c of hl.getChildMeshes()) push(c.material);
  // glTF may split the lens primitive onto a sibling mesh; also pick M_Emissive by name.
  for (const m of scene.materials) {
    if (/^M_Emissive$/i.test(m.name) || m.name === "M_Emissive") push(m);
  }

  const seen = new Set<object>();
  for (const m of mats) {
    if (!m || seen.has(m)) continue;
    seen.add(m);
    const name = (m.name ?? "").toLowerCase();
    const isLens = /(^|_|:)m_emissive$/.test(name) || (name.includes("emissive") && !name.includes("amber") && !name.includes("tail") && !name.includes("plate"));
    if (!isLens) continue;
    const rest = typeof m.emissiveIntensity === "number" ? m.emissiveIntensity : 1;
    const restCol = m.emissiveColor ? m.emissiveColor.clone() : new Color3(1, 0.97, 0.92);
    out.push({
      rest,
      set: (k: number) => {
        if (typeof m.emissiveIntensity === "number") m.emissiveIntensity = rest * k;
        if (m.emissiveColor) m.emissiveColor.copyFrom(restCol).scaleInPlace(Math.max(k, 0));
      },
    });
  }
}
