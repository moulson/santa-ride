import { Engine } from "@babylonjs/core/Engines/engine";
import { Scene } from "@babylonjs/core/scene";
import { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import "@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent";
import { BikeController } from "../game/bikeController";
import { RiderModel } from "../game/riderModel";
import { CyclistField } from "../game/cyclists";
import { Road } from "../game/road";
import { DebugOverlay } from "../game/debugOverlay";
import { CAMERA, cruiseAt, spawnIntervalAt, maxAliveAt, difficultyT } from "../game/config";
import { GameHud } from "../game/hud";
import { TiltInput } from "../input/tilt";
import { TouchKeyInput } from "../input/touch";
import { playDrivewayIntro } from "../cutscene/drivewayIntro";
import { preloadSkyAssets } from "../cutscene/skyPrelude";
import { applyNight, createSky, createSnow, snowify } from "../game/night";
import { attachHeadlight, type Headlight } from "../game/headlight";

export interface Game {
  scene: Scene;
  startGameplay(tiltAllowed: boolean): void;
  retry(): void;
  playDrivewayIntro(): Promise<void>;
}

const GAME_OVER_DELAY_S = 1.8;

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
  const hemi = new HemisphericLight("hemi", new Vector3(0, 1, 0), scene);
  hemi.intensity = 0.7;
  const sun = new DirectionalLight("sun", new Vector3(-0.4, -1, 0.5), scene);
  sun.intensity = 0.8;
  sun.position = new Vector3(8, 20, -10);
  applyNight(scene, hemi, sun); // the "sun" is now the moon: same direction and shadows, cool colour
  const shadows = new ShadowGenerator(1024, sun);
  shadows.usePercentageCloserFiltering = true;
  shadows.bias = 0.002;

  const road = new Road(scene);
  snowify(scene);
  createSky(scene);
  createSnow(scene);
  const root = new TransformNode("bikeRoot", scene);
  const visual = new TransformNode("bikeVisual", scene);
  visual.parent = root;
  for (const m of scene.meshes) m.receiveShadows = true;
  createPlaceholderBike(scene, visual);
  const headlight: Headlight = attachHeadlight(scene, visual);
  let rider: RiderModel | null = null;
  RiderModel.load(scene, visual, shadows).then((r) => {
    rider = r;
    scene.getMeshByName("bike")?.dispose();
    headlight.bindToBike(scene, visual);
  }).catch((e) => console.error("[game] rider load failed", e));

  let cyclists: CyclistField | null = null;
  CyclistField.load(scene, shadows).then((c) => {
    cyclists = c;
  }).catch((e) => console.error("[game] cyclist load failed", e));

  // Cessna + reindeer for the intro's sky opening: load while the start screen is up
  const skyAssets = preloadSkyAssets(scene);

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
  let crashing = false;
  let introActive = false;
  let introSpeed = 0, introSteer = 0; // fed by the driveway intro so the rider's wheels and bars move
  let gameOver = false;
  let crashTimer = 0;
  let finalScore = 0;

  const restartRun = () => {
    hud.hideGameOver();
    bike.reset();
    road.reset(bike.distance);
    road.property.syncDoubleDoors(0);
    rider?.reset();
    cyclists?.reset();
    crashing = false;
    gameOver = false;
    crashTimer = 0;
    finalScore = 0;
    camX = 0;
    camRoll = 0;
    cam.position.set(0, CAMERA.height, bike.distance - CAMERA.distance);
    cam.rotation.z = 0;
    hud.setScore(bike.distance);
    hud.showScore();
    running = true;
    tilt.calibrate();
    if (import.meta.env.DEV) (window as unknown as { __riderCrashed?: boolean }).__riderCrashed = false;
  };

  const hud = new GameHud(restartRun);

  /** Shared crash entry for cyclists (and any future traffic cars). */
  const triggerCrash = () => {
    if (crashing || gameOver || !running) return;
    crashing = true;
    crashTimer = 0;
    finalScore = Math.max(0, Math.floor(bike.distance));
    rider?.playCrash();
  };

  scene.onBeforeRenderObservable.add(() => {
    const dt = Math.min(engine.getDeltaTime() / 1000, 0.1);
    if (dt <= 0) return;
    headlight.update(dt);
    fps += (1 / dt - fps) * 0.05;
    const tiltValue = tilt.update(dt);
    const useTilt = tiltAllowed && tilt.receiving && !touch.touching;
    const shotFrozen = !!cyclists?.frozen;
    const input = crashing || gameOver || shotFrozen ? 0 : (useTilt ? tiltValue : touch.value());
    if (running && !introActive && !crashing && !gameOver && !shotFrozen) bike.update(dt, input);
    else if (running && !introActive && crashing && !gameOver) {
      bike.speed = Math.max(0, bike.speed - 22 * dt);
      bike.distance += bike.speed * dt;
      bike.sync();
      crashTimer += dt;
      if (crashTimer >= GAME_OVER_DELAY_S) {
        gameOver = true;
        running = false;
        hud.showGameOver(finalScore);
      }
    }
    road.update(bike.distance);
    rider?.update(dt, introActive ? introSpeed : bike.speed, introActive ? introSteer : bike.steer);
    sun.position.set(bike.x + 8, 20, bike.distance - 10);

    if (running && !introActive && !gameOver && cyclists) {
      cyclists.update(dt, { x: bike.x, distance: bike.distance, speed: bike.speed }, triggerCrash);
    }

    if (running && !introActive && !gameOver && !crashing) {
      hud.setScore(bike.distance);
    }

    const k = 1 - Math.exp(-CAMERA.followResponse * dt);
    if (!introActive) {
    camX += (bike.x - camX) * (1 - Math.exp(-CAMERA.lateralLag * dt));
    camRoll += (bike.lean * CAMERA.rollFactor - camRoll) * k;
    const target = new Vector3(bike.x, CAMERA.height, bike.distance - CAMERA.distance);
    target.x = camX;
    cam.position = Vector3.Lerp(cam.position, target, k);
    cam.position.z = target.z;
    cam.setTarget(new Vector3(bike.x * 0.5 + camX * 0.5, 0.8, bike.distance + CAMERA.lookAhead));
    cam.rotation.z = camRoll;
    }

    debug.set({
      fps: fps.toFixed(0),
      speed: bike.speed.toFixed(1),
      cruise: bike.cruiseTarget.toFixed(1),
      diffT: difficultyT(bike.distance).toFixed(2),
      spawnCap: maxAliveAt(bike.distance),
      spawnIn: (() => { const s = spawnIntervalAt(bike.distance); return s.lo.toFixed(2)+'-'+s.hi.toFixed(2); })(),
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
      headlight.setOn(true, { instant: true });
      bike.reset();
      road.reset(bike.distance);
    road.property.syncDoubleDoors(0);
      rider?.reset();
      cyclists?.reset();
      crashing = false;
      gameOver = false;
      crashTimer = 0;
      finalScore = 0;
      camX = 0;
      camRoll = 0;
      hud.hideGameOver();
      hud.setScore(0);
      hud.showScore();
      running = true;
    },
    async playDrivewayIntro() {
      hud.hideScore();
      hud.hideGameOver();
      await playDrivewayIntro({
        scene,
        camera: cam,
        bikeRoot: root,
        bikeVisual: visual,
        property: road.property,
        shadows,
        headlight,
        skyAssets,
        setIntroActive: (on) => { introActive = on; if (!on) { introSpeed = 0; introSteer = 0; } },
        setIntroMotion: (speed, steer) => { introSpeed = speed; introSteer = steer; },
      });
    },
    retry() {
      restartRun();
    },
  };
}

export function createGameScene(engine: Engine, canvas: HTMLCanvasElement): Scene {
  const game = createGame(engine, canvas);
  game.startGameplay(false);
  return game.scene;
}
