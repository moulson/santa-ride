import { Engine } from "@babylonjs/core/Engines/engine";
import { Scene } from "@babylonjs/core/scene";
import { Camera } from "@babylonjs/core/Cameras/camera";
import { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import "@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { SceneLoader } from "@babylonjs/core/Loading/sceneLoader";
import type { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import "@babylonjs/loaders/glTF";

const MODEL_DIR = "/assets/models/";
const GLB = "cutscene_take_v2.glb";
const CAMERA_JSON = "cutscene_camera_v2.json";
const FPS = 30;
/** End of the mount + start beat. */
export const INTRO_END_FRAME = 307;

interface CamFrame { frame: number; pos: [number, number, number]; target: [number, number, number]; hfov_deg: number; }
interface CamFile { fps: number; camera: CamFrame[]; }

export interface IntroCutscene {
  scene: Scene;
  loadMs: number;
  /** Plays from frame 0; resolves when the stop frame is reached (holds last frame). */
  play(): Promise<void>;
}

/** Blender Z-up (x, y, z) to glTF/Babylon (x, z, -y). Babylon glTF import is right-handed-flipped to left-handed via root; we use the scene with useRightHandedSystem. */
function b2g(v: [number, number, number]): Vector3 { return new Vector3(v[0], v[2], -v[1]); }

export async function loadIntroCutscene(engine: Engine): Promise<IntroCutscene> {
  const t0 = performance.now();
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true; // glTF is right-handed; keeps camera JSON maths direct
  scene.clearColor = new Color4(0.72, 0.8, 0.9, 1);
  scene.ambientColor = new Color3(0.3, 0.3, 0.35);

  const hemi = new HemisphericLight("hemi", new Vector3(0, 1, 0), scene);
  hemi.intensity = 0.6;
  hemi.groundColor = new Color3(0.35, 0.4, 0.35);
  const sun = new DirectionalLight("sun", new Vector3(-0.4, -1, -0.5), scene);
  sun.position = new Vector3(10, 20, 10);
  sun.intensity = 1.3;
  const shadows = new ShadowGenerator(1024, sun);
  shadows.useBlurExponentialShadowMap = true;
  shadows.blurKernel = 16;

  const grass = CreateGround("grass", { width: 200, height: 200 }, scene);
  grass.position.y = -0.01;
  const gm = new StandardMaterial("grassMat", scene);
  gm.diffuseColor = new Color3(0.22, 0.4, 0.16);
  gm.specularColor = Color3.Black();
  grass.material = gm;
  grass.receiveShadows = true;

  const [result, camData] = await Promise.all([
    SceneLoader.ImportMeshAsync("", MODEL_DIR, GLB, scene),
    fetch(MODEL_DIR + CAMERA_JSON).then((r) => r.json() as Promise<CamFile>).catch(() => null),
  ]);
  for (const m of result.meshes) {
    if (m.getTotalVertices() > 0) { shadows.addShadowCaster(m); m.receiveShadows = true; }
    // Skinned Santa moves far from his bind-pose bounds; skip frustum culling (tiny scene).
    m.alwaysSelectAsActiveMesh = true;
  }

  // Use only the master take; the per-clip groups start at frame 0 and would fight it.
  const groups = result.animationGroups;
  groups.forEach((g) => g.stop());
  const take = groups.find((g) => g.name.includes("Cutscene_Take"));
  const toPlay: AnimationGroup[] = take ? [take] : groups;

  // Camera: our own camera driven from the per-frame JSON (horizontal FOV fixed so portrait phones keep the framing).
  const cam = new UniversalCamera("cutsceneCam", new Vector3(0, 2, 5), scene);
  cam.minZ = 0.05;
  cam.maxZ = 500;
  cam.fovMode = Camera.FOVMODE_HORIZONTAL_FIXED;
  const glbCam = scene.cameras.find((c) => c !== cam);
  const frames = camData?.camera ?? [];
  const applyCam = (f: number) => {
    if (!frames.length) return;
    const i = Math.max(0, Math.min(frames.length - 1, Math.floor(f)));
    const a = frames[i], b = frames[Math.min(frames.length - 1, i + 1)], t = f - i;
    cam.position = Vector3.Lerp(b2g(a.pos), b2g(b.pos), t);
    cam.setTarget(Vector3.Lerp(b2g(a.target), b2g(b.target), t));
    cam.fov = ((a.hfov_deg + (b.hfov_deg - a.hfov_deg) * t) * Math.PI) / 180;
  };
  if (frames.length) { scene.activeCamera = cam; applyCam(0); }
  else if (glbCam) { scene.activeCamera = glbCam; glbCam.fovMode = Camera.FOVMODE_HORIZONTAL_FIXED; }
  else scene.activeCamera = cam;

  // Babylon keys glTF animations at its own rate (60 fps), not the 30 fps Blender timeline.
  const animFps = toPlay[0]?.targetedAnimations[0]?.animation.framePerSecond ?? FPS;
  const k = animFps / FPS;
  // Pose frame 0 behind the overlay.
  toPlay.forEach((g) => g.goToFrame(0));
  const loadMs = performance.now() - t0;

  const play = () => new Promise<void>((resolve) => {
    const start = performance.now();
    toPlay.forEach((g) => { g.start(false, 1, 0, INTRO_END_FRAME * k); g.pause(); });
    const obs = scene.onBeforeRenderObservable.add(() => {
      const f = Math.min(((performance.now() - start) / 1000) * FPS, INTRO_END_FRAME);
      toPlay.forEach((g) => g.goToFrame(f * k));
      applyCam(f);
      if (f >= INTRO_END_FRAME) { scene.onBeforeRenderObservable.remove(obs); resolve(); }
    });
  });

  return { scene, loadMs, play };
}


