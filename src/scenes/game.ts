import { Engine } from "@babylonjs/core/Engines/engine";
import { Scene } from "@babylonjs/core/scene";
import { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { BikeController } from "../game/bikeController";
import { Road } from "../game/road";
import { DebugOverlay } from "../game/debugOverlay";
import { CAMERA } from "../game/config";
import { TiltInput } from "../input/tilt";
import { TouchKeyInput } from "../input/touch";

export interface Game {
  scene: Scene;
  startGameplay(tiltAllowed: boolean): void;
}

function createPlaceholderBike(scene: Scene, parent: TransformNode) {
  const box = CreateBox("bike", { width: 0.5, height: 1, depth: 1.6 }, scene);
  box.position.y = 0.5;
  const m = new StandardMaterial("bikeMat", scene);
  m.diffuseColor = new Color3(0.8, 0.1, 0.1);
  box.material = m;
  box.parent = parent;
}

export function createGame(engine: Engine, canvas: HTMLCanvasElement): Game {
  const scene = new Scene(engine);
  scene.clearColor = new Color4(0.72, 0.8, 0.9, 1);
  scene.fogMode = Scene.FOGMODE_LINEAR;
  scene.fogColor = new Color3(0.72, 0.8, 0.9);
  scene.fogStart = 60; scene.fogEnd = 120;
  const hemi = new HemisphericLight("hemi", new Vector3(0, 1, 0), scene);
  hemi.intensity = 0.7;
  const sun = new DirectionalLight("sun", new Vector3(-0.4, -1, 0.5), scene);
  sun.intensity = 0.8;

  const road = new Road(scene);
  const root = new TransformNode("bikeRoot", scene);
  const visual = new TransformNode("bikeVisual", scene);
  visual.parent = root;
  createPlaceholderBike(scene, visual);
  const bike = new BikeController(root, visual);

  const cam = new UniversalCamera("chase", new Vector3(0, CAMERA.height, -CAMERA.distance), scene);
  cam.minZ = 0.1; cam.maxZ = 300;
  scene.activeCamera = cam;
  let camX = 0, camRoll = 0;

  const tilt = new TiltInput();
  const touch = new TouchKeyInput(canvas);
  touch.onLongPress = () => tilt.calibrate();
  const debug = new DebugOverlay();
  let running = false, tiltAllowed = false, fps = 60;

  scene.onBeforeRenderObservable.add(() => {
    const dt = Math.min(engine.getDeltaTime() / 1000, 0.1);
    if (dt <= 0) return;
    fps += (1 / dt - fps) * 0.05;
    const tiltValue = tilt.update(dt);
    const useTilt = tiltAllowed && tilt.receiving && !touch.touching;
    const input = useTilt ? tiltValue : touch.value();
    if (running) bike.update(dt, input);
    road.update(bike.distance);

    const k = 1 - Math.exp(-CAMERA.followResponse * dt);
    camX += (bike.x - camX) * (1 - Math.exp(-CAMERA.lateralLag * dt));
    camRoll += (bike.lean * CAMERA.rollFactor - camRoll) * k;
    const target = new Vector3(bike.x, CAMERA.height, bike.distance - CAMERA.distance);
    target.x = camX;
    cam.position = Vector3.Lerp(cam.position, target, k);
    cam.position.z = target.z;
    cam.setTarget(new Vector3(bike.x * 0.5 + camX * 0.5, 0.8, bike.distance + CAMERA.lookAhead));
    cam.rotation.z = camRoll;

    debug.set({
      fps: fps.toFixed(0),
      speed: bike.speed.toFixed(1),
      control: useTilt ? "tilt" : tiltAllowed ? (tilt.receiving ? "touch (override)" : "touch (no sensor)") : "touch (tilt denied)",
      tiltRaw: tilt.rawDeg.toFixed(1),
      tiltAngle: tilt.angleDeg.toFixed(1),
      neutral: tilt.neutralDeg.toFixed(1),
      screenAngle: screen.orientation?.angle ?? (window as any).orientation ?? 0,
      steerInput: input.toFixed(2),
      x: bike.x.toFixed(2),
      leanDeg: ((bike.lean * 180) / Math.PI).toFixed(1),
    });
  });

  return {
    scene,
    startGameplay(allowed: boolean) {
      tiltAllowed = allowed;
      tilt.calibrate();
      bike.reset();
      running = true;
    },
  };
}

export function createGameScene(engine: Engine, canvas: HTMLCanvasElement): Scene {
  const game = createGame(engine, canvas);
  game.startGameplay(false);
  return game.scene;
}