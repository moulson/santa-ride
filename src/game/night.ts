import type { Scene } from "@babylonjs/core/scene";
import type { Camera } from "@babylonjs/core/Cameras/camera";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import type { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { Scene as BabylonScene } from "@babylonjs/core/scene";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Material } from "@babylonjs/core/Materials/material";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { ShaderLanguage } from "@babylonjs/core/Materials/shaderLanguage";
import { MaterialPluginBase } from "@babylonjs/core/Materials/materialPluginBase";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { Constants } from "@babylonjs/core/Engines/constants";
import { Effect } from "@babylonjs/core/Materials/effect";

/** Night palette, shared by the scene, the intro's sky-colour dip and the CSS. */
export const NIGHT = {
  horizon: new Color3(0.13, 0.18, 0.34),
  zenith: new Color3(0.015, 0.025, 0.085),
  /** CSS colour of the horizon fog, used for the intro dip so it matches the road's far distance. */
  cssHorizon: "#212e57",
  fogStart: 38,
  fogEnd: 115,
  moonDir: new Vector3(-0.3, 0.26, 0.92).normalize(),
};

/** Sky, fog, moonlight and fill. Keeps the existing sun's direction, shadows and follow-the-bike position. */
export function applyNight(scene: Scene, hemi: HemisphericLight, moon: DirectionalLight) {
  scene.clearColor = new Color4(NIGHT.zenith.r, NIGHT.zenith.g, NIGHT.zenith.b, 1);
  scene.fogMode = BabylonScene.FOGMODE_LINEAR;
  scene.fogColor = NIGHT.horizon.clone();
  scene.fogStart = NIGHT.fogStart; scene.fogEnd = NIGHT.fogEnd;
  hemi.diffuse = new Color3(0.42, 0.5, 0.82);
  hemi.groundColor = new Color3(0.14, 0.17, 0.3);
  hemi.specular = Color3.Black();
  hemi.intensity = 0.68;
  moon.diffuse = new Color3(0.62, 0.74, 1.0);
  moon.specular = new Color3(0.3, 0.35, 0.5);
  moon.intensity = 0.95;
}

function glowTexture(scene: Scene, name: string, inner = "rgba(255,255,255,1)", size = 128): DynamicTexture {
  const t = new DynamicTexture(name, { width: size, height: size }, scene, false);
  const g = t.getContext() as CanvasRenderingContext2D;
  const r = size / 2;
  const grad = g.createRadialGradient(r, r, 0, r, r, r);
  grad.addColorStop(0, inner); grad.addColorStop(0.35, inner.replace(/[\d.]+\)$/, "0.35)")); grad.addColorStop(1, inner.replace(/[\d.]+\)$/, "0)"));
  g.fillStyle = grad; g.fillRect(0, 0, size, size);
  t.hasAlpha = true; t.update();
  return t;
}

/** Soft additive billboard glow (lamps, headlight lens). Fog-free and unlit. */
export function createGlow(scene: Scene, name: string, size: number, color: Color3, alpha = 1): Mesh {
  const p = CreatePlane(name, { size }, scene);
  p.billboardMode = Mesh.BILLBOARDMODE_ALL;
  p.isPickable = false;
  const m = new StandardMaterial(name + "Mat", scene);
  m.disableLighting = true; m.emissiveColor = color.scale(alpha); m.diffuseColor = Color3.Black(); m.specularColor = Color3.Black();
  m.opacityTexture = glowTexture(scene, name + "Tex");
  m.emissiveTexture = null;
  m.alphaMode = Constants.ALPHA_ADD; m.disableDepthWrite = true; m.fogEnabled = false;
  p.material = m;
  return p;
}

/** Gradient sky dome with ~170 stars and a moon, following the camera so it is always at the horizon. */
export function createSky(scene: Scene): Mesh {
  const R = 240;
  const dome = CreateSphere("nightDome", { diameter: R * 2, segments: 14, sideOrientation: Mesh.BACKSIDE }, scene);
  const pos = dome.getVerticesData("position")!;
  const col: number[] = [];
  for (let i = 0; i < pos.length; i += 3) {
    const h = Math.max(0, pos[i + 1] / R); // 0 at horizon, 1 at zenith
    const t = Math.pow(h, 0.55);
    col.push(
      NIGHT.horizon.r + (NIGHT.zenith.r - NIGHT.horizon.r) * t,
      NIGHT.horizon.g + (NIGHT.zenith.g - NIGHT.horizon.g) * t,
      NIGHT.horizon.b + (NIGHT.zenith.b - NIGHT.horizon.b) * t, 1,
    );
  }
  dome.setVerticesData("color", col);
  const dm = new StandardMaterial("nightDomeMat", scene);
  dm.disableLighting = true; dm.diffuseColor = Color3.Black(); dm.emissiveColor = Color3.White(); dm.specularColor = Color3.Black(); dm.fogEnabled = false;
  dm.disableDepthWrite = true; dm.backFaceCulling = false;
  dome.material = dm;
  dome.infiniteDistance = true; dome.isPickable = false; dome.alwaysSelectAsActiveMesh = true; dome.renderingGroupId = 0;

  // stars: one mesh of small quads facing the centre, brightness in vertex colour
  const positions: number[] = [], colors: number[] = [], indices: number[] = [];
  let s = 12345;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  for (let i = 0; i < 170; i++) {
    const az = rnd() * Math.PI * 2, el = Math.asin(0.08 + rnd() * 0.92);
    const c = new Vector3(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
    const r = R * 0.97;
    const up = Math.abs(c.y) > 0.95 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0);
    const a = Vector3.Cross(up, c).normalize(), b = Vector3.Cross(c, a).normalize();
    const sz = (0.22 + rnd() * rnd() * 0.6) * (R / 240), br = 0.45 + rnd() * 0.55;
    const base = positions.length / 3;
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      positions.push(c.x * r + (a.x * u + b.x * v) * sz, c.y * r + (a.y * u + b.y * v) * sz, c.z * r + (a.z * u + b.z * v) * sz);
      colors.push(br, br, br * 1.05, 1);
    }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3, base, base + 2, base + 1, base, base + 3, base + 2);
  }
  const stars = new Mesh("nightStars", scene);
  const vd = new VertexData(); vd.positions = positions; vd.colors = colors; vd.indices = indices; vd.applyToMesh(stars);
  const sm = new StandardMaterial("nightStarsMat", scene);
  sm.disableLighting = true; sm.diffuseColor = Color3.Black(); sm.emissiveColor = Color3.White(); sm.specularColor = Color3.Black(); sm.fogEnabled = false;
  sm.disableDepthWrite = true; sm.backFaceCulling = false;
  stars.material = sm; stars.parent = dome; stars.isPickable = false; stars.alwaysSelectAsActiveMesh = true;

  // moon + halo
  const mdir = NIGHT.moonDir;
  for (const [n, size, a, tint] of [["nightMoonHalo", 70, 0.28, new Color3(0.55, 0.65, 0.95)], ["nightMoon", 20, 1, new Color3(0.95, 0.96, 0.9)]] as const) {
    const g = createGlow(scene, n, size, tint, a);
    g.parent = dome; g.position.copyFrom(mdir.scale(R * 0.95)); g.alwaysSelectAsActiveMesh = true;
    if (n === "nightMoon") { // crisp disc rather than a soft glow
      const dt = new DynamicTexture("nightMoonTex", { width: 128, height: 128 }, scene, false);
      const c = dt.getContext() as CanvasRenderingContext2D;
      c.clearRect(0, 0, 128, 128); c.fillStyle = "#fff"; c.beginPath(); c.arc(64, 64, 52, 0, Math.PI * 2); c.fill();
      c.fillStyle = "rgba(160,170,200,.35)";
      for (const [x, y, r] of [[48, 52, 11], [78, 70, 14], [66, 40, 7]]) { c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill(); }
      dt.hasAlpha = true; dt.update();
      (g.material as StandardMaterial).opacityTexture = dt;
      (g.material as StandardMaterial).emissiveTexture = dt;
      (g.material as StandardMaterial).emissiveColor = new Color3(0.95, 0.96, 0.9);
      (g.material as StandardMaterial).alphaMode = Constants.ALPHA_COMBINE;
    }
  }
  return dome;
}

// ---------------------------------------------------------------------------------------------------------
// Falling snow: one draw call, GPU-wrapped around the camera so it is uniform on the endless road.
// ---------------------------------------------------------------------------------------------------------
export const SNOW_COUNT = 1100;

const SNOW_VS = `
precision highp float;
attribute vec3 position;
attribute vec4 flake;
uniform mat4 view;
uniform mat4 projection;
uniform vec3 camPos;
uniform vec3 camFwd;
uniform float time;
varying vec2 vUv;
varying float vA;
void main() {
  vec3 box = vec3(26.0, 15.0, 44.0);
  vec3 c = camPos + vec3(camFwd.x, 0.0, camFwd.z) * 12.0 + vec3(0.0, 2.0, 0.0);
  float fall = 1.3 + flake.w * 1.1;
  vec3 p = flake.xyz * box;
  p.x += sin(time * (0.5 + flake.w) + flake.x * 40.0) * 0.55;
  p.z += cos(time * (0.4 + flake.w * 0.8) + flake.z * 30.0) * 0.4;
  p.y -= time * fall;
  vec3 rel = mod(p - c + box * 0.5, box) - box * 0.5;
  vec3 w = c + rel;
  vec3 e = abs(rel) / (box * 0.5);
  float edge = 1.0 - smoothstep(0.78, 1.0, max(e.x, max(e.y, e.z)));
  vec4 vp = view * vec4(w, 1.0);
  float depthFade = smoothstep(1.2, 3.5, vp.z);
  float size = 0.03 + flake.w * flake.w * 0.045;
  vp.xy += position.xy * size;
  gl_Position = projection * vp;
  vUv = position.xy;
  vA = edge * depthFade * (0.55 + flake.w * 0.45);
}`;
const SNOW_FS = `
precision highp float;
varying vec2 vUv;
varying float vA;
void main() {
  float d = length(vUv);
  float a = (1.0 - smoothstep(0.35, 1.0, d)) * vA;
  if (a < 0.01) discard;
  gl_FragColor = vec4(0.93, 0.96, 1.0, a);
}`;

export function createSnow(scene: Scene, count = SNOW_COUNT): Mesh {
  Effect.ShadersStore["snowVertexShader"] = SNOW_VS;
  Effect.ShadersStore["snowFragmentShader"] = SNOW_FS;
  const positions: number[] = [], flakes: number[] = [], indices: number[] = [];
  let s = 987654;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  for (let i = 0; i < count; i++) {
    const f = [rnd(), rnd(), rnd(), rnd()];
    const base = i * 4;
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { positions.push(u, v, 0); flakes.push(...f); }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const mesh = new Mesh("snowfall", scene);
  const vd = new VertexData(); vd.positions = positions; vd.indices = indices; vd.applyToMesh(mesh);
  mesh.setVerticesData("flake", flakes, false, 4);
  const mat = new ShaderMaterial("snowMat", scene, { vertex: "snow", fragment: "snow" }, {
    attributes: ["position", "flake"], uniforms: ["view", "projection", "camPos", "camFwd", "time"],
    needAlphaBlending: true, shaderLanguage: ShaderLanguage.GLSL,
  });
  mat.alphaMode = Constants.ALPHA_COMBINE; mat.backFaceCulling = false; mat.disableDepthWrite = true;
  mesh.material = mat; mesh.alwaysSelectAsActiveMesh = true; mesh.isPickable = false; mesh.renderingGroupId = 0;
  mesh.alphaIndex = 1000;
  const fwd = new Vector3();
  let t = 0;
  scene.onBeforeRenderObservable.add(() => {
    const cam: Camera | null = scene.activeCamera;
    if (!cam) return;
    t += Math.min(0.1, scene.getEngine().getDeltaTime() / 1000);
    const p = cam.globalPosition;
    cam.getDirectionToRef(Vector3.Forward(), fwd);
    mat.setVector3("camPos", p); mat.setVector3("camFwd", fwd); mat.setFloat("time", t);
  });
  return mesh;
}

// ---------------------------------------------------------------------------------------------------------
// Settled snow: a material plugin that whitens up-facing surfaces (ground, roofs, copings, tops of hedges and
// headstones). No extra geometry. `amount` 0..1 sets how much of the up-facing area is covered.
// ---------------------------------------------------------------------------------------------------------
class SnowPlugin extends MaterialPluginBase {
  amount = 0.7;
  constructor(material: Material, amount: number) {
    super(material, "SnowCover", 300, { SNOWCOVER: false });
    this.amount = amount;
    this._enable(true);
  }
  getClassName() { return "SnowPlugin"; }
  prepareDefines(defines: Record<string, unknown>) { defines["SNOWCOVER"] = true; }
  getUniforms() {
    return { ubo: [{ name: "snowAmount", size: 1, type: "float" }], fragment: "uniform float snowAmount;" };
  }
  bindForSubMesh(ubo: { updateFloat: (n: string, v: number) => void }) { ubo.updateFloat("snowAmount", this.amount); }
  getCustomCode(shaderType: string) {
    if (shaderType !== "fragment") return null;
    return {
      CUSTOM_FRAGMENT_BEFORE_LIGHTS: `
        #ifdef SNOWCOVER
        {
          float snowUp = smoothstep(0.5, 0.86, normalW.y);
          float snowPatch = 0.8 + 0.2 * sin(vPositionW.x * 0.7) * sin(vPositionW.z * 0.55 + 1.3);
          diffuseColor = mix(diffuseColor, vec3(0.8, 0.88, 0.98), snowUp * snowAmount * snowPatch);
        }
        #endif`,
    };
  }
}

/** Materials that carry settled snow, and how much (0..1). Anything not listed is left alone. */
const SNOW_BY_NAME: [RegExp, number][] = [
  [/^(rdBankGrass|rdLawnGrass|gardenGrass|verge|cyVerge|hill|treeMat)$/, 0.82],
  [/^hedgeMat$/, 0.55],
  [/^(darkPantile|cySlate|porchTile|terracotta)$/, 0.9],
  [/^(rdRubble|stone|stoneDark|cyWall|cyStoneLight|cyStone|ashlar|ashlarDark|houseStone|houseStoneDark|ndStone)$/, 0.75],
  [/^(cyHead\d|propHead)$/, 0.7],
  [/^(settDrive|paver|cyPath|crashGravel|rdFlag|rdSlab|rdBlock|rdCobble|rdCoping)$/, 0.4],
  [/^(moss|mossCap)$/, 0.5],
  [/^(redBrick|whiteBrick|bedSoil)$/, 0.5],
];

export function snowify(scene: Scene) {
  for (const m of scene.materials) {
    if (!(m instanceof StandardMaterial)) continue;
    const hit = SNOW_BY_NAME.find(([re]) => re.test(m.name));
    if (hit && !m.pluginManager?.getPlugin("SnowCover")) new SnowPlugin(m, hit[1]);
  }
}
