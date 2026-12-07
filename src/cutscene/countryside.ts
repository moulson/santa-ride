import type { Scene } from "@babylonjs/core/scene";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import "@babylonjs/core/Meshes/thinInstanceMesh";
import { createGlow } from "../game/night";

/**
 * Snowy countryside + lit villages seen from the sleigh during the sky opening only.
 * Everything is thin-instanced (one draw per mesh type) and sits outside the playable property/lane box,
 * below the lowest garden level, so it never touches the existing layout. Disabled once the sleigh is low.
 */
export interface Countryside { root: TransformNode; setEnabled(on: boolean): void; dispose(): void; tris: number }

export function buildCountryside(scene: Scene, centre: Vector3, groundY: number): Countryside {
  const root = new TransformNode("skyCountry", scene);
  let seed = 4242;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const sm = (n: string, c: Color3, emissive?: Color3) => {
    const m = new StandardMaterial(n, scene);
    m.diffuseColor = c; m.specularColor = Color3.Black();
    if (emissive) { m.emissiveColor = emissive; m.disableLighting = true; }
    return m;
  };
  // the existing world (property, lane, churchyard) occupies roughly x -100..100, z -45..180: keep clear of it
  const inWorld = (x: number, z: number) => x > -104 && x < 104 && z > -50 && z < 185;

  const snow = CreateGround("skySnowField", { width: 900, height: 900, subdivisions: 1 }, scene);
  snow.position.set(centre.x, groundY, centre.z + 60);
  snow.material = sm("skySnowMat", new Color3(0.72, 0.78, 0.9));
  snow.parent = root; snow.isPickable = false;

  const parts: Mesh[] = [];
  const inst = (mesh: Mesh, mats: Matrix[]) => {
    const buf = new Float32Array(mats.length * 16);
    mats.forEach((m, i) => m.copyToArray(buf, i * 16));
    mesh.thinInstanceSetBuffer("matrix", buf, 16, true);
    mesh.parent = root; mesh.isPickable = false; mesh.alwaysSelectAsActiveMesh = true;
    parts.push(mesh);
  };
  const M = (x: number, y: number, z: number, yaw: number, sx = 1, sy = 1, sz = 1) =>
    Matrix.Compose(new Vector3(sx, sy, sz), Quaternion.RotationYawPitchRoll(yaw, 0, 0), new Vector3(x, y, z));

  // villages: houses (body + snowy roof + lit windows), a church spire, street-lamp glows
  const villages = [
    { x: centre.x + 150, z: centre.z + 70, n: 26, r: 34 },
    { x: centre.x - 40, z: centre.z + 290, n: 30, r: 40 },
    { x: centre.x - 230, z: centre.z + 150, n: 22, r: 30 },
    { x: centre.x + 120, z: centre.z - 150, n: 18, r: 28 },
    { x: centre.x + 260, z: centre.z + 260, n: 16, r: 26 },
    { x: centre.x - 160, z: centre.z - 90, n: 12, r: 22 },
  ];
  const houses: Matrix[] = [], roofs: Matrix[] = [], wins: Matrix[] = [], trees: Matrix[] = [], hedges: Matrix[] = [];
  const glowSpots: Vector3[] = [];
  for (const v of villages) {
    for (let i = 0; i < v.n; i++) {
      const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * v.r;
      const x = v.x + Math.cos(a) * d, z = v.z + Math.sin(a) * d;
      if (inWorld(x, z)) continue;
      const yaw = Math.round(rnd() * 4) * (Math.PI / 2) + (rnd() - 0.5) * 0.3;
      const w = 6 + rnd() * 5, dpt = 5 + rnd() * 2, h = 4 + rnd() * 2.5;
      houses.push(M(x, groundY + h / 2, z, yaw, w, h, dpt));
      roofs.push(M(x, groundY + h + 0.65, z, yaw, w * 1.08, 2.6, dpt * 1.2));
      // two rows of windows that pierce both long walls (lit from either side)
      const nw = Math.max(1, Math.floor(w / 2.6));
      for (let k = 0; k < nw; k++) {
        if (rnd() < 0.3) continue;
        const ox = (k - (nw - 1) / 2) * 2.4, c = Math.cos(yaw), s = Math.sin(yaw);
        for (const fy of [0.33, 0.72]) if (rnd() < 0.75)
          wins.push(M(x + ox * c, groundY + h * fy, z - ox * s, yaw, 0.9, 1.0, dpt + 0.12));
      }
    }
    glowSpots.push(new Vector3(v.x, groundY + 6, v.z));
    for (let i = 0; i < 3; i++) glowSpots.push(new Vector3(v.x + (rnd() - 0.5) * v.r, groundY + 5, v.z + (rnd() - 0.5) * v.r));
  }
  // fields: hedgerows on a jittered grid, trees along them and in a few woods
  for (let gx = -6; gx <= 6; gx++) for (let gz = -5; gz <= 8; gz++) {
    const x = centre.x + gx * 62 + (rnd() - 0.5) * 18, z = centre.z + gz * 58 + (rnd() - 0.5) * 18;
    if (inWorld(x, z) || rnd() < 0.25) continue;
    const yaw = rnd() < 0.5 ? 0 : Math.PI / 2;
    const len = 40 + rnd() * 30;
    hedges.push(M(x, groundY + 0.7, z, yaw + (rnd() - 0.5) * 0.15, 1.6, 1.4, len));
    for (let k = 0; k < 3; k++) if (rnd() < 0.6) {
      const t = (rnd() - 0.5) * len; const s = 6 + rnd() * 5;
      trees.push(M(x + Math.sin(yaw) * t, groundY + s / 2, z + Math.cos(yaw) * t, 0, s * 0.45, s, s * 0.45));
    }
  }
  for (const w of [{ x: -120, z: 230, r: 45 }, { x: 200, z: -40, r: 40 }, { x: -60, z: -170, r: 35 }, { x: 60, z: 400, r: 50 }]) {
    for (let i = 0; i < 45; i++) {
      const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * w.r;
      const x = centre.x + w.x + Math.cos(a) * d, z = centre.z + w.z + Math.sin(a) * d;
      if (inWorld(x, z)) continue;
      const s = 7 + rnd() * 6;
      trees.push(M(x, groundY + s / 2, z, 0, s * 0.45, s, s * 0.45));
    }
  }
  const houseMesh = CreateBox("skyHouses", { size: 1 }, scene); houseMesh.material = sm("skyHouseMat", new Color3(0.42, 0.38, 0.36));
  inst(houseMesh, houses);
  const roofMesh = CreateCylinder("skyRoofs", { height: 1, diameter: 1, tessellation: 3 }, scene);
  roofMesh.rotation.set(0, 0, Math.PI / 2); roofMesh.bakeCurrentTransformIntoVertices();
  roofMesh.rotation.set(0, 0, 0);
  roofMesh.material = sm("skyRoofMat", new Color3(0.85, 0.88, 0.96));
  inst(roofMesh, roofs);
  const winMesh = CreateBox("skyWindows", { size: 1 }, scene);
  winMesh.material = sm("skyWinMat", Color3.Black(), new Color3(1.0, 0.72, 0.36));
  inst(winMesh, wins);
  const treeMesh = CreateCylinder("skyTrees", { height: 1, diameterTop: 0, diameterBottom: 1, tessellation: 6 }, scene);
  treeMesh.material = sm("skyTreeMat", new Color3(0.08, 0.14, 0.1));
  inst(treeMesh, trees);
  const hedgeMesh = CreateBox("skyHedges", { size: 1 }, scene); hedgeMesh.material = sm("skyHedgeMat", new Color3(0.1, 0.13, 0.1));
  inst(hedgeMesh, hedges);
  // village street-lamp glows (billboards cannot be thin-instanced; a handful of separate quads)
  for (const [i, p] of glowSpots.entries()) {
    const g = createGlow(scene, "skyLampGlow" + i, 14, new Color3(1, 0.7, 0.35), 0.55);
    g.position.copyFrom(p); g.parent = root;
  }
  const tris = 2 + houses.length * 12 + roofs.length * 8 + wins.length * 12 + trees.length * 12 + hedges.length * 12;
  root.setEnabled(false);
  return {
    root, tris,
    setEnabled: (on: boolean) => { if (root.isEnabled() !== on) root.setEnabled(on); },
    dispose: () => { root.getChildMeshes().forEach((m) => { m.material?.dispose(); m.dispose(); }); root.dispose(); },
  };
}
