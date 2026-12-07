import type { Scene } from "@babylonjs/core/scene";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { DRIVE, ROAD } from "./config";
import { Property } from "./property";

function mat(scene: Scene, name: string, c: Color3) {
  const m = new StandardMaterial(name, scene);
  m.diffuseColor = c;
  m.specularColor = Color3.Black();
  return m;
}

/**
 * Infinite English country lane + Mum & Dad property at the start.
 * TODO(cutscene): garden crash → garage → driveway → right onto road
 * is driven by cutscene/drivewayIntro.ts (placeholders until full refs).
 */
export class Road {
  private segments: TransformNode[] = [];
  readonly property: Property;

  constructor(scene: Scene) {
    const asphalt = mat(scene, "asphalt", new Color3(0.14, 0.15, 0.19));
    asphalt.specularColor = new Color3(0.3, 0.33, 0.42); asphalt.specularPower = 40; // wet tarmac
    const grass = mat(scene, "verge", new Color3(0.28, 0.48, 0.2));
    const stone = mat(scene, "stone", new Color3(0.72, 0.58, 0.4));
    const stoneDark = mat(scene, "stoneDark", new Color3(0.55, 0.45, 0.32));
    const moss = mat(scene, "moss", new Color3(0.25, 0.4, 0.18));
    const w = DRIVE.roadHalfWidth * 2 + 0.5;
    const L = ROAD.segmentLength;
    const wallX = DRIVE.roadHalfWidth + 0.95;

    for (let i = 0; i < ROAD.segmentCount; i++) {
      const seg = new TransformNode(`seg${i}`, scene);
      const road = CreateGround(`road${i}`, { width: w, height: L }, scene);
      road.material = asphalt;
      road.parent = seg;
      road.receiveShadows = true;

      const verge = CreateGround(`verge${i}`, { width: 70, height: L }, scene);
      verge.material = grass;
      verge.position.y = -0.02;
      verge.parent = seg;
      verge.receiveShadows = true;

      for (const s of [-1, 1] as const) {
        const strip = CreateGround(`strip${i}_${s}`, { width: 0.7, height: L }, scene);
        strip.material = grass;
        strip.position.set(s * (DRIVE.roadHalfWidth + 0.35), 0.005, 0);
        strip.parent = seg;
      }

      for (const s of [-1, 1] as const) {
        const wall = CreateBox(`wall${i}_${s}`, { width: 0.5, height: 0.85, depth: L }, scene);
        wall.material = stone;
        wall.position.set(s * wallX, 0.425, 0);
        wall.parent = seg;
        wall.receiveShadows = true;
        const cap = CreateBox(`wallCap${i}_${s}`, { width: 0.58, height: 0.12, depth: L }, scene);
        cap.material = stoneDark;
        cap.position.set(s * wallX, 0.91, 0);
        cap.parent = seg;
        for (let z = -L / 2 + 1.5; z < L / 2; z += 3.2) {
          if (((i * 7 + Math.round(z) + s) & 3) === 0) continue;
          const clump = CreateBox(`moss${i}_${s}_${z}`, { width: 0.28, height: 0.06, depth: 0.55 }, scene);
          clump.material = moss;
          clump.position.set(s * wallX, 1.0, z);
          clump.parent = seg;
        }
      }
      this.segments.push(seg);
    }

    this.property = new Property(scene);
    this.reset(0);
  }

  reset(bikeZ = 0) {
    const L = ROAD.segmentLength;
    for (let i = 0; i < this.segments.length; i++) {
      this.segments[i].position.z = bikeZ + (i - 2) * L;
    }
    this.suppressPropertyWalls();
  }

  /** Open the +X wall where the driveway meets the lane so the merge reads clearly. */
  private suppressPropertyWalls() {
    for (const seg of this.segments) {
      // Hide +X wall AND the wide verge strip over the sunken garden/garage (z << 0),
      // otherwise the y≈0 grass plane buries Santa/sleigh during the driveway intro.
      const nearProperty = seg.position.z < 20;
      // The churchyard builds its own road wall (with the gate) for lane z in [-5, 25].
      const nearChurchyard = seg.position.z > -5 && seg.position.z < 30;
      for (const m of seg.getChildMeshes()) {
        if (/wall\d+_1/.test(m.name) || /wallCap\d+_1/.test(m.name) || /moss\d+_1_/.test(m.name)) {
          m.setEnabled(!nearProperty);
        }
        if (/wall\d+_-1/.test(m.name) || /wallCap\d+_-1/.test(m.name) || /moss\d+_-1_/.test(m.name)) {
          m.setEnabled(!nearChurchyard);
        }
        if (nearProperty && (/^verge\d+$/.test(m.name) || /^strip\d+_/.test(m.name))) {
          m.setEnabled(false);
        }
      }
    }
  }

  update(bikeZ: number) {
    const L = ROAD.segmentLength;
    const total = L * ROAD.segmentCount;
    for (const s of this.segments) {
      if (s.position.z < bikeZ - 2 * L) s.position.z += total;
    }
    this.suppressPropertyWalls();
  }
}
