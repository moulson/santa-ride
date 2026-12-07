import { Engine } from "@babylonjs/core/Engines/engine";
import type { Scene } from "@babylonjs/core/scene";
import "@babylonjs/loaders/glTF";
import { requestTiltPermission } from "./input/tilt";
import { createGame } from "./scenes/game";
import { createStartScreen } from "./startscreen/startScreen";

const canvas = document.getElementById("game") as HTMLCanvasElement;
const engine = new Engine(canvas, true, { adaptToDeviceRatio: false, antialias: true });
engine.setHardwareScalingLevel(1 / Math.min(window.devicePixelRatio || 1, 1.5));

const start = createStartScreen(engine);
let scene: Scene | null = start.scene;
if (import.meta.env.DEV) (window as unknown as { __scene: Scene }).__scene = start.scene;
engine.runRenderLoop(() => scene?.render());
const resize = () => engine.resize();
window.addEventListener("resize", resize);
window.addEventListener("orientationchange", () => setTimeout(resize, 200));

const overlay = document.getElementById("start")!;
const label = document.getElementById("startLabel")!;
const loader = document.getElementById("startLoading")!;
const done = document.getElementById("done")!;
const game = createGame(engine, canvas);
let tiltAllowed = false;

export function startGameplay() {
  scene = game.scene;
  done.hidden = true;
  if (import.meta.env.DEV) (window as unknown as { __scene: Scene }).__scene = game.scene;
  game.startGameplay(tiltAllowed);
}

// Start-screen skid + assets; driveway intro runs inside the game scene (no separate GLB take).
start.skidDone.then(() => { if (!overlay.classList.contains("ready")) loader.hidden = false; });

Promise.all([start.loaded, start.skidDone]).then(() => {
  loader.hidden = true;
  overlay.classList.add("ready");
}).catch((err) => {
  console.error(err);
  loader.hidden = true;
  label.textContent = "Failed to load :(";
  overlay.classList.add("failed");
});

overlay.addEventListener("pointerup", async () => {
  if (!overlay.classList.contains("ready")) return;
  overlay.classList.remove("ready");
  tiltAllowed = await requestTiltPermission();
  overlay.remove();
  scene = game.scene;
  start.dispose();
  if (import.meta.env.DEV) (window as unknown as { __scene: Scene }).__scene = game.scene;
  if (new URLSearchParams(location.search).has("skipintro")) return startGameplay();
  await game.playDrivewayIntro();
  startGameplay();
});