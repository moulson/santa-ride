import type { Scene } from "@babylonjs/core/scene";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { DRIVE } from "./config";
import { createGlow } from "./night";

/**
 * Holy Trinity churchyard (Boltby) opposite the house, and the sandstone terrace across the lane.
 * World frame: lane along +Z, church side is -X, house side +X. Everything is static and gets merged per
 * material by Property.mergeStaticMeshes.
 */
export interface YardMats {
  grass: StandardMaterial;
  hedge: StandardMaterial;
  tree: StandardMaterial;
  hill: StandardMaterial;
  houseStone: StandardMaterial;
  houseStoneDark: StandardMaterial;
  darkTile: StandardMaterial;
  winFrame: StandardMaterial;
  pane: StandardMaterial;
  paneWarm: StandardMaterial;
  doorWhite: StandardMaterial;
  paver: StandardMaterial;
}

function m(scene: Scene, name: string, c: Color3, emissive = 0) {
  const x = new StandardMaterial(name, scene);
  x.diffuseColor = c;
  x.specularColor = Color3.Black();
  if (emissive > 0) x.emissiveColor = c.scale(emissive);
  return x;
}

/** The road wall line (matches road.ts) and the churchyard's extent along the lane. */
export const WALL_X = -(DRIVE.roadHalfWidth + 0.95);
export const YARD_Z0 = -5;
export const YARD_Z1 = 25;
/** Gate centre along the lane: just ahead of where the bike swings out of the drive. */
export const GATE_Z = 9.5;
/** World x of the church porch front (road-facing). */
const PORCH_FRONT_X = -12.75;

const SLOPE_X0 = WALL_X, SLOPE_X1 = -12.5, Y_WALL = 0.5, Y_TOP = 1.4;
/** Churchyard ground height: sits a little above the lane inside the wall, rising to the church's level. */
export function yardY(x: number): number {
  if (x >= SLOPE_X0) return Y_WALL;
  if (x <= SLOPE_X1) return Y_TOP;
  return Y_WALL + (Y_TOP - Y_WALL) * (SLOPE_X0 - x) / (SLOPE_X0 - SLOPE_X1);
}

/** Flat-shaded polygon (convex, CCW seen from the front) as one mesh; used for gables, arches and pointed windows. */
function poly(scene: Scene, name: string, pts: Vector3[], material: StandardMaterial, parent: TransformNode): Mesh {
  const n = Vector3.Cross(pts[1].subtract(pts[0]), pts[2].subtract(pts[0])).normalize();
  const positions: number[] = [], normals: number[] = [], indices: number[] = [];
  // both windings, so the face shows whichever way the handedness falls
  for (const p of pts) { positions.push(p.x, p.y, p.z); normals.push(n.x, n.y, n.z); }
  for (const p of pts) { positions.push(p.x, p.y, p.z); normals.push(-n.x, -n.y, -n.z); }
  for (let i = 1; i < pts.length - 1; i++) indices.push(0, i, i + 1, pts.length, pts.length + i + 1, pts.length + i);
  const mesh = new Mesh(name, scene);
  const vd = new VertexData();
  vd.positions = positions; vd.normals = normals; vd.indices = indices;
  vd.uvs = new Array((positions.length / 3) * 2).fill(0);
  vd.applyToMesh(mesh);
  mesh.material = material;
  mesh.parent = parent;
  return mesh;
}

function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

function signTexture(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture("noParkingTex", { width: 256, height: 224 }, scene, true);
  const g = tex.getContext() as CanvasRenderingContext2D;
  g.fillStyle = "#f4f4f1"; g.fillRect(0, 0, 256, 224);
  g.strokeStyle = "#bdbdb8"; g.lineWidth = 6; g.strokeRect(3, 3, 250, 218);
  g.textAlign = "center"; g.textBaseline = "middle";
  g.fillStyle = "#111111"; g.font = "bold 62px Arial, Helvetica, sans-serif";
  g.fillText("PLEASE", 128, 66);
  g.fillStyle = "#cc1414"; g.font = "bold 40px Arial, Helvetica, sans-serif";
  g.fillText("NO PARKING", 128, 140);
  tex.update();
  return tex;
}

function noticeTexture(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture("churchNoticeTex", { width: 512, height: 300 }, scene, true);
  const g = tex.getContext() as CanvasRenderingContext2D;
  g.fillStyle = "#1b1e21"; g.fillRect(0, 0, 512, 300);
  g.fillStyle = "#f1f0ea"; g.fillRect(14, 86, 484, 200);
  g.fillStyle = "#e9e9e4"; g.textAlign = "center"; g.textBaseline = "middle";
  g.font = "bold 30px Arial, Helvetica, sans-serif";
  g.fillText("HOLY TRINITY CHURCH", 256, 30);
  g.font = "bold 22px Arial, Helvetica, sans-serif";
  g.fillText("BOLTBY", 256, 62);
  g.fillStyle = "#9a9a94";
  for (let i = 0; i < 6; i++) g.fillRect(34, 110 + i * 26, 190 + (i * 53) % 120, 8);
  g.fillStyle = "#b8c4d8"; g.fillRect(320, 108, 150, 74);
  g.fillStyle = "#d6c9a6"; g.fillRect(320, 196, 150, 74);
  tex.update();
  return tex;
}

export function buildChurchyard(scene: Scene, root: TransformNode, k: YardMats) {
  const yard = new TransformNode("churchyard", scene);
  yard.parent = root;

  const stone = m(scene, "cyStone", new Color3(0.76, 0.63, 0.45), 0.07);
  const stoneLight = m(scene, "cyStoneLight", new Color3(0.86, 0.77, 0.6));
  const stoneWall = m(scene, "cyWall", new Color3(0.72, 0.58, 0.4), 0.08);
  const slate = m(scene, "cySlate", new Color3(0.27, 0.29, 0.33));
  const dark = m(scene, "cyDark", new Color3(0.14, 0.16, 0.19));
  const yew = m(scene, "cyYew", new Color3(0.07, 0.2, 0.1));
  const timber = m(scene, "cyTimber", new Color3(0.3, 0.19, 0.11));
  const lampMat = m(scene, "cyLamp", new Color3(0.1, 0.11, 0.12));
  const stoneGrey = [
    m(scene, "cyHead0", new Color3(0.56, 0.56, 0.53)),
    m(scene, "cyHead1", new Color3(0.68, 0.67, 0.62)),
    m(scene, "cyHead2", new Color3(0.44, 0.46, 0.42)),
  ];
  const pathStone = m(scene, "cyPath", new Color3(0.66, 0.63, 0.57));
  const verge = m(scene, "cyVerge", new Color3(0.28, 0.48, 0.2));

  const box = (name: string, w: number, h: number, d: number, x: number, y: number, z: number, mat: StandardMaterial, parent: TransformNode = yard) => {
    const b = CreateBox(name, { width: w, height: h, depth: d }, scene);
    b.material = mat; b.position.set(x, y, z); b.parent = parent;
    return b;
  };
  const zA = YARD_Z0, zB = YARD_Z1, zLen = zB - zA, zMid = (zA + zB) / 2;

  // ---- Ground: verge by the lane, the rise inside the wall, flat top, plus flat fill beyond the yard ----
  const vg = CreateGround("cyVergeStrip", { width: 0.7, height: zLen }, scene);
  vg.material = verge; vg.position.set(-(DRIVE.roadHalfWidth + 0.35), 0.005, zMid); vg.parent = yard;
  {
    const run = SLOPE_X0 - SLOPE_X1, rise = Y_TOP - Y_WALL;
    const slope = CreateGround("cySlope", { width: Math.hypot(run, rise) + 0.05, height: zLen }, scene);
    slope.material = k.grass;
    slope.position.set((SLOPE_X0 + SLOPE_X1) / 2, (Y_WALL + Y_TOP) / 2, zMid);
    slope.rotation.z = -Math.atan2(rise, run);
    slope.parent = yard;
    const top = CreateGround("cyTop", { width: 40, height: zLen }, scene);
    top.material = k.grass; top.position.set(SLOPE_X1 - 20 + 0.02, Y_TOP, zMid); top.parent = yard;
    const fill = CreateGround("cyFill", { width: 70, height: 36 }, scene);
    fill.material = k.grass; fill.position.set(-3.8 - 35, -0.03, zA - 18 + 0.01); fill.parent = yard;
    const wood = CreateGround("cyWoodland", { width: 44, height: zLen + 70 }, scene);
    wood.material = k.grass; wood.position.set(-74.5, Y_TOP, zMid + 20); wood.parent = yard;
  }

  // ---- Road wall with a gate gap between two pyramid-capped piers ----
  const pierW = 0.55, gapHalf = 0.7;
  const pierZ = [GATE_Z - gapHalf - pierW / 2, GATE_Z + gapHalf + pierW / 2];
  const wallRuns: [number, number][] = [[zA, pierZ[0] - pierW / 2], [pierZ[1] + pierW / 2, zB]];
  wallRuns.forEach(([a, b], i) => {
    const len = b - a;
    box(`cyWall${i}`, 0.5, 0.85, len, WALL_X, 0.425, (a + b) / 2, stoneWall);
    box(`cyCoping${i}`, 0.6, 0.12, len, WALL_X, 0.91, (a + b) / 2, stoneLight);
    // inside face: a little rubble variety, and moss on the coping
    for (let z = a + 0.8; z < b - 0.4; z += 2.6) {
      box(`cyMoss${i}_${z}`, 0.3, 0.05, 0.55, WALL_X, 0.99, z, k.hedge);
    }
  });
  for (let i = 0; i < 2; i++) {
    const pz = pierZ[i];
    box(`cyPier${i}`, 0.6, 1.5, pierW, WALL_X, 0.75, pz, stoneWall);
    box(`cyPierBand${i}`, 0.68, 0.1, 0.63, WALL_X, 1.55, pz, stoneLight);
    const cap = CreateCylinder(`cyPierCap${i}`, { height: 0.42, diameterTop: 0.04, diameterBottom: 0.78 * Math.SQRT2, tessellation: 4 }, scene);
    cap.rotation.y = Math.PI / 4; cap.position.set(WALL_X, 1.82, pz); cap.material = stoneLight; cap.parent = yard;
  }
  // threshold slab + inner step, and the timber gate (closed)
  box("cyThreshold", 1.4, 0.12, 1.0, WALL_X, 0.06, GATE_Z, stoneLight);
  for (let i = 0; i < 4; i++) box(`cyStep${i}`, 0.52, 0.18 * (i + 1), 1.0, WALL_X - 0.6 - i * 0.5, 0.09 * (i + 1), GATE_Z, stoneLight);
  {
    const gw = gapHalf * 2 - 0.04, gy0 = 0.14;
    box("cyGateStileL", 0.07, 1.25, 0.09, WALL_X, gy0 + 0.625, GATE_Z - gw / 2 + 0.045, timber);
    box("cyGateStileR", 0.07, 1.25, 0.09, WALL_X, gy0 + 0.625, GATE_Z + gw / 2 - 0.045, timber);
    for (const y of [0.25, 0.7, 1.15]) box(`cyGateRail${y}`, 0.05, 0.09, gw, WALL_X + 0.035, gy0 + y, GATE_Z, timber);
    for (let s = 0; s < 8; s++) {
      const z = GATE_Z - gw / 2 + 0.2 + s * ((gw - 0.4) / 7);
      box(`cyGateSlat${s}`, 0.04, 1.1 + (s % 2) * 0.12, 0.05, WALL_X - 0.025, gy0 + 0.6 + (s % 2) * 0.06, z, timber);
    }
  }

  // ---- Noticeboard just inside the wall, LEFT of the gate seen from the lane (the -Z side) ----
  {
    const nz = GATE_Z - 2.4, nx = WALL_X - 0.95, base = yardY(nx);
    for (const dz of [-0.78, 0.78]) box(`cyNoticePost${dz}`, 0.1, 2.0, 0.1, nx, base + 1.0, nz + dz, timber);
    box("cyNoticeFrame", 0.09, 1.0, 1.9, nx + 0.05, base + 1.5, nz, dark);
    const noticeMat = new StandardMaterial("churchNoticeMat", scene);
    noticeMat.diffuseColor = Color3.Black(); noticeMat.specularColor = Color3.Black();
    const nt = noticeTexture(scene);
    noticeMat.emissiveTexture = nt;
    const face = CreatePlane("cyNoticeFace", { width: 1.8, height: 0.92 }, scene);
    face.material = noticeMat; face.rotation.y = -Math.PI / 2; face.position.set(nx + 0.1, base + 1.5, nz); face.parent = yard;
  }

  // ---- 'PLEASE / NO PARKING' signs on the verge IN FRONT of the wall ----
  {
    const sMat = new StandardMaterial("noParkingMat", scene);
    sMat.diffuseColor = Color3.Black(); sMat.specularColor = Color3.Black();
    sMat.emissiveTexture = signTexture(scene);
    const backMat = m(scene, "cySignBack", new Color3(0.9, 0.9, 0.88));
    const sx = WALL_X + 0.4; // verge, between wall and kerb
    const sign = (name: string, z: number, yaw: number, roll: number, bottom: number, withPost: boolean) => {
      const n = new TransformNode(name, scene);
      n.parent = yard; n.position.set(sx, bottom, z); n.rotation.set(roll, yaw, 0);
      box(name + "Back", 0.03, 0.5, 0.56, -0.012, 0.25, 0, backMat, n);
      const face = CreatePlane(name + "Face", { width: 0.56, height: 0.5 }, scene);
      face.material = sMat; face.rotation.y = -Math.PI / 2; face.position.set(0.006, 0.25, 0); face.parent = n;
      if (withPost) box(name + "Post", 0.06, bottom + 0.2, 0.06, -0.05, -bottom / 2 + 0.1, 0, lampMat, n);
    };
    // one leans against the +Z pier beside the gate; the other stands on a post further along the wall
    sign("cySignLean", pierZ[1] + pierW / 2 + 0.36, 0.45, -0.22, 0.0, false);
    sign("cySignPost", GATE_Z + 5.4, 0.3, 0, 0.5, true);
  }

  // ---- Lamp post just behind the +Z pier, yew, hedges, trees ----
  {
    const lx = WALL_X - 0.75, lz = pierZ[1] + 0.2, by = yardY(lx);
    const pole = CreateCylinder("cyLampPole", { height: 5.6, diameterTop: 0.09, diameterBottom: 0.15, tessellation: 6 }, scene);
    pole.material = lampMat; pole.position.set(lx, by + 2.8, lz); pole.parent = yard;
    box("cyLampHead", 0.34, 0.1, 0.34, lx, by + 5.65, lz, lampMat);
    box("cyLampLantern", 0.26, 0.4, 0.26, lx, by + 5.9, lz, m(scene, "cyLampGlass", new Color3(1, 0.82, 0.5), 1));
    const glow = createGlow(scene, "cyLampGlow", 3.2, new Color3(1, 0.78, 0.4), 0.75);
    glow.position.set(lx, by + 5.9, lz); glow.parent = yard;
    const lc = CreateCylinder("cyLampCap", { height: 0.2, diameterTop: 0.03, diameterBottom: 0.44, tessellation: 4 }, scene);
    lc.rotation.y = Math.PI / 4; lc.material = lampMat; lc.position.set(lx, by + 6.2, lz); lc.parent = yard;

    // tall dark columnar yew right of the church (as seen from the road)
    const yx = -8.0, yz = GATE_Z + 6.5, yb = yardY(yx);
    const trunk = CreateCylinder("cyYewTrunk", { height: 1.2, diameter: 0.4, tessellation: 5 }, scene);
    trunk.material = timber; trunk.position.set(yx, yb + 0.6, yz); trunk.parent = yard;
    const lower = CreateCylinder("cyYewLow", { height: 5.0, diameterTop: 3.0, diameterBottom: 3.4, tessellation: 7 }, scene);
    lower.material = yew; lower.position.set(yx, yb + 3.5, yz); lower.parent = yard;
    const upper = CreateCylinder("cyYewHigh", { height: 2.4, diameterTop: 1.3, diameterBottom: 3.0, tessellation: 7 }, scene);
    upper.material = yew; upper.position.set(yx, yb + 7.2, yz); upper.parent = yard;
    // a second, smaller one near the porch path
    const y2 = CreateCylinder("cyYew2", { height: 3.8, diameterTop: 0.4, diameterBottom: 2.0, tessellation: 7 }, scene);
    y2.material = yew; y2.position.set(-11.5, yardY(-11.5) + 2.5, GATE_Z - 6.5); y2.parent = yard;
  }
  // boundary hedges across the yard ends and the back
  for (const z of [zA + 0.4, zB - 0.4]) {
    for (let x = WALL_X - 0.6; x > -52; x -= 4) {
      const xc = x - 2;
      box(`cyHedgeEnd${z}_${x}`, 4.05, 2.0, 0.9, xc, yardY(xc) + 0.85, z, k.hedge);
    }
  }
  for (let z = zA; z < zB; z += 4) box(`cyHedgeBack${z}`, 0.9, 1.7, 4.05, -48, Y_TOP + 0.8, z + 2, k.hedge);
  // hedge running along the wall at the +Z end of the yard, like the one behind the wall in the lane view
  for (let z = GATE_Z + 11; z < zB - 0.6; z += 4) box(`cyHedgeFront${z}`, 1.0, 1.5, 4.05, WALL_X - 0.9, Y_WALL + 0.7, z + 2, k.hedge);
  // bare winter trees behind the church and wooded hill beyond
  const rt = rng(7);
  for (let i = 0; i < 9; i++) {
    const tx = -28 - rt() * 16, tz = zA + 2 + (i / 8) * (zLen - 4) + (rt() - 0.5) * 3;
    const h = 4 + rt() * 2.5;
    box(`cyTrunk${i}`, 0.35, h, 0.35, tx, Y_TOP + h / 2, tz, timber);
    box(`cyCanopy${i}`, 3 + rt() * 1.6, 3 + rt(), 3 + rt() * 1.6, tx, Y_TOP + h + 1.0, tz, k.tree);
  }
  [[-62, 18, 9], [-76, 10, 15], [-68, 52, 12], [-86, 36, 20]].forEach(([hx, hz, hh], i) => {
    box(`cyHill${i}`, 26, hh, 54, hx, hh / 2 + 0.6, hz, k.tree);
    box(`cyHillTop${i}`, 16, hh * 0.3, 40, hx - 4, hh + hh * 0.15 + 0.6, hz, k.hill);
  });

  // ---- Path: gate to porch (flagged strip following the rise) ----
  const porchX = PORCH_FRONT_X + 0.2, porchZ = GATE_Z - 3.0;
  {
    const x0 = WALL_X - 2.7, z0 = GATE_Z, x1 = porchX - 0.5, z1 = porchZ;
    const len = Math.hypot(x1 - x0, z1 - z0), n = Math.ceil(len / 1.0);
    const yaw = Math.atan2(x1 - x0, z1 - z0); // along the path
    for (let i = 0; i <= n; i++) {
      const t = i / n, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
      const s = box(`cyFlag${i}`, 0.95, 0.05, len / n + 0.12, x, yardY(x) + 0.03, z, pathStone);
      s.rotation.y = yaw;
    }
  }

  // ---- Headstones: upright slabs and a few crosses, facing the road ----
  {
    const r = rng(11);
    const px0 = WALL_X - 2.7, pz0 = GATE_Z, px1 = porchX, pz1 = porchZ;
    const distToPath = (x: number, z: number) => {
      const dx = px1 - px0, dz = pz1 - pz0, tt = Math.max(0, Math.min(1, ((x - px0) * dx + (z - pz0) * dz) / (dx * dx + dz * dz)));
      return Math.hypot(x - (px0 + dx * tt), z - (pz0 + dz * tt));
    };
    const placed: [number, number][] = [];
    let tries = 0;
    while (placed.length < 56 && tries++ < 2000) {
      const front = placed.length < 34; // most in the strip between wall and church
      const x = front ? -5.4 - r() * 8.0 : -13 - r() * 22;
      const z = zA + 1.5 + r() * (zLen - 3);
      if (distToPath(x, z) < 1.4) continue;
      if (x < -12.0 && x > -22.5 && z > -1.8 && z < 15.2) continue; // church footprint
      if (Math.hypot(x - -8.0, z - (GATE_Z + 6.5)) < 2.6) continue; // yew
      if (Math.abs(z - (GATE_Z - 2.4)) < 1.6 && x > -7) continue; // noticeboard
      if (Math.abs(z - GATE_Z) < 1.6 && x > -6.6) continue; // gate approach
      if (placed.some(([qx, qz]) => Math.hypot(qx - x, qz - z) < 1.7)) continue;
      placed.push([x, z]);
      const mat = stoneGrey[Math.floor(r() * 3)];
      const yaw = (r() - 0.5) * 0.35, lean = (r() - 0.5) * 0.1, gy = yardY(x);
      if (r() < 0.2) {
        const c = new TransformNode(`cyCross${placed.length}`, scene);
        c.parent = yard; c.position.set(x, gy, z); c.rotation.set(0, yaw, lean);
        box("v", 0.14, 1.25, 0.14, 0, 0.62, 0, mat, c);
        box("h", 0.14, 0.14, 0.55, 0, 0.95, 0, mat, c);
        box("b", 0.4, 0.14, 0.6, 0, 0.07, 0, mat, c);
      } else {
        const h = 0.7 + r() * 0.45, w = 0.45 + r() * 0.25;
        const c = new TransformNode(`cyHead${placed.length}`, scene);
        c.parent = yard; c.position.set(x, gy, z); c.rotation.set(0, yaw, lean);
        box("s", 0.12, h, w, 0, h / 2, 0, mat, c);
        box("t", 0.14, 0.1, w * 0.7, 0, h + 0.03, 0, mat, c);
      }
    }
  }

  // ---- The church ----
  const glass = m(scene, "cyGlass", new Color3(0.95, 0.66, 0.3), 1);
  buildChurch(scene, yard, { stone, stoneLight, slate, dark, timber, glass, k }, porchX, porchZ);
}

function buildChurch(
  scene: Scene, yard: TransformNode,
  c: { stone: StandardMaterial; stoneLight: StandardMaterial; slate: StandardMaterial; dark: StandardMaterial; timber: StandardMaterial; glass: StandardMaterial; k: YardMats },
  porchX: number, porchZ: number,
) {
  const { stone, stoneLight, slate, dark, timber, glass } = c;
  // Nave: long axis along the lane (Z), road-facing wall at x = -14.5, ground at the top of the rise.
  const NW = 6.4, NL = 9.5, NH = 3.8, PITCH = 0.75;
  const cx = -14.5 - NW / 2, cz = 6.75, by = Y_TOP;
  const g = new TransformNode("parishChurch", scene);
  g.parent = yard; g.position.set(cx, by, cz);
  const box = (name: string, w: number, h: number, d: number, x: number, y: number, z: number, mat: StandardMaterial, parent: TransformNode = g) => {
    const b = CreateBox(name, { width: w, height: h, depth: d }, scene);
    b.material = mat; b.position.set(x, y, z); b.parent = parent;
    return b;
  };
  const V = (x: number, y: number, z: number) => new Vector3(x, y, z);
  const gabledRoof = (tag: string, w: number, wallH: number, len: number, zc: number) => {
    const hw = w / 2, rise = Math.tan(PITCH) * hw;
    const slabW = hw / Math.cos(PITCH) + 0.35;
    for (const s of [-1, 1] as const) {
      const sl = box(`${tag}Roof${s}`, slabW, 0.24, len + 0.6, s * hw / 2, wallH + Math.tan(PITCH) * hw / 2 + 0.06, zc, slate);
      sl.rotation.z = s * -PITCH;
    }
    box(`${tag}Ridge`, 0.34, 0.16, len + 0.7, 0, wallH + rise + 0.08, zc, slate);
    return rise;
  };

  // nave walls + plinth
  box("nave", NW, NH, NL, 0, NH / 2, 0, stone);
  box("plinth", NW + 0.2, 0.35, NL + 0.2, 0, 0.17, 0, stoneLight);
  const riseN = gabledRoof("nave", NW, NH, NL, 0);
  for (const s of [-1, 1] as const) {
    poly(scene, `naveGable${s}`, s > 0
      ? [V(-NW / 2, NH, NL / 2 + 0.01), V(NW / 2, NH, NL / 2 + 0.01), V(0, NH + riseN, NL / 2 + 0.01)]
      : [V(NW / 2, NH, -NL / 2 - 0.01), V(-NW / 2, NH, -NL / 2 - 0.01), V(0, NH + riseN, -NL / 2 - 0.01)], stone, g);
  }
  // chancel (lower, narrower) at the +Z end
  const CW = 4.6, CL = 3.2, CH = 3.0, ccz = NL / 2 + CL / 2 - 0.1;
  box("chancel", CW, CH, CL, 0, CH / 2, ccz, stone);
  const riseC = gabledRoof("chancel", CW, CH, CL, ccz);
  poly(scene, "chancelGable", [V(-CW / 2, CH, ccz + CL / 2 + 0.01), V(CW / 2, CH, ccz + CL / 2 + 0.01), V(0, CH + riseC, ccz + CL / 2 + 0.01)], stone, g);
  // west tower (-Z end) with a pyramid cap
  const TW = 3.3, TH = 8.0, tcz = -NL / 2 - TW / 2 + 0.1;
  box("tower", TW, TH, TW, 0, TH / 2, tcz, stone);
  box("towerBand", TW + 0.16, 0.14, TW + 0.16, 0, TH - 1.2, tcz, stoneLight);
  box("towerBase", TW + 0.2, 0.35, TW + 0.2, 0, 0.17, tcz, stoneLight);
  const cap = CreateCylinder("towerCap", { height: 2.4, diameterTop: 0.08, diameterBottom: (TW + 0.5) * Math.SQRT2, tessellation: 4 }, scene);
  cap.rotation.y = Math.PI / 4; cap.position.set(0, TH + 1.2, tcz); cap.material = slate; cap.parent = g;
  for (const side of [1, -1] as const) {
    box(`louvre${side}`, 0.08, 1.3, 0.7, side * (TW / 2 + 0.02), TH - 2.3, tcz, dark);
    box(`louvreN${side}`, 0.7, 1.3, 0.08, 0, TH - 2.3, tcz + side * (TW / 2 + 0.02), dark);
  }
  box("towerSlit", 0.06, 1.1, 0.22, TW / 2 + 0.02, 3.8, tcz, dark);

  // road-facing (+X) wall details: lancet windows with pale surrounds, buttresses, gabled porch
  const wallX = NW / 2;
  const lancet = (name: string, z: number, y0: number, w: number, h: number, x: number, face: 1 | -1 = 1) => {
    box(`${name}S`, 0.05, h + 0.2, w + 0.22, x, y0 + h / 2 + 0.05, z, stoneLight);
    box(`${name}P`, 0.05, h, w, x + face * 0.03, y0 + h / 2, z, glass);
    const xx = x + face * 0.03;
    poly(scene, `${name}T`, face > 0
      ? [V(xx + 0.001, y0 + h, z - w / 2), V(xx + 0.001, y0 + h, z + w / 2), V(xx + 0.001, y0 + h + w * 0.8, z)]
      : [V(xx - 0.001, y0 + h, z + w / 2), V(xx - 0.001, y0 + h, z - w / 2), V(xx - 0.001, y0 + h + w * 0.8, z)], glass, g);
  };
  const porchLocalZ = porchZ - cz;
  for (const z of [-3.2, 3.4]) lancet(`win${z}`, z, 1.2, 0.62, 1.35, wallX + 0.03);
  lancet("winChancel", ccz, 1.1, 0.55, 1.1, CW / 2 + 0.03);
  lancet("winChancelL", ccz, 1.1, 0.55, 1.1, -CW / 2 - 0.03, -1);
  for (const z of [-2.2, 2.1, 4.75]) box(`buttress${z}`, 0.5, 2.7, 0.42, wallX + 0.22, 1.35, z, stoneLight);
  // porch
  const PD = 1.8, PW = 2.5, PH = 2.55;
  const pxl = wallX + PD / 2 - 0.05;
  box("porch", PD, PH, PW, pxl, PH / 2, porchLocalZ, stone);
  for (const s of [-1, 1] as const) {
    const r = box(`porchRoof${s}`, PD + 0.45, 0.2, PW / 2 / Math.cos(PITCH) + 0.25, pxl, PH + Math.tan(PITCH) * PW / 4 + 0.06, porchLocalZ + s * PW / 4, slate);
    r.rotation.x = s * PITCH;
  }
  const px = wallX + PD - 0.05 + 0.01;
  const pr = Math.tan(PITCH) * PW / 2;
  poly(scene, "porchGable", [V(px, PH, porchLocalZ + PW / 2), V(px, PH, porchLocalZ - PW / 2), V(px, PH + pr, porchLocalZ)].reverse(), stone, g);
  box("porchDoor", 0.06, 1.75, 0.95, px + 0.02, 0.9, porchLocalZ, dark);
  poly(scene, "porchArch", [V(px + 0.05, 1.77, porchLocalZ - 0.475), V(px + 0.05, 1.77, porchLocalZ + 0.475), V(px + 0.05, 2.4, porchLocalZ)].reverse(), dark, g);
  box("porchStep", 0.7, 0.14, 1.5, px + 0.35, 0.07, porchLocalZ, stoneLight);
}

/** Honey-sandstone terrace on the house side of the lane, beyond Dan's detached neighbour (photo: right-hand cottages). */
export function buildTerrace(scene: Scene, root: TransformNode, k: YardMats) {
  const t = new TransformNode("sandstoneTerrace", scene);
  t.parent = root;
  const Z0 = 15.6, COTT = 7.6, N = 4, Z1 = Z0 + COTT * N;
  const FX = 6.0, D = 6.0, WH = 4.4, PITCH = 0.62; // front face x, depth, wall height, roof pitch
  const cxm = FX + D / 2;
  const box = (name: string, w: number, h: number, d: number, x: number, y: number, z: number, mat: StandardMaterial) => {
    const b = CreateBox(name, { width: w, height: h, depth: d }, scene);
    b.material = mat; b.position.set(x, y, z); b.parent = t;
    return b;
  };
  // paved apron between the garden wall and the terrace fronts
  const apron = CreateGround("terraceApron", { width: FX - 3.8, height: Z1 - 12.9 }, scene);
  apron.material = k.paver; apron.position.set((FX + 3.8) / 2, 0.012, (Z1 + 12.9) / 2); apron.parent = t;
  const len = COTT * N;
  for (let i = 0; i < N; i++) {
    const zc = Z0 + COTT * (i + 0.5);
    box(`terrace${i}`, D, WH, COTT, cxm, WH / 2, zc, i % 2 ? k.houseStoneDark : k.houseStone);
    // front: door + window below, two sashes above
    const fx = FX - 0.04;
    const win = (n: string, z: number, y: number, w: number, h: number) => {
      box(`${n}F`, 0.08, h + 0.16, w + 0.16, fx, y, z, k.winFrame);
      box(`${n}P`, 0.06, h - 0.1, w - 0.12, fx - 0.03, y, z, (Math.round(z * 3) + Math.round(y * 2)) % 4 === 0 ? k.pane : k.paneWarm); // most windows lit
      box(`${n}B`, 0.04, h - 0.1, 0.06, fx - 0.07, y, z, k.winFrame);
    };
    const doorSide = i % 2 ? -1 : 1;
    box(`terraceDoor${i}`, 0.08, 2.0, 0.9, fx - 0.02, 1.0, zc + doorSide * 1.9, k.doorWhite);
    win(`tw${i}a`, zc - doorSide * 1.2, 1.5, 1.2, 1.1);
    win(`tw${i}b`, zc + doorSide * 1.9, 3.35, 0.9, 1.0);
    win(`tw${i}c`, zc - doorSide * 1.2, 3.35, 1.1, 1.0);
  }
  for (const s of [-1, 1] as const) {
    const slabW = D / 2 / Math.cos(PITCH) + 0.4;
    const r = box(`terraceRoof${s}`, slabW, 0.26, len + 0.5, cxm + s * D / 4, WH + Math.tan(PITCH) * D / 4 + 0.06, (Z0 + Z1) / 2, k.darkTile);
    r.rotation.z = s * -PITCH;
  }
  const rise = Math.tan(PITCH) * D / 2;
  const V = (x: number, y: number, z: number) => new Vector3(x, y, z);
  poly(scene, "terraceGableS", [V(cxm + D / 2, WH, Z0 - 0.01), V(cxm - D / 2, WH, Z0 - 0.01), V(cxm, WH + rise, Z0 - 0.01)], k.houseStone, t);
  poly(scene, "terraceGableN", [V(cxm - D / 2, WH, Z1 + 0.01), V(cxm + D / 2, WH, Z1 + 0.01), V(cxm, WH + rise, Z1 + 0.01)], k.houseStone, t);
  // chimneys on the party walls and end gables
  for (let i = 0; i <= N; i++) {
    const z = Z0 + COTT * i + (i === 0 ? 0.6 : i === N ? -0.6 : 0);
    box(`terraceChim${i}`, 0.9, 2.2, 0.8, cxm - 0.4, WH + rise - 0.2 + 0.7, z, k.houseStoneDark);
    box(`terraceChimPot${i}`, 0.5, 0.4, 0.45, cxm - 0.4, WH + rise + 1.7, z, k.houseStone);
  }
  // trees behind the terrace so the lane doesn't open onto void
  const r = rng(3);
  for (let i = 0; i < 6; i++) {
    const tx = FX + D + 5 + r() * 8, tz = Z0 + i * 7 + r() * 4, h = 4 + r() * 3;
    box(`terTrunk${i}`, 0.35, h, 0.35, tx, h / 2, tz, k.hedge);
    box(`terCanopy${i}`, 3.2 + r() * 1.5, 3.2, 3.2 + r() * 1.5, tx, h + 1, tz, k.tree);
  }
  void Z1;
}
