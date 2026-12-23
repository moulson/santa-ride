/**
 * Garage-to-road route detail, matched to Dan's 12 site photos (2026-12-23).
 *
 * Everything here is decoration laid on top of the locked layout: the drive line, the gate gap and the
 * bike path are untouched, and every added prop stands clear of the drive corridor. Geometry is merged
 * per material by Property, so the cost is a handful of extra draw calls.
 *
 * World frame: drive runs from the garage apron (x≈52) straight toward -X along z = 2.2, through the
 * gate gap (x≈6.8), then turns right onto the lane. Walking garage → road, LEFT = -Z, RIGHT = +Z.
 */
import type { Scene } from "@babylonjs/core/scene";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3, Quaternion } from "@babylonjs/core/Maths/math.vector";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";

export interface RouteCtx {
  scene: Scene;
  root: TransformNode;
  /** ground height along the straight drive at world x */
  grade: (x: number) => number;
  /** drive surface top at world x (drive strip top = grade + 0.035) */
  driveZc: number;
  garageY: number;
}

const ZC = 2.2;

function mat(scene: Scene, name: string, c: Color3, spec = 0.04) {
  const m = new StandardMaterial(name, scene);
  m.diffuseColor = c;
  m.specularColor = new Color3(spec, spec, spec);
  return m;
}
function texMat(scene: Scene, name: string, tex: DynamicTexture, spec = 0.03) {
  const m = new StandardMaterial(name, scene);
  m.diffuseTexture = tex;
  m.specularColor = new Color3(spec, spec, spec);
  return m;
}

function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

// ---------------------------------------------------------------- procedural textures (WebP data URLs)

function canvasTex(scene: Scene, name: string, w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const cv = document.createElement("canvas");
  cv.width = w; cv.height = h;
  const c = cv.getContext("2d")!;
  draw(c);
  // Compressed in the browser where WebP encoding exists (smaller GPU-upload payload / memory on phones).
  let url = cv.toDataURL("image/webp", 0.82);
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
  return t;
}

function noise(c: CanvasRenderingContext2D, w: number, h: number, n: number, r: () => number, a = 0.08) {
  for (let i = 0; i < n; i++) {
    const v = r() > 0.5 ? 255 : 0;
    c.fillStyle = `rgba(${v},${v},${v},${a * r()})`;
    c.fillRect(r() * w, r() * h, 1 + r() * 3, 1 + r() * 3);
  }
}

/** Large irregular flagstones (yardstick paving), warm grey-buff. */
function flagTex(scene: Scene) {
  return canvasTex(scene, "rdFlagTex", 256, 256, (c) => {
    const r = rng(7);
    c.fillStyle = "#6d665c"; c.fillRect(0, 0, 256, 256);
    const rows = [0, 58, 104, 170, 214, 256];
    for (let j = 0; j < rows.length - 1; j++) {
      let x = -20 + r() * 40;
      while (x < 256) {
        const w = 48 + r() * 60;
        const l = 58 + r() * 14;
        c.fillStyle = `rgb(${l + 8},${l + 3},${l - 6})`;
        for (const ox of [-256, 0, 256]) c.fillRect(x + 2 + ox, rows[j] + 2, w - 4, rows[j + 1] - rows[j] - 4);
        x += w;
      }
    }
    noise(c, 256, 256, 2500, r, 0.12);
  });
}

/** Rectangular buff paving slabs laid in courses, with a slightly worn centre. */
function slabTex(scene: Scene) {
  return canvasTex(scene, "rdSlabTex", 256, 256, (c) => {
    const r = rng(11);
    c.fillStyle = "#5f584e"; c.fillRect(0, 0, 256, 256);
    for (let j = 0; j < 4; j++) {
      const off = (j % 2) * 32;
      for (let i = -1; i < 5; i++) {
        const l = 62 + r() * 12;
        c.fillStyle = `rgb(${l + 10},${l + 4},${l - 6})`;
        c.fillRect(i * 64 + off + 2, j * 64 + 2, 60, 60);
      }
    }
    noise(c, 256, 256, 2200, r, 0.12);
  });
}

/** Small block pavers in a running bond, warm buff-grey. */
function blockTex(scene: Scene) {
  return canvasTex(scene, "rdBlockTex", 256, 256, (c) => {
    const r = rng(13);
    c.fillStyle = "#4e4942"; c.fillRect(0, 0, 256, 256);
    const bw = 32, bh = 16;
    for (let j = 0; j < 16; j++) {
      const off = (j % 2) * (bw / 2);
      for (let i = -1; i < 9; i++) {
        const l = 52 + r() * 16;
        c.fillStyle = `rgb(${l + 14},${l + 8},${l - 2})`;
        c.fillRect(i * bw + off + 1.5, j * bh + 1.5, bw - 3, bh - 3);
      }
    }
    noise(c, 256, 256, 2000, r, 0.1);
  });
}

/** Rounded cobble setts, grey-brown with mossy joints. */
function cobbleTex(scene: Scene) {
  return canvasTex(scene, "rdCobbleTex", 256, 256, (c) => {
    const r = rng(17);
    c.fillStyle = "#3e3d34"; c.fillRect(0, 0, 256, 256);
    const s = 21.33;
    for (let j = -1; j < 13; j++) {
      const off = (j % 2) * (s / 2);
      for (let i = -1; i < 13; i++) {
        const cx = i * s + off + s / 2, cy = j * s + s / 2;
        const l = 48 + r() * 22;
        c.fillStyle = `rgb(${l + 10},${l + 6},${l - 4})`;
        c.beginPath();
        c.ellipse(cx, cy, s * 0.42, s * 0.38, r() * 0.4 - 0.2, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = `rgba(255,255,255,${0.05 + r() * 0.06})`;
        c.beginPath(); c.ellipse(cx - 1.5, cy - 1.5, s * 0.22, s * 0.16, 0, 0, Math.PI * 2); c.fill();
      }
    }
    noise(c, 256, 256, 1800, r, 0.12);
  });
}

/** Coursed rubble stone wall face. */
function rubbleTex(scene: Scene) {
  return canvasTex(scene, "rdRubbleTex", 256, 128, (c) => {
    const r = rng(23);
    c.fillStyle = "#5a5248"; c.fillRect(0, 0, 256, 128);
    let y = 0;
    while (y < 128) {
      const h = 16 + r() * 12;
      let x = -r() * 30;
      while (x < 256) {
        const w = 22 + r() * 34;
        const l = 56 + r() * 18;
        c.fillStyle = `rgb(${l + 8},${l + 2},${l - 8})`;
        c.fillRect(x + 2, y + 2, w - 3, h - 3);
        x += w;
      }
      y += h;
    }
    noise(c, 256, 128, 1200, r, 0.12);
  });
}

/** Dark stained vertical timber boards. */
function boardTex(scene: Scene) {
  return canvasTex(scene, "rdBoardTex", 128, 128, (c) => {
    const r = rng(29);
    c.fillStyle = "#1c140e"; c.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 8; i++) {
      const l = 16 + r() * 10;
      c.fillStyle = `rgb(${l + 18},${l + 8},${l})`;
      c.fillRect(i * 16 + 1, 0, 14, 128);
    }
    noise(c, 128, 128, 900, r, 0.15);
  });
}

// ---------------------------------------------------------------- geometry helpers

type V3 = [number, number, number];

/** Quad strip mesh from rows of vertices (each row same length). u along rows, v across. */
function stripMesh(name: string, scene: Scene, rows: V3[][], uvScale: [number, number], flip = false) {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const n = rows[0].length;
  let acc = 0;
  rows.forEach((row, i) => {
    if (i > 0) {
      const a = rows[i - 1][0], b = row[0];
      acc += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    }
    let across = 0;
    row.forEach((p, k) => {
      if (k > 0) { const q = row[k - 1]; across += Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); }
      pos.push(p[0], p[1], p[2]);
      uv.push(acc / uvScale[0], across / uvScale[1]);
    });
  });
  for (let i = 0; i < rows.length - 1; i++) {
    for (let k = 0; k < n - 1; k++) {
      const a = i * n + k, b = a + 1, c = a + n, d = c + 1;
      if (!flip) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
    }
  }
  const nrm: number[] = [];
  VertexData.ComputeNormals(pos, idx, nrm);
  const vd = new VertexData();
  vd.positions = pos; vd.indices = idx; vd.normals = nrm; vd.uvs = uv;
  const m = new Mesh(name, scene);
  vd.applyToMesh(m);
  m.receiveShadows = true;
  m.isPickable = false;
  return m;
}

export function buildRouteDetail(ctx: RouteCtx) {
  const { scene, root, grade } = ctx;
  const gy = ctx.garageY;
  const add = <T extends Mesh>(m: T) => { m.parent = root; m.receiveShadows = true; m.isPickable = false; return m; };
  const box = (name: string, w: number, h: number, d: number, x: number, y: number, z: number, m: StandardMaterial, ry = 0) => {
    const b = add(CreateBox(name, { width: w, height: h, depth: d }, scene));
    b.position.set(x, y, z); b.rotation.y = ry; b.material = m; return b;
  };
  const cyl = (name: string, dia: number, h: number, x: number, y: number, z: number, m: StandardMaterial, tess = 12, diaTop?: number) => {
    const c = add(CreateCylinder(name, { diameterBottom: dia, diameterTop: diaTop ?? dia, height: h, tessellation: tess }, scene));
    c.position.set(x, y, z); c.material = m; return c;
  };

  // ---- materials
  const flag = texMat(scene, "rdFlag", flagTex(scene));
  const slab = texMat(scene, "rdSlab", slabTex(scene));
  const block = texMat(scene, "rdBlock", blockTex(scene));
  const cobble = texMat(scene, "rdCobble", cobbleTex(scene));
  const rubble = texMat(scene, "rdRubble", rubbleTex(scene));
  const boards = texMat(scene, "rdBoard", boardTex(scene));
  const coping = mat(scene, "rdCoping", new Color3(0.62, 0.58, 0.5));
  const brick = mat(scene, "rdBrick", new Color3(0.55, 0.28, 0.2));
  const brickGrass = mat(scene, "rdLawnGrass", new Color3(0.24, 0.36, 0.16));
  const inlay = mat(scene, "rdInlay", new Color3(0.26, 0.38, 0.18));
  const sleeper = mat(scene, "rdSleeper", new Color3(0.30, 0.21, 0.13));
  const gravel = mat(scene, "rdGravel", new Color3(0.56, 0.51, 0.42));
  const white = mat(scene, "rdWhitewash", new Color3(0.86, 0.85, 0.8));
  const sage = mat(scene, "rdSage", new Color3(0.62, 0.72, 0.64));
  const sageDark = mat(scene, "rdSageDark", new Color3(0.45, 0.55, 0.48));
  const iron = mat(scene, "rdIron", new Color3(0.08, 0.08, 0.09));
  const yellow = mat(scene, "rdYellow", new Color3(0.85, 0.7, 0.12));
  const binBlack = mat(scene, "rdBinBlack", new Color3(0.1, 0.11, 0.1));
  const binGreen = mat(scene, "rdBinGreen", new Color3(0.18, 0.36, 0.2));
  const tankGreen = mat(scene, "rdTank", new Color3(0.22, 0.36, 0.22));
  const wicker = mat(scene, "rdWicker", new Color3(0.55, 0.47, 0.35));
  const cushion = mat(scene, "rdCushion", new Color3(0.75, 0.72, 0.62));
  const wood = mat(scene, "rdWood", new Color3(0.42, 0.3, 0.18));
  const tyre = mat(scene, "rdTyre", new Color3(0.05, 0.05, 0.05));
  const butt = mat(scene, "rdButtBlue", new Color3(0.14, 0.27, 0.48));
  const glass = new StandardMaterial("rdGlass", scene);
  glass.diffuseColor = new Color3(0.7, 0.8, 0.85); glass.alpha = 0.32;
  glass.specularColor = new Color3(0.5, 0.5, 0.5);
  const ghFrame = mat(scene, "rdGhFrame", new Color3(0.50, 0.38, 0.24));
  const plant = mat(scene, "rdPlant", new Color3(0.22, 0.36, 0.16));
  const potMat = mat(scene, "rdPot", new Color3(0.5, 0.3, 0.2));
  const pantile = mat(scene, "rdPantile", new Color3(0.5, 0.27, 0.17));
  const warm = new StandardMaterial("rdWarm", scene);
  warm.diffuseColor = new Color3(0.9, 0.75, 0.45); warm.emissiveColor = new Color3(0.75, 0.55, 0.28);
  const benchWood = mat(scene, "rdBench", new Color3(0.38, 0.26, 0.16));

  // pass-2 materials
  const whiteTrim = mat(scene, "rdWhiteTrim", new Color3(0.92, 0.91, 0.87));
  const sashGlass = mat(scene, "rdSashGlass", new Color3(0.16, 0.19, 0.24), 0.5);
  const slate = mat(scene, "rdSlate", new Color3(0.26, 0.28, 0.31));
  const hoseBlue = mat(scene, "rdHoseBlue", new Color3(0.16, 0.32, 0.62));
  const canGreen = mat(scene, "rdCan", new Color3(0.2, 0.42, 0.22));
  const moss = mat(scene, "rdMoss", new Color3(0.3, 0.4, 0.2));
  const soil = mat(scene, "rdSoil", new Color3(0.28, 0.22, 0.16));
  const sack = mat(scene, "rdSack", new Color3(0.88, 0.87, 0.82));
  const hedgeM = mat(scene, "rdHedgeBank", new Color3(0.16, 0.25, 0.13));
  const bark = mat(scene, "rdBark", new Color3(0.3, 0.24, 0.18));
  const loungerM = mat(scene, "rdLounger", new Color3(0.42, 0.3, 0.2));
  const shrub = mat(scene, "rdShrub", new Color3(0.3, 0.28, 0.18));
  const gateTimber = mat(scene, "rdGateTimber", new Color3(0.5, 0.33, 0.2));
  const bankGrass = mat(scene, "rdBankGrass", new Color3(0.27, 0.36, 0.18));

  const surfTop = (x: number) => grade(x) + 0.1;
  const YARD_TOP = gy + 0.1; // courtyard flagstone top (apron level is flat)

  // helpers -----------------------------------------------------------------
  /** Flat quad (two triangles), any orientation; doubleSided adds the reverse winding. */
  const quad = (name: string, pts: V3[], m: StandardMaterial, both = false) => {
    const pos = pts.flat();
    const idx = [0, 1, 2, 0, 2, 3];
    if (both) idx.push(0, 2, 1, 0, 3, 2);
    const nrm: number[] = []; VertexData.ComputeNormals(pos, idx, nrm);
    const vd = new VertexData(); vd.positions = pos; vd.indices = idx; vd.normals = nrm;
    const me = add(new Mesh(name, scene)); vd.applyToMesh(me); me.material = m;
    return me;
  };
  /** Vertical wall along X whose top follows a height profile h(x) above grade. Builds front face, top and coping. */
  const profileWall = (name: string, x0: number, x1: number, zFace: number, thick: number, top: (x: number) => number, m: StandardMaterial, cap: StandardMaterial | null, dir = -1) => {
    // dir = -1: zFace is the +Z face (wall extends toward -Z); dir = +1: zFace is the -Z face.
    const steps = Math.max(1, Math.ceil(Math.abs(x1 - x0) / 0.75));
    const zBack = zFace + dir * thick;
    const fRows: V3[][] = [], tRows: V3[][] = [];
    for (let i = 0; i <= steps; i++) {
      const x = x0 + (x1 - x0) * (i / steps);
      const g = grade(x), t = top(x);
      fRows.push([[x, g - 0.3, zFace], [x, t, zFace]]);
      tRows.push([[x, t, zFace], [x, t, zBack]]);
    }
    const f = add(stripMesh(name, scene, fRows, [1.2, 1.2], dir < 0)); f.material = m;
    const tt = add(stripMesh(name + "Top", scene, tRows, [1.2, 1.2], dir > 0)); tt.material = cap ?? m;
    if (cap) {
      const cRows: V3[][] = [];
      for (let i = 0; i <= steps; i++) {
        const x = x0 + (x1 - x0) * (i / steps);
        const t = top(x);
        cRows.push([[x, t - 0.02, zFace - dir * 0.04], [x, t + 0.07, zFace - dir * 0.04]]);
      }
      const c = add(stripMesh(name + "CopeFace", scene, cRows, [1, 1], dir > 0)); c.material = cap;
    }
  };
  /** Flat raised platform top between x0..x1, z0..z1 at absolute height y. */
  const platform = (name: string, x0: number, x1: number, z0: number, z1: number, y: number, m: StandardMaterial, uv: [number, number] = [2, 2]) => {
    const rows: V3[][] = [[[x0, y, z0], [x0, y, z1]], [[x1, y, z0], [x1, y, z1]]];
    const me = add(stripMesh(name, scene, rows, uv)); me.material = m; return me;
  };
  /** Vertical face along X at z, from y0 to y1. */
  const faceX = (name: string, x0: number, x1: number, z: number, y0: number, y1: number, m: StandardMaterial, flip = false) => {
    const rows: V3[][] = [[[x0, y0, z], [x0, y1, z]], [[x1, y0, z], [x1, y1, z]]];
    const me = add(stripMesh(name, scene, rows, [1.2, 1.2], flip)); me.material = m; return me;
  };
  /** Vertical face along Z at x. */
  const faceZ = (name: string, x: number, z0: number, z1: number, y0: number, y1: number, m: StandardMaterial, flip = false) => {
    const rows: V3[][] = [[[x, y0, z0], [x, y1, z0]], [[x, y0, z1], [x, y1, z1]]];
    const me = add(stripMesh(name, scene, rows, [1.2, 1.2], flip)); me.material = m; return me;
  };

  // ================================================================ 1. Surfaces
  const surface = (name: string, x0: number, x1: number, z0: number, z1: number, m: StandardMaterial, uv: [number, number], yLift = 0) => {
    const rows: V3[][] = [];
    const steps = Math.max(1, Math.ceil(Math.abs(x1 - x0) / 1.0));
    for (let i = 0; i <= steps; i++) {
      const x = x0 + (x1 - x0) * (i / steps);
      const y = surfTop(x) + yLift;
      rows.push([[x, y, z0], [x, y, z1]]);
    }
    const mesh = add(stripMesh(name, scene, rows, uv));
    mesh.material = m;
    return mesh;
  };
  // apron courtyard: large square flagstones
  {
    const rows: V3[][] = [[[51.6, YARD_TOP, -3.35], [51.6, YARD_TOP, 3.72]], [[57.95, YARD_TOP, -3.35], [57.95, YARD_TOP, 3.72]]];
    const m = add(stripMesh("rdApronFlags", scene, rows, [2.2, 2.2]));
    m.material = flag;
  }
  surface("rdSurfFlags", 44.5, 51.8, ZC - 1.55, ZC + 1.55, flag, [2.2, 2.2]);
  // lighter rectangular slabs up the slope
  surface("rdSurfSlabs", 36.0, 44.6, ZC - 1.55, ZC + 1.55, slab, [1.8, 1.8]);
  // small squarish block cobbles past the crest, then the cobbled lane
  surface("rdSurfBlocks", 25.5, 36.1, ZC - 1.55, ZC + 1.55, block, [1.3, 1.3]);
  surface("rdSurfCobbleA", 13.2, 25.6, ZC - 1.55, ZC + 1.55, cobble, [1.1, 1.1]);
  surface("rdSurfCobbleB", 6.9, 13.3, ZC - 1.75, ZC + 1.75, cobble, [1.1, 1.1]);

  // diamond inlay in the courtyard: thin soil/gravel border, brick band, grass centre, brick tips
  {
    const cx = 54.6, cz = 0.3, y = YARD_TOP + 0.006;
    const half = 1.15, band = 0.22;
    const dia = (s: number, yy: number, m: StandardMaterial, name: string) => {
      quad(name, [[cx + s, yy, cz], [cx, yy, cz + s], [cx - s, yy, cz], [cx, yy, cz - s]], m);
    };
    dia(half + 0.12, y, soil, "rdDiamondBorder");
    dia(half, y + 0.002, brick, "rdDiamondBrick");
    dia(half - band, y + 0.004, inlay, "rdDiamondGrass");
    for (const [dx, dz] of [[half + 0.35, 0], [-half - 0.35, 0], [0, half + 0.35], [0, -half - 0.35]]) {
      const s = 0.22;
      quad("rdDiamondTip", [[cx + dx + s, y, cz + dz], [cx + dx, y, cz + dz + s], [cx + dx - s, y, cz + dz], [cx + dx, y, cz + dz - s]], brick);
    }
  }

  // faded dashed yellow line along the RIGHT of the block cobbles
  for (let x = 26.0; x < 35.6; x += 1.3) {
    const xa = x, xb = Math.min(x + 0.8, 35.8);
    const rows: V3[][] = [[[xa, surfTop(xa) + 0.006, ZC + 0.95], [xa, surfTop(xa) + 0.006, ZC + 1.07]], [[xb, surfTop(xb) + 0.006, ZC + 0.95], [xb, surfTop(xb) + 0.006, ZC + 1.07]]];
    const m = add(stripMesh("rdYellowDash", scene, rows, [1, 1])); m.material = yellow;
  }

  // ================================================================ 2. Garage courtyard details
  // black downpipe on the left bay front, beside the pale green door
  cyl("rdDownpipe", 0.08, 2.9, 57.93, gy + 1.45, -2.02, iron, 8);
  box("rdHopper", 0.14, 0.18, 0.16, 57.92, gy + 2.85, -2.02, iron);
  // coiled blue hose on the ground by the wall, yellow hose beside it
  {
    const t = add(CreateTorus("rdHoseBlue", { diameter: 0.5, thickness: 0.06, tessellation: 14 }, scene));
    t.position.set(57.6, gy + 0.12, -2.45); t.material = hoseBlue;
    const t2 = add(CreateTorus("rdHoseYel", { diameter: 0.36, thickness: 0.05, tessellation: 14 }, scene));
    t2.position.set(57.62, gy + 0.18, -2.45); t2.material = yellow;
  }
  const pot = (x: number, z: number, base: number, s = 1) => {
    cyl("rdPot", 0.34 * s, 0.32 * s, x, base + 0.16 * s, z, potMat, 10, 0.42 * s);
    const b = add(CreateSphere("rdPotPlant", { diameter: 0.46 * s, segments: 5 }, scene));
    b.position.set(x, base + 0.45 * s, z); b.scaling.y = 0.8; b.material = plant;
  };
  // terracotta pot left of the garage doors (left when facing the doors = world -Z)
  pot(57.7, -3.0 - 0.0 + 0.0, gy + 0.05, 1.0);
  pot(53.6, -2.9, gy + 0.05, 1.0);

  // dark brown boarded double doors on the lean-to end facing the courtyard
  {
    const z = -2.96;
    box("rdLeanDoor", 1.6, 1.95, 0.06, 52.95, gy + 0.98, z, boards);
    box("rdLeanDoorSplit", 0.03, 1.95, 0.02, 52.95, gy + 0.98, z + 0.035, iron);
    box("rdLeanDoorFrameL", 0.08, 2.05, 0.09, 52.1, gy + 1.02, z, wood);
    box("rdLeanDoorFrameR", 0.08, 2.05, 0.09, 53.8, gy + 1.02, z, wood);
    box("rdLeanDoorHead", 1.8, 0.1, 0.09, 52.95, gy + 2.02, z, wood);
    for (const s of [-1, 1]) box("rdLeanDoorBrace", 0.7, 0.08, 0.03, 52.95 + s * 0.4, gy + 1.0, z + 0.04, wood).rotation.z = s * 0.7;
    for (const yy of [0.4, 1.6]) for (const s of [-1, 1]) box("rdLeanHinge", 0.3, 0.05, 0.02, 52.95 + s * 0.62, gy + yy, z + 0.04, iron);
  }

  // ================================================================ 3. Raised garden: tall retaining wall, steps, beds, greenhouse
  // Retaining wall on the LEFT: ~waist/chest high beside the courtyard, lower as the path rises.
  const RW_Z = ZC - 1.75; // path-side face (z 0.45)
  const rwTop = (x: number) => grade(x) + Math.max(0.42, Math.min(1.25, 1.25 - (48.0 - x) * 0.085));
  profileWall("rdRetainL", 36.0, 48.0, RW_Z, 0.5, rwTop, rubble, coping, -1);
  // back face of the raised garden's retaining soil mass (top level with the garden)
  // three stone steps built into the wall at the courtyard end
  for (let i = 0; i < 3; i++) {
    const xa = 48.0 - (i + 1) * 0.55, h = rwTop(48.0) - gy;
    const sh = h * (i + 1) / 3;
    void xa;
    // steps run in Z at the courtyard end of the wall (x 48.0–49.2), climbing from the courtyard onto the raised garden
    // kept inside the wall footprint (z -0.05..0.45) so nothing sticks into the drive
    const zTop = RW_Z - 0.5, sd = 0.5 / 3;
    box("rdWallStep", 1.0, sh + 0.1, sd, 48.5, gy + (sh + 0.1) / 2 - 0.1, zTop + (3 - i - 0.5) * sd, rubble);
  }
  // raised garden ground behind the wall (top surface), from the wall back to z -4.6
  {
    const rows: V3[][] = [];
    for (let x = 28.5; x <= 48.01; x += 1) {
      const t = x >= 36 ? rwTop(x) : grade(x) + 0.42;
      rows.push([[x, t, RW_Z - 0.5], [x, t, -5.2]]);
    }
    const m = add(stripMesh("rdRaisedGarden", scene, rows, [2, 2], true)); m.material = gravel;
    // drop from raised garden to the lower ground at its back edge
    const bRows: V3[][] = [];
    for (let x = 28.5; x <= 48.01; x += 1) {
      const t = x >= 36 ? rwTop(x) : grade(x) + 0.42;
      bRows.push([[x, grade(x) - 0.2, -5.2], [x, t, -5.2]]);
    }
    const bm = add(stripMesh("rdRaisedGardenBack", scene, bRows, [1.2, 1.2], true)); bm.material = rubble;
  }
  const gardenTop = (x: number) => (x >= 36 ? rwTop(x) : grade(x) + 0.42);

  // sleeper-edged gravel beds on the raised garden
  const raisedBed = (x0: number, x1: number, z0: number, z1: number) => {
    const xm = (x0 + x1) / 2, zm = (z0 + z1) / 2, t = gardenTop(xm);
    box("rdBedGravel", Math.abs(x1 - x0) - 0.2, 0.04, Math.abs(z1 - z0) - 0.2, xm, t + 0.2, zm, gravel);
    for (const z of [z0, z1]) box("rdSleeperEdge", Math.abs(x1 - x0), 0.24, 0.14, xm, t + 0.12, z, sleeper);
    for (const x of [x0, x1]) box("rdSleeperEnd", 0.14, 0.24, Math.abs(z1 - z0), x, t + 0.12, zm, sleeper);
    const r = rng(Math.round(x0 * 10));
    for (let i = 0; i < 4; i++) {
      const x = x0 + 0.5 + r() * (Math.abs(x1 - x0) - 1), z = Math.min(z0, z1) + 0.4 + r() * (Math.abs(z1 - z0) - 0.8);
      const b = add(CreateSphere("rdBedPlant", { diameter: 0.35 + r() * 0.2, segments: 5 }, scene));
      b.position.set(x, t + 0.3, z); b.scaling.y = 0.7; b.material = plant;
    }
  };
  raisedBed(37.5, 42.5, -3.6, -1.2);
  raisedBed(43.2, 46.6, -3.6, -1.6);

  // two small terracotta pots against the retaining wall, white sack near the beds
  pot(44.0, RW_Z + 0.22, surfTop(44.0), 0.6);
  pot(43.4, RW_Z + 0.22, surfTop(43.4), 0.55);
  {
    const s = add(CreateSphere("rdSack", { diameter: 0.7, segments: 6 }, scene));
    s.position.set(36.6, gardenTop(36.6) + 0.25, -0.6); s.scaling.set(1.2, 0.6, 0.9); s.material = sack;
  }

  // RIGHT side of the path: low stone border, smooth grassy bank rising to a trimmed hedge, bare branching tree
  profileWall("rdRightBorder", 36.5, 47.5, ZC + 1.7, 0.3, (x) => grade(x) + 0.28, rubble, coping, +1);
  {
    const xs: number[] = [];
    for (let x = 32.6; x <= 47.6; x += 0.6) xs.push(x);
    const bump = (x: number) => 0.08 * Math.sin(x * 1.7) + 0.05 * Math.sin(x * 3.9 + 1.0);
    // bank profile across z: gentle slope from the border up to the hedge foot, then level behind
    const prof: [number, number][] = [[ZC + 2.0, -0.9], [ZC + 2.02, 0.3], [ZC + 2.35, 0.55], [ZC + 2.8, 0.95], [ZC + 3.3, 1.35], [ZC + 3.8, 1.6], [ZC + 4.3, 1.7], [ZC + 5.2, 1.75]];
    const rows: V3[][] = xs.map((x) => prof.map(([z, h]) => [x, grade(x) + h + bump(x) * (h / 1.75), z] as V3));
    const m = add(stripMesh("rdHedgeBankSlope", scene, rows, [2, 2], true)); m.material = bankGrass;
    // trimmed hedge on top: rounded cross-section sitting on the bank top
    const hp: [number, number, number][] = [[ZC + 3.9, 1.62, 0], [ZC + 3.95, 2.25, 0], [ZC + 4.2, 2.6, 0], [ZC + 4.6, 2.68, 0], [ZC + 5.0, 2.55, 0], [ZC + 5.2, 2.15, 0], [ZC + 5.25, 1.7, 0]];
    const hRows: V3[][] = xs.map((x) => {
      const end = Math.min(1, (x - 32.6) / 1.2, (47.6 - x) / 1.2 + 0.3);
      const k = 0.75 + 0.25 * Math.max(0, end);
      return hp.map(([z, y]) => [x, grade(x) + 1.62 * k + (y - 1.62) * k + bump(x) * 0.6 + 0.04 * Math.sin(x * 5.1 + z), ZC + 4.6 + (z - ZC - 4.6) * k] as V3);
    });
    const hm = add(stripMesh("rdHedgeTop", scene, hRows, [1.5, 1.5])); hm.material = hedgeM;
    for (const [xi, flip] of [[0, false], [xs.length - 1, true]] as const) {
      const row = rows[xi];
      const x = xs[xi];
      const eRows: V3[][] = row.map((p) => [[p[0], grade(x) - 0.3, p[2]], [p[0], p[1], p[2]]] as V3[]);
      const em = add(stripMesh("rdHedgeBankEnd", scene, eRows, [2, 2], flip)); em.material = bankGrass;
    }
  }
  {
    // bare tree: trunk that forks into limbs, each limb splitting into smaller branches and twigs
    const x = 41.0, z = ZC + 3.9, g = grade(x) + 1.6;
    const limb = (p: V3, dir: V3, len: number, r0: number, r1: number) => {
      const d = new Vector3(...dir).normalize();
      const c = cyl("rdTreeBranch", r0 * 2, len, 0, 0, 0, bark, 5, r1 * 2);
      c.position.set(p[0] + d.x * len / 2, p[1] + d.y * len / 2, p[2] + d.z * len / 2);
      c.rotationQuaternion = Quaternion.FromUnitVectorsToRef(Vector3.Up(), d, new Quaternion());
      return [p[0] + d.x * len, p[1] + d.y * len, p[2] + d.z * len] as V3;
    };
    const top = limb([x, g, z], [0.05, 1, 0.02], 1.7, 0.15, 0.1);
    const mains: [V3, number][] = [
      [limb(top, [-0.7, 0.75, -0.35], 1.5, 0.1, 0.06), 1],
      [limb(top, [0.65, 0.8, -0.3], 1.6, 0.1, 0.06), -1],
      [limb(top, [0.1, 0.95, 0.35], 1.4, 0.09, 0.05), 1],
      [limb([x, g + 1.2, z], [-0.85, 0.45, -0.5], 1.3, 0.07, 0.04), -1],
    ];
    for (const [e, s] of mains) {
      const a1 = limb(e, [s * 0.6, 0.7, -0.45], 1.1, 0.055, 0.025);
      const a2 = limb(e, [-s * 0.35, 0.8, 0.4], 1.0, 0.05, 0.022);
      limb(a1, [s * 0.8, 0.5, -0.2], 0.7, 0.025, 0.01);
      limb(a1, [s * 0.2, 0.6, -0.7], 0.6, 0.022, 0.01);
      limb(a2, [-s * 0.6, 0.6, 0.3], 0.65, 0.022, 0.01);
      limb(a2, [s * 0.3, 0.7, 0.6], 0.55, 0.02, 0.01);
    }
  }

  // greenhouse: timber-framed glazed greenhouse on a low stone/brick base (existing glass box x 29.4–34.6, z -3.9..-0.7)
  {
    const x0 = 29.4, x1 = 34.6, z0 = -3.9, z1 = -0.7, eave = 1.55, ridge = 2.45;
    const zm = (z0 + z1) / 2;
    const base = grade((x0 + x1) / 2);
    const bt = gardenTop(32) - base; // raised-garden level relative to base
    // stone base plinth
    box("rdGhPlinth", x1 - x0 + 0.2, 0.45, z1 - z0 + 0.2, (x0 + x1) / 2, base + bt + 0.02, zm, rubble);
    const y0 = base + bt + 0.25; // sill level
    // timber frame: corner posts, mid posts, sill and eaves rails
    for (const x of [x0, (x0 + x1) / 2, x1]) for (const z of [z0, z1]) box("rdGhPost", 0.07, eave - 0.25, 0.07, x, y0 + (eave - 0.25) / 2, z, ghFrame);
    for (const z of [(z0 + z1) / 2]) for (const x of [x0, x1]) box("rdGhPost", 0.07, eave - 0.25, 0.07, x, y0 + (eave - 0.25) / 2, z, ghFrame);
    for (const z of [z0, z1]) {
      box("rdGhSill", x1 - x0, 0.06, 0.07, (x0 + x1) / 2, y0 + 0.03, z, ghFrame);
      box("rdGhEave", x1 - x0 + 0.1, 0.07, 0.08, (x0 + x1) / 2, base + eave, z, ghFrame);
    }
    for (const x of [x0, x1]) {
      box("rdGhSillE", 0.07, 0.06, z1 - z0, x, y0 + 0.03, zm, ghFrame);
      box("rdGhEaveE", 0.08, 0.07, z1 - z0 + 0.1, x, base + eave, zm, ghFrame);
    }
    // glazing bars on long sides
    for (let x = x0 + 0.65; x < x1 - 0.1; x += 0.65) for (const z of [z0, z1]) box("rdGhBar", 0.04, eave - 0.3, 0.04, x, y0 + (eave - 0.25) / 2, z, ghFrame);
    // pitched glazed roof with glazing bars and ridge
    const roof = (za: number, ya: number, zb: number, yb: number, name: string) => {
      const rows: V3[][] = [[[x0 - 0.05, base + ya, za], [x1 + 0.05, base + ya, za]], [[x0 - 0.05, base + yb, zb], [x1 + 0.05, base + yb, zb]]];
      const m = add(stripMesh(name, scene, rows, [1, 1], za > zb)); m.material = glass;
    };
    roof(z0 - 0.1, eave, zm, ridge, "rdGhRoofL");
    roof(z1 + 0.1, eave, zm, ridge, "rdGhRoofR");
    box("rdGhRidge", x1 - x0 + 0.2, 0.07, 0.09, (x0 + x1) / 2, base + ridge + 0.02, zm, ghFrame);
    for (let x = x0; x <= x1 + 0.01; x += (x1 - x0) / 6) {
      for (const [za, zb] of [[z0 - 0.1, zm], [z1 + 0.1, zm]]) {
        const len = Math.hypot(zb - za, ridge - eave);
        const bar = box("rdGhRoofBar", 0.045, 0.045, len, x, base + (eave + ridge) / 2 + 0.02, (za + zb) / 2, ghFrame);
        bar.rotation.x = -Math.atan2(ridge - eave, zb - za);
      }
    }
    // glazed gable ends with timber frame (sloping rafters + centre post)
    for (const x of [x0, x1]) {
      quad("rdGhGable", [[x, base + eave, z0], [x, base + ridge, zm], [x, base + eave, z1], [x, base + eave, z0]], glass, true);
      for (const ze of [z0, z1]) {
        const len = Math.hypot(zm - ze, ridge - eave);
        const bar = box("rdGhGableRafter", 0.06, 0.06, len, x, base + (eave + ridge) / 2, (ze + zm) / 2, ghFrame);
        bar.rotation.x = -Math.atan2(ridge - eave, zm - ze);
      }
      box("rdGhGablePost", 0.06, ridge - eave, 0.06, x, base + (eave + ridge) / 2 - 0.0, zm + 0.45 * (x === x1 ? 0 : 0), ghFrame);
    }
    // door in the gable facing the path end (+X): timber frame, glazed upper half
    box("rdGhDoor", 0.05, 1.85, 0.72, x1 + 0.03, y0 + 0.92, zm, ghFrame);
    box("rdGhDoorPane", 0.02, 0.8, 0.56, x1 + 0.06, y0 + 1.38, zm, glass);
    cyl("rdGhFinial", 0.06, 0.25, x1 + 0.05, base + ridge + 0.12, zm, ghFrame, 6);
  }

  // bins at the crest, slightly to the right: one black, two green
  {
    const bin = (x: number, z: number, m: StandardMaterial) => {
      const g = surfTop(x);
      box("rdBin", 0.58, 0.95, 0.66, x, g + 0.48, z, m);
      box("rdBinLid", 0.62, 0.07, 0.7, x, g + 0.98, z, m);
      box("rdBinLidLip", 0.64, 0.03, 0.72, x, g + 0.93, z, iron);
      for (const s of [-0.2, 0.2]) cyl("rdBinWheel", 0.18, 0.06, x + s, g + 0.09, z + 0.3, tyre, 8).rotation.x = Math.PI / 2;
    };
    bin(35.3, ZC + 2.45, binBlack);
    bin(34.6, ZC + 2.45, binGreen);
    bin(33.9, ZC + 2.45, binGreen);
  }

  // ================================================================ 4. Lawn (raised, low mossy wall) and loungers
  {
    const x0 = 22.0, x1 = 29.0, z0 = -6.2, z1 = ZC - 2.35; // z1 -0.15
    const LH = 0.38;
    const top = (x: number) => grade(x) + LH;
    // lawn top
    {
      const rows: V3[][] = [];
      for (let x = x0; x <= x1 + 0.01; x += 1) rows.push([[x, top(x), z0], [x, top(x), z1]]);
      const m = add(stripMesh("rdLawn", scene, rows, [2, 2], true)); m.material = brickGrass;
    }
    // very low rough stone border with mossy coping along the path side, and the end faces
    profileWall("rdLawnWall", x0, x1, z1 + 0.12, 0.3, (x) => top(x) + 0.12, rubble, moss, -1);
    faceZ("rdLawnEnd0", x0, z0, z1 + 0.12, grade(x0) - 0.2, top(x0), rubble);
    faceZ("rdLawnEnd1", x1, z0, z1 + 0.12, grade(x1) - 0.2, top(x1), rubble, true);
    // loungers
    const lounger = (x: number, z: number, ry: number) => {
      const g = top(x);
      const L = (dx: number, dz: number): [number, number] => [x + dx * Math.cos(ry) + dz * Math.sin(ry), z - dx * Math.sin(ry) + dz * Math.cos(ry)];
      // seat along local z, head/back at local -z
      box("rdLoungerSeat", 0.64, 0.07, 1.3, x, g + 0.34, z, loungerM, ry);
      const [bx, bz] = L(0, -0.92);
      const back = box("rdLoungerBack", 0.64, 0.06, 0.85, bx, g + 0.62, bz, loungerM, ry);
      back.rotation.x = 0.95;
      for (let k = 0; k < 3; k++) {
        const [sx, sz] = L(0, -0.72 - k * 0.18);
        const sl = box("rdLoungerSlat", 0.6, 0.03, 0.06, sx, g + 0.45 + k * 0.17, sz, sleeper, ry);
        void sl;
      }
      for (const [sx0, sz0] of [[-0.27, -0.55], [0.27, -0.55], [-0.27, 0.55], [0.27, 0.55]]) {
        const [lx, lz] = L(sx0, sz0);
        box("rdLoungerLeg", 0.05, 0.32, 0.05, lx, g + 0.16, lz, loungerM, ry);
      }
      for (const sx0 of [-0.34, 0.34]) {
        const [ax, az] = L(sx0, -0.1);
        box("rdLoungerArm", 0.05, 0.04, 0.9, ax, g + 0.56, az, loungerM, ry);
        const [px, pz] = L(sx0, 0.3);
        box("rdLoungerArmPost", 0.04, 0.22, 0.04, px, g + 0.45, pz, loungerM, ry);
      }
    };
    lounger(24.0, -3.6, 0.25);
    lounger(26.6, -3.8, -0.1);
  }

  // ================================================================ 5. Raised house patio (garden gable of the house)
  {
    const x0 = 13.22, x1 = 21.4, z0 = -5.6, z1 = 0.02;
    const PH = 0.62; // patio height above ground
    const py = PH;
    platform("rdPatioTop", x0, x1, z0, z1, py, flag, [1.6, 1.6]);
    // retaining wall facing the lane (+Z) and the garden end (+X), with coping
    faceX("rdPatioWallLane", x0, x1, z1, -0.2, py, rubble, true);
    box("rdPatioCopeLane", x1 - x0 + 0.1, 0.08, 0.36, (x0 + x1) / 2, py + 0.02, z1 - 0.1, coping);
    faceZ("rdPatioWallEnd", x1, z0, z1, -0.2, py, rubble, true);
    box("rdPatioCopeEnd", 0.36, 0.08, z1 - z0 + 0.2, x1 - 0.1, py + 0.02, (z0 + z1) / 2, coping);
    // steps down from the patio to the lane, at the lane-side edge near the house corner... placed mid-wall
    for (let i = 0; i < 3; i++) {
      const h = PH * (3 - i) / 3;
      box("rdPatioStep", 1.1, h, 0.32, 19.6, h / 2, z1 + 0.16 + i * 0.32, coping);
    }
    // diamond brick inlay in the patio flagstones
    {
      const cx = 16.6, cz = -2.6, y = py + 0.006, half = 0.8;
      quad("rdPatioDiamondBorder", [[cx + half + 0.1, y, cz], [cx, y, cz + half + 0.1], [cx - half - 0.1, y, cz], [cx, y, cz - half - 0.1]], soil);
      quad("rdPatioDiamond", [[cx + half, y + 0.002, cz], [cx, y + 0.002, cz + half], [cx - half, y + 0.002, cz], [cx, y + 0.002, cz - half]], brick);
      quad("rdPatioDiamondIn", [[cx + half - 0.18, y + 0.004, cz], [cx, y + 0.004, cz + half - 0.18], [cx - half + 0.18, y + 0.004, cz], [cx, y + 0.004, cz - half + 0.18]], inlay);
    }
    // house garden gable (x = 13.2): white French doors, white sash window above, stone already
    const hx = x0 + 0.01;
    box("rdFrenchSurround", 0.05, 2.3, 1.95, hx, py + 1.15, -1.6, whiteTrim);
    box("rdFrenchPaneL", 0.03, 2.05, 0.82, hx + 0.03, py + 1.05, -2.02, sashGlass);
    box("rdFrenchPaneR", 0.03, 2.05, 0.82, hx + 0.03, py + 1.05, -1.18, sashGlass);
    box("rdFrenchMull", 0.04, 2.1, 0.06, hx + 0.04, py + 1.05, -1.6, whiteTrim);
    for (let i = 0; i < 3; i++) box("rdFrenchBar", 0.04, 0.035, 1.7, hx + 0.045, py + 0.55 + i * 0.52, -1.6, whiteTrim);
    // sash window upstairs on the gable
    box("rdGableSash", 0.05, 1.3, 1.2, hx, 4.0, -2.4, whiteTrim);
    box("rdGableSashPane", 0.03, 1.12, 1.02, hx + 0.03, 4.0, -2.4, sashGlass);
    box("rdGableSashBar", 0.04, 0.04, 1.02, hx + 0.04, 4.0, -2.4, whiteTrim);
    box("rdGableSashBarV", 0.04, 1.12, 0.04, hx + 0.04, 4.0, -2.4, whiteTrim);
    // grey woven wicker tub chairs: solid rounded woven shell (back and sides) rising from a woven base, cushion, small table
    const chair = (x: number, z: number, ry: number) => {
      // local: opening toward +x when ry = 0
      const seg = (name: string, rB: number, rT: number, h: number, y: number, a0: number, a1: number, m: StandardMaterial) => {
        const c = add(CreateCylinder(name, { diameterBottom: rB * 2, diameterTop: rT * 2, height: h, tessellation: 14, arc: (a1 - a0) / (Math.PI * 2), enclose: false }, scene));
        c.position.set(x, y, z); c.rotation.y = ry + a0; c.material = m; return c;
      };
      // base drum
      const base = cyl("rdChairBase", 0.6, 0.3, x, py + 0.17, z, wicker, 14, 0.64);
      void base;
      for (const [lx, lz] of [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]]) {
        const px = x + lx * Math.cos(ry) + lz * Math.sin(ry), pz = z - lx * Math.sin(ry) + lz * Math.cos(ry);
        cyl("rdChairFoot", 0.05, 0.04, px, py + 0.02, pz, iron, 5);
      }
      // shell: arc from about 35deg to 325deg around the back (local -x is angle PI), open at the front
      seg("rdChairShell", 0.32, 0.36, 0.46, py + 0.55, Math.PI * 0.2, Math.PI * 1.8, wicker);
      // rolled top rim
      const rim = add(CreateTorus("rdChairRim", { diameter: 0.72, thickness: 0.055, tessellation: 16 }, scene));
      rim.position.set(x, py + 0.78, z); rim.material = wicker;
      cyl("rdChairCushion", 0.56, 0.08, x, py + 0.36, z, cushion, 14);
    };
    chair(15.2, -3.4, Math.PI / 2 + 0.3);
    chair(15.3, -1.9, Math.PI / 2 - 0.25);
    cyl("rdPatioTable", 0.66, 0.04, 16.3, py + 0.64, -2.65, wicker, 14);
    cyl("rdPatioTableRim", 0.68, 0.03, 16.3, py + 0.615, -2.65, wicker, 14);
    cyl("rdPatioTableLeg", 0.12, 0.6, 16.3, py + 0.3, -2.65, wicker, 8, 0.09);
    cyl("rdPatioTableFoot", 0.4, 0.04, 16.3, py + 0.02, -2.65, wicker, 10);
    // shrub partly hiding the chairs, pots along the patio wall
    {
      const b = add(CreateSphere("rdPatioShrub", { diameter: 1.3, segments: 6 }, scene));
      b.position.set(17.9, py + 0.55, -4.6); b.scaling.set(1.3, 0.9, 1); b.material = shrub;
    }
    pot(14.2, -4.8, py, 0.9);
    pot(19.2, -0.5, py, 0.8);
    pot(20.6, -1.2, py, 0.7);
  }

  // ================================================================ 6. Cobbled lane: house side wall (left), whitewashed outbuilding (right)
  // house side wall faces the lane at z = 0, x 6.6 .. 13.2
  {
    const wz = 0.012;
    const sash = (x: number, y: number, w: number, h: number) => {
      box("rdSashSurround", w + 0.16, h + 0.16, 0.05, x, y, wz + 0.02, whiteTrim);
      box("rdSashPane", w, h, 0.03, x, y, wz + 0.05, sashGlass);
      box("rdSashBarH", w, 0.04, 0.02, x, y, wz + 0.07, whiteTrim);
      box("rdSashBarV", 0.04, h, 0.02, x, y, wz + 0.07, whiteTrim);
      box("rdSashSill", w + 0.24, 0.07, 0.1, x, y - h / 2 - 0.08, wz + 0.04, coping);
    };
    sash(11.9, 1.7, 0.85, 1.35);
    sash(9.0, 4.0, 0.9, 1.25);
    sash(11.9, 4.0, 0.9, 1.25);
    // pale green side door with small pane above
    box("rdSideDoorFrame", 1.1, 2.15, 0.05, 10.1, 1.07, wz + 0.02, coping);
    box("rdSideDoor", 0.92, 2.02, 0.04, 10.1, 1.01, wz + 0.045, sage);
    box("rdSideDoorPane", 0.62, 0.3, 0.03, 10.1, 2.32, wz + 0.045, sashGlass);
    box("rdSideDoorPaneFrame", 0.76, 0.42, 0.02, 10.1, 2.32, wz + 0.03, coping);
    box("rdSideDoorKnob", 0.05, 0.05, 0.04, 10.45, 1.0, wz + 0.08, iron);
    // black downpipe
    cyl("rdHouseDownpipe", 0.09, 5.1, 8.0, 2.55, 0.07, iron, 8);
    box("rdHouseHopper", 0.16, 0.2, 0.14, 8.0, 5.0, 0.08, iron);

    // props along the wall: yellow hose on wall reel, blue water butt, green watering can, dark green oil tank
    {
      const reel = add(CreateTorus("rdHoseReel", { diameter: 0.42, thickness: 0.11, tessellation: 14 }, scene));
      reel.position.set(12.75, 0.95, 0.14); reel.rotation.x = Math.PI / 2; reel.material = yellow;
      box("rdHoseReelBracket", 0.08, 0.08, 0.14, 12.75, 0.95, 0.07, iron);
    }
    cyl("rdWaterButt", 0.6, 0.95, 12.1, 0.48, 0.36, butt, 12);
    cyl("rdButtLid", 0.64, 0.05, 12.1, 0.97, 0.36, iron, 12);
    // watering can: body, spout, handle
    cyl("rdCan", 0.26, 0.32, 11.35, 0.16, 0.3, canGreen, 10);
    const spout = cyl("rdCanSpout", 0.05, 0.34, 11.52, 0.26, 0.3, canGreen, 6, 0.03);
    spout.rotation.z = -0.9;
    const hd = add(CreateTorus("rdCanHandle", { diameter: 0.22, thickness: 0.03, tessellation: 10 }, scene));
    hd.position.set(11.35, 0.4, 0.3); hd.rotation.x = Math.PI / 2; hd.material = canGreen;
    // rectangular oil tank
    box("rdOilTank", 1.5, 1.05, 0.62, 8.75, 0.53, 0.36, tankGreen);
    box("rdOilTankLid", 1.54, 0.05, 0.66, 8.75, 1.07, 0.36, tankGreen);
    box("rdOilTankCap", 0.12, 0.06, 0.12, 8.3, 1.12, 0.36, iron);
  }

  // whitewashed single-storey outbuilding on the right, slate roof, pale green door with black hinges
  {
    const x0 = 15.6, x1 = 22.0, z0 = ZC + 2.2, z1 = ZC + 5.6;
    const xm = (x0 + x1) / 2, zm = (z0 + z1) / 2, g = 0;
    box("rdOutBody", x1 - x0, 2.4, z1 - z0, xm, g + 1.2, zm, white);
    const eave = 2.4, ridge = 3.25;
    const roofSide = (za: number, zb: number) => {
      const rows: V3[][] = [[[x0 - 0.2, g + eave, za], [x1 + 0.2, g + eave, za]], [[x0 - 0.2, g + ridge, zb], [x1 + 0.2, g + ridge, zb]]];
      const m = add(stripMesh("rdOutRoof", scene, rows, [1, 1], za > zb)); m.material = slate;
    };
    roofSide(z0 - 0.2, zm); roofSide(z1 + 0.2, zm);
    for (const x of [x0, x1]) {
      quad("rdOutGable", [[x, g + eave, z0], [x, g + ridge, zm], [x, g + eave, z1], [x, g + eave, z0]], white, true);
    }
    box("rdOutDoorFrame", 1.15, 2.12, 0.04, xm, g + 1.06, z0 - 0.015, coping);
    box("rdOutDoor", 0.95, 2.0, 0.06, xm, g + 1.0, z0 - 0.03, sage);
    for (const yy of [0.4, 1.6]) box("rdOutHinge", 0.36, 0.06, 0.02, xm - 0.26, g + yy, z0 - 0.07, iron);
    box("rdOutHandle", 0.04, 0.12, 0.04, xm + 0.32, g + 1.0, z0 - 0.08, iron);
    box("rdOutWinFrame", 0.72, 0.72, 0.04, xm + 2.0, g + 1.6, z0 - 0.02, whiteTrim);
    box("rdOutWin", 0.58, 0.58, 0.05, xm + 2.0, g + 1.6, z0 - 0.03, sashGlass);
  }

  // ================================================================ 7. Wooden double gates: arched tops, diagonal bracing, black ironwork
  // The existing leaves stand open against the side walls (the intro bike rides through), so detail them in place.
  {
    // Open leaves run along X at x 6.85..8.55: left leaf z≈0.60, right leaf z≈3.80. The rider coming down the
    // drive sees the faces toward the drive centre: left leaf +Z face (rails end at z 0.66), right leaf -Z face
    // (rails start at z 3.73). Detail goes just proud of those faces.
    for (const [zc, side] of [[0.6, 1], [3.8, -1]] as const) {
      const zf = zc + side * 0.075; // plank face toward the drive
      const xa = 6.86, xb = 8.54;
      for (let x = xa + 0.07; x < xb - 0.04; x += 0.15) {
        // arched top: taller toward the free (meeting) end of the leaf, x≈8.55
        const d = (xb - x) / (xb - xa);
        const hTop = 1.42 + 0.28 * Math.cos(d * Math.PI / 2);
        box("rdGatePlank", 0.14, hTop - 0.08, 0.02, x, (hTop + 0.08) / 2, zf, gateTimber);
      }
      const zo = zf + side * 0.015;
      const br = box("rdGateBrace", Math.hypot(xb - xa - 0.2, 1.05), 0.12, 0.025, (xa + xb) / 2, 0.72, zo, sleeper);
      // brace rises from the hinge end (x≈xa) toward the free end
      br.rotation.z = Math.atan2(1.05, xb - xa - 0.2);
      for (const yy of [0.35, 1.15]) box("rdGateHinge", 0.5, 0.07, 0.02, xa + 0.3, yy, zo + side * 0.005, iron);
      box("rdGateLatch", 0.25, 0.06, 0.02, xb - 0.2, 0.95, zo + side * 0.005, iron);
    }
  }
}
