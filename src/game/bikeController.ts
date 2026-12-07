import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { DRIVE, cruiseAt } from "./config";

const DEG = Math.PI / 180;

export class BikeController {
  speed = 0;
  distance = 0;
  x = 0;
  steer = 0;
  lean = 0;
  private elapsed = 0;
  /** Dev: ?dist=N jumps distance (and thus difficulty) after the accel ramp. */
  private bootDist = 0;

  constructor(private root: TransformNode, private visual: TransformNode) {
    const q = new URLSearchParams(location.search);
    const d = Number(q.get("dist") ?? q.get("score") ?? "");
    if (Number.isFinite(d) && d > 0) this.bootDist = d;
  }

  /** Current difficulty-scaled cruise target (m/s). */
  get cruiseTarget() {
    return cruiseAt(this.distance);
  }

  reset() {
    this.speed = 0;
    this.distance = this.bootDist;
    this.x = 0;
    this.steer = 0;
    this.lean = 0;
    this.elapsed = 0;
    this.sync();
  }

  /** Push current x/distance/lean onto the scene nodes (used while coasting through a crash). */
  sync() {
    this.root.position.x = this.x;
    this.root.position.z = this.distance;
    const cruise = Math.max(0.01, this.cruiseTarget);
    this.root.rotation.y = this.steer * DRIVE.maxYawDeg * DEG * (this.speed / cruise);
    this.visual.rotation.z = this.lean;
  }

  update(dt: number, input: number) {
    this.elapsed += dt;
    const cruise = this.cruiseTarget;
    const t = Math.min(1, this.elapsed / DRIVE.accelTime);
    // Ease up to the (slowly rising) cruise; keep a soft chase so mid-run speed-ups feel gradual.
    const ramp = 1 - Math.pow(1 - t, 3);
    const target = cruise * ramp;
    if (this.speed < target) this.speed += (target - this.speed) * Math.min(1, 3 * dt);
    else this.speed = target;
    this.distance += this.speed * dt;

    this.steer += (input - this.steer) * (1 - Math.exp(-DRIVE.steerResponse * dt));
    const speedFactor = this.speed / Math.max(0.01, cruise);
    let vx = this.steer * DRIVE.maxSteerRate * speedFactor;

    const edge = DRIVE.roadHalfWidth - DRIVE.softLimitZone;
    const over = Math.abs(this.x) - edge;
    if (over > 0 && Math.sign(vx) === Math.sign(this.x)) vx *= Math.max(0, 1 - over / DRIVE.softLimitZone);
    this.x = Math.max(-DRIVE.roadHalfWidth, Math.min(DRIVE.roadHalfWidth, this.x + vx * dt));

    const targetLean = -this.steer * DRIVE.maxLeanDeg * DEG * speedFactor;
    this.lean += (targetLean - this.lean) * (1 - Math.exp(-DRIVE.leanResponse * dt));

    this.sync();
  }
}