// kart3d.js : the 3D VOLTA buggy that fills the Drive screen.
// model/volta.glb is the team's final EV buggy (EV_Buggy_Atom_Style.blend), exported by ../model-tools/export_app.py: one mesh per
// compartment and Blender material, named "compartment|material" (e.g. "wheelFL|M_Tyre"), in the frame below.
// "Blender" paint uses the Blender materials (red frame, matte black body); "App" paint keeps the PARCO look (charcoal body,
// gunmetal frame). Both carry the PARCO decals, and compartments glow by live state.
// Tap the kart: one smooth camera move into the driver's seat and onto the screen on the steering wheel, then "kartopen" (the dashboard opens).
// Press and hold half a second: the camera glides to the default angle, then the kart splits into compartments; hold again to glide
// back and reassemble. Tapping a compartment fires "kartpart" with its part name.
// Graphics quality (localStorage "gfx"): auto | high | balanced | smooth | off. Auto starts at High on capable devices and steps down
// if frames get slow. Off (or no WebGL) keeps the flat SVG top view.
// The car is framed inside #carSafe, the part of the screen the overlay gauges leave free.
// API used by app.html: window.kart3d.update(state), .select(part), .explode(on), .home(), .quality.
import * as THREE from "three";
import { GLTFLoader } from "./vendor/three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "./vendor/three/addons/libs/meshopt_decoder.module.js";
import { toCreasedNormals } from "./vendor/three/addons/utils/BufferGeometryUtils.js";
import { RoomEnvironment } from "./vendor/three/addons/environments/RoomEnvironment.js";
import { RGBELoader } from "./vendor/three/addons/loaders/RGBELoader.js";
import { OrbitControls } from "./vendor/three/addons/controls/OrbitControls.js";
import { EffectComposer } from "./vendor/three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "./vendor/three/addons/postprocessing/RenderPass.js";
import { GTAOPass } from "./vendor/three/addons/postprocessing/GTAOPass.js";
import { OutputPass } from "./vendor/three/addons/postprocessing/OutputPass.js";

// ---- model frame: x = side (+x is the driver's LEFT), y = rear (nose at y = -1.5), z = up, ground at z = -0.487 ----
// Wheels at x = +-0.675, y = -0.894 (front) / +1.167 (rear), z = -0.186, radius 0.30. Seats span y = 0.10 to 0.90 at x = +-0.29;
// the driver sits on the right (x < 0). Positions come from model-tools/anchors.json.
const GROUND = -0.487;

// ---- graphics levels ----
const LEVELS = {
  high:     { model: "model/volta.glb",    dpr: 2,   shadow: 2048, ao: false, msaa: 0, physical: true },
  balanced: { model: "model/volta.glb",    dpr: 1.5, shadow: 1024, ao: false, msaa: 0, physical: true },
  smooth:   { model: "model/volta.glb",    dpr: 1,   shadow: 0,    ao: false, msaa: 0, physical: false },
};
const lsGet = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const pref = lsGet("gfx") || (lsGet("kart3d") === "off" ? "off" : "auto");
// Paint (Settings): "app" = the app's studio look, "blender" = the look of the Blender renders. Changing it reloads the app.
const blenderLook = lsGet("paint") === "blender";
const capable = (navigator.deviceMemory || 8) >= 6 && (navigator.hardwareConcurrency || 8) >= 6;
const startLevel = pref === "auto" ? (capable ? "high" : "balanced") : pref;

// ---- materials: the Blender file's, by name: [linear colour, metalness, roughness, clearcoat, opacity] ----
// (procedural ones, like carbon and brushed aluminium, get a plain colour close to how they render)
const MATS = {
  M_Paint_MatteBlack: [[0.006, 0.006, 0.007], 0, 0.36], M_Frame_Red: [[0.3, 0.012, 0.012], 0, 0.28, 0.6],
  M_Carbon_Gloss: [[0.03, 0.03, 0.033], 0.2, 0.3, 1], M_Mesh_Grille: [[0.02, 0.02, 0.02], 0.8, 0.35], M_Anodised_Black: [[0.02, 0.02, 0.022], 0.9, 0.3],
  M_Black_Plastic: [[0.015, 0.015, 0.016], 0, 0.45], M_AUX_Box_Black: [[0.008, 0.008, 0.009], 0.2, 0.5], M_Battery_Case: [[0.03, 0.035, 0.04], 0.5, 0.35],
  M_Alu_Brushed: [[0.78, 0.78, 0.8], 1, 0.35], M_Alu_Brushed_Dark: [[0.25, 0.25, 0.27], 1, 0.38], M_Alu_Cast: [[0.62, 0.63, 0.65], 1, 0.42],
  M_Steel: [[0.55, 0.55, 0.56], 1, 0.25], M_Steel_Zinc: [[0.62, 0.62, 0.64], 1, 0.33], M_DarkMetal: [[0.08, 0.08, 0.085], 1, 0.38],
  M_Chrome: [[0.9, 0.9, 0.92], 1, 0.06], M_Mirror: [[0.95, 0.95, 0.95], 1, 0.02], M_Gold_Anod: [[0.8, 0.55, 0.15], 1, 0.28],
  M_Brake_Disc: [[0.45, 0.45, 0.46], 1, 0.42], M_Caliper_Red: [[0.55, 0.01, 0.01], 0, 0.25, 1], M_Spring_Yellow: [[0.85, 0.55, 0.01], 0, 0.25, 0.8],
  M_Rim_GlossBlack: [[0.012, 0.012, 0.013], 0.3, 0.18, 1], M_Rim_Lip_Machined: [[0.8, 0.8, 0.82], 1, 0.35], M_Tyre: [[0.018, 0.018, 0.019], 0, 0.85],
  M_Rubber: [[0.02, 0.02, 0.02], 0, 0.75], M_Seat_Fabric: [[0.022, 0.022, 0.024], 0, 0.9], M_Leather_Black: [[0.02, 0.02, 0.021], 0, 0.55],
  M_HV_Orange: [[0.95, 0.3, 0.01], 0, 0.4, 0.3], M_Label_White: [[0.8, 0.8, 0.8], 0, 0.5], M_Switch_Red: [[0.6, 0.01, 0.01], 0, 0.3, 0.5],
  M_Gauge_Face: [[0.01, 0.01, 0.01], 0, 0.6], M_Susp_Black: [[0.012, 0.012, 0.013], 0.45, 0.32, 0.5], M_Glass_Clear: [[1, 1, 1], 0, 0.02, 0, 0.12],
  M_Lens_Red: [[0.6, 0, 0], 0, 0.05, 0, 0.7], M_Lens_Amber: [[0.9, 0.35, 0], 0, 0.05, 0, 0.7],
};
// glowing ones: [linear colour, intensity] (the headlamp LEDs follow the lamp setting)
const GLOW = {
  M_LED_White: [[0.85, 0.92, 1], 3], M_LED_Halo: [[0.9, 0.95, 1], 2], M_LED_Red: [[1, 0.02, 0.01], 2.5], M_LED_Red_Tail: [[1, 0.02, 0.01], 1.5],
  M_LED_Amber: [[1, 0.4, 0], 1.5], M_LED_Green: [[0.1, 1, 0.2], 1.5], M_LED_Blue: [[0.2, 0.5, 1], 1.5],
  M_Gauge_Marks: [[0.95, 0.95, 0.9], 1.2], M_Gauge_Needle: [[1, 0.25, 0.02], 2], M_Screen: [[0.15, 0.45, 1], 1],
};
// App paint: the PARCO look on the body and the frame (sRGB colours)
const APP_PAINT = { M_Paint_MatteBlack: { color: 0x24272b, metalness: 0.3, roughness: 0.48, coat: 0.45 }, M_Frame_Red: { color: 0x4a4e54, metalness: 0.85, roughness: 0.3, coat: 0 } };

// ---- compartments: each moves out along its own offset when the kart splits ----
const VIEWS = { all: [0.8, -1.1, 0.5], battery: [0.9, -0.9, 1.0], motor: [0.7, 1.3, 0.75], inverter: [0.6, 1.3, 0.9], cooling: [0.7, 1.4, 0.9],
  brakes: [1.25, -0.55, 0.15], tyres: [1.2, -0.8, 0.3], headlights: [0.3, -1.3, 0.3], rearlights: [0.45, 1.35, 0.45], driver: [-0.4, -0.5, 1.2] };

// split offsets: wheels out to the sides (FL = front left, on +x), lights forward and back, inner parts lifted to different heights
const COMPS = {
  wheelFL: { part: "tyres", off: [0.46, -0.18, 0] }, wheelFR: { part: "tyres", off: [-0.46, -0.18, 0] },
  wheelRL: { part: "tyres", off: [0.46, 0.18, 0] }, wheelRR: { part: "tyres", off: [-0.46, 0.18, 0] },
  battery: { part: "battery", off: [0, 0, 0.62] },
  headlights: { part: "headlights", off: [0, -0.45, 0.05] }, rearlights: { part: "rearlights", off: [0, 0.5, 0.05] },
  driver: { part: "driver", off: [0, -0.2, 0.35] }, controller: { part: "inverter", off: [0, 0.3, 0.82] },
  motor: { part: "motor", off: [0, 0.45, 0.3] }, cooling: { part: "cooling", off: [0, 0.15, 0.52] },
  chassis: { part: null, off: [0, 0, 0] },
};
// labels only on parts you cannot tell by looking; the rest stay tappable without a label
const LABELS = [["battery", "Battery", "battery"], ["inverter", "Motor controller", "controller"], ["motor", "Motor", "motor"], ["cooling", "Cooling", "cooling"]];
const PART_COMP = { battery: "battery", inverter: "controller", motor: "motor", cooling: "cooling", driver: "driver", headlights: "headlights",
  rearlights: "rearlights", tyres: "wheelFL", brakes: "wheelFL" };
const PARTS = ["tyres", "brakes", "headlights", "rearlights", "motor", "inverter", "battery", "cooling", "driver"];
const COL = { cool: new THREE.Color(0x5ac8fa), ok: new THREE.Color(0x30d158), warn: new THREE.Color(0xffd60a), crit: new THREE.Color(0xff3b30), sel: new THREE.Color(0xff8a1f) };

const host = document.getElementById("stage3d");
const wrap = host && host.closest(".kartwrap");
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
function webglOk() { try { const c = document.createElement("canvas"); return !!(c.getContext("webgl2") || c.getContext("webgl")); } catch (e) { return false; } }
const easeInOut = k => k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;

// PARCO decals drawn once into canvases (team colours: green word, orange A, orange pinstripe), projected onto the body in the shader
function decal(w, h, draw) { const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d"), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }
function word(g, x, y, size, white) {
  g.font = `800 ${size}px Inter, "Segoe UI", Roboto, Arial, sans-serif`; g.textBaseline = "middle";
  const parts = [["P", 0], ["A", 1], ["RCO", 0]]; let tw = 0; for (const [s] of parts) tw += g.measureText(s).width;
  let cx = x - tw / 2; for (const [s, o] of parts) { g.fillStyle = o ? "#ff8a1f" : white ? "#f2f2f2" : "#2fbf4a"; g.fillText(s, cx, y); cx += g.measureText(s).width; }
}
const sideTex = () => decal(1024, 380, (g, w, h) => {
  g.clearRect(0, 0, w, h); g.strokeStyle = "#ff8a1f"; g.lineWidth = 7; g.beginPath();
  g.moveTo(30, h - 30); g.lineTo(w - 90, h - 30); g.quadraticCurveTo(w - 30, h - 30, w - 30, h - 90); g.lineTo(w - 30, 40); g.stroke();
  word(g, w * 0.47, h * 0.52, 190);
});
const fenderTex = () => decal(512, 160, (g, w, h) => { g.clearRect(0, 0, w, h); word(g, w / 2, h / 2, 120); });

function start(levelName) {
  let L = LEVELS[levelName];
  const renderer = new THREE.WebGLRenderer({ antialias: !L.ao, alpha: true, powerPreference: "high-performance" });
  let dpr = Math.min(window.devicePixelRatio || 1, L.dpr);
  renderer.setPixelRatio(dpr);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  if (blenderLook) { renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 1.0; }   // Blender paint: the renders' view transform (Khronos PBR Neutral)
  else { renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.15; }
  renderer.shadowMap.enabled = !!L.shadow; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();                                        // transparent: the stage behind is the backdrop
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.03).texture;
  scene.environmentIntensity = 0.6;
  // both paints: the studio light the Blender renders use (Poly Haven studio_small_01, CC0), so the gloss black body, carbon and
  // chrome pick up real softbox reflections; the room above stays if it fails to load
  new RGBELoader().load("env/studio.hdr", t => {
    t.mapping = THREE.EquirectangularReflectionMapping;
    scene.environment = pmrem.fromEquirectangular(t).texture; t.dispose(); pmrem.dispose();
    scene.environmentRotation.set(Math.PI / 2, 0, 0); scene.environmentIntensity = blenderLook ? 1.0 : 0.9; need = true;   // the image is y-up, the kart frame z-up
  }, undefined, () => pmrem.dispose());
  const key = new THREE.DirectionalLight(0xffffff, 2.0); key.position.set(1.6, -2.2, 3.4);
  if (L.shadow) { key.castShadow = true; key.shadow.mapSize.set(L.shadow, L.shadow);
    Object.assign(key.shadow.camera, { left: -2.2, right: 2.2, top: 2.2, bottom: -2.2, near: 0.5, far: 9 }); key.shadow.bias = -0.0003; key.shadow.normalBias = 0.012; key.shadow.radius = 3; }
  scene.add(key);
  // top softbox, like the renders' overhead light: lifts the seats, cockpit and the tops of the body panels
  const top = new THREE.DirectionalLight(0xffffff, 0.9); top.position.set(0, 0.3, 4); scene.add(top);
  // back lights from both rear corners outline the black body, kept neutral (a warm one turns the charcoal nose bronze); soft cool fill from the front
  const rim = new THREE.DirectionalLight(0xfff4ea, 0.45); rim.position.set(-2.5, 2.5, 1.6); scene.add(rim);
  const rim2 = new THREE.DirectionalLight(0xcfe0ff, 0.45); rim2.position.set(2.5, 2.8, 1.4); scene.add(rim2);
  const fill = new THREE.DirectionalLight(0xdfe8ff, 0.45); fill.position.set(-2, -2, 1); scene.add(fill);

  const camera = new THREE.PerspectiveCamera(28, 1, 0.03, 60);
  camera.up.set(0, 0, 1);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true; controls.dampingFactor = 0.08; controls.enablePan = false;
  // drag sensitivity (Settings > Kart sensitivity): Medium is a touch gentler than the old default, High is the old default
  const SENS = { low: 0.35, medium: 0.6, high: 1 };
  const setSens = v => { const k = SENS[v] || SENS.medium; controls.rotateSpeed = k; controls.zoomSpeed = 0.5 + k / 2; };
  setSens(lsGet("sens"));
  controls.minPolarAngle = 0.15; controls.maxPolarAngle = 1.5;
  controls.target.set(0, 0.05, -0.12);
  controls.addEventListener("change", () => need = true);

  // floor: real shadow from the key light, plus a soft contact blur under the kart
  if (L.shadow) { const ground = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), new THREE.ShadowMaterial({ opacity: 0.38 }));
    ground.position.z = GROUND; ground.receiveShadow = true; scene.add(ground); }
  const sc = document.createElement("canvas"); sc.width = sc.height = 128;
  const sg = sc.getContext("2d"), grd = sg.createRadialGradient(64, 64, 4, 64, 64, 64);
  grd.addColorStop(0, "rgba(0,0,0,.6)"); grd.addColorStop(.6, "rgba(0,0,0,.22)"); grd.addColorStop(1, "rgba(0,0,0,0)"); sg.fillStyle = grd; sg.fillRect(0, 0, 128, 128);
  const contact = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 3.6), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc), transparent: true, depthWrite: false }));
  contact.position.z = GROUND + 0.002; scene.add(contact);

  // High: anti-aliased render target + ground-truth ambient occlusion (soft contact shading where parts meet)
  let composer = null, aoPass = null;
  function setupComposer() {
    if (!L.ao) { composer = null; return; }
    const rt = new THREE.WebGLRenderTarget(1, 1, { samples: L.msaa, type: THREE.HalfFloatType });
    composer = new EffectComposer(renderer, rt);
    composer.addPass(new RenderPass(scene, camera));
    aoPass = new GTAOPass(scene, camera, 1, 1);
    aoPass.updateGtaoMaterial({ radius: 0.18, distanceExponent: 1.5, thickness: 1.2, scale: 1.1, samples: 16 });
    aoPass.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 });
    aoPass.blendIntensity = 0.85;
    composer.addPass(aoPass); composer.addPass(new OutputPass());
  }
  setupComposer();

  // headlamps: the LED rings in the model glow by the lamp setting, with a soft halo in front of each lamp when it is On
  const haloMat = new THREE.MeshBasicMaterial({ color: 0xfff4d6, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
  const lamps = new THREE.Group();
  for (const sx of [-1, 1]) { const h = new THREE.Mesh(new THREE.SphereGeometry(0.075, 16, 12), haloMat); h.position.set(0.297 * sx, -1.33, 0.064); lamps.add(h); }

  // ---- materials, made once per Blender material name ----
  const U = { uSide: { value: sideTex() }, uFender: { value: fenderTex() }, uNose: { value: new THREE.DataTexture(new Uint8Array(4), 1, 1) } };
  // PARCO decals on the painted body, projected in the shader from the model position
  const decals = sh => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vKPos; varying vec3 vKNor;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvKPos = position; vKNor = normal;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>
varying vec3 vKPos; varying vec3 vKNor;
uniform sampler2D uSide; uniform sampler2D uFender; uniform sampler2D uNose;`)
      .replace("#include <color_fragment>", `#include <color_fragment>
vec3 kp = vec3(abs(vKPos.x), vKPos.yz); vec3 kn = normalize(vKNor);
// sidepod logos: outer faces, projected along x; mirrored so they read correctly on both sides
if (abs(kn.x) > 0.55 && kp.x > 0.62 && vKPos.y > -0.02 && vKPos.y < 0.78 && vKPos.z > -0.21 && vKPos.z < 0.04) {
  vec2 uv = vec2((vKPos.y + 0.02) / 0.80, (vKPos.z + 0.21) / 0.25); if (vKPos.x < 0.0) uv.x = 1.0 - uv.x;
  vec4 d = texture2D(uSide, uv); diffuseColor.rgb = mix(diffuseColor.rgb, d.rgb, d.a); }
// nose logo (team artwork): top of the nose, upright and readable for someone standing in front of the kart
// (their right is +x, "up" on the nose runs away from them towards +y)
if (kn.z > 0.5 && abs(vKPos.x) < 0.16 && vKPos.y > -1.2 && vKPos.y < -0.965 && vKPos.z > 0.0) {
  vec2 uv = vec2((vKPos.x + 0.16) / 0.32, (vKPos.y + 1.2) / 0.235);
  vec4 d = texture2D(uNose, uv); diffuseColor.rgb = mix(diffuseColor.rgb, d.rgb, d.a); }
// rear fender logos: upper faces above the rear wheels, text running along the fender
if (kn.z > 0.45 && kp.x > 0.59 && kp.x < 0.79 && vKPos.y > 0.9 && vKPos.z > 0.0) {
  vec2 uv = vec2((1.317 - vKPos.y) / 0.30, (kp.x - 0.59) / 0.20);
  if (vKPos.x < 0.0) uv = vec2(1.0 - uv.x, uv.y);
  if (uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) { vec4 d = texture2D(uFender, uv); diffuseColor.rgb = mix(diffuseColor.rgb, d.rgb, d.a); } }`);
  };
  new THREE.TextureLoader().load("parco-nose.png", t => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; U.uNose.value = t; need = true; });
  const baseMats = new Map();
  function matOf(name) {
    if (baseMats.has(name)) return baseMats.get(name);
    let m;
    if (GLOW[name]) {
      const [c, k] = GLOW[name];
      m = new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.4, emissive: new THREE.Color().setRGB(...c), emissiveIntensity: k });
      m.userData.glow = k;
    } else {
      const [c, metalness, roughness, coat0 = 0, opacity = 1] = MATS[name] || MATS.M_Black_Plastic;
      const app = !blenderLook && APP_PAINT[name], coat = app ? app.coat : coat0;
      const Mat = L.physical && coat ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial;
      m = new Mat({ color: app ? new THREE.Color(app.color) : new THREE.Color().setRGB(...c), metalness: app ? app.metalness : metalness,
        roughness: app ? app.roughness : roughness, ...(L.physical && coat ? { clearcoat: coat, clearcoatRoughness: 0.25 } : {}) });
      if (opacity < 1) Object.assign(m, { transparent: true, opacity, depthWrite: false });
      if (name === "M_Paint_MatteBlack") { m.onBeforeCompile = decals; m.customProgramCacheKey = () => "paint"; }
    }
    m.name = name; m.side = THREE.DoubleSide; baseMats.set(name, m);
    return m;
  }
  // each tintable mesh gets its own copy, so a compartment can glow by live state without lighting up the rest
  const own = base => { const c = base.clone(); c.onBeforeCompile = base.onBeforeCompile; c.customProgramCacheKey = base.customProgramCacheKey; return c; };
  // while split, the chassis (frame and body panels) keeps its colours but turns see-through, so the compartments stand out
  const seeThrough = new Map();
  const ghostOf = mat => {
    if (!seeThrough.has(mat)) { const c = own(mat); Object.assign(c, { transparent: true, opacity: Math.min(mat.opacity, 0.32), depthWrite: false }); seeThrough.set(mat, c); }
    return seeThrough.get(mat);
  };

  let kart = null, need = true, state = null, selected = null, pulse = false, tween = null;
  let split = 0, splitTo = 0, ghosted = false, flight = null, busy = false;  // split: 0 = assembled, 1 = apart
  const comps = {};
  for (const [c, { off }] of Object.entries(COMPS)) { comps[c] = new THREE.Group(); comps[c].userData.off = new THREE.Vector3(...off); }
  comps.headlights.add(lamps);
  const floats = a => { const f = new Float32Array(a.count * 3); for (let i = 0; i < a.count; i++) { f[i * 3] = a.getX(i); f[i * 3 + 1] = a.getY(i); f[i * 3 + 2] = a.getZ(i); } return f; };
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  // download progress for the launch screen's bar
  const onProg = e => { if (e.total) window.dispatchEvent(new CustomEvent("kartprogress", { detail: e.loaded / e.total })); };
  loader.loadAsync(L.model, onProg).then(gltf => {
    kart = new THREE.Group(); gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse(o => {
      if (!o.isMesh) return;
      const [c0, n0] = (o.name || "").split("|"), comp = COMPS[c0] ? c0 : "chassis", name = (o.material && o.material.name) || n0;
      // positions and normals arrive quantized with a node transform: copy to float and bake the transform
      const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(floats(o.geometry.getAttribute("position")), 3));
      const nrm = o.geometry.getAttribute("normal"); if (nrm) g.setAttribute("normal", new THREE.BufferAttribute(floats(nrm), 3));
      g.setIndex(o.geometry.getIndex()); g.applyMatrix4(o.matrixWorld); if (!nrm) g.computeVertexNormals();
      const base = matOf(name), mat = base.userData.glow ? base : own(base);
      const m = new THREE.Mesh(g, mat); m.castShadow = !!L.shadow && !mat.transparent; m.receiveShadow = !!L.shadow && name !== "M_Tyre";
      m.userData.mat = mat; m.userData.cls = name === "M_Seat_Fabric" ? "seat" : name;
      m.userData.part = comp.startsWith("wheel") && (name === "M_Caliper_Red" || name === "M_Brake_Disc") ? "brakes" : COMPS[comp].part;
      comps[comp].add(m);
    });
    comps.chassis.add(makeScreen());
    for (const g of Object.values(comps)) { g.userData.centre = new THREE.Box3().setFromObject(g).getCenter(new THREE.Vector3()); kart.add(g); }
    scene.add(kart);
    wrap.classList.add("has3d");
    window.dispatchEvent(new Event("kartready"));
    view("all", true); applyState(); need = true;
  }, err => { console.warn("3D kart unavailable, keeping the top view:", err); renderer.domElement.remove(); window.dispatchEvent(new Event("kartready")); });

  // driver's screen on the steering wheel (right-hand seat: the driver sits on the right in Pakistan), in the open upper half of the
  // wheel, facing the driver; the tap transition flies into it. WHEEL = rim centre and the wheel's facing direction (anchors.json).
  const WHEEL = { c: new THREE.Vector3(-0.2877, 0.0013, 0.1915), n: new THREE.Vector3(0.052, 0.994, 0.0962).normalize() };
  const WUP = new THREE.Vector3(0, 0, 1).addScaledVector(WHEEL.n, -WHEEL.n.z).normalize();           // "up" in the wheel's plane
  const DASH = WHEEL.c.clone().addScaledVector(WHEEL.n, 0.045).addScaledVector(WUP, 0.068);
  const EYE = new THREE.Vector3(-0.288, 0.62, 0.47);
  function makeScreen() {
    const tex = decal(512, 300, (c, W, H) => {
      c.fillStyle = "#121417"; c.fillRect(0, 0, W, H); c.strokeStyle = "#ff8a1f"; c.lineWidth = 6; c.strokeRect(8, 8, W - 16, H - 16);
      c.lineWidth = 14; c.strokeStyle = "#24272b"; c.beginPath(); c.arc(W / 2, 190, 115, Math.PI * 1.1, Math.PI * 1.9); c.stroke();
      c.strokeStyle = "#ff8a1f"; c.beginPath(); c.arc(W / 2, 190, 115, Math.PI * 1.1, Math.PI * 1.55); c.stroke();
      c.fillStyle = "#ffffff"; c.font = "800 60px Inter, Arial, sans-serif"; c.textAlign = "center"; c.fillText("VOLTA", W / 2, 210);
      c.fillStyle = "#2fbf4a"; c.font = "600 22px Inter, Arial, sans-serif"; c.fillText("DRIVER DISPLAY", W / 2, 250);
    });
    const g = new THREE.Group();
    const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.124, 0.076, 0.012), matOf("M_Carbon_Gloss")); bezel.position.z = -0.007; g.add(bezel);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.11, 0.0645), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false })); g.add(m);
    g.position.copy(DASH); g.up.copy(WUP); g.lookAt(DASH.clone().add(WHEEL.n));                       // upright in the wheel's plane, facing the driver
    return g;
  }

  // ---- framing: fit the kart inside #carSafe (the space the overlay gauges leave) ----
  const HOME = new THREE.Vector3(0, 0.05, -0.12);
  let safe = { w: 1, h: 1 };
  function resize() {
    const w = host.clientWidth, h = host.clientHeight; if (!w || !h) return;
    const hr = host.getBoundingClientRect(), el = document.getElementById("carSafe"), sr = el && el.getBoundingClientRect();
    const r = sr && sr.width > 40 && sr.height > 40 ? { x: sr.left - hr.left, y: sr.top - hr.top, w: sr.width, h: sr.height } : { x: 0, y: 0, w, h };
    safe = { w: r.w / w, h: r.h / h };
    renderer.setSize(w, h, false); camera.aspect = w / h;
    camera.setViewOffset(w, h, -((r.x + r.w / 2) - w / 2), -((r.y + r.h / 2) - h / 2), w, h);   // centre the kart on the safe area
    camera.updateProjectionMatrix();
    if (composer) { composer.setPixelRatio(dpr); composer.setSize(w, h); }
    fit(); if (!tween && !flight && kart) view(selected || "all", true); need = true;
  }
  function dist() {
    // the kart seen from the default angle is about 3 m wide and 1.6 m tall on screen: fit each way separately so it fills the space
    const t = Math.tan(camera.fov * Math.PI / 360), vf = Math.atan(t * safe.h), hf = Math.atan(t * camera.aspect * safe.w);
    return Math.max(1.45 / Math.sin(hf), 0.8 / Math.sin(vf), 2.2) * (camera.aspect > 1 ? 1.38 : 1.12);   // a little air around the kart (less when upright: the width already limits it)
  }
  function fit() { const d = dist(); controls.minDistance = d * 0.5; controls.maxDistance = d * 1.6; }
  function view(name, now, onDone, splitFor = splitTo) {
    const c = splitFor && name !== "all" && comps[PART_COMP[name]];
    const tgt = c ? c.userData.centre.clone().add(c.userData.off) : HOME.clone();     // split: look at where the part has moved to
    const dir = new THREE.Vector3(...(VIEWS[name] || VIEWS.all)).normalize(), d = dist() * (name === "all" ? (splitFor ? 1.3 : 1) : splitFor ? 0.62 : 0.9);
    const to = dir.multiplyScalar(d).add(tgt);
    if (now || reduceMotion) { camera.position.copy(to); controls.target.copy(tgt); controls.update(); need = true; if (onDone) onDone(); return; }
    tween = { from: camera.position.clone(), to, tFrom: controls.target.clone(), tTo: tgt, t0: performance.now(), dur: 620, onDone };
  }
  new ResizeObserver(resize).observe(host); resize();
  window.addEventListener("resize", resize);

  // ---- live state -> zone colours ----
  const tempCol = f => f < 0.5 ? COL.cool.clone().lerp(COL.ok, f / 0.5) : f < 0.8 ? COL.ok.clone().lerp(COL.warn, (f - 0.5) / 0.3) : COL.warn.clone().lerp(COL.crit, Math.min(1, (f - 0.8) / 0.2));
  function applyState(t = 0) {
    if (!kart) return;
    pulse = false;
    const tint = {};
    for (const p of PARTS) {
      const z = state && state[p] || {}, sel = selected === p;
      let col = COL.sel, str = 0;
      if (z.sev === "crit") { col = COL.crit; str = reduceMotion ? 1.1 : 0.7 + 0.5 * Math.sin(t / 160); pulse = true; }
      else if (z.sev === "warn") { col = COL.warn; str = 0.7; }
      else if (Number.isFinite(z.temp) && z.temp > 0.5) { col = tempCol(Math.min(1, z.temp)); str = 0.12 + 0.5 * (Math.min(1, z.temp) - 0.5); }   // only warm parts glow
      if (sel) { if (!str) col = COL.sel; str = Math.max(str, 0.5) + 0.2; }
      tint[p] = [col, str];
    }
    for (const g of Object.values(comps)) for (const m of g.children) {
      const tn = m.userData.part && tint[m.userData.part], mat = m.userData.mat;
      if (!tn || !mat || mat.userData.glow) continue;
      mat.emissive.copy(tn[0]); mat.emissiveIntensity = tn[1];
    }
    const on = state && state.lamp === 1, auto = state && state.lamp === 0, lamp = on ? 1 : auto ? 0.4 : 0.06;
    for (const n of ["M_LED_White", "M_LED_Halo"]) { const m = baseMats.get(n); if (m) m.emissiveIntensity = m.userData.glow * lamp; }
    haloMat.opacity = on ? 0.28 : 0;
    need = true;
  }

  // ---- render loop: only draws when something changed, a fault is pulsing, or the camera or parts are moving ----
  let lastPulse = 0, lastFrame = 0, slow = 0, frames = 0;
  renderer.setAnimationLoop(t => {
    if (tween) { const k = Math.min(1, (t - tween.t0) / tween.dur), e = easeInOut(k);
      camera.position.lerpVectors(tween.from, tween.to, e); controls.target.lerpVectors(tween.tFrom, tween.tTo, e); need = true;
      if (k >= 1) { const done = tween.onDone; tween = null; if (done) done(); } }
    if (flight) flyStep(t); else if (controls.update()) need = true;
    if (split !== splitTo) {
      split = reduceMotion ? splitTo : splitTo ? Math.min(1, split + 0.045) : Math.max(0, split - 0.055);
      const e = easeInOut(split);
      for (const g of Object.values(comps)) g.position.copy(g.userData.off).multiplyScalar(e);
      const ghost = split > 0.02;
      if (ghost !== ghosted) { ghosted = ghost; for (const m of comps.chassis.children) if (m.isMesh && m.userData.mat) { m.material = ghost ? ghostOf(m.userData.mat) : m.userData.mat; m.castShadow = !ghost && !!L.shadow; }
        for (const g of Object.values(comps)) for (const m of g.children) if (m.userData.cls === "seat") m.visible = !ghost; }   // seats step aside so the battery reads clearly
      need = true;
      if (split === splitTo) { busy = false; if (!splitTo) document.body.classList.remove("kart-split"); }   // back together: instruments return
    }
    if (pulse && t - lastPulse > 50) { lastPulse = t; applyState(t); }
    if (!need || document.hidden || !host.offsetParent) { lastFrame = 0; return; }
    // Automatic quality: while things move, watch the frame time and step down once if the phone cannot keep up
    if (pref === "auto" && lastFrame && frames < 400) { frames++; slow = (t - lastFrame > 40) ? slow + 1 : Math.max(0, slow - 1); if (slow > 24) stepDown(); }
    lastFrame = t;
    need = false;
    if (composer && !flight) composer.render(); else renderer.render(scene, camera);   // the fly-in skips AO: smoother, and it would be inside the car anyway
    placeLabels(); placeStudio();
  });
  // studio backdrop (CSS on .stage): keep the cove line (floor meets wall) and the light pool under the kart lined up with the camera
  const stage = host.closest(".stage"), hzP = new THREE.Vector3(), fwd = new THREE.Vector3();
  function placeStudio() {
    if (!stage) return;
    camera.getWorldDirection(fwd); fwd.z = 0; if (fwd.lengthSq() < 1e-6) return; fwd.normalize();
    hzP.set(0, 0, GROUND).addScaledVector(fwd, 2.6); hzP.project(camera);   // the cove where floor meets wall, 2.6 m behind the kart
    const fl = new THREE.Vector3(0, 0, GROUND).add(comps.chassis.position).project(camera);
    stage.style.setProperty("--hz", ((1 - hzP.y) / 2 * 100).toFixed(1) + "%");
    stage.style.setProperty("--fx", ((fl.x + 1) / 2 * 100).toFixed(1) + "%");
    stage.style.setProperty("--fy", ((1 - fl.y) / 2 * 100).toFixed(1) + "%");
  }
  function stepDown() {
    slow = 0;
    if (L.ao) { L = { ...L, ao: false }; composer = null; renderer.setPixelRatio(dpr = Math.min(window.devicePixelRatio || 1, 1.5)); resize(); console.info("graphics: AO off"); }
    else if (dpr > 1) { renderer.setPixelRatio(dpr = 1); resize(); console.info("graphics: 1x pixels"); }
    else frames = 400;
  }

  // ---- labels and the small close button (HTML over the canvas) ----
  const labelBox = document.createElement("div"); labelBox.className = "klabels"; labelBox.setAttribute("aria-label", "Kart parts"); wrap.appendChild(labelBox);
  const lines = document.createElementNS("http://www.w3.org/2000/svg", "svg"); lines.setAttribute("class", "klines"); lines.setAttribute("aria-hidden", "true"); labelBox.appendChild(lines);
  const labelEls = LABELS.map(([part, text, comp]) => {
    const b = document.createElement("button"); b.type = "button"; b.className = "klabel"; b.dataset.part = part; b.dataset.sev = "none";
    b.innerHTML = `<span class="dot"></span>${text}`; b.tabIndex = -1; labelBox.appendChild(b); return { b, comp };
  });
  labelBox.addEventListener("click", e => { const b = e.target.closest(".klabel"); if (b) window.dispatchEvent(new CustomEvent("kartpart", { detail: b.dataset.part })); });
  // long-press is invisible to screen readers and keyboards, so a small close button stays as the accessible way back
  const done = document.createElement("button"); done.type = "button"; done.className = "kdone"; done.hidden = true;
  done.setAttribute("aria-label", "Put the kart back together"); done.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  done.onclick = () => explode(false); wrap.appendChild(done);
  const ring = document.createElement("div"); ring.className = "khold"; ring.hidden = true; wrap.appendChild(ring);   // fills while you hold
  const v = new THREE.Vector3();
  function placeLabels() {
    labelBox.style.opacity = split;                                       // the layer never blocks drags; only the chips take taps (CSS)
    if (!split) return;
    const w = host.clientWidth, h = host.clientHeight, hr = host.getBoundingClientRect(), el = document.getElementById("carSafe");
    const sr = el ? el.getBoundingClientRect() : hr, gap = 36;
    const padL = Math.max(10, sr.left - hr.left), padR = Math.max(10, hr.right - sr.right);
    const items = labelEls.map(Lb => { const g = comps[Lb.comp]; v.copy(g.userData.centre).add(g.position).project(camera);
      return { ...Lb, ax: (v.x + 1) / 2 * w, ay: (1 - v.y) / 2 * h, ok: v.z < 1 }; })
      .filter(i => i.ok && (!selected || i.b.dataset.part === selected));     // a part is open: only its label stays
    items.sort((a, b) => a.ax - b.ax);
    const cols = [items.slice(0, Math.ceil(items.length / 2)), items.slice(Math.ceil(items.length / 2))];
    let svg = "";
    // the instruments step away while the kart is apart, so the labels can use the full height (clear of the close button)
    cols.forEach((col, side) => {
      col.sort((a, b) => a.ay - b.ay);
      const top = 40, bot = h - 30;
      let y = top; for (const it of col) { it.y = Math.max(it.ay, y); y = it.y + gap; }
      let lim = bot; for (let j = col.length - 1; j >= 0; j--) { col[j].y = Math.max(top, Math.min(col[j].y, lim)); lim = col[j].y - gap; }
      for (const it of col) {
        const bw = it.b.offsetWidth, cx = side ? w - padR - bw / 2 : padL + bw / 2, ex = side ? w - padR - bw : padL + bw;
        it.b.style.transform = `translate(${cx.toFixed(0)}px, ${it.y.toFixed(0)}px) translate(-50%, -50%)`; it.b.style.visibility = "visible";
        svg += `<path d="M${ex.toFixed(0)} ${it.y.toFixed(0)} L${(side ? ex - 14 : ex + 14).toFixed(0)} ${it.y.toFixed(0)} L${it.ax.toFixed(0)} ${it.ay.toFixed(0)}"/><circle cx="${it.ax.toFixed(0)}" cy="${it.ay.toFixed(0)}" r="3.5"/>`;
        if (state && state[it.b.dataset.part]) it.b.dataset.sev = state[it.b.dataset.part].sev || "none";
      }
    });
    const shown = new Set(items.map(i => i.b)); for (const Lb of labelEls) if (!shown.has(Lb.b)) Lb.b.style.visibility = "hidden";
    lines.innerHTML = svg;
  }
  // split / reassemble: first glide to the default angle, then move the parts
  function explode(on) {
    if (busy || !!splitTo === !!on) return;
    busy = true; selected = null;
    if (typeof sfx !== "undefined") on ? sfx.split() : sfx.join();         // whoosh-clunk apart, and back together
    if (on) document.body.classList.add("kart-split");                    // everything else steps away while the kart is apart
    view("all", false, () => {
      splitTo = on ? 1 : 0; done.hidden = !on; wrap.classList.toggle("split", on);
      for (const { b } of labelEls) b.tabIndex = on ? 0 : -1;
      applyState(performance.now()); need = true;
    }, on ? 1 : 0);
    try { localStorage.setItem("kartSplitSeen", "1"); } catch (e) {}
  }

  // ---- taps (not drags) ----
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(); let down = null, holdTimer = 0;
  const HOLD_MS = 500;
  function hitsAt(e) {
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set((e.clientX - r.left) / r.width * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    return ray.intersectObject(kart, true).filter(h => h.object.visible && h.object.isMesh && h.object.material !== haloMat);
  }
  const cancelHold = () => { clearTimeout(holdTimer); ring.hidden = true; };
  renderer.domElement.addEventListener("contextmenu", e => e.preventDefault());   // no long-press menu on phones
  renderer.domElement.addEventListener("pointerdown", e => {
    if (!kart || flight || busy) return;
    down = { x: e.clientX, y: e.clientY, t: performance.now(), held: false };
    if (!hitsAt(e).length) return;                                          // hold only counts on the kart itself
    const r = wrap.getBoundingClientRect(); ring.style.left = e.clientX - r.left + "px"; ring.style.top = e.clientY - r.top + "px";
    ring.hidden = false; ring.classList.remove("go"); void ring.offsetWidth; ring.classList.add("go");
    holdTimer = setTimeout(() => { if (!down) return; down.held = true; ring.hidden = true; if (navigator.vibrate) navigator.vibrate(15); explode(!splitTo); }, HOLD_MS);
  });
  renderer.domElement.addEventListener("pointermove", e => { if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 8) cancelHold(); });
  renderer.domElement.addEventListener("pointercancel", () => { cancelHold(); down = null; });
  renderer.domElement.addEventListener("pointerup", e => {
    cancelHold();
    if (!down || !kart || flight || busy) return; const d = down; down = null;
    if (d.held || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 8 || performance.now() - d.t > HOLD_MS) return;
    const hits = hitsAt(e);
    if (!splitTo) { if (hits.length) driverView(); return; }
    const hit = hits.find(h => h.object.userData.part);                   // the see-through chassis never blocks a part behind it
    if (hit) window.dispatchEvent(new CustomEvent("kartpart", { detail: hit.object.userData.part }));
  });

  // ---- tap transition: one smooth curve over the cockpit, down to the driver's eye and onto the dash screen (0.75 s) ----
  function driverView() {
    if (reduceMotion) { window.dispatchEvent(new CustomEvent("kartopen")); return; }
    tween = null;
    const p0 = camera.position.clone(), p3 = DASH.clone().addScaledVector(WHEEL.n, 0.17);
    const p1 = EYE.clone().add(new THREE.Vector3(0, 0.45, 0.95)), p2 = EYE.clone();
    flight = { t0: performance.now(), dur: 760, p0, p1, p2, p3, tFrom: controls.target.clone(), opened: false };
    wrap.classList.add("flying"); window.dispatchEvent(new CustomEvent("kartopening"));
  }
  const bez = (a, b, c, d, k) => { const u = 1 - k; return a.clone().multiplyScalar(u * u * u).addScaledVector(b, 3 * u * u * k).addScaledVector(c, 3 * u * k * k).addScaledVector(d, k * k * k); };
  function flyStep(t) {
    const k = Math.min(1, (t - flight.t0) / flight.dur), e = easeInOut(k);
    camera.position.copy(bez(flight.p0, flight.p1, flight.p2, flight.p3, e));
    controls.target.lerpVectors(flight.tFrom, DASH, Math.min(1, e * 1.6)); camera.lookAt(controls.target);
    need = true;
    if (k > 0.78 && !flight.opened) { flight.opened = true; window.dispatchEvent(new CustomEvent("kartopen")); }   // dashboard fades in over the last stretch
    if (k >= 1) { flight = null; }
  }
  function home() {                                                         // back to the normal view (after the dashboard closes)
    flight = null; wrap.classList.remove("flying"); view(selected || "all", true);
  }

  window.kart3d = {
    sensitivity(v) { setSens(v); },
    update(s) { state = s; applyState(performance.now()); },
    select(part) { selected = part || null; view(part || "all"); applyState(performance.now()); },
    explode, home, quality: levelName,
    redraw() { resize(); },
  };
  if (window.kartState) window.kart3d.update(window.kartState);
}

window.kart3dLevel = webglOk() ? startLevel : "off";
if (host && window.kart3dLevel !== "off") start(startLevel); else window.dispatchEvent(new Event("kartready"));
