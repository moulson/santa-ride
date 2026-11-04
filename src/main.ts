import { Engine } from "@babylonjs/core/Engines/engine";
import "@babylonjs/loaders/glTF";
import { createGameScene } from "./scenes/game";
import { requestTiltPermission } from "./input/tilt";

const canvas = document.getElementById("game") as HTMLCanvasElement;
const engine = new Engine(canvas, true, { adaptToDeviceRatio: true });
const scene = createGameScene(engine, canvas);

engine.runRenderLoop(() => scene.render());
window.addEventListener("resize", () => engine.resize());

const overlay = document.getElementById("start")!;
overlay.addEventListener("pointerup", async () => {
  // iOS only grants tilt data from inside a user gesture.
  await requestTiltPermission();
  overlay.remove();
}, { once: true });