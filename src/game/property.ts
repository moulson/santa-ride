import type { Scene } from "@babylonjs/core/scene";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { SceneLoader } from "@babylonjs/core/Loading/sceneLoader";
import "@babylonjs/loaders/glTF";
import { DRIVE } from "./config";
import { buildRouteDetail } from "./routeDetail";
import { applyRouteTextures, dressGarage } from "./routeMaterials";
import { buildChurchyard, buildTerrace } from "./churchyard";

function mat(scene: Scene, name: string, c: Color3, alpha = 1) {
  const m = new StandardMaterial(name, scene);
  m.diffuseColor = c;
  m.specularColor = Color3.Black();
  if (alpha < 1) {
    m.alpha = alpha;
    m.transparencyMode = StandardMaterial.MATERIAL_ALPHABLEND;
  }
  return m;
}

export type PathSample = { x: number; y: number; z: number; yaw: number };

/**
 * Mum & Dad garden from ground refs (best-effort low-poly):
 * lane → gate in the detached gap → sett drive up the house side → down the back garden
 * (shed, greenhouse, line) → garage (bottom). Intro rides that drive back out to the lane.
 * Cutscene still: break-in → mount → climb → road.
 */
export class Property {
  readonly root: TransformNode;
  /** Main double-door left panel (break-in). Use syncDoubleDoors(). */
  readonly garageDoor: Mesh;
  readonly garageDoorRight: Mesh;
  readonly doorPivotL: TransformNode;
  readonly doorPivotR: TransformNode;
  readonly crashMarker: TransformNode;
  readonly doubleDoorMarker: TransformNode;
  readonly sleigh: TransformNode;
  readonly path: PathSample[];
  /** fix4: yaw of the back-garden frame (garage doors face -X world, toward the side gate). */
  readonly gardenYaw: number;
  /** fix5: world yaw of the garage yard frame (doors face this frame's +Z). Intro offsets rotate by this. */
  readonly yardYaw: number;
  /** Resolves when garage.glb is parented (doors rewired). */
  readonly garageReady: Promise<void>;

  constructor(scene: Scene) {
    this.root = new TransformNode("property", scene);

    // Palette from refs
    const ashlar = mat(scene, "ashlar", new Color3(0.78, 0.65, 0.48)); // tan house stone
    const ashlarDark = mat(scene, "ashlarDark", new Color3(0.62, 0.5, 0.36));
    const whiteBrick = mat(scene, "whiteBrick", new Color3(0.88, 0.86, 0.82)); // painted garage/shed
    const redBrick = mat(scene, "redBrick", new Color3(0.55, 0.32, 0.26)); // potting shed alt face
    const terracotta = mat(scene, "terracotta", new Color3(0.55, 0.32, 0.22));
    const paver = mat(scene, "paver", new Color3(0.62, 0.6, 0.55)); // light grey brick drive
    const grass = mat(scene, "gardenGrass", new Color3(0.3, 0.5, 0.22));
    const hedgeMat = mat(scene, "hedgeMat", new Color3(0.16, 0.32, 0.12));
    const treeMat = mat(scene, "treeMat", new Color3(0.2, 0.38, 0.16));
    const greenDoor = mat(scene, "greenDoor", new Color3(0.46, 0.58, 0.55)); // photo: muted blue-sage plank door
    const glass = mat(scene, "glass", new Color3(0.7, 0.82, 0.88), 0.45);
    const frame = mat(scene, "ghFrame", new Color3(0.65, 0.67, 0.7));
    const white = mat(scene, "trimWhite", new Color3(0.95, 0.95, 0.93));
    const headstone = mat(scene, "propHead", new Color3(0.55, 0.55, 0.52));
    const hill = mat(scene, "hill", new Color3(0.34, 0.48, 0.26));

    const wallX = DRIVE.roadHalfWidth + 0.95;
    const driveX = wallX + 5.0;
    const houseX = driveX + 5.2; void houseX;
    const garageZ = -48;
    const garageY = -3.2;
    const junctionZ = -1; void junctionZ;

    // fix3: drive comes UP THE SIDE of the house (detached gap, wooden gate), behind it, then down the
    // sloping back garden to the garage. Garden: flat lower lawn (garage, crash pad) → slope → house plateau.
    this.path = buildDrivePath(garageY);
    const drivePts = densePath(this.path, 0.5);

    // fix4: the whole back garden (garage, crash pad, shed, greenhouse, line, lawns, hedges, trees) lives in
    // `garden`, rotated so the garage's double-door axis lies on the SAME straight line as the side gate
    // (world z = DRIVE_ZC). Inside `garden` the old coordinates still hold (doors faced +Z, drive ran +Z).
    const garden = new TransformNode("backGarden", scene);
    garden.parent = this.root;
    garden.rotation.y = GARDEN_YAW;
    garden.position.set(GARDEN_TX, 0, GARDEN_TZ);
    this.gardenYaw = GARDEN_YAW;

    // --- Terrain: lower lawn, slope, house-level plateau, retaining wall to the lane ---
    const lowerLawn = CreateGround("gardenLawn", { width: 56, height: SLOPE_BOT_Z - LAWN_END_Z }, scene);
    lowerLawn.material = grass;
    lowerLawn.position.set(11.9, garageY + 0.01, (SLOPE_BOT_Z + LAWN_END_Z) / 2);
    lowerLawn.parent = garden;
    lowerLawn.receiveShadows = true;
    {
      const run = SLOPE_TOP_Z - SLOPE_BOT_Z, rise = -garageY;
      const slope = CreateGround("gardenSlope", { width: 56, height: Math.hypot(run, rise) + 0.05 }, scene);
      slope.material = grass;
      slope.position.set(11.9, garageY / 2 + 0.01, (SLOPE_TOP_Z + SLOPE_BOT_Z) / 2);
      slope.rotation.x = -Math.atan2(rise, run);
      slope.parent = garden;
      slope.receiveShadows = true;
    }
    // House-level plateau: lane edge → just past the back of the house, where the garden slope begins.
    const plateauX1 = GARDEN_TX - SLOPE_TOP_Z; // world x of the slope top
    const plateau = CreateGround("housePlateau", { width: plateauX1 - 2.85, height: 46 }, scene);
    plateau.material = grass;
    plateau.position.set((2.85 + plateauX1) / 2, 0.0, 2);
    plateau.parent = this.root;
    plateau.receiveShadows = true;
    // fix4: lane retaining wall removed — the garden no longer runs alongside the lane.
    void ashlar; void ashlarDark; void wallX;

    // --- Sett / cobble drive laid along the same centreline the intro bike follows ---
    const sett = mat(scene, "settDrive", new Color3(0.5, 0.47, 0.42));
    for (let i = 0; i < drivePts.length - 1; i++) {
      const a = drivePts[i], b = drivePts[i + 1];
      if (Math.max(a.x, b.x) > APRON_X0 + 0.3) continue; // fix5: the apron (below) covers the yard in front of the garage
      if (Math.min(a.x, b.x) < DRIVE.roadHalfWidth + 0.2) continue; // lane asphalt takes over
      const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
      const horiz = Math.hypot(dx, dz);
      const strip = CreateGround(`drive${i}`, { width: 3.1, height: horiz + 0.35 }, scene);
      strip.material = sett;
      strip.position.set((a.x + b.x) / 2, (a.y + b.y) / 2 + 0.035, (a.z + b.z) / 2);
      strip.rotation.y = Math.atan2(dx, dz);
      strip.rotation.x = -Math.atan2(dy, horiz);
      strip.parent = this.root;
      strip.receiveShadows = true;
    }

    // fix5: flat sett apron at the bottom of the straight drive, widening RIGHT to the garage doubles
    {
      const ax1 = DOORS_WX + 1.9;                 // just past the far door edge
      const az0 = DOORS_WZ - 0.25, az1 = DRIVE_ZC + 1.55;
      const apron = CreateGround("driveApron", { width: ax1 - APRON_X0, height: az1 - az0 }, scene);
      apron.material = sett;
      apron.position.set((APRON_X0 + ax1) / 2, garageY + 0.035, (az0 + az1) / 2);
      apron.parent = this.root;
      apron.receiveShadows = true;
    }

    // Garden boundary hedges, both sides (garden-local x -4 = right of the drive from the gate, 25.6 = left)
    for (const hx of [-4, 25.6]) {
      for (let i = 0; i < 22; i++) {
        const z = SLOPE_TOP_Z - 1.6 - i * 3.2;
        const hedge = CreateBox(`hedge${hx}_${i}`, { width: 0.8, height: 1.7, depth: 3.3 }, scene);
        hedge.material = hedgeMat;
        hedge.position.set(hx, gardenGrade(z) + 0.8, z);
        hedge.parent = garden;
      }
    }

    // Distant hills (simple silhouettes beyond garage)
    for (const [hx, hz, hs] of [
      [driveX - 8, LAWN_END_Z - 4, 14],
      [driveX + 6, LAWN_END_Z - 8, 18],
      [driveX + 18, LAWN_END_Z - 2, 12],
    ] as const) {
      const h = CreateBox(`hill${hx}`, { width: hs, height: hs * 0.35, depth: 6 }, scene);
      h.material = hill;
      h.position.set(hx, garageY - 0.5 + hs * 0.12, hz);
      h.parent = garden;
    }
    // Tree blobs along back boundary
    for (let i = 0; i < 6; i++) {
      const canopy = CreateBox(`tree${i}`, { width: 2.8, height: 3.2, depth: 2.8 }, scene);
      canopy.material = treeMat;
      canopy.position.set(driveX - 4 + (i % 3) * 5, garageY + 2.4, YARD_LZ - 12 - Math.floor(i / 3) * 4); // fix5: behind the garage
      canopy.parent = garden;
    }

    // --- Potting shed (closest left from house view) ---
    const shedZ = -22;
    const shedX = 20.5; // fix5: LEFT of the drive seen from the gate (garden-local +X)
    const shedY = garageY * ((shedZ - garageZ) / (junctionZ - garageZ) - 0); // approx grade
    // Grade at shedZ: t = (shedZ - garageZ)/(junctionZ - garageZ)
    const shedT = (shedZ - garageZ) / (junctionZ - garageZ);
    const shedGradeY = gardenGrade(shedZ); void shedT; void shedY;
    const shed = new TransformNode("pottingShed", scene);
    shed.parent = garden;
    shed.position.set(shedX, shedGradeY, shedZ);

    const shedBody = CreateBox("shedBody", { width: 3.6, height: 2.6, depth: 4.2 }, scene);
    shedBody.material = whiteBrick;
    shedBody.position.y = 1.3;
    shedBody.parent = shed;
    // One side reads redder brick (ref shows mixed)
    const shedSide = CreateBox("shedSide", { width: 0.12, height: 2.5, depth: 4.0 }, scene);
    shedSide.material = redBrick;
    shedSide.position.set(-1.85, 1.25, 0);
    shedSide.parent = shed;
    for (const s of [-1, 1] as const) {
      const slab = CreateBox(`shedRoof${s}`, { width: 2.2, height: 0.2, depth: 4.5 }, scene);
      slab.material = terracotta;
      slab.position.set(s * 0.75, 2.85, 0);
      slab.rotation.z = s * -0.48;
      slab.parent = shed;
    }
    const shedDoor = CreateBox("shedDoor", { width: 1.1, height: 2.0, depth: 0.1 }, scene);
    shedDoor.material = greenDoor;
    shedDoor.position.set(0.4, 1.05, 2.15);
    shedDoor.parent = shed;
    // Hinge hints
    for (const hy of [0.5, 1.5] as const) {
      const hinge = CreateBox(`hinge${hy}`, { width: 0.08, height: 0.12, depth: 0.15 }, scene);
      hinge.material = mat(scene, `hingeMat${hy}`, new Color3(0.15, 0.15, 0.15));
      hinge.position.set(-0.2, hy, 2.2);
      hinge.parent = shed;
    }

    // --- Greenhouse (between shed and garage) ---
    const ghZ = -30;
    const ghT = (ghZ - garageZ) / (junctionZ - garageZ);
    const ghY = gardenGrade(ghZ); void ghT;
    const gh = new TransformNode("greenhouse", scene);
    gh.parent = garden;
    gh.position.set(driveX + 0.3, ghY, ghZ);

    const ghBase = CreateBox("ghBase", { width: 3.2, height: 0.25, depth: 5.0 }, scene);
    ghBase.material = frame;
    ghBase.position.y = 0.15;
    ghBase.parent = gh;
    // Glass walls
    for (const [gx, gz, gw, gd] of [
      [0, 2.55, 3.0, 0.08],
      [0, -2.55, 3.0, 0.08],
      [1.55, 0, 0.08, 4.9],
      [-1.55, 0, 0.08, 4.9],
    ] as const) {
      const pane = CreateBox(`ghPane${gx}_${gz}`, { width: gw, height: 2.2, depth: gd }, scene);
      pane.material = glass;
      pane.position.set(gx, 1.25, gz);
      pane.parent = gh;
    }
    // Ridge roof glass
    for (const s of [-1, 1] as const) {
      const pane = CreateBox(`ghRoof${s}`, { width: 1.8, height: 0.08, depth: 5.1 }, scene);
      pane.material = glass;
      pane.position.set(s * 0.7, 2.7, 0);
      pane.rotation.z = s * -0.45;
      pane.parent = gh;
    }
    // Frame posts
    for (const fx of [-1.5, 1.5] as const) {
      for (const fz of [-2.4, 2.4] as const) {
        const post = CreateBox(`ghPost${fx}_${fz}`, { width: 0.1, height: 2.4, depth: 0.1 }, scene);
        post.material = frame;
        post.position.set(fx, 1.2, fz);
        post.parent = gh;
      }
    }

    // Optional cheap clothesline (rotary) — fix4: moved to the far side of the straight drive
    const lineZ = -34; // fix5: below the shed, left of the drive
    const lineT = (lineZ - garageZ) / (junctionZ - garageZ);
    const lineY = gardenGrade(lineZ); void lineT;
    const pole = CreateBox("clothesPole", { width: 0.12, height: 2.4, depth: 0.12 }, scene);
    pole.material = frame;
    pole.position.set(driveX + 12.5, lineY + 1.2, lineZ);
    pole.parent = garden;
    const arm = CreateBox("clothesArm", { width: 2.4, height: 0.06, depth: 2.4 }, scene);
    arm.material = frame;
    arm.position.set(driveX + 12.5, lineY + 2.3, lineZ);
    arm.parent = garden;

    // --- Garage GLB (Blender): staggered two-bay, hollow main, log-store lean-to.
    // Origin in file = ground at double-door threshold. Doors face +Y in Blender (fix2) / +Z in-game after yaw PI.
    // Facing the doors: single-door bay LEFT (world +X), log-store lean-to RIGHT (world -X), crash pad beyond it.
    // fix5: garage + crash pad + markers live in `yard`, whose frame is the old garden frame shifted so the
    // double-door threshold is the origin (doors face yard +Z). The yard is turned so the doubles open onto
    // the SIDE of the drive end (garden +X → world +Z): the garage sits RIGHT of the drive seen from the gate.
    const gYard = new TransformNode("garageYard", scene);
    gYard.parent = garden;
    gYard.position.set(YARD_LX, 0, YARD_LZ);
    gYard.rotation.y = YARD_YAW;
    this.yardYaw = GARDEN_YAW + YARD_YAW;
    const YX = driveX + 4.8, YZ = garageZ + 1.7; // old threshold → yard origin
    const toYard = (n: TransformNode) => { n.parent = gYard; n.position.x -= YX; n.position.z -= YZ; };
    const garage = new TransformNode("garage", scene);
    garage.parent = garden;
    // Place threshold at prior double-door marker (driveX+4.8, garageZ+1.7)
    garage.position.set(driveX + 4.8, garageY, garageZ + 1.7);
    // glTF Y-up from Blender: door forward (-Y) becomes -Z; rotate so doors face driveway +Z
    garage.rotation.y = Math.PI;

    // Temporary pivots/doors so cutscene can run before GLB finishes; replaced on load
    const doorPivotL = new TransformNode("garageDoorPivotL", scene);
    doorPivotL.parent = garage;
    doorPivotL.position.set(-1.55, 1.175, 0);
    const doorL = CreateBox("garageDoorProxy", { width: 1.55, height: 2.35, depth: 0.1 }, scene);
    doorL.material = greenDoor;
    doorL.position.set(0.775, 0, 0);
    doorL.parent = doorPivotL;
    doorL.setEnabled(false);
    this.garageDoor = doorL;
    this.doorPivotL = doorPivotL;

    const doorPivotR = new TransformNode("garageDoorPivotR", scene);
    doorPivotR.parent = garage;
    doorPivotR.position.set(1.55, 1.175, 0);
    const doorR = CreateBox("garageDoorRightProxy", { width: 1.55, height: 2.35, depth: 0.1 }, scene);
    doorR.material = greenDoor;
    doorR.position.set(-0.775, 0, 0);
    doorR.parent = doorPivotR;
    doorR.setEnabled(false);
    this.garageDoorRight = doorR;
    this.doorPivotR = doorPivotR;

    const wing = new TransformNode("garageWing", scene);
    wing.parent = garage;
    wing.position.set(0, 1.5, -2.0);

    toYard(garage);
    this.garageReady = Property.loadGarageGlb(scene, garage, this).then(() => dressGarage(scene, routeTex)).catch((e) => {
      console.error("[property] garage.glb load failed", e);
    }) as Promise<void>;

    // Empty gravel/garden pad RIGHT of garage (viewer facing the doors) — beyond the log-store lean-to,
    // on world -X. fix2: moved from driveX+11.5 (+X) because the single-door bay is now on +X.
    const crashX = driveX - 2.15; // fix3: 0.2 m off the lane retaining wall
    const gravel = mat(scene, "crashGravel", new Color3(0.58, 0.55, 0.48));
    const crashPad = CreateGround("sleighCrashPad", { width: 4.8, height: 8.0 }, scene);
    crashPad.material = gravel;
    crashPad.position.set(crashX, garageY + 0.04, garageZ - 0.5);
    toYard(crashPad);
    crashPad.receiveShadows = true;
    const crashRim = CreateGround("sleighCrashRim", { width: 5.0, height: 11 }, scene);
    crashRim.material = grass;
    crashRim.position.set(crashX, garageY + 0.01, garageZ - 0.5);
    toYard(crashRim);
    for (let i = 0; i < 2; i++) {
      const bed = CreateBox(`raisedBedCrash${i}`, { width: 2.2, height: 0.35, depth: 1.2 }, scene);
      bed.material = mat(scene, `bedWood${i}`, new Color3(0.4, 0.28, 0.18));
      bed.position.set(crashX - 1.5, garageY + 0.25, garageZ - 5.0 + i * 2.0); // clear of the landed sleigh
      toYard(bed);
    }

    this.crashMarker = new TransformNode("crashMarker", scene);
    this.crashMarker.position.set(crashX, garageY, garageZ + 0.5);
    toYard(this.crashMarker);
    this.doubleDoorMarker = new TransformNode("doubleDoorMarker", scene);
    this.doubleDoorMarker.position.set(driveX + 4.8, garageY, garageZ + 1.7);
    toYard(this.doubleDoorMarker);

    this.sleigh = new TransformNode("sleighProp", scene);
    this.sleigh.parent = this.root;
    this.sleigh.position.set(crashX - 0.3, garageY + 0.55, garageZ + 0.2);
    this.sleigh.rotation.set(0.15, 0.6, 0.1);
    this.sleigh.setEnabled(false);
    // Mesh filled by drivewayIntro (proxy silhouette or sleigh_v2 GLB).

    // --- Mum & Dad house (fix3, from front photo): two-storey ashlar cottage, front faces the lane (-X),
    // gabled porch + white door, attached neighbour on the -Z side, detached gap on +Z = the drive with a
    // wooden gate, detached neighbour beyond it. Ridge runs along Z.
    const houseFrontX = 6.6, houseDepth = 6.6, houseZ0 = -10, houseZ1 = 0;
    const hcx = houseFrontX + houseDepth / 2, hcz = (houseZ0 + houseZ1) / 2, hlen = houseZ1 - houseZ0;
    const darkTile = mat(scene, "darkPantile", new Color3(0.24, 0.23, 0.23));
    const redTile = mat(scene, "porchTile", new Color3(0.55, 0.24, 0.18));
    const doorWhite = mat(scene, "doorWhite", new Color3(0.96, 0.96, 0.95));
    const gateWood = mat(scene, "gateWood", new Color3(0.42, 0.26, 0.16));
    // Front faces -X, away from the sun: give the cottage materials a little self-light so it reads.
    const houseStone = mat(scene, "houseStone", new Color3(0.8, 0.66, 0.46));
    houseStone.emissiveColor = new Color3(0.8, 0.66, 0.46).scale(0.1);
    const houseStoneDark = mat(scene, "houseStoneDark", new Color3(0.64, 0.52, 0.38));
    houseStoneDark.emissiveColor = new Color3(0.64, 0.52, 0.38).scale(0.1);
    const winFrameLit = mat(scene, "winFrameLit", new Color3(0.95, 0.95, 0.93));
    winFrameLit.emissiveColor = new Color3(0.14, 0.14, 0.15);
    doorWhite.emissiveColor = new Color3(0.16, 0.16, 0.17);
    redTile.emissiveColor = new Color3(0.55, 0.24, 0.18).scale(0.08);
    const house = new TransformNode("dansHouse", scene);
    house.parent = this.root;
    house.position.set(hcx, 0, hcz);
    const addBox = (name: string, w: number, h: number, d: number, x: number, y: number, z: number, m: StandardMaterial, parent: TransformNode = house) => {
      const b = CreateBox(name, { width: w, height: h, depth: d }, scene);
      b.material = m; b.position.set(x, y, z); b.parent = parent; b.receiveShadows = true;
      return b;
    };
    const body = addBox("houseBody", houseDepth, 5.2, hlen, 0, 2.6, 0, houseStone);
    void body;
    const pitch = 0.62, slabW = houseDepth / 2 / Math.cos(pitch) + 0.35;
    for (const s of [-1, 1] as const) {
      const slab = addBox(`houseRoof${s}`, slabW, 0.24, hlen + 0.5, s * houseDepth / 4, 5.2 + Math.tan(pitch) * houseDepth / 4 + 0.05, 0, darkTile);
      slab.rotation.z = s * -pitch;
    }
    // Gable-end chimney on the drive (+Z) side + one at the -Z party wall
    addBox("chimGable", 0.8, 2.6, 0.7, 0, 6.6, hlen / 2 - 0.35, houseStoneDark);
    addBox("chimParty", 0.8, 2.0, 0.7, 0.4, 6.4, -hlen / 2 + 0.35, houseStoneDark);
    // Front (-X) windows: white frames, dark panes
    const pane = mat(scene, "paneDark", new Color3(0.1, 0.13, 0.19));
    // lit window: warm emissive glass
    const paneWarm = mat(scene, "paneWarm", new Color3(1, 0.72, 0.36));
    paneWarm.emissiveColor = new Color3(1, 0.72, 0.36);
    const fx = -houseDepth / 2 - 0.04;
    const win = (name: string, z: number, y: number, w = 1.3, h = 1.05) => {
      addBox(name + "F", 0.08, h + 0.16, w + 0.16, fx, y, z, winFrameLit);
      addBox(name + "P", 0.06, h - 0.1, w - 0.12, fx - 0.03, y, z, paneWarm);
      addBox(name + "B", 0.04, h - 0.1, 0.06, fx - 0.07, y, z, winFrameLit);
      addBox(name + "S", 0.22, 0.1, w + 0.3, fx - 0.06, y - h / 2 - 0.1, z, houseStoneDark);
    };
    win("hwinUpL", 2.2, 3.85);
    win("hwinDnL", 2.2, 1.45);
    win("hwinUpR", -3.4, 3.85, 1.0);
    // Gabled porch with white door (towards the attached neighbour)
    const porchZ = -2.6, porchD = 1.4, porchW = 2.3;
    addBox("porchBody", porchD, 2.5, porchW, fx - porchD / 2, 1.25, porchZ, houseStoneDark);
    for (const s of [-1, 1] as const) {
      const r = addBox(`porchRoof${s}`, porchD + 0.3, 0.14, porchW / 2 / Math.cos(0.7) + 0.2, fx - porchD / 2, 2.42 + Math.tan(0.7) * porchW / 4, porchZ + s * porchW / 4, redTile);
      r.rotation.x = s * 0.7;
    }
    addBox("porchBarge", 0.06, 0.1, porchW + 0.2, fx - porchD - 0.05, 2.55, porchZ, winFrameLit);
    addBox("frontDoor", 0.08, 2.0, 0.85, fx - porchD - 0.02, 1.0, porchZ + 0.35, doorWhite);
    addBox("porchWin", 0.08, 0.9, 0.55, fx - porchD - 0.02, 1.35, porchZ - 0.6, winFrameLit);
    addBox("downpipe", 0.1, 4.8, 0.1, fx - 0.06, 2.4, porchZ + porchW / 2 + 0.25, mat(scene, "pipe", new Color3(0.12, 0.12, 0.12)));
    // Gable-end (+Z, faces the drive) small window
    addBox("gableWin", 0.9, 1.0, 0.08, -0.8, 3.9, hlen / 2 + 0.04, winFrameLit);
    addBox("gableWinP", 0.7, 0.8, 0.06, -0.8, 3.9, hlen / 2 + 0.07, paneWarm);
    // Front garden: low mossy wall on the lane, bed, pots, sett path to the porch
    const moss = mat(scene, "mossCap", new Color3(0.42, 0.45, 0.22));
    addBox("frontWallLow", 0.45, 0.75, 13.6, 4.15, 0.37, (-13.4 + 0.3) / 2, houseStone, this.root);
    addBox("frontWallCap", 0.55, 0.1, 13.6, 4.15, 0.8, (-13.4 + 0.3) / 2, moss, this.root);
    addBox("frontBed", 1.1, 0.3, 6.0, houseFrontX - 0.6, 0.15, -6.5, mat(scene, "bedSoil", new Color3(0.3, 0.24, 0.18)), this.root);
    const path = CreateGround("porchPath", { width: houseFrontX - porchD - 4.4, height: 1.3 }, scene);
    path.material = sett; path.position.set((4.4 + houseFrontX - porchD) / 2, 0.03, hcz + porchZ + 0.35); path.parent = this.root;
    for (let i = 0; i < 3; i++) addBox(`pot${i}`, 0.35, 0.38, 0.35, houseFrontX - porchD - 0.35, 0.19, hcz + porchZ - 0.7 - i * 0.45, terracotta, this.root);

    // Attached neighbour (-Z), same build, slightly darker stone + lower ridge
    const nb = new TransformNode("neighbourAttached", scene);
    nb.parent = this.root; nb.position.set(hcx, 0, houseZ0 - 3.2);
    addBox("nbBody", houseDepth, 4.9, 6.4, 0, 2.45, 0, houseStoneDark, nb);
    for (const s of [-1, 1] as const) {
      const slab = addBox(`nbRoof${s}`, slabW, 0.24, 6.6, s * houseDepth / 4, 4.9 + Math.tan(pitch) * houseDepth / 4 + 0.05, 0, darkTile, nb);
      slab.rotation.z = s * -pitch;
    }
    addBox("nbWin", 0.08, 1.1, 1.2, -houseDepth / 2 - 0.04, 1.45, 0.5, winFrameLit, nb);
    addBox("nbWinUp", 0.08, 1.1, 1.2, -houseDepth / 2 - 0.04, 3.7, 0.5, winFrameLit, nb);

    // Detached neighbour (+Z) beyond the drive gap — partly hides the gate from the lane like the photo
    const nd = new TransformNode("neighbourDetached", scene);
    nd.parent = this.root; nd.position.set(hcx - 0.4, 0, DRIVE_Z1 + 0.9 + 4.0);
    addBox("ndBody", houseDepth + 0.8, 5.0, 8.0, 0, 2.5, 0, mat(scene, "ndStone", new Color3(0.7, 0.58, 0.44)), nd);
    for (const s of [-1, 1] as const) {
      const slab = addBox(`ndRoof${s}`, slabW + 0.3, 0.24, 8.4, s * (houseDepth + 0.8) / 4, 5.0 + Math.tan(pitch) * (houseDepth + 0.8) / 4 + 0.05, 0, darkTile, nd);
      slab.rotation.z = s * -pitch;
    }
    addBox("ndWall", 0.5, 1.1, 8.0, -(houseDepth + 0.8) / 2 - 2.0, 0.55, 0, houseStoneDark, nd);

    // Wooden drive gate in line with the front, both leaves swung open against the side walls
    const gateX = houseFrontX + 0.2;
    for (const [z, n] of [[DRIVE_Z0 + 0.12, "gateL"], [DRIVE_Z1 - 0.12, "gateR"]] as const) {
      addBox(`${n}Post`, 0.18, 1.6, 0.18, gateX, 0.8, z, gateWood, this.root);
      const leaf = addBox(n, 1.7, 1.35, 0.07, gateX + 0.9, 0.75, z + (z < 2 ? 0.08 : -0.08), gateWood, this.root);
      for (let k = 0; k < 3; k++) addBox(`${n}Rail${k}`, 1.7, 0.1, 0.03, gateX + 0.9, 0.25 + k * 0.5, leaf.position.z + (z < 2 ? 0.05 : -0.05), mat(scene, `gateRail${n}${k}`, new Color3(0.35, 0.21, 0.13)), this.root);
    }
    // Side wall between drive and detached neighbour, back to the garden
    addBox("driveSideWall", 9.5, 1.1, 0.35, gateX + 1.9 + 4.75, 0.55, DRIVE_Z1 + 0.35, houseStoneDark, this.root);

    // --- Holy Trinity churchyard opposite (set back on its rise, graveyard between church and lane) and
    // the sandstone terrace across the lane, as in the lane view just after the turn ---
    const yardMats = {
      grass, hedge: hedgeMat, tree: treeMat, hill, houseStone, houseStoneDark, darkTile,
      winFrame: winFrameLit, pane, paneWarm, doorWhite, paver,
    };
    buildChurchyard(scene, this.root, yardMats);
    buildTerrace(scene, this.root, yardMats);

    buildRouteDetail({ scene, root: this.root, grade: driveGrade, driveZc: DRIVE_ZC, garageY });

    this.mergeStaticMeshes(scene);
    // pass 3: procedural stone / gravel / sett / flagstone textures with world-projected UVs
    const routeTex = applyRouteTextures(scene);
  }

  /**
   * One draw call per material instead of ~450 separate boxes/planes (phone GPUs are draw-call bound).
   * Only the static property geometry built above is merged; the garage GLB, sleigh and rider load later.
   */
  private mergeStaticMeshes(scene: Scene) {
    this.root.computeWorldMatrix(true);
    const groups = new Map<number, Mesh[]>();
    for (const m of this.root.getChildMeshes(false)) {
      if (!(m instanceof Mesh) || !m.isEnabled() || !m.material || m.getTotalVertices() === 0) continue;
      const key = m.material.uniqueId * 1000 + (m.isVerticesDataPresent("uv") ? 1 : 0) + (m.isVerticesDataPresent("normal") ? 2 : 0) + (m.isVerticesDataPresent("color") ? 4 : 0) + (m.isVerticesDataPresent("tangent") ? 8 : 0);
      const list = groups.get(key) ?? [];
      list.push(m);
      groups.set(key, list);
    }
    for (const list of groups.values()) {
      if (list.length < 2) continue;
      for (const m of list) m.computeWorldMatrix(true);
      const merged = Mesh.MergeMeshes(list, true, true, undefined, false, false);
      if (merged) {
        merged.name = `static_${list[0].material!.name}`;
        merged.receiveShadows = true;
        merged.parent = this.root;
      }
    }
    void scene;
  }


  /** Load Blender garage.glb under `garage` and rewire hinged double doors. */
  private static async loadGarageGlb(scene: Scene, garage: TransformNode, self: Property): Promise<void> {
    const res = await SceneLoader.ImportMeshAsync("", "/assets/models/", "garage.glb", scene);
    const rootMesh = res.meshes[0];
    rootMesh.name = "garage_gltf_root";
    rootMesh.parent = garage;
    for (const m of res.meshes) {
      if (m.getTotalVertices() > 0) m.receiveShadows = true;
    }
    const byName = (n: string) =>
      (scene.getTransformNodeByName(n) as TransformNode | null) ??
      (scene.getMeshByName(n) as unknown as TransformNode | null);

    const pivotL = byName("GarageDoorPivot_L");
    const pivotR = byName("GarageDoorPivot_R");
    const doorL = scene.getMeshByName("garageDoor") as Mesh | null;
    const doorR = scene.getMeshByName("garageDoorRight") as Mesh | null;

    // glTF nodes carry rotationQuaternion, which overrides .rotation.y used by syncDoubleDoors().
    if (pivotL) pivotL.rotationQuaternion = null;
    if (pivotR) pivotR.rotationQuaternion = null;
    if (pivotL) {
      self.doorPivotL.setEnabled(false);
      (self as { doorPivotL: TransformNode }).doorPivotL = pivotL;
    }
    if (pivotR) {
      self.doorPivotR.setEnabled(false);
      (self as { doorPivotR: TransformNode }).doorPivotR = pivotR;
    }
    if (doorL) {
      self.garageDoor.dispose();
      (self as { garageDoor: Mesh }).garageDoor = doorL;
    }
    if (doorR) {
      self.garageDoorRight.dispose();
      (self as { garageDoorRight: Mesh }).garageDoorRight = doorR;
    }
    fillGarageRoofGaps(scene);
  }

  syncDoubleDoors(open01: number) {
    const a = Math.max(0, Math.min(1, open01)) * (Math.PI * 0.92);
    this.doorPivotL.rotation.y = -a;
    this.doorPivotR.rotation.y = a;
  }

  samplePath(t: number): PathSample {
    // fix3: arc-length parametrised, yaw from tangent (control points are uneven).
    const d = this.dense ?? (this.dense = densePath(this.path, 0.25));
    const total = d[d.length - 1].s;
    const target = Math.max(0, Math.min(1, t)) * total;
    let lo = 0, hi = d.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (d[m].s <= target) lo = m; else hi = m; }
    const a = d[lo], b = d[hi];
    const f = b.s > a.s ? (target - a.s) / (b.s - a.s) : 0;
    return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f, yaw: a.yaw + (b.yaw - a.yaw) * f };
  }
  private dense?: DenseSample[];
}


/**
 * The garage.glb main bay is a rectangular wall under a pitched roof with no gable
 * infill, so you can see the sky between the wall plate and the tiles (front and back).
 * The log-store lean-to has the same gap on its back wall. Add thin stone prisms,
 * in the GLB's local space, matching the left-bay gables already in the model.
 */
function fillGarageRoofGaps(scene: Scene) {
  const back = scene.getMeshByName("Garage_MainBack");
  const parent = (back?.parent as TransformNode | null) ?? scene.getTransformNodeByName("Garage") ?? scene.getMeshByName("garage_gltf_root");
  const mat = back?.material ?? scene.getMeshByName("Garage_LeftGableF")?.material;
  if (!parent || !mat) return;

  // Solid triangular prism (capped): a ribbon alone has no front/back faces, so the gable
  // would still show sky when viewed end-on.
  const gable = (name: string, x0: number, xPeak: number, x1: number, yBase: number, yPeak: number, z0: number, z1: number) => {
    const f = [x0, yBase, z0, xPeak, yPeak, z0, x1, yBase, z0];
    const bck = [x0, yBase, z1, xPeak, yPeak, z1, x1, yBase, z1];
    const positions = new Float32Array([...f, ...bck]);
    // 0,1,2 front  3,4,5 back. Caps + three sides.
    const indices = [
      0, 1, 2,  5, 4, 3,
      0, 3, 4,  0, 4, 1,
      1, 4, 5,  1, 5, 2,
      2, 5, 3,  2, 3, 0,
    ];
    const normals: number[] = [];
    VertexData.ComputeNormals(positions, indices, normals);
    const vd = new VertexData();
    vd.positions = positions;
    vd.indices = indices;
    vd.normals = normals;
    const m = new Mesh(name, scene);
    vd.applyToMesh(m);
    m.material = mat;
    m.parent = parent;
    m.receiveShadows = true;
    m.isPickable = false;
    return m;
  };

  // Main bay: wall plate y=3.04, roof underside at the ridge y=3.913. Peak is tucked
  // into the slab the same way as Garage_LeftGableF (y=3.989). Thickness matches the piers.
  gable("Garage_MainGableF", -2.10, 0, 2.10, 3.02, 4.06, 0.00, 0.22);
  gable("Garage_MainGableB", -2.10, 0, 2.10, 3.02, 4.06, 3.98, 4.20);

  // Lean-to back wall is a rectangle to y=2.10; the roof underside climbs from ~2.02
  // at the posts to ~2.73 at the main wall. A right triangle closes that opening.
  gable("Garage_LeanGableB", -3.92, -2.10, -2.10, 2.08, 2.77, 3.59, 3.81);
}

const SLOPE_TOP_Z = -16;
const SLOPE_BOT_Z = -43;
const GARDEN_Y = -3.2;
/** Top of the garage.glb floor slab above the garage ground level. */
const GARAGE_FLOOR_TOP = 0.08;
/** Drive gap between the house gable (+Z end, z=0) and the detached neighbour. */
const DRIVE_Z0 = 0.4;
const DRIVE_Z1 = 4.0;
const DRIVE_ZC = (DRIVE_Z0 + DRIVE_Z1) / 2;
/** fix4: back-garden frame. Garden-local (old) coords → world: x = -z_local + TX, z = x_local + TZ. */
const GARDEN_YAW = -Math.PI / 2;
const GARDEN_TX = 2.0;
const DOOR_AXIS_LOCAL_X = 13.35; // garage double-door centre x in garden-local coords (driveX + 4.8)
const GARDEN_TZ = DRIVE_ZC - DOOR_AXIS_LOCAL_X; // puts the door axis on the gate line

/** fix5: garage yard placement in garden-local coords: doors face garden +X (onto the drive's side),
 * threshold 5.35 m right of the drive centreline, near the bottom of the lower lawn. */
const YARD_YAW = Math.PI / 2;
const YARD_LX = 8.0;
const YARD_LZ = -54;
const LAWN_END_Z = -86;
/** World door threshold centre (garden yaw -PI/2: world x = TX - z_local, world z = TZ + x_local). */
const DOORS_WX = GARDEN_TX - YARD_LZ;
const DOORS_WZ = GARDEN_TZ + YARD_LX;
/** World x where the straight drive meets the flat apron in front of the garage. */
const APRON_X0 = DOORS_WX - 4.0;

/** Ground height along the straight drive at world x. */
function driveGrade(x: number): number {
  return gardenGrade(GARDEN_TX - x);
}

/** Ground height of the back garden at z (flat lower lawn → slope → house plateau at 0). */
export function gardenGrade(z: number): number {
  if (z <= SLOPE_BOT_Z) return GARDEN_Y;
  if (z >= SLOPE_TOP_Z) return 0;
  return GARDEN_Y * (SLOPE_TOP_Z - z) / (SLOPE_TOP_Z - SLOPE_BOT_Z);
}

type DenseSample = PathSample & { s: number };

/** Catmull-Rom through control points, resampled every `step` m with tangent yaw + arc length. */
function densePath(ctrl: PathSample[], step: number): DenseSample[] {
  const raw: Vector3[] = [];
  const P = (i: number) => { const c = ctrl[Math.max(0, Math.min(ctrl.length - 1, i))]; return new Vector3(c.x, c.y, c.z); };
  for (let i = 0; i < ctrl.length - 1; i++) {
    const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
    const n = Math.max(2, Math.ceil(Vector3.Distance(p1, p2) / (step * 0.5)));
    for (let k = 0; k < n; k++) raw.push(Vector3.CatmullRom(p0, p1, p2, p3, k / n));
  }
  raw.push(P(ctrl.length - 1));
  // fix5: heights follow the ground grade exactly on the property (Catmull-Rom overshot ~4 cm below the
  // lawn at the foot of the slope, hiding the sett strips there).
  for (const r of raw) if (r.x > 2.9 && r.x <= APRON_X0) r.y = driveGrade(r.x) + 0.05;
  const out: DenseSample[] = [];
  let s = 0;
  for (let i = 0; i < raw.length; i++) {
    if (i > 0) s += Vector3.Distance(raw[i - 1], raw[i]);
    const a = raw[Math.max(0, i - 1)], b = raw[Math.min(raw.length - 1, i + 1)];
    out.push({ x: raw[i].x, y: raw[i].y, z: raw[i].z, yaw: Math.atan2(b.x - a.x, b.z - a.z), s });
  }
  // unwrap yaw so interpolation never spins the long way round
  for (let i = 1; i < out.length; i++) {
    while (out[i].yaw - out[i - 1].yaw > Math.PI) out[i].yaw -= Math.PI * 2;
    while (out[i].yaw - out[i - 1].yaw < -Math.PI) out[i].yaw += Math.PI * 2;
  }
  return out;
}

function buildDrivePath(garageY: number): PathSample[] {
  // fix5: out of the doubles (heading world +Z), swing LEFT across the apron onto the drive line, then ONE
  // straight line (world z = DRIVE_ZC) up the garden, past the house, through the gate, right onto the lane.
  void garageY;
  const z = DRIVE_ZC;
  const xSlopeBot = GARDEN_TX - SLOPE_BOT_Z, xSlopeTop = GARDEN_TX - SLOPE_TOP_Z;
  const xMid = (xSlopeBot + xSlopeTop) / 2;
  const g = (x: number) => driveGrade(x) + 0.05;
  const gy = GARDEN_Y + 0.05;
  const turnR = 3.3;
  return [
    { x: DOORS_WX, y: GARDEN_Y + GARAGE_FLOOR_TOP, z: DOORS_WZ - 1.2, yaw: 0 }, // parked inside the main bay (on the floor slab)
    { x: DOORS_WX, y: GARDEN_Y + GARAGE_FLOOR_TOP, z: DOORS_WZ, yaw: 0 },       // threshold
    // onto the apron, then ONE wide quarter-circle (R = 3.3 m) left onto the drive line toward the gate
    { x: DOORS_WX, y: GARDEN_Y + 0.04, z: z - turnR, yaw: 0 },
    { x: DOORS_WX - turnR * (1 - Math.SQRT1_2), y: gy, z: z - turnR + turnR * Math.SQRT1_2, yaw: 0 },
    { x: DOORS_WX - turnR, y: gy, z, yaw: 0 },
    { x: DOORS_WX - turnR - 3.7, y: gy, z, yaw: 0 },            // on the drive line (even spacing keeps the spline from overshooting)
    { x: xSlopeBot, y: g(xSlopeBot), z, yaw: 0 },
    { x: xMid, y: g(xMid), z, yaw: 0 },
    { x: xSlopeTop, y: g(xSlopeTop), z, yaw: 0 },
    { x: 7.5, y: 0.05, z, yaw: 0 }, // just inside the gate
    { x: 4.6, y: 0.05, z, yaw: 0 },
    { x: 2.9, y: 0.02, z, yaw: 0 }, // lane edge
    { x: 0.9, y: 0, z: z + 1.5, yaw: 0 },
    { x: 0, y: 0, z: z + 4.3, yaw: 0 },
    { x: 0, y: 0, z: 12, yaw: 0 },
  ];
}

export function pathPoint(p: PathSample) {
  return new Vector3(p.x, p.y + 1.0, p.z);
}
