export const DRIVE = {
  cruiseSpeed: 14,
  accelTime: 2.5,
  maxSteerRate: 6,
  steerResponse: 6,
  maxLeanDeg: 32,
  leanResponse: 8,
  maxYawDeg: 12,
  roadHalfWidth: 2.6,
  softLimitZone: 0.6,
};

export const TILT = {
  deadZoneDeg: 3,
  maxTiltDeg: 30,
  smoothing: 10,
  noSensorTimeoutMs: 1500,
  invert: false,
};

export const CAMERA = {
  distance: 6,
  height: 2.6,
  lookAhead: 6,
  followResponse: 6,
  lateralLag: 3,
  rollFactor: 0.25,
};

export const ROAD = {
  segmentLength: 10,
  segmentCount: 14,
  dashLength: 3,
  postSpacing: 10,
};