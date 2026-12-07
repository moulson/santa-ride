export const DRIVE = {
  cruiseSpeed: 28,
  /** Cruise multiplier at end of main ramp (DIFFICULTY.rampMetres). */
  cruiseSpeedMaxMult: 2.6,
  /** Soft ceiling at end of second ramp (DIFFICULTY.ramp2Metres). */
  cruiseSpeedMaxMult2: 2.8,
  accelTime: 3.0,
  maxSteerRate: 10,
  steerResponse: 8,
  maxLeanDeg: 32,
  leanResponse: 9,
  maxYawDeg: 12,
  roadHalfWidth: 2.6,
  softLimitZone: 0.6,
};

/**
 * Distance-scaled difficulty (metres travelled).
 * Speed: ease-out main ramp to rampMetres, soft second ramp to ramp2Metres.
 * Spawn density: steeper ease-out-cubic so packs thicken earlier than speed.
 */
export const DIFFICULTY = {
  rampMetres: 4500,
  ramp2Metres: 10000,
  /** Spawn interval at distance 0 (seconds). */
  spawnLo: 0.7,
  spawnHi: 1.2,
  /** Spawn interval at rampMetres. */
  spawnLoLate: 0.22,
  spawnHiLate: 0.35,
  /** Spawn interval at ramp2Metres. */
  spawnLoEnd: 0.2,
  spawnHiEnd: 0.3,
  maxAlive: 6,
  maxAliveLate: 15,
  maxAliveEnd: 16,
  spawnAheadMin: 48,
  spawnAheadMax: 70,
  spawnAheadFastMin: 30,
  spawnAheadFastMax: 48,
};

export const TILT = {
  deadZoneDeg: 3,
  maxTiltDeg: 30,
  smoothing: 10,
  noSensorTimeoutMs: 1500,
  invert: false,
};

export const CAMERA = {
  distance: 6.5,
  height: 2.7,
  lookAhead: 10,
  followResponse: 8,
  lateralLag: 3.5,
  rollFactor: 0.25,
};

export const ROAD = {
  segmentLength: 10,
  segmentCount: 20,
  dashLength: 3,
  postSpacing: 10,
};

function clamp01(x: number) {
  return Math.max(0, Math.min(1, x));
}
function smoothstep(x: number) {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
}
/** Steeper early climb (fast start) — used for speed / maxAlive. */
function easeOutQuad(x: number) {
  const t = clamp01(x);
  return 1 - (1 - t) * (1 - t);
}
/** Even steeper early climb — spawn density packs sooner than speed. */
function easeOutCubic(x: number) {
  const t = clamp01(x);
  const u = 1 - t;
  return 1 - u * u * u;
}
function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

/** 0→1 main-ramp progress (ease-out). Second-ramp extras live in cruiseAt/etc. */
export function difficultyT(metres: number): number {
  return easeOutQuad(metres / DIFFICULTY.rampMetres);
}

/** Target cruise speed (m/s) at the given distance. */
export function cruiseAt(metres: number): number {
  const m = Math.max(0, metres);
  const { rampMetres, ramp2Metres } = DIFFICULTY;
  const base = DRIVE.cruiseSpeed;
  const mid = base * DRIVE.cruiseSpeedMaxMult;
  const top = base * DRIVE.cruiseSpeedMaxMult2;
  if (m <= rampMetres) return lerp(base, mid, easeOutQuad(m / rampMetres));
  return lerp(mid, top, smoothstep((m - rampMetres) / (ramp2Metres - rampMetres)));
}

/** Spawn interval bounds [lo, hi] seconds at the given distance. */
export function spawnIntervalAt(metres: number): { lo: number; hi: number } {
  const m = Math.max(0, metres);
  const d = DIFFICULTY;
  if (m <= d.rampMetres) {
    const t = easeOutCubic(m / d.rampMetres);
    return { lo: lerp(d.spawnLo, d.spawnLoLate, t), hi: lerp(d.spawnHi, d.spawnHiLate, t) };
  }
  const t2 = smoothstep((m - d.rampMetres) / (d.ramp2Metres - d.rampMetres));
  return { lo: lerp(d.spawnLoLate, d.spawnLoEnd, t2), hi: lerp(d.spawnHiLate, d.spawnHiEnd, t2) };
}

/** Max concurrent oncoming cyclists at the given distance. */
export function maxAliveAt(metres: number): number {
  const m = Math.max(0, metres);
  const d = DIFFICULTY;
  if (m <= d.rampMetres) {
    return Math.round(lerp(d.maxAlive, d.maxAliveLate, easeOutQuad(m / d.rampMetres)));
  }
  const t2 = smoothstep((m - d.rampMetres) / (d.ramp2Metres - d.rampMetres));
  return Math.round(lerp(d.maxAliveLate, d.maxAliveEnd, t2));
}