/**
 * Pass 3: procedural surface textures for the garage-to-road stretch (coursed stone, gravel, setts, flags, wicker).
 * Textures are canvas-drawn and stored as WebP data URLs. Because the static property is merged per material
 * (which stretches box UVs to 0..1), textured meshes get world-space projected UVs in metres, so the coursing
 * keeps a constant size on every wall regardless of the source UVs.
 */
import type { Scene } from "@babylonjs/core/scene";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";

function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

function canvasTex(scene: Scene, name: string, w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const cv = document.createElement("canvas");
  cv.width = w; cv.height = h;
  draw(cv.getContext("2d")!);
  let url = cv.toDataURL("image/webp", 0.85);
  if (!url.startsWith("data:image/webp")) url = cv.toDataURL("image/png");
  const t = new DynamicTexture(name, { width: w, height: h }, scene, true, Texture.TRILINEAR_SAMPLINGMODE);
  const img = new Image();
  img.onload = () => {
    const ctx = t.getContext() as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    t.update(false);
  };
  img.src = url;
  t.wrapU = t.wrapV = Texture.WRAP_ADDRESSMODE;
  t.anisotropicFilteringLevel = 4;
  return t;
}

const wrapRects = (w: number, h: number, fn: (ox: number, oy: number) => void) => {
  for (const ox of [-w, 0, w]) for (const oy of [-h, 0, h]) fn(ox, oy);
};

function grain(c: CanvasRenderingContext2D, w: number, h: number, n: number, r: () => number, a = 0.08, size = 2) {
  for (let i = 0; i < n; i++) {
    const v = r() > 0.5 ? 255 : 0;
    c.fillStyle = `rgba(${v},${v},${v},${a * r()})`;
    c.fillRect(r() * w, r() * h, 1 + r() * size, 1 + r() * size);
  }
}

/** Slightly irregular polygon block. */
function blockPoly(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: () => number, j = 1.5) {
  const p = () => (r() - 0.5) * 2 * j;
  c.beginPath();
  c.moveTo(x + p(), y + p());
  c.lineTo(x + w * 0.5 + p(), y + p() * 0.6);
  c.lineTo(x + w + p(), y + p());
  c.lineTo(x + w + p(), y + h * 0.5 + p() * 0.6);
  c.lineTo(x + w + p(), y + h + p());
  c.lineTo(x + w * 0.5 + p(), y + h + p() * 0.6);
  c.lineTo(x + p(), y + h + p());
  c.lineTo(x + p(), y + h * 0.5 + p() * 0.6);
  c.closePath();
}

// honey / buff / grey palette of the photos (linear-ish sRGB values; lighting is night)
const STONE_COLS: [number, number, number, number][] = [
  [176, 146, 98, 5], [190, 160, 110, 4], [164, 138, 96, 4], [200, 176, 128, 3],
  [150, 140, 118, 3], [132, 130, 122, 3], [118, 116, 110, 2], [146, 126, 92, 3], [206, 186, 142, 2],
];
function pickStone(r: () => number) {
  const tot = STONE_COLS.reduce((a, s) => a + s[3], 0);
  let k = r() * tot;
  for (const s of STONE_COLS) { k -= s[3]; if (k <= 0) return s; }
  return STONE_COLS[0];
}

/**
 * Coursed rubble / ashlar wall. Tile = 2.4 m wide x 1.6 m high (8 courses of ~0.2 m).
 * Canvas y runs down, texture v runs up; irrelevant for a tiling pattern.
 */
export function stoneWallTex(scene: Scene) {
  return canvasTex(scene, "rdStoneWallTex", 512, 342, (c) => {
    const W = 512, H = 342, r = rng(41);
    c.fillStyle = "#8d8474"; c.fillRect(0, 0, W, H); // mortar
    const courses = 8, ch = H / courses;
    for (let j = 0; j < courses; j++) {
      const y = j * ch;
      let x = -r() * 60;
      while (x < W) {
        const bw = 34 + r() * 70;
        const s = pickStone(r);
        const v = 0.9 + r() * 0.2;
        c.fillStyle = `rgb(${s[0] * v | 0},${s[1] * v | 0},${s[2] * v | 0})`;
        for (const ox of [-W, 0, W]) {
          blockPoly(c, x + 2.5 + ox, y + 2.5, bw - 5, ch - 5, r, 1.6);
          c.fill();
          // subtle top highlight / bottom shade for relief
          c.fillStyle = "rgba(255,245,220,0.10)"; c.fillRect(x + 4 + ox, y + 3, bw - 8, 2.5);
          c.fillStyle = "rgba(40,30,20,0.16)"; c.fillRect(x + 4 + ox, y + ch - 6, bw - 8, 3);
          c.fillStyle = `rgb(${s[0] * v | 0},${s[1] * v | 0},${s[2] * v | 0})`;
        }
        // occasional small pinning stone
        if (r() < 0.12) {
          c.fillStyle = "#9a907e";
          for (const ox of [-W, 0, W]) c.fillRect(x + bw - 9 + ox, y + ch * 0.3, 6, ch * 0.4);
        }
        x += bw;
      }
    }
    // moss / lichen patches, mostly soft blotches
    for (let i = 0; i < 26; i++) {
      const x = r() * W, y = r() * H, rad = 6 + r() * 22;
      const g = c.createRadialGradient(x, y, 0, x, y, rad);
      const mossy = r() < 0.55;
      const col = mossy ? "70,92,40" : "150,150,130";
      g.addColorStop(0, `rgba(${col},${0.35 + r() * 0.3})`);
      g.addColorStop(1, `rgba(${col},0)`);
      c.fillStyle = g;
      wrapRects(W, H, (ox, oy) => { c.save(); c.translate(ox, oy); c.beginPath(); c.arc(x, y, rad, 0, Math.PI * 2); c.fill(); c.restore(); });
    }
    grain(c, W, H, 9000, r, 0.1, 2);
  });
}

/** Light grey-brown gravel with visible stones. Tile = 1.2 m. */
export function gravelTex(scene: Scene) {
  return canvasTex(scene, "rdGravelTex", 256, 256, (c) => {
    const W = 256, r = rng(53);
    c.fillStyle = "#8f8676"; c.fillRect(0, 0, W, W);
    for (let i = 0; i < 1500; i++) {
      const x = r() * W, y = r() * W, rad = 1.6 + r() * 3.2;
      const l = 120 + r() * 90;
      const warm = r();
      c.fillStyle = `rgb(${l + 8 * warm | 0},${l | 0},${l - 18 + 10 * warm | 0})`;
      wrapRects(W, W, (ox, oy) => {
        c.beginPath(); c.ellipse(x + ox + 0.8, y + oy + 0.9, rad, rad * (0.6 + r() * 0.3), r() * 3, 0, Math.PI * 2);
        c.fillStyle = "rgba(50,45,38,0.45)"; c.fill();
      });
      wrapRects(W, W, (ox, oy) => {
        c.beginPath(); c.ellipse(x + ox, y + oy, rad, rad * (0.6 + r() * 0.3), r() * 3, 0, Math.PI * 2);
        c.fillStyle = `rgb(${l + 8 * warm | 0},${l | 0},${l - 18 + 10 * warm | 0})`; c.fill();
      });
    }
    grain(c, W, W, 3000, r, 0.12, 1.5);
  });
}

/** Irregular worn rectangular setts in mixed greys and browns, grass/moss in the joints. Tile = 1.6 m. */
export function settTex(scene: Scene) {
  return canvasTex(scene, "rdSettTex", 512, 512, (c) => {
    const W = 512, r = rng(67);
    c.fillStyle = "#4d4c3e"; c.fillRect(0, 0, W, W); // joint
    // grass tufts in the joints
    for (let i = 0; i < 900; i++) {
      c.fillStyle = `rgba(${60 + r() * 30 | 0},${86 + r() * 40 | 0},${36 + r() * 20 | 0},${0.5 + r() * 0.5})`;
      c.fillRect(r() * W, r() * W, 2 + r() * 5, 2 + r() * 3);
    }
    const rows = 11, rh = W / rows;
    for (let j = 0; j < rows; j++) {
      const y = j * rh + (r() - 0.5) * 3;
      let x = -r() * 40;
      while (x < W) {
        const bw = rh * (1.3 + r() * 1.3);
        const l = 92 + r() * 62;
        const t = r();
        let col: string;
        if (t < 0.3) col = `rgb(${l + 14 | 0},${l + 6 | 0},${l - 12 | 0})`; // brown
        else if (t < 0.45) col = `rgb(${l + 6 | 0},${l + 2 | 0},${l - 10 | 0})`; // warm grey
        else col = `rgb(${l - 4 | 0},${l | 0},${l - 2 | 0})`; // grey
        const hh = rh * (0.86 + r() * 0.12), yy = y + (rh - hh) / 2 + (r() - 0.5) * 2;
        for (const ox of [-W, 0, W]) for (const oy of [-W, 0, W]) {
          blockPoly(c, x + 3 + ox, yy + oy, bw - 6, hh - 3, r, 2.2);
          c.fillStyle = col; c.fill();
          // worn, lighter crown
          c.fillStyle = "rgba(255,255,245,0.10)";
          c.beginPath(); c.ellipse(x + bw / 2 + ox, yy + hh / 2 + oy, bw * 0.3, hh * 0.25, 0, 0, Math.PI * 2); c.fill();
        }
        x += bw;
      }
    }
    // moss patches spreading over joints
    for (let i = 0; i < 30; i++) {
      const x = r() * W, y = r() * W, rad = 8 + r() * 26;
      const g = c.createRadialGradient(x, y, 0, x, y, rad);
      g.addColorStop(0, `rgba(72,100,42,${0.35 + r() * 0.3})`); g.addColorStop(1, "rgba(72,100,42,0)");
      wrapRects(W, W, (ox, oy) => { c.fillStyle = g; c.beginPath(); c.arc(x + ox, y + oy, rad, 0, Math.PI * 2); c.fill(); });
    }
    grain(c, W, W, 9000, r, 0.1, 2);
  });
}

/** Irregular flagstones in warm tones. Tile = 2.4 m. */
export function flagTex3(scene: Scene) {
  return canvasTex(scene, "rdFlag3Tex", 512, 512, (c) => {
    const W = 512, r = rng(79);
    c.fillStyle = "#6e655a"; c.fillRect(0, 0, W, W);
    // irregular rows
    const ys = [0];
    while (ys[ys.length - 1] < W - 40) ys.push(ys[ys.length - 1] + 55 + r() * 55);
    ys.push(W);
    for (let j = 0; j < ys.length - 1; j++) {
      let x = -r() * 80;
      while (x < W) {
        const bw = 70 + r() * 120;
        const l = 128 + r() * 40;
        const t = r();
        const col = t < 0.35 ? `rgb(${l + 16 | 0},${l + 4 | 0},${l - 18 | 0})` : t < 0.7 ? `rgb(${l + 8 | 0},${l + 2 | 0},${l - 12 | 0})` : `rgb(${l | 0},${l - 2 | 0},${l - 8 | 0})`;
        for (const ox of [-W, 0, W]) for (const oy of [-W, 0, W]) {
          blockPoly(c, x + 3 + ox, ys[j] + 3 + oy, bw - 6, ys[j + 1] - ys[j] - 6, r, 3);
          c.fillStyle = col; c.fill();
          c.fillStyle = "rgba(255,250,235,0.07)"; c.fillRect(x + 6 + ox, ys[j] + 5 + oy, bw - 12, 3);
        }
        // some slabs are split
        if (r() < 0.3) {
          c.strokeStyle = "rgba(70,62,52,0.8)"; c.lineWidth = 2.5;
          const sx = x + bw * (0.3 + r() * 0.4);
          c.beginPath(); c.moveTo(sx, ys[j] + 3); c.lineTo(sx + (r() - 0.5) * 12, ys[j + 1] - 3); c.stroke();
        }
        x += bw;
      }
    }
    // weathering stains and a little moss at joints
    for (let i = 0; i < 22; i++) {
      const x = r() * W, y = r() * W, rad = 10 + r() * 30;
      const g = c.createRadialGradient(x, y, 0, x, y, rad);
      const mossy = r() < 0.4;
      g.addColorStop(0, mossy ? "rgba(80,100,50,0.35)" : "rgba(60,55,45,0.22)"); g.addColorStop(1, "rgba(0,0,0,0)");
      wrapRects(W, W, (ox, oy) => { c.fillStyle = g; c.beginPath(); c.arc(x + ox, y + oy, rad, 0, Math.PI * 2); c.fill(); });
    }
    grain(c, W, W, 9000, r, 0.1, 2);
  });
}

/** Grey woven wicker. Tile = 0.25 m. */
export function wickerTex(scene: Scene) {
  return canvasTex(scene, "rdWickerTex", 128, 128, (c) => {
    const W = 128, r = rng(83);
    c.fillStyle = "#4a4b4c"; c.fillRect(0, 0, W, W);
    const n = 8, s = W / n;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const horiz = (i + j) % 2 === 0;
      const l = 118 + r() * 30;
      c.fillStyle = `rgb(${l | 0},${l + 1 | 0},${l + 2 | 0})`;
      if (horiz) {
        c.fillRect(i * s + 1, j * s + 2, s - 2, s - 4);
        c.fillStyle = "rgba(255,255,255,0.18)"; c.fillRect(i * s + 1, j * s + 2, s - 2, 2);
        c.fillStyle = "rgba(0,0,0,0.3)"; c.fillRect(i * s + 1, j * s + s - 4, s - 2, 2);
      } else {
        c.fillRect(i * s + 2, j * s + 1, s - 4, s - 2);
        c.fillStyle = "rgba(255,255,255,0.18)"; c.fillRect(i * s + 2, j * s + 1, 2, s - 2);
        c.fillStyle = "rgba(0,0,0,0.3)"; c.fillRect(i * s + s - 4, j * s + 1, 2, s - 2);
      }
    }
    grain(c, W, W, 800, r, 0.1, 1.5);
  });
}

/** Slatted timber for lounger seats: warm wood boards with dark gaps. Tile = 0.6 m. */
export function slatTex(scene: Scene) {
  return canvasTex(scene, "rdSlatTex", 128, 128, (c) => {
    const W = 128, r = rng(89);
    c.fillStyle = "#3a2818"; c.fillRect(0, 0, W, W);
    for (let j = 0; j < 6; j++) {
      const l = 110 + r() * 30;
      c.fillStyle = `rgb(${l + 30 | 0},${l - 5 | 0},${l - 50 | 0})`;
      c.fillRect(0, j * 21.33 + 3, W, 16);
      c.strokeStyle = "rgba(80,50,25,0.35)"; c.lineWidth = 1;
      for (let k = 0; k < 3; k++) { const y = j * 21.33 + 6 + k * 4; c.beginPath(); c.moveTo(0, y); c.bezierCurveTo(40, y + 2, 80, y - 2, 128, y); c.stroke(); }
    }
  });
}

/** White painted vertical boards with grooves. Tile = 0.8 m. */
export function whiteBoardTex(scene: Scene) {
  return canvasTex(scene, "rdWhiteBoardTex", 128, 128, (c) => {
    const r = rng(97);
    c.fillStyle = "#d9d8d2"; c.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 6; i++) {
      const l = 222 + r() * 14;
      c.fillStyle = `rgb(${l | 0},${l | 0},${l - 6 | 0})`;
      c.fillRect(i * 21.33 + 1.5, 0, 19, 128);
      c.fillStyle = "rgba(90,90,85,0.55)"; c.fillRect(i * 21.33, 0, 1.8, 128);
    }
    grain(c, 128, 128, 600, r, 0.05, 1.5);
  });
}

// ---------------------------------------------------------------------------------------------

type Proj = "wall" | "ground" | "auto";

/** Give a mesh world-space UVs (in units of 1/tile metres) by projecting each face along its dominant axis. */
export function projectUVs(mesh: Mesh, tile: number, mode: Proj = "auto") {
  if (mesh.getTotalVertices() === 0) return;
  mesh.computeWorldMatrix(true);
  const world = mesh.getWorldMatrix();
  if (mesh.isVerticesDataPresent(VertexBuffer.UVKind) === false || mesh.isUnIndexed) {
    // make non-indexed so each face can carry its own projection without sharing vertices
  }
  const src = mesh;
  if (!src.isUnIndexed) {
    // convert to non-indexed
    const idx = src.getIndices()!;
    const data: Record<string, { data: ArrayLike<number>; size: number }> = {};
    for (const kind of [VertexBuffer.PositionKind, VertexBuffer.NormalKind, VertexBuffer.UVKind, VertexBuffer.ColorKind]) {
      if (!src.isVerticesDataPresent(kind)) continue;
      const d = src.getVerticesData(kind)!;
      const size = kind === VertexBuffer.PositionKind || kind === VertexBuffer.NormalKind ? 3 : kind === VertexBuffer.UVKind ? 2 : 4;
      const out = new Float32Array(idx.length * size);
      for (let i = 0; i < idx.length; i++) for (let k = 0; k < size; k++) out[i * size + k] = d[idx[i] * size + k];
      data[kind] = { data: out, size };
    }
    for (const kind of Object.keys(data)) src.setVerticesData(kind, data[kind].data as Float32Array, true, data[kind].size);
    src.setIndices(Array.from({ length: idx.length }, (_, i) => i));
  }
  const pos = src.getVerticesData(VertexBuffer.PositionKind)!;
  const n = pos.length / 3;
  const uv = new Float32Array(n * 2);
  const wp: Vector3[] = [];
  for (let i = 0; i < n; i++) wp.push(Vector3.TransformCoordinates(new Vector3(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]), world));
  for (let t = 0; t + 2 < n; t += 3) {
    const a = wp[t], b = wp[t + 1], c = wp[t + 2];
    const nrm = Vector3.Cross(b.subtract(a), c.subtract(a));
    const ax = Math.abs(nrm.x), ay = Math.abs(nrm.y), az = Math.abs(nrm.z);
    let kind: "top" | "x" | "z";
    if (mode === "ground") kind = "top";
    else if (ay >= ax && ay >= az && (mode === "auto" || ay > 0.5 * (ax + ay + az))) kind = "top";
    else kind = ax > az ? "x" : "z";
    for (let k = 0; k < 3; k++) {
      const p = wp[t + k];
      let u: number, v: number;
      if (kind === "top") { u = p.x; v = p.z; }
      else if (kind === "x") { u = p.z; v = p.y; }
      else { u = p.x; v = p.y; }
      uv[(t + k) * 2] = u / tile; uv[(t + k) * 2 + 1] = v / tile;
    }
  }
  src.setVerticesData(VertexBuffer.UVKind, uv, true, 2);
}

export interface RouteTextures {
  stone: DynamicTexture; gravel: DynamicTexture; sett: DynamicTexture; flag: DynamicTexture;
  wicker: DynamicTexture; slat: DynamicTexture; whiteBoard: DynamicTexture;
}

/** Apply the pass-3 textures to the merged static property and route detail. Call after mergeStaticMeshes. */
export function applyRouteTextures(scene: Scene) {
  const T: RouteTextures = {
    stone: stoneWallTex(scene), gravel: gravelTex(scene), sett: settTex(scene), flag: flagTex3(scene),
    wicker: wickerTex(scene), slat: slatTex(scene), whiteBoard: whiteBoardTex(scene),
  };
  type Spec = { tex: DynamicTexture; tile: number; mode: Proj; tint?: Color3 };
  const specs: Record<string, Spec> = {
    houseStone: { tex: T.stone, tile: 2.4, mode: "wall", tint: new Color3(1, 1, 1) },
    houseStoneDark: { tex: T.stone, tile: 2.4, mode: "wall", tint: new Color3(0.86, 0.85, 0.84) },
    ndStone: { tex: T.stone, tile: 2.4, mode: "wall", tint: new Color3(0.95, 0.95, 0.95) },
    rdRubble: { tex: T.stone, tile: 2.4, mode: "auto", tint: new Color3(1.0, 1.0, 1.0) },
    rdGravel: { tex: T.gravel, tile: 1.2, mode: "ground" },
    rdCobble: { tex: T.sett, tile: 1.6, mode: "ground" },
    rdFlag: { tex: T.flag, tile: 2.4, mode: "ground" },
    rdWicker: { tex: T.wicker, tile: 0.22, mode: "auto" },
    rdLounger: { tex: T.slat, tile: 0.6, mode: "auto" },
  };
  for (const m of scene.meshes) {
    if (!(m instanceof Mesh) || !m.material) continue;
    const spec = specs[m.material.name];
    if (!spec) continue;
    const mat = m.material as StandardMaterial;
    if (mat instanceof StandardMaterial) {
      mat.diffuseTexture = spec.tex;
      mat.diffuseColor = spec.tint ?? new Color3(1, 1, 1);
    }
    if (m.material.name === "rdRubble" && mat instanceof StandardMaterial) {
      // retaining walls sit in shade at night: lift them so the coursing and moss still read
      mat.emissiveTexture = spec.tex;
      mat.emissiveColor = new Color3(0.34, 0.33, 0.31);
    }
    projectUVs(m, spec.tile, spec.mode);
  }
  return T;
}

/** Garage GLB (PBR, no UVs): stone walls get the shared stone texture; double doors become white boarded doors with strap hinges. */
export function dressGarage(scene: Scene, T: RouteTextures) {
  for (const name of ["M_Ashlar", "M_AshlarDark"]) {
    const mat = scene.getMaterialByName(name) as PBRMaterial | null;
    if (!mat) continue;
    mat.albedoTexture = T.stone;
    mat.albedoColor = name === "M_Ashlar" ? new Color3(1, 1, 1) : new Color3(0.85, 0.84, 0.82);
  }
  for (const m of scene.meshes) {
    if (!(m instanceof Mesh) || !m.material) continue;
    if (m.material.name === "M_Ashlar" || m.material.name === "M_AshlarDark") projectUVs(m, 2.4, "wall");
  }
  const white = scene.getMaterialByName("M_DoorSage") as PBRMaterial | null;
  if (white) {
    white.albedoTexture = T.whiteBoard;
    white.albedoColor = new Color3(1, 1, 1);
  }
  const seam = scene.getMaterialByName("M_DoorSeam") as PBRMaterial | null;
  if (seam) seam.albedoColor = new Color3(0.62, 0.62, 0.6);
  const iron = new StandardMaterial("rdStrapIron", scene);
  iron.diffuseColor = new Color3(0.06, 0.06, 0.065); iron.specularColor = new Color3(0.1, 0.1, 0.1);
  for (const dn of ["garageDoor", "garageDoorRight"]) {
    const d = scene.getMeshByName(dn) as Mesh | null;
    if (!d) continue;
    d.computeWorldMatrix(true);
    projectUVs(d, 0.8, "wall");
    // strap hinges in door-local space; the courtyard-facing side is local -Z? determine from world bounds
    const bb = d.getBoundingInfo().boundingBox;
    const size = bb.maximum.subtract(bb.minimum);
    const ctr = bb.maximum.add(bb.minimum).scale(0.5);
    // door is thin along local z (depth 0.1). Front (courtyard) face: the garage rotation decides; place on both? No: choose the face pointing to smaller world x? 
    // Determine which local side faces the courtyard: courtyard is at world x less than the door.
    const wm = d.getWorldMatrix();
    const localZ = Vector3.TransformNormal(new Vector3(0, 0, 1), wm).normalize();
    const front = localZ.z > 0 ? 1 : -1; // local sign whose world direction points toward +Z (the courtyard)
    const zf = (front < 0 ? bb.minimum.z : bb.maximum.z) + front * 0.03;
    const hingeAtMinX = dn === "garageDoor"; // left door hinged at its outer (min world x) edge
    // world x direction in local: check
    const localX = Vector3.TransformNormal(new Vector3(1, 0, 0), wm).normalize();
    const minXIsHinge = hingeAtMinX ? localX.x > 0 : localX.x < 0;
    const hx = minXIsHinge ? bb.minimum.x : bb.maximum.x;
    const dir = minXIsHinge ? 1 : -1;
    const w = size.x;
    for (const fy of [0.2, 0.8]) {
      const y = bb.minimum.y + size.y * fy;
      const strap = CreateBox(`rdStrap_${dn}_${fy}`, { width: w * 0.72, height: 0.07, depth: 0.018 }, scene);
      strap.parent = d; strap.position.set(hx + dir * w * 0.38, y, zf); strap.material = iron; strap.isPickable = false;
      const tip = CreateBox(`rdStrapTip_${dn}_${fy}`, { width: 0.09, height: 0.12, depth: 0.02 }, scene);
      tip.parent = d; tip.position.set(hx + dir * w * 0.72, y, zf); tip.material = iron; tip.isPickable = false;
      const pintle = CreateBox(`rdStrapPin_${dn}_${fy}`, { width: 0.08, height: 0.16, depth: 0.03 }, scene);
      pintle.parent = d; pintle.position.set(hx + dir * 0.05, y, zf); pintle.material = iron; pintle.isPickable = false;
    }
    void ctr;
  }
}
