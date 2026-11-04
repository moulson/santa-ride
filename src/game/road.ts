import type { Scene } from "@babylonjs/core/scene";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { DRIVE, ROAD } from "./config";

function mat(scene: Scene, name: string, c: Color3) {
  const m = new StandardMaterial(name, scene);
  m.diffuseColor = c;
  m.specularColor = Color3.Black();
  return m;
}

export class Road {
  private segments: TransformNode[] = [];

  constructor(scene: Scene) {
    const asphalt = mat(scene, "asphalt", new Color3(0.2, 0.2, 0.22));
    const grass = mat(scene, "verge", new Color3(0.22, 0.42, 0.16));
    const line = mat(scene, "line", new Color3(0.95, 0.95, 0.9));
    const post = mat(scene, "post", new Color3(0.95, 0.95, 0.95));
    const reflector = mat(scene, "reflector", new Color3(0.9, 0.2, 0.1));
    reflector.emissiveColor = new Color3(0.6, 0.1, 0.05);
    const w = DRIVE.roadHalfWidth * 2 + 0.6;
    const L = ROAD.segmentLength;

    for (let i = 0; i < ROAD.segmentCount; i++) {
      const seg = new TransformNode(`seg${i}`, scene);
      const road = CreateGround(`road${i}`, { width: w, height: L }, scene);
      road.material = asphalt; road.parent = seg;
      const verge = CreateGround(`verge${i}`, { width: 60, height: L }, scene);
      verge.material = grass; verge.position.y = -0.02; verge.parent = seg;
      for (let z = -L / 2; z < L / 2; z += ROAD.dashLength * 2) {
        const d = CreateGround(`dash${i}_${z}`, { width: 0.15, height: ROAD.dashLength }, scene);
        d.material = line; d.position.set(0, 0.01, z + ROAD.dashLength / 2); d.parent = seg;
      }
      for (const s of [-1, 1]) {
        const edge = CreateGround(`edge${i}_${s}`, { width: 0.1, height: L }, scene);
        edge.material = line; edge.position.set(s * (DRIVE.roadHalfWidth + 0.1), 0.01, 0); edge.parent = seg;
        for (let z = -L / 2; z < L / 2; z += ROAD.postSpacing) {
          const p = CreateBox(`post${i}_${s}_${z}`, { width: 0.12, height: 1, depth: 0.12 }, scene);
          p.material = post; p.position.set(s * (DRIVE.roadHalfWidth + 0.8), 0.5, z); p.parent = seg;
          const r = CreateBox(`refl${i}_${s}_${z}`, { width: 0.13, height: 0.1, depth: 0.13 }, scene);
          r.material = reflector; r.position.set(s * (DRIVE.roadHalfWidth + 0.8), 0.85, z); r.parent = seg;
        }
      }
      seg.position.z = (i - 2) * L;
      this.segments.push(seg);
    }
  }

  update(bikeZ: number) {
    const L = ROAD.segmentLength, total = L * ROAD.segmentCount;
    for (const s of this.segments) {
      if (s.position.z < bikeZ - 2 * L) s.position.z += total;
    }
  }
}