/**
 * Cyclist face atlas helper.
 *
 * The authored Cyclist_Face disc ended up on the far side of the head after Babylon's glTF
 * __root__ Z-flip, so chase-cam only saw a blank grey helmet. We hide that disc and drive a
 * world-space photo plane that tracks the Head bone and lookAt's the camera every frame.
 */
import { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Scene } from "@babylonjs/core/scene";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";

const COLS = 4;
const ROWS = 4;
const FACE_MESH = "Cyclist_Face";
const HELMET_MESH = "Cyclist_Helmet";
const HEAD_BONE = "Head";

export const FACE_SLOT_META: { hasHelmet: boolean; note?: string }[] = [
  { hasHelmet: true, note: "no glasses, grey helmet" },
  { hasHelmet: true, note: "green mirrored glasses" },
  { hasHelmet: true, note: "sand-tinted round sunglasses" },
  { hasHelmet: true, note: "close-up left crop" },
  { hasHelmet: true, note: "big smile, dark helmet" },
  { hasHelmet: false, note: "BARE-HEADED — hide Cyclist_Helmet" },
  { hasHelmet: true, note: "green glasses, orange jersey" },
  { hasHelmet: true, note: "green glasses, headphones" },
  { hasHelmet: true, note: "green glasses, grey helmet" },
  { hasHelmet: true, note: "rain-wet helmet + buff" },
];

export function faceAtlasUV(index: number): { uOffset: number; vOffset: number; uScale: number; vScale: number } {
  const i = ((index % 10) + 10) % 10;
  const col = i % COLS;
  const row = Math.floor(i / COLS);
  return {
    uScale: 1 / COLS,
    vScale: 1 / ROWS,
    uOffset: col / COLS,
    vOffset: (ROWS - 1 - row) / ROWS,
  };
}

export function findNamedMesh(
  root: AbstractMesh | { getChildMeshes?: (directDescendantsOnly?: boolean) => AbstractMesh[] },
  name: string,
): AbstractMesh | null {
  const meshes: AbstractMesh[] =
    typeof (root as { getChildMeshes?: unknown }).getChildMeshes === "function"
      ? (root as { getChildMeshes: (d?: boolean) => AbstractMesh[] }).getChildMeshes(false)
      : [root as AbstractMesh];
  return meshes.find((m) => m.name === name || m.name.endsWith("." + name) || m.name.includes(name)) ?? null;
}

function findNamedNode(root: TransformNode, name: string): TransformNode | null {
  const all = [root, ...root.getChildTransformNodes(false)];
  return all.find((n) => n.name === name || n.name.endsWith("." + name) || n.name.includes(name)) ?? null;
}

function applyAtlasToTexture(tex: Texture, uv: ReturnType<typeof faceAtlasUV>) {
  tex.uAng = tex.vAng = tex.wAng = 0;
  tex.uScale = uv.uScale;
  tex.vScale = uv.vScale;
  tex.uOffset = uv.uOffset;
  tex.vOffset = uv.vOffset;
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
}

export type FaceRig = {
  board: AbstractMesh;
  head: TransformNode;
  bare: boolean;
};

/** Hide authored face; build a world-space photo plane. Call updateCyclistFaceBillboard each frame. */
export function attachCyclistFaceBillboard(
  scene: Scene,
  gltfRoot: AbstractMesh,
  index: number,
  faceSize: number,
): FaceRig | null {
  const authored = findNamedMesh(gltfRoot, FACE_MESH);
  if (authored) {
    authored.isVisible = false;
    authored.setEnabled(false);
  }

  const head =
    findNamedNode(gltfRoot as unknown as TransformNode, HEAD_BONE) ||
    (gltfRoot.getChildTransformNodes(false).find((n) => n.name.includes("Head")) ?? null);
  if (!head) {
    console.warn("[face] Head bone not found");
    return null;
  }

  const i = ((index % 10) + 10) % 10;
  const id = `facebill_${gltfRoot.name}_${i}`;
  const board = MeshBuilder.CreatePlane(id, { size: faceSize, sideOrientation: 2 }, scene);
  board.alwaysSelectAsActiveMesh = true;
  board.isVisible = true;
  board.setEnabled(true);
  // No parenting / no billboardMode — we lookAt the camera in world space each frame.

  // Always load the public atlas — glTF buffer URLs (data:…#image0) never become ready on a new Texture.
  const mat = new StandardMaterial(id + "_mat", scene);
  mat.diffuseColor = Color3.White();
  mat.emissiveColor = new Color3(0.65, 0.65, 0.65);
  mat.specularColor = Color3.Black();
  mat.backFaceCulling = false;
  const tex = new Texture("/assets/textures/face_atlas_1024.webp", scene, false, true, Texture.TRILINEAR_SAMPLINGMODE);
  applyAtlasToTexture(tex, faceAtlasUV(i));
  mat.diffuseTexture = tex;
  mat.emissiveTexture = tex;
  mat.diffuseTexture.hasAlpha = true;
  mat.useAlphaFromDiffuseTexture = true;
  // Opaque-ish: avoid ALPHA_CUTOFF eating the photo before the webp is decoded.
  mat.transparencyMode = 2; // ALPHA_COMBINE
  board.material = mat;

  // Photo cells already contain helmet (or bare hair for slot 5) — hide the 3D shell so we
  // don't get a double-helmet / ghost stack behind the billboard.
  const helmet = findNamedMesh(gltfRoot, HELMET_MESH);
  if (helmet) {
    helmet.setEnabled(false);
    helmet.isVisible = false;
  }
  const meta = FACE_SLOT_META[i] ?? { hasHelmet: true };
  return { board, head, bare: !meta.hasHelmet };
}

/** Place the photo in front of the Head bone, facing the active camera. */
export function updateCyclistFaceBillboard(rig: FaceRig, scene: Scene, rootScale: number): void {
  const cam = scene.activeCamera;
  if (!cam) return;
  const headPos = rig.head.getAbsolutePosition();
  const camPos = cam.globalPosition;
  const toCam = camPos.subtract(headPos);
  const dist = toCam.length();
  if (dist < 1e-3) return;
  toCam.scaleInPlace(1 / dist);
  // Sit just in front of the skull toward the lens; lift for bare heads.
  const lift = rig.bare ? 0.22 : 0.18;
  const toward = 0.28 * rootScale;
  rig.board.position.set(
    headPos.x + toCam.x * toward,
    headPos.y + lift * rootScale,
    headPos.z + toCam.z * toward,
  );
  rig.board.lookAt(camPos);
  // CreatePlane faces +Z; lookAt aims +Z at the camera. Kill roll so the photo stays upright.
  rig.board.rotation.z = 0;
  // Big at spawn/mid distance; ease off when the camera is almost inside the disc.
  const distScale = Math.min(1.35, Math.max(0.7, dist / 16)); // mid-range size unchanged; far spawns stay at cap
  const s = Math.max(0.01, rootScale * distScale);
  rig.board.scaling.setAll(s);
}

export function setCyclistFace(): void {
  /* helmet handled in attachCyclistFaceBillboard */
}
