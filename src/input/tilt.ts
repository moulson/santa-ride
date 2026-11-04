import { TILT } from "../game/config";

type IOSOrientationEvent = typeof DeviceOrientationEvent & {
  requestPermission?: () => Promise<"granted" | "denied">;
};

export async function requestTiltPermission(): Promise<boolean> {
  const evt = (window as any).DeviceOrientationEvent as IOSOrientationEvent | undefined;
  if (!evt) return false;
  if (typeof evt.requestPermission !== "function") return true;
  try { return (await evt.requestPermission()) === "granted"; } catch { return false; }
}

function screenAngle(): number {
  const a = screen.orientation?.angle ?? (window as any).orientation ?? 0;
  return ((a % 360) + 360) % 360;
}

function rollFrom(e: DeviceOrientationEvent): number | null {
  const beta = e.beta, gamma = e.gamma;
  if (beta == null || gamma == null) return null;
  switch (screenAngle()) {
    case 90: return beta;
    case 180: return -gamma;
    case 270: return -beta;
    default: return gamma;
  }
}

export class TiltInput {
  rawDeg = 0;
  smoothedDeg = 0;
  neutralDeg = 0;
  active = false;
  private lastEvent = 0;
  private needsCalibrate = true;
  private invert = TILT.invert !== new URLSearchParams(location.search).has("invert");

  constructor() {
    window.addEventListener("deviceorientation", (e) => {
      const r = rollFrom(e);
      if (r == null) return;
      this.rawDeg = r;
      this.lastEvent = performance.now();
      if (this.needsCalibrate) { this.neutralDeg = r; this.smoothedDeg = r; this.needsCalibrate = false; }
      this.active = true;
    });
    screen.orientation?.addEventListener?.("change", () => this.calibrate());
    window.addEventListener("orientationchange", () => this.calibrate());
  }

  calibrate() { this.needsCalibrate = true; }

  get receiving(): boolean { return this.active && performance.now() - this.lastEvent < TILT.noSensorTimeoutMs; }

  get angleDeg(): number { return this.smoothedDeg - this.neutralDeg; }

  update(dt: number): number {
    const k = 1 - Math.exp(-TILT.smoothing * dt);
    this.smoothedDeg += (this.rawDeg - this.smoothedDeg) * k;
    let a = this.angleDeg;
    const mag = Math.abs(a);
    if (mag < TILT.deadZoneDeg) return 0;
    a = Math.sign(a) * Math.min(1, (mag - TILT.deadZoneDeg) / (TILT.maxTiltDeg - TILT.deadZoneDeg));
    return this.invert ? -a : a;
  }
}