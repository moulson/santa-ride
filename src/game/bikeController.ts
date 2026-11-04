import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { DRIVE } from "./config";

const DEG = Math.PI / 180;

export class BikeController {
  speed = 0;
  distance = 0;
  x = 0;
  steer = 0;
  lean = 0;
  private elapsed = 0;

  constructor(private root: TransformNode, private visual: TransformNode) {}

  reset() { this.speed = 0; this.distance = 0; this.x = 0; this.steer = 0; this.lean = 0; this.elapsed = 0; }

  update(dt: number, input: number) {
    this.elapsed += dt;
    const t = Math.min(1, this.elapsed / DRIVE.accelTime);
    this.speed = DRIVE.cruiseSpeed * (1 - Math.pow(1 - t, 3));
    this.distance += this.speed * dt;

    this.steer += (input - this.steer) * (1 - Math.exp(-DRIVE.steerResponse * dt));
    const speedFactor = this.speed / DRIVE.cruiseSpeed;
    let vx = this.steer * DRIVE.maxSteerRate * speedFactor;

    const edge = DRIVE.roadHalfWidth - DRIVE.softLimitZone;
    const over = Math.abs(this.x) - edge;
    if (over > 0 && Math.sign(vx) === Math.sign(this.x)) vx *= Math.max(0, 1 - over / DRIVE.softLimitZone);
    this.x = Math.max(-DRIVE.roadHalfWidth, Math.min(DRIVE.roadHalfWidth, this.x + vx * dt));

    const targetLean = -this.steer * DRIVE.maxLeanDeg * DEG * speedFactor;
    this.lean += (targetLean - this.lean) * (1 - Math.exp(-DRIVE.leanResponse * dt));

    this.root.position.x = this.x;
    this.root.position.z = this.distance;
    this.root.rotation.y = this.steer * DRIVE.maxYawDeg * DEG * speedFactor;
    this.visual.rotation.z = this.lean;
  }
}