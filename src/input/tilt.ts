type IOSOrientationEvent = typeof DeviceOrientationEvent & {
  requestPermission?: () => Promise<"granted" | "denied">;
};

/** Stub: asks for tilt access on iOS (needs HTTPS and a user tap). */
export async function requestTiltPermission(): Promise<boolean> {
  const evt = (window as any).DeviceOrientationEvent as IOSOrientationEvent | undefined;
  if (!evt) return false;
  if (typeof evt.requestPermission !== "function") return true;
  try { return (await evt.requestPermission()) === "granted"; } catch { return false; }
}