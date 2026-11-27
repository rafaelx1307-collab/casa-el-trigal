import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { Sky } from 'three/addons/objects/Sky.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { computeBoundsTree, disposeBoundsTree, acceleratedRaycast } from 'three-mesh-bvh';
import { buildDemoHouse } from './demo.js';

THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
THREE.BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree;
THREE.Mesh.prototype.raycast = acceleratedRaycast;

// ---------------------------------------------------------------- constantes
const $ = (id) => document.getElementById(id);
const V3 = THREE.Vector3;
const UP = new V3(0, 1, 0), DOWN = new V3(0, -1, 0);
const DEG = Math.PI / 180;
const EYE = 1.62;        // altura de ojos (m)
const RADIUS = 0.28;     // radio del cuerpo para choques (m)
const STEP = 0.42;       // escalón máximo que se sube caminando (m)
const MAX_LIGHTS = 32;   // más luces puntuales vuelve lento el render

// Reglas de nombres (objeto o grupo en Rhino / Blender)
const DOOR_RE = /(puerta|(^|[^a-z])doors?([^a-z]|$)|port[oó]n)/i;
const DOOR_PLURAL = /(puertas|doors|portones)/i;
const DOOR_EXCL = /(marco|frame|jamba|manill|manij|handle|tirador|bisagra|hinge)/i;
const SLIDE_RE = /(corrediz|corredera|sliding)/i;
const HINGE_RIGHT_RE = /(derech|right|_der\b|_r\b)/i;
const LIGHT_RE = /(luz|light|l[aá]mpara|lamp|foco|aplique|plaf[oó]n|spot|bombill|bulb|pendant|colgante|chandelier|sconce)/i;
const LIGHT_PLURAL = /(luces|lights|l[aá]mparas|lamps|focos|apliques)/i;
const LIGHT_MAT_RE = /(^|[^a-z])(luz|emisiv|emisi[oó]n|emission|bombill|bulb)/i;
const FRAME_RE = /^(encuadre|focus)/i;
const GLASS_RE = /(vidrio|glass|cristal)/i;
const SPAWN_RE = /^(inicio|spawn|start)/i;

const PALETTE = ['#f4f1ea', '#d9d4c7', '#a8a39a', '#5f6165', '#2b2b2d', '#c8a27a', '#9c6b43', '#5b3b26',
                 '#8a9a7b', '#4f6b5a', '#2f4f5f', '#b9c7d3', '#c46a4a', '#e0b45c', '#7d5a7a', '#ffffff'];

// ---------------------------------------------------------------- render
const TOUCH = window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
if (TOUCH) document.body.classList.add('touch');
const joy = { x: 0, y: 0, run: false }; // joystick en pantalla (celular)
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.AgXToneMapping; // mismo tono que Blender 4.x
renderer.toneMappingExposure = 1.1;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false; // la sombra se recalcula solo cuando algo cambia (mucho más rápido)
const shadowDirty = () => (renderer.shadowMap.needsUpdate = true);
$('viewer').appendChild(renderer.domElement);
const canvas = renderer.domElement;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.05, 2000);
camera.position.set(14, 9, 16);

const orbit = new OrbitControls(camera, canvas);
orbit.enableDamping = true;
orbit.dampingFactor = 0.08;
orbit.maxPolarAngle = Math.PI * 0.495;

const walk = new PointerLockControls(camera, canvas);
walk.pointerSpeed = 0.8;

// ---------------------------------------------------------------- cielo + sol
const envScene = new THREE.Scene();
const sky = new Sky();
sky.scale.setScalar(450);
envScene.add(sky);
const su = sky.material.uniforms;
su.turbidity.value = 5;
su.rayleigh.value = 1.4;
su.mieCoefficient.value = 0.004;
su.mieDirectionalG.value = 0.82;
const cubeRT = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType });
const cubeCam = new THREE.CubeCamera(1, 1000, cubeRT);
envScene.add(cubeCam);
const pmrem = new THREE.PMREMGenerator(renderer);
let envRT = null, envDirty = true;

function updateSkyEnv() {
  cubeCam.update(renderer, envScene);
  const old = envRT;
  envRT = pmrem.fromCubemap(cubeRT.texture);
  scene.environment = envRT.texture;
  scene.background = cubeRT.texture;
  old?.dispose();
}

const sun = new THREE.DirectionalLight(0xffffff, 3);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target);
const hemi = new THREE.HemisphereLight(0x9fb3d1, 0x2a2622, 0.05);
scene.add(hemi);

const ground = new THREE.Mesh(
  new THREE.CircleGeometry(300, 64),
  new THREE.MeshStandardMaterial({ name: 'Terreno', color: 0x76805f, roughness: 1 })
);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
ground.name = 'Terreno';
scene.add(ground);

// ---------------------------------------------------------------- estado
const state = {
  mode: 'orbit',
  modelName: 'demo',
  lat: -33.45, north: 0, hour: 16.5, date: new Date(), playing: false,
  lightMult: 1, lightTemp: 3000,
  bounds: new THREE.Box3(), center: new V3(), radius: 12, focus: { center: new V3(), radius: 12 }, sunDir: new V3(0, 1, 0),
  spawn: { x: 0, z: 10, feet: 0, look: new V3() },
  selectedMat: null,
};
let source = { kind: 'demo' };     // o { kind:'file', buf, name }
let modelRoot = null;
const interactiveGroup = new THREE.Group(); interactiveGroup.name = 'interactivos'; scene.add(interactiveGroup);
const lightGroup = new THREE.Group(); lightGroup.name = 'luces'; scene.add(lightGroup);
let lights = [], doors = [], matGroups = new Map(), colliders = [], fileViews = [];
let matCache = new Map();

// ---------------------------------------------------------------- utilidades
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtHour = (h) => { h = ((h % 24) + 24) % 24; const hh = Math.floor(h), mm = Math.floor((h - hh) * 60); return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`; };
// three.js cambia los nombres de glTF ("Puerta calle" -> "Puerta_calle_5"): versión legible para el panel
const pretty = (n) => String(n || '').replace(/_\d+$/, '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
const hasMesh = (n) => { let f = false; n.traverse((o) => { if (o.isMesh) f = true; }); return f; };

let toastTimer = 0;
function toast(msg, ms = 2200) {
  const t = $('toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), ms);
}
function loading(on, text = 'Cargando…') { $('loading').hidden = !on; $('loading-text').textContent = text; }

function kelvinColor(k) {
  const t = k / 100; let r, g, b;
  if (t <= 66) { r = 255; g = 99.4708025861 * Math.log(t) - 161.1195681661; b = t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307; }
  else { r = 329.698727446 * Math.pow(t - 60, -0.1332047592); g = 288.1221695283 * Math.pow(t - 60, -0.0755148492); b = 255; }
  return new THREE.Color().setRGB(clamp(r, 0, 255) / 255, clamp(g, 0, 255) / 255, clamp(b, 0, 255) / 255, THREE.SRGBColorSpace);
}

// ---------------------------------------------------------------- carga
const draco = new DRACOLoader().setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
const gltfLoader = new GLTFLoader().setDRACOLoader(draco);

async function parseBuffer(buf, name) {
  const ext = name.split('.').pop().toLowerCase();
  if (ext === 'glb' || ext === 'gltf') {
    const gltf = await new Promise((res, rej) => gltfLoader.parse(buf, '', res, rej));
    gltf.scene.userData.metros = true; // glTF siempre viene en metros
    return gltf.scene;
  }
  if (ext === 'obj') {
    const { OBJLoader } = await import('three/addons/loaders/OBJLoader.js');
    return new OBJLoader().parse(new TextDecoder().decode(buf));
  }
  if (ext === 'fbx') {
    const { FBXLoader } = await import('three/addons/loaders/FBXLoader.js');
    return new FBXLoader().parse(buf, '');
  }
  throw new Error(`Formato no soportado: .${ext} (usa .glb, .gltf, .obj o .fbx)`);
}

async function loadSource() {
  loading(true, source.kind === 'demo' ? 'Armando casa de ejemplo…' : `Cargando ${source.name}…`);
  await new Promise((r) => setTimeout(r, 30)); // deja pintar el aviso
  try {
    const obj = source.kind === 'demo' ? buildDemoHouse() : await parseBuffer(source.buf, source.name);
    setupModel(obj, source.kind === 'demo' ? 'demo' : source.name);
    toast(source.kind === 'demo' ? 'Casa de ejemplo cargada' : `Modelo cargado: ${source.name}`);
  } catch (err) {
    console.error(err);
    toast(`No se pudo cargar: ${err.message || err}`, 5000);
  } finally {
    loading(false);
  }
}

async function loadFile(file) {
  if (!file) return;
  source = { kind: 'file', buf: await file.arrayBuffer(), name: file.name };
  await loadSource();
}

function disposeTree(o) {
  o.traverse((n) => {
    if (!n.isMesh) return;
    n.geometry?.disposeBoundsTree?.();
    n.geometry?.dispose();
    for (const m of Array.isArray(n.material) ? n.material : [n.material]) {
      if (!m) continue;
      for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap', 'bumpMap']) m[k]?.dispose?.();
      m.dispose();
    }
  });
}

function clearModel() {
  if (modelRoot) { disposeTree(modelRoot); scene.remove(modelRoot); modelRoot = null; }
  for (const c of [...interactiveGroup.children]) { disposeTree(c); interactiveGroup.remove(c); }
  for (const c of [...lightGroup.children]) { lightGroup.remove(c); c.dispose?.(); }
  lights = []; doors = []; matGroups = new Map(); colliders = []; matCache = new Map();
  state.selectedMat = null;
}

const isGlass = (m) => GLASS_RE.test(m.name || '') || (m.transparent && m.opacity < 0.99) || m.transmission > 0;

function prepMaterial(m) {
  if (!m) m = new THREE.MeshStandardMaterial({ name: 'Sin material', color: 0xdddddd });
  if (matCache.has(m)) return matCache.get(m);
  let s = m;
  if (!m.isMeshStandardMaterial) {
    s = new THREE.MeshStandardMaterial({
      name: m.name, color: m.color ? m.color.clone() : new THREE.Color(0xdddddd),
      map: m.map || null, normalMap: m.normalMap || null, alphaMap: m.alphaMap || null,
      transparent: !!m.transparent, opacity: m.opacity ?? 1, roughness: 0.75, metalness: 0,
    });
    if (m.emissive) s.emissive.copy(m.emissive);
  }
  s.side = THREE.DoubleSide;
  // Hojas/plantas con recorte (alfa en la textura): mejor recorte que transparencia (sin errores de orden y con sombra)
  if (s.transparent && s.map && !GLASS_RE.test(s.name || '') && !(s.transmission > 0)) {
    s.transparent = false; s.alphaTest = 0.5; s.depthWrite = true;
  }
  // En la web el reflejo viene del cielo (no hay rebote real dentro de la casa): maderas, piedras y telas
  // con textura muy brillantes se ven plateadas. Se limita a un mate razonable (se puede cambiar en Editar).
  if (s.map && s.metalness < 0.5 && !GLASS_RE.test(s.name || '') && !(s.transmission > 0)) s.roughness = Math.max(s.roughness, 0.55);
  if (isGlass(s)) {
    s.transparent = true;
    if (s.opacity >= 0.99 && !(s.transmission > 0)) s.opacity = 0.25;
    s.depthWrite = false;
  }
  s.userData.orig = { color: s.color.getHex(), roughness: s.roughness, metalness: s.metalness, opacity: s.opacity,
    map: s.map, normalMap: s.normalMap, roughnessMap: s.roughnessMap, metalnessMap: s.metalnessMap };
  matCache.set(m, s);
  return s;
}

function setupModel(obj, name) {
  clearModel();
  state.modelName = name;
  loadedAt = performance.now();

  // 1) Orientación, escala y centrado
  const root = new THREE.Group(); root.name = 'modelo';
  const inner = new THREE.Group(); inner.add(obj); root.add(inner);
  if ($('zup').checked) inner.rotation.x = -Math.PI / 2;
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(inner);
  const size = box.getSize(new V3());
  const maxDim = Math.max(size.x, size.y, size.z) || 1;
  let scale = { m: 1, cm: 0.01, mm: 0.001 }[$('units').value];
  if (!scale) scale = obj.userData.metros ? 1 : maxDim > 2000 ? 0.001 : maxDim > 200 ? 0.01 : 1;
  inner.scale.setScalar(scale);
  root.updateMatrixWorld(true);
  box.setFromObject(inner);
  const c0 = box.getCenter(new V3());
  inner.position.set(-c0.x, -box.min.y, -c0.z);
  scene.add(root);
  root.updateMatrixWorld(true);
  modelRoot = root;

  // 2) Materiales, sombras y aceleración de choques
  // El sol y la luz ambiente los pone el visor: se quitan los del archivo
  const quitar = [];
  root.traverse((o) => { if (o.isDirectionalLight || o.isAmbientLight || o.isHemisphereLight || o.isRectAreaLight) quitar.push(o); });
  quitar.forEach((o) => o.parent.remove(o));
  let meshCount = 0;
  root.traverse((o) => {
    if (o.isLight) { o.castShadow = false; return; }
    if (!o.isMesh) return;
    meshCount++;
    o.material = Array.isArray(o.material) ? o.material.map(prepMaterial) : prepMaterial(o.material);
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    o.castShadow = !mats.some(isGlass);
    o.receiveShadow = true;
    if (!o.geometry.boundsTree && !o.isSkinnedMesh && !o.isInstancedMesh) {
      try { o.geometry.computeBoundsTree(); } catch (e) { /* geometría rara: sin BVH */ }
    }
  });

  state.bounds.setFromObject(root);
  state.bounds.getCenter(state.center);
  state.radius = Math.max(3, state.bounds.getBoundingSphere(new THREE.Sphere()).radius);

  // 3) Puertas
  const isTop = (n) => n === root || n === inner || n === obj;
  const doorNodes = [];
  (function scan(n) {
    if (!isTop(n) && n.name && DOOR_RE.test(n.name) && !DOOR_PLURAL.test(n.name) && !DOOR_EXCL.test(n.name) && hasMesh(n)) { doorNodes.push(n); return; }
    n.children.forEach(scan);
  })(root);
  doorNodes.forEach(makeDoor);

  // 4) Luces: las del archivo (KHR_lights_punctual) + lámparas por nombre o material
  root.traverse((o) => {
    if (o.isPointLight || o.isSpotLight) {
      const nm = o.name && !/^(PointLight|SpotLight|Light)?$/.test(o.name) ? o.name : (o.parent?.name || `Luz ${lights.length + 1}`);
      lights.push({ name: pretty(nm.replace(/_Orientation(_\d+)?$/, '')), light: o, fixtures: [], base: o.intensity || 10, fromFile: true, on: false });
    }
  });
  // Cada programa usa otras unidades (W, lm, cd): se escalan para que la luz típica quede en 6 cd
  const fileLights = lights.filter((l) => l.fromFile);
  if (fileLights.length) {
    const ints = fileLights.map((l) => l.base).sort((a, b) => a - b);
    const k = 6 / (ints[Math.floor(ints.length / 2)] || 1);
    fileLights.forEach((l) => { l.base *= k; if (l.light.distance) l.light.distance = 0; });
  }
  const lampNodes = [];
  (function scan(n) {
    if (!isTop(n) && n.name && LIGHT_RE.test(n.name) && !LIGHT_PLURAL.test(n.name) && hasMesh(n)) { lampNodes.push(n); return; }
    n.children.forEach(scan);
  })(root);
  const inLamp = new Set();
  for (const n of lampNodes) {
    const meshes = []; n.traverse((o) => { if (o.isMesh) { meshes.push(o); inLamp.add(o); } });
    addLamp(pretty(n.name), meshes);
  }
  // Por material (útil si en Rhino no nombraste los objetos): agrupa piezas cercanas
  const clusters = [];
  root.traverse((o) => {
    if (!o.isMesh || inLamp.has(o)) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    if (!mats.some((m) => LIGHT_MAT_RE.test(m.name || ''))) return;
    const c = new THREE.Box3().setFromObject(o).getCenter(new V3());
    let cl = clusters.find((k) => k.c.distanceTo(c) < 0.6);
    if (!cl) { cl = { c, meshes: [], name: mats.find((m) => LIGHT_MAT_RE.test(m.name || '')).name }; clusters.push(cl); }
    cl.meshes.push(o);
  });
  clusters.forEach((cl, i) => addLamp(`${cl.name} ${i + 1}`, cl.meshes));

  // 5) Punto de inicio
  let spawnNode = null, frameNode = null;
  fileViews = [];
  root.traverse((o) => {
    if (!spawnNode && o.name && SPAWN_RE.test(o.name)) spawnNode = o;
    if (!frameNode && o.name && FRAME_RE.test(o.name)) frameNode = o;
    // Cámaras del archivo -> vistas
    if (o.isCamera) {
      const pos = o.getWorldPosition(new V3());
      const dir = o.getWorldDirection(new V3());
      fileViews.push({ name: pretty((o.name || `Cámara ${fileViews.length + 1}`).replace(/_Orientation(_\d+)?$/, '')), mode: 'orbit',
        pos: pos.toArray(), target: pos.clone().addScaledVector(dir, 5).toArray(), hour: null });
    }
  });
  fileViews.sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }));
  // Zona de interés (la casa, sin el entorno): empty "encuadre" con escala = medio tamaño
  if (frameNode) {
    const s = frameNode.getWorldScale(new V3());
    state.focus = { center: frameNode.getWorldPosition(new V3()), radius: Math.max(3, s.length()) };
  } else state.focus = { center: state.center.clone(), radius: state.radius };

  // 6) Terreno, sol, cámara
  ground.position.set(state.center.x, state.bounds.min.y - 0.004, state.center.z);
  rebuildColliders();
  doors.forEach(chooseDoorDir);
  computeSpawn(spawnNode);
  fitShadow(true);
  camera.near = 0.05; camera.far = Math.max(2000, state.radius * 30); camera.updateProjectionMatrix();
  buildMaterialGroups();
  lights.forEach(applyLight);
  if (state.mode === 'walk') setMode('orbit');
  frameAll(false);
  updateSun();

  // 7) Panel
  const s = state.bounds.getSize(new V3());
  $('model-info').textContent =
    `${meshCount} piezas · ${matGroups.size} materiales · ${lights.length} luces · ${doors.length} puertas · ` +
    `${s.x.toFixed(1)} × ${s.z.toFixed(1)} × ${s.y.toFixed(1)} m` + (scale !== 1 ? ` (escala ×${scale})` : '');
  buildLightsUI(); buildDoorsUI(); buildMaterialsUI(); buildViewsUI();
}

// Plegable ya modelada abierta (hojas apiladas a un lado): no se anima, queda como está en el 3D
function plegableAbierta(node, box, alongX) {
  const ax = alongX ? 'x' : 'z', w = box.max[ax] - box.min[ax];
  const cs = [];
  node.traverse((o) => { if (o.isMesh) cs.push(new THREE.Box3().setFromObject(o).getCenter(new V3())[ax]); });
  if (cs.length < 4) return false;
  cs.sort((a, b) => a - b);
  const n = Math.ceil(cs.length * 0.7);
  let ancho = Infinity;
  for (let i = 0; i + n - 1 < cs.length; i++) ancho = Math.min(ancho, cs[i + n - 1] - cs[i]);
  return ancho < w * 0.4;
}

function makeDoor(node) {
  node.updateWorldMatrix(true, true);
  const box = new THREE.Box3().setFromObject(node);
  const size = box.getSize(new V3()), c = box.getCenter(new V3());
  const alongX = size.x >= size.z;
  if ((node.userData.tipo === 'plegable' || /(plegable|acorde|folding)/i.test(node.name)) && plegableAbierta(node, box, alongX)) {
    console.info('Plegable modelada abierta, sin animación:', node.name);
    return;
  }
  let right = HINGE_RIGHT_RE.test(node.name);
  let hinge = alongX
    ? new V3(right ? box.max.x : box.min.x, box.min.y, c.z)
    : new V3(c.x, box.min.y, right ? box.max.z : box.min.z);
  // Grupo/empty con su origen puesto en la bisagra (Blender): se usa ese punto
  if (!node.isMesh) {
    const o = node.getWorldPosition(new V3());
    const ax = alongX ? 'x' : 'z', w = alongX ? size.x : size.z;
    const dMin = Math.abs(o[ax] - box.min[ax]), dMax = Math.abs(o[ax] - box.max[ax]);
    if (Math.min(dMin, dMax) < Math.max(0.12, w * 0.15)) {
      right = dMax < dMin;
      hinge = o.clone(); hinge.y = box.min.y;
    }
  }
  const pivot = new THREE.Object3D();
  pivot.name = `bisagra ${node.name}`;
  pivot.position.copy(hinge);
  interactiveGroup.add(pivot);
  pivot.updateMatrixWorld(true);
  pivot.attach(node);
  const rec = {
    name: pretty(node.name), pivot, base: hinge.clone(), alongX,
    width: alongX ? size.x : size.z, slide: SLIDE_RE.test(node.name),
    fold: node.userData.tipo === 'plegable' || /(plegable|acorde|folding)/i.test(node.name),
    dir: right ? -1 : 1, angle: Math.PI / 2, fixedDir: false, open: false, t: 0,
  };
  // Ángulo de apertura guardado en Blender (empty "Bisagra" animado)
  if (typeof node.userData.abre === 'number' && Math.abs(node.userData.abre) > 0.05) {
    rec.dir = Math.sign(node.userData.abre); rec.angle = Math.abs(node.userData.abre); rec.fixedDir = true;
  }
  node.traverse((o) => (o.userData.interact = { type: 'door', rec }));
  doors.push(rec);
}

function applyDoor(d) {
  const e = d.t * d.t * (3 - 2 * d.t);
  if (d.fold) {
    d.pivot.scale[d.alongX ? 'x' : 'z'] = 1 - e * 0.82; // acordeón: se recoge hacia la bisagra
  } else if (d.slide) {
    d.pivot.position.copy(d.base);
    d.pivot.position[d.alongX ? 'x' : 'z'] += e * d.width * 0.95 * d.dir;
  } else {
    d.pivot.rotation.y = e * d.angle * d.dir;
  }
}

// Elige hacia qué lado abre cada puerta: el lado con menos estorbos (muebles, muros);
// si da igual, hacia el centro de la casa.
function chooseDoorDir(d) {
  if (d.fixedDir || d.slide || d.fold) return;
  const free = colliders.filter((m) => m.userData.interact?.type !== 'door');
  const leafCenter = (rot) => {
    d.pivot.rotation.y = rot; d.pivot.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(d.pivot); return b.getCenter(new V3());
  };
  const closed = leafCenter(0);
  const toLeaf = closed.clone().sub(d.base).setY(0).normalize();
  const score = (s) => {
    const open = leafCenter(s * d.angle);
    const dir = open.clone().sub(d.base).setY(0);
    const len = d.width * 0.95; dir.normalize();
    let blocked = 0;
    for (const h of [0.3, 1.0, 1.8]) {
      const o = d.base.clone().addScaledVector(toLeaf, 0.05); o.y += h;
      ray.set(o, dir); ray.near = 0; ray.far = len;
      const hit = ray.intersectObjects(free, false)[0];
      if (hit) blocked += len - hit.distance;
    }
    return { blocked, dist: open.distanceTo(state.focus.center) };
  };
  const a = score(1), b = score(-1);
  d.dir = Math.abs(a.blocked - b.blocked) > 0.05 ? (a.blocked < b.blocked ? 1 : -1) : (a.dist <= b.dist ? 1 : -1);
  d.pivot.rotation.y = 0; d.pivot.updateMatrixWorld(true);
}

function updateDoors(dt) {
  for (const d of doors) {
    const target = d.open ? 1 : 0;
    if (d.t === target) continue;
    d.t = clamp(d.t + Math.sign(target - d.t) * dt * 1.3, 0, 1);
    applyDoor(d); shadowDirty();
  }
}

function addLamp(name, meshes) {
  if (!meshes.length) return;
  const box = new THREE.Box3(); meshes.forEach((m) => box.expandByObject(m));
  const c = box.getCenter(new V3());
  // Si el archivo ya trae una luz dentro o junto a esta lámpara, se usa esa y la lámpara solo brilla
  const near = box.clone().expandByScalar(0.6);
  const own = lights.find((l) => l.fromFile && !l.fixtures.length && near.containsPoint(l.light.getWorldPosition(new V3())));
  let light = null;
  if (!own && lights.length < MAX_LIGHTS) {
    light = new THREE.PointLight(0xffffff, 0, 0, 2);
    light.position.set(c.x, box.min.y - 0.08, c.z);
    lightGroup.add(light);
  }
  // Material propio por lámpara para que el brillo no se pase a otros objetos
  const clones = new Map();
  const cl = (x) => { if (!clones.has(x)) clones.set(x, x.clone()); return clones.get(x); };
  for (const m of meshes) m.material = Array.isArray(m.material) ? m.material.map(cl) : cl(m.material);
  if (own) {
    own.fixtures = [...clones.values()]; own.name = name;
    meshes.forEach((m) => (m.userData.interact = { type: 'light', rec: own }));
    return;
  }
  const rec = { name, light, fixtures: [...clones.values()], base: 6, fromFile: false, on: false };
  meshes.forEach((m) => (m.userData.interact = { type: 'light', rec }));
  lights.push(rec);
}

function applyLight(rec) {
  const col = kelvinColor(rec.temp ?? state.lightTemp);
  const mult = state.lightMult * (rec.mult ?? 1);
  if (rec.light) {
    if (!rec.fromFile || rec.temp) rec.light.color.copy(col);
    rec.light.intensity = rec.on ? rec.base * mult : 0; // intensidad 0 en vez de ocultar: no recompila shaders
  }
  for (const f of rec.fixtures) {
    f.emissive.copy(col);
    f.emissiveIntensity = rec.on ? 1.6 + 1.2 * Math.min(2, mult) : 0;
  }
}

function rebuildColliders() {
  colliders = [];
  const add = (o) => o.traverse((n) => { if (n.isMesh && n.visible) colliders.push(n); });
  if (modelRoot) add(modelRoot);
  add(interactiveGroup);
  if (ground.visible) colliders.push(ground);
}

function computeSpawn(node) {
  const b = state.bounds, c = state.center;
  if (node) {
    const p = node.getWorldPosition(new V3());
    const f = findFloor(p.x, p.y + 0.4, p.z);
    // Mira hacia el modelo en línea recta (eje X o Z), no en diagonal al centro
    const look = Math.abs(p.z - c.z) >= Math.abs(p.x - c.x) ? new V3(p.x, 0, c.z) : new V3(c.x, 0, p.z);
    state.spawn = { x: p.x, z: p.z, feet: f ?? p.y, look };
  } else {
    // Afuera, frente a la fachada sur, mirando al centro
    const z = b.max.z + 2.5;
    state.spawn = { x: c.x, z, feet: findFloor(c.x, b.min.y + 3, z) ?? b.min.y, look: c.clone() };
  }
}

// La sombra del sol cubre solo la zona que se mira (más nitidez en modelos con entorno grande)
const shadowFocus = { c: new V3(), r: 0 };
function fitShadow(force = false) {
  let c, r;
  if (state.mode === 'walk') { c = camera.position; r = Math.min(state.radius, 20); }
  else {
    c = orbit.target;
    r = Math.min(state.radius * 1.05, Math.max(state.focus.radius * 1.2, camera.position.distanceTo(orbit.target) * 0.8));
  }
  if (!force && shadowFocus.c.distanceTo(c) < shadowFocus.r * 0.08 && Math.abs(r - shadowFocus.r) < shadowFocus.r * 0.1) return;
  shadowFocus.c.copy(c); shadowFocus.r = r;
  const cam = sun.shadow.camera;
  cam.left = -r; cam.right = r; cam.top = r; cam.bottom = -r;
  cam.near = 0.5; cam.far = r * 4.5 + 50;
  cam.updateProjectionMatrix();
  sun.position.copy(c).addScaledVector(state.sunDir, r * 2.2 + 20);
  sun.target.position.copy(c);
  shadowDirty();
}

// ---------------------------------------------------------------- sol
function dayOfYear(d) { return (Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(d.getFullYear(), 0, 0)) / 864e5; }

function sunDirection() {
  const lat = state.lat * DEG;
  const decl = 23.44 * DEG * Math.sin((2 * Math.PI * (284 + dayOfYear(state.date))) / 365);
  const H = 15 * (state.hour - 12) * DEG;
  const alt = Math.asin(Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(H));
  const azSouth = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(lat) - Math.tan(decl) * Math.cos(lat));
  const az = azSouth + Math.PI; // desde el norte, sentido horario
  // Norte = -Z, Este = +X
  const d = new V3(Math.sin(az) * Math.cos(alt), Math.sin(alt), -Math.cos(az) * Math.cos(alt));
  d.applyAxisAngle(UP, -state.north * DEG);
  return { d, alt: alt / DEG, az: ((az / DEG) % 360 + 360) % 360 };
}

const SUN_LOW = new THREE.Color(1.0, 0.55, 0.32), SUN_HIGH = new THREE.Color(1.0, 0.96, 0.9);
function updateSun() {
  const { d, alt, az } = sunDirection();
  su.sunPosition.value.copy(d);
  const k = smooth(-0.03, 0.12, d.y);
  sun.intensity = 3.4 * k;
  sun.color.copy(SUN_LOW).lerp(SUN_HIGH, smooth(0.0, 0.45, d.y));
  state.sunDir.copy(d);
  fitShadow(true);
  sun.castShadow = k > 0.001;
  hemi.intensity = 0.04 + 0.12 * k;
  envDirty = true;
  $('hour').value = state.hour;
  $('hour-val').textContent = fmtHour(state.hour);
  $('sun-info').textContent = alt > 0
    ? `Altura del sol ${alt.toFixed(1)}° · azimut ${az.toFixed(0)}° (desde el norte)`
    : `Sol bajo el horizonte (${alt.toFixed(1)}°) · noche`;
}

// ---------------------------------------------------------------- caminar
const ray = new THREE.Raycaster();
ray.firstHitOnly = true;
let feetY = 0, vy = 0, grounded = false;
const keys = {};

function castFirst(origin, dir, far) {
  ray.set(origin, dir); ray.near = 0; ray.far = far;
  return ray.intersectObjects(colliders, false)[0] || null;
}

function findFloor(x, fromY, z) {
  const h = castFirst(new V3(x, fromY, z), DOWN, 2000);
  return h ? h.point.y : null;
}

function wallHit(move) {
  const len = move.length(); if (len < 1e-6) return null;
  const dir = move.clone().divideScalar(len);
  for (const h of [STEP + 0.08, 1.0, 1.55]) {
    const hit = castFirst(new V3(camera.position.x, feetY + h, camera.position.z), dir, len + RADIUS);
    if (hit) return { hit, dir };
  }
  return null;
}

function collide(move) {
  const w = wallHit(move);
  if (!w) return move;
  const n = w.hit.face ? w.hit.face.normal.clone().transformDirection(w.hit.object.matrixWorld) : w.dir.clone().negate();
  n.y = 0;
  if (n.lengthSq() < 1e-6) return new V3();
  n.normalize();
  if (n.dot(w.dir) > 0) n.negate();
  const slide = move.clone().addScaledVector(n, -move.dot(n));
  if (slide.lengthSq() < 1e-8 || wallHit(slide)) return new V3();
  return slide;
}

function updateWalk(dt) {
  const typing = document.activeElement && /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName);
  const fwd = camera.getWorldDirection(new V3()); fwd.y = 0; fwd.normalize();
  const right = new V3().crossVectors(fwd, UP).normalize();
  const move = new V3();
  if (!typing) {
    if (keys.KeyW || keys.ArrowUp) move.add(fwd);
    if (keys.KeyS || keys.ArrowDown) move.sub(fwd);
    if (keys.KeyD || keys.ArrowRight) move.add(right);
    if (keys.KeyA || keys.ArrowLeft) move.sub(right);
  }
  let joyMag = 0;
  if (joy.x || joy.y) {
    move.addScaledVector(fwd, -joy.y).addScaledVector(right, joy.x);
    joyMag = Math.min(1, Math.hypot(joy.x, joy.y));
  }
  if (move.lengthSq() > 0) {
    let speed = keys.ShiftLeft || keys.ShiftRight || joy.run ? 4.0 : 1.7;
    if (joyMag) speed *= Math.max(0.35, joyMag);
    move.normalize().multiplyScalar(speed * dt);
    const m = collide(move);
    camera.position.x += m.x; camera.position.z += m.z;
  }
  if (!typing && keys.Space && grounded) { vy = 3.6; grounded = false; }
  vy -= 9.81 * dt;
  let next = feetY + vy * dt;
  const floor = findFloor(camera.position.x, feetY + STEP, camera.position.z);
  if (floor !== null && floor >= next) { next = floor; vy = 0; grounded = true; } else grounded = false;
  feetY = next;
  if (feetY < state.bounds.min.y - 30) { toast('Te caíste: vuelves al inicio'); setMode('walk', { noLock: true }); return; }
  camera.position.y = feetY + EYE;
}

const euler = new THREE.Euler(0, 0, 0, 'YXZ');
function lookBy(dx, dy) {
  euler.setFromQuaternion(camera.quaternion);
  euler.y -= dx * 0.0045;
  euler.x = clamp(euler.x - dy * 0.0045, -85 * DEG, 85 * DEG);
  camera.quaternion.setFromEuler(euler);
}

function lockPointer() {
  try { const p = canvas.requestPointerLock(); p?.catch?.(() => {}); } catch (e) { /* sin pointer lock: se mira arrastrando */ }
}

function setMode(mode, opts = {}) {
  flight = null;
  if (mode === 'walk') {
    state.mode = 'walk';
    orbit.enabled = false;
    const s = state.spawn;
    const x = opts.x ?? s.x, z = opts.z ?? s.z;
    feetY = opts.feet ?? s.feet; vy = 0;
    camera.position.set(x, feetY + EYE, z);
    if (opts.quat) camera.quaternion.copy(opts.quat);
    else if (opts.keepDir) {
      const d = camera.getWorldDirection(new V3()); d.y = 0;
      if (d.lengthSq() < 1e-6) d.set(0, 0, -1);
      camera.lookAt(camera.position.clone().add(d.normalize()));
    } else camera.lookAt(s.look.x, feetY + EYE, s.look.z);
    camera.fov = +$('fov').value; camera.updateProjectionMatrix();
    if (!opts.noLock && !TOUCH) lockPointer();
  } else {
    state.mode = 'orbit';
    if (walk.isLocked) walk.unlock();
    orbit.enabled = true;
    if (opts.target) orbit.target.copy(opts.target);
    else orbit.target.copy(camera.position).addScaledVector(camera.getWorldDirection(new V3()), 3);
    camera.fov = 55; camera.updateProjectionMatrix();
    orbit.update();
  }
  $('btn-orbit').classList.toggle('active', state.mode === 'orbit');
  $('btn-walk').classList.toggle('active', state.mode === 'walk');
  $('crosshair').hidden = state.mode !== 'walk';
  if (typeof updateHints === 'function') updateHints();
  if (state.mode !== 'walk') $('aim-hint').hidden = true;
}

// ---------------------------------------------------------------- vistas
let flight = null;
function frameAll(animate = true) {
  const r = state.focus.radius, c = state.focus.center;
  const pos = new V3(c.x + r * 1.15, c.y + r * 0.75, c.z + r * 1.35);
  const target = c.clone(); target.y = Math.min(c.y, state.bounds.min.y + 1.5);
  if (state.mode === 'walk') setMode('orbit', { target });
  if (animate) startFlight({ mode: 'orbit', pos: pos.toArray(), target: target.toArray() });
  else { camera.position.copy(pos); orbit.target.copy(target); orbit.update(); }
}

function startFlight(v) {
  if (v.hour != null) { state.hour = v.hour; updateSun(); }
  if (state.mode === 'walk' && walk.isLocked) walk.unlock();
  orbit.enabled = false;
  flight = {
    t: 0, dur: 1.1, view: v,
    p0: camera.position.clone(), p1: new V3().fromArray(v.pos),
    q0: camera.quaternion.clone(), q1: v.quat ? new THREE.Quaternion().fromArray(v.quat) : null,
    a: orbit.target.clone(), b: v.target ? new V3().fromArray(v.target) : orbit.target.clone(),
  };
  if (v.mode === 'orbit' && state.mode === 'walk') {
    flight.a = camera.position.clone().addScaledVector(camera.getWorldDirection(new V3()), 3);
  }
}

const tmpTarget = new V3();
function updateFlight(dt) {
  const f = flight;
  f.t = Math.min(1, f.t + dt / f.dur);
  const e = 1 - Math.pow(1 - f.t, 3);
  camera.position.lerpVectors(f.p0, f.p1, e);
  if (f.view.mode === 'walk' && f.q1) camera.quaternion.slerpQuaternions(f.q0, f.q1, e);
  else { tmpTarget.lerpVectors(f.a, f.b, e); camera.lookAt(tmpTarget); }
  if (f.t >= 1) {
    flight = null;
    if (f.view.mode === 'walk') setMode('walk', { x: f.p1.x, z: f.p1.z, feet: f.p1.y - EYE, quat: f.q1 || camera.quaternion, noLock: true });
    else setMode('orbit', { target: f.b });
  }
}

const viewsKey = () => `visor-casa:vistas:${state.modelName.replace('_liviano', '')}`;
const getViews = () => { try { return JSON.parse(localStorage.getItem(viewsKey()) || '[]'); } catch { return []; } };
const setViews = (v) => localStorage.setItem(viewsKey(), JSON.stringify(v));

function saveView() {
  const name = $('view-name').value.trim() || `Vista ${getViews().length + 1}`;
  const v = {
    name, mode: state.mode,
    pos: camera.position.toArray(), quat: camera.quaternion.toArray(), target: orbit.target.toArray(),
    hour: $('view-sun').checked ? state.hour : null,
  };
  if (state.mode === 'walk') v.target = camera.position.clone().addScaledVector(camera.getWorldDirection(new V3()), 3).toArray();
  const views = getViews().filter((x) => x.name !== name);
  views.push(v); setViews(views);
  $('view-name').value = '';
  buildViewsUI();
  toast(`Vista guardada: ${name}`);
}

function buildViewsUI() {
  const views = getViews();
  $('views-list').innerHTML =
    `<div class="item"><span class="name" data-general>General</span><span class="tag">inicio</span></div>` +
    fileViews.map((v, i) => `<div class="item"><span class="name" data-cam="${i}">${esc(v.name)}</span><span class="tag">cámara</span></div>`).join('') +
    views.map((v, i) => `<div class="item"><span class="name" data-i="${i}">${esc(v.name)}</span>` +
      `<span class="tag">${v.mode === 'walk' ? 'caminando' : 'orbitar'}${v.hour != null ? ' · ' + fmtHour(v.hour) : ''}</span>` +
      `<button class="small" data-del="${i}" title="Borrar">×</button></div>`).join('');
}
$('views-list').addEventListener('click', (e) => {
  const t = e.target;
  if (t.dataset.general !== undefined) return frameAll(true);
  if (t.dataset.cam !== undefined) return startFlight(fileViews[+t.dataset.cam]);
  const views = getViews();
  if (t.dataset.del !== undefined) { views.splice(+t.dataset.del, 1); setViews(views); buildViewsUI(); return; }
  if (t.dataset.i !== undefined) startFlight(views[+t.dataset.i]);
});

// ---------------------------------------------------------------- interacción
const pointer = { down: false, x: 0, y: 0, moved: 0 };
const ndc = new THREE.Vector2();

function pickAt(clientX, clientY, far = Infinity) {
  const r = canvas.getBoundingClientRect();
  ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera); ray.near = 0; ray.far = far;
  return ray.intersectObjects(colliders, false)[0] || null;
}
function pickCenter(far) {
  ray.setFromCamera(ndc.set(0, 0), camera); ray.near = 0; ray.far = far;
  return ray.intersectObjects(colliders, false)[0] || null;
}
function interactOf(hit) {
  for (let o = hit?.object; o; o = o.parent) if (o.userData.interact) return o.userData.interact;
  return null;
}

function doInteract(it) {
  if (it.type === 'door') {
    it.rec.open = !it.rec.open;
    syncDoorsUI();
  } else if (it.type === 'light') {
    it.rec.on = !it.rec.on; applyLight(it.rec); syncLightsUI();
  }
}

function onClick(e) {
  if (fanJustClosed) { fanJustClosed = false; return; }
  if (state.mode === 'walk') {
    if (walk.isLocked) { const it = interactOf(pickCenter(4)); if (it) doInteract(it); return; }
    const it = interactOf(pickAt(e.clientX, e.clientY, 6));
    if (it) doInteract(it); else if (!TOUCH) lockPointer();
    return;
  }
  const hit = pickAt(e.clientX, e.clientY);
  if (!hit) return;
  const it = interactOf(hit);
  if (it) return doInteract(it);
  selectFromHit(hit);
}

let boxHelper = null, boxTimer = 0;
function selectFromHit(hit) {
  const m = Array.isArray(hit.object.material) ? hit.object.material[hit.face?.materialIndex ?? 0] : hit.object.material;
  const key = groupKey(m);
  if (!matGroups.has(key)) return;
  if (boxHelper) scene.remove(boxHelper);
  boxHelper = new THREE.BoxHelper(hit.object, 0xf0b35a);
  scene.add(boxHelper);
  clearTimeout(boxTimer); boxTimer = setTimeout(() => { scene.remove(boxHelper); boxHelper = null; }, 1500);
  state.selectedMat = key;
  const det = $('mats-list').closest('details'); det.open = true;
  buildMaterialsUI();
  $('mats-list').querySelector('.item.sel')?.scrollIntoView({ block: 'nearest' });
  toast(`${hit.object.name || 'Objeto'} → material "${key}"`);
}

canvas.addEventListener('pointerdown', (e) => {
  if (pointer.down && e.pointerId !== pointer.id) return; // segundo dedo (zoom): no cuenta como clic
  pointer.down = true; pointer.id = e.pointerId; pointer.x = e.clientX; pointer.y = e.clientY; pointer.moved = 0;
  pointer.t = performance.now();
  if (TOUCH && state.edit) startLongPress(e);
});
window.addEventListener('pointermove', (e) => {
  if (pointer.down && e.pointerId !== pointer.id) return;
  if (pointer.down) {
    const dx = e.clientX - pointer.x, dy = e.clientY - pointer.y;
    pointer.moved += Math.abs(dx) + Math.abs(dy);
    pointer.x = e.clientX; pointer.y = e.clientY;
    if (state.mode === 'walk' && !walk.isLocked && !flight) lookBy(dx, dy);
  } else if (e.target === canvas && state.mode === 'orbit') {
    canvas.style.cursor = interactOf(pickAt(e.clientX, e.clientY)) ? 'pointer' : '';
  }
});
let lastTap = { t: 0, x: 0, y: 0 };
window.addEventListener('pointerup', (e) => {
  if (!pointer.down || e.pointerId !== pointer.id) return;
  pointer.down = false;
  cancelLongPress();
  if (longPressFired) { longPressFired = false; return; }
  if (e.target === canvas && pointer.moved < (TOUCH ? 12 : 6)) {
    // doble toque en celular = doble clic
    const now = performance.now();
    if (TOUCH && now - lastTap.t < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30) {
      lastTap.t = 0;
      canvas.dispatchEvent(new MouseEvent('dblclick', { clientX: e.clientX, clientY: e.clientY }));
      return;
    }
    lastTap = { t: now, x: e.clientX, y: e.clientY };
    onClick(e);
  }
});
window.addEventListener('pointercancel', (e) => { if (e.pointerId === pointer.id) { pointer.down = false; cancelLongPress(); } });

// Mantener presionado (celular, modo Editar) = clic derecho
let lpTimer = 0, longPressFired = false;
function startLongPress(e) {
  cancelLongPress();
  const x = e.clientX, y = e.clientY;
  lpTimer = setTimeout(() => {
    if (pointer.moved > 12) return;
    longPressFired = true;
    canvas.dispatchEvent(new MouseEvent('contextmenu', { clientX: x, clientY: y, button: 2, bubbles: true, cancelable: true }));
    navigator.vibrate?.(15);
  }, 480);
}
function cancelLongPress() { clearTimeout(lpTimer); }
canvas.addEventListener('dblclick', (e) => {
  if (state.mode !== 'orbit') return;
  const hit = pickAt(e.clientX, e.clientY);
  if (!hit) return;
  const n = hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : UP;
  if (Math.abs(n.y) < 0.7) return toast('Doble clic sobre un piso para caminar ahí');
  setMode('walk', { x: hit.point.x, z: hit.point.z, feet: hit.point.y, keepDir: true });
});

window.addEventListener('keydown', (e) => {
  if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
  keys[e.code] = true;
  if (state.mode === 'walk' && /^(Space|Arrow)/.test(e.code)) e.preventDefault();
  if (e.code === 'KeyE' && state.mode === 'walk') { const it = interactOf(pickCenter(4)); if (it) doInteract(it); }
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });
window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

let aimTimer = 0;
function updateAimHint(dt) {
  aimTimer -= dt; if (aimTimer > 0) return; aimTimer = 0.12;
  const it = interactOf(pickCenter(4));
  const h = $('aim-hint');
  if (!it) { h.hidden = true; return; }
  h.hidden = false;
  const how = walk.isLocked ? 'Clic' : 'E';
  h.textContent = it.type === 'door'
    ? `${how}: ${it.rec.open ? 'cerrar' : 'abrir'} ${it.rec.name}`
    : `${how}: ${it.rec.on ? 'apagar' : 'encender'} ${it.rec.name}`;
}

// ---------------------------------------------------------------- panel: luces y puertas
function buildLightsUI() {
  $('lights-count').textContent = lights.length ? `(${lights.length})` : '';
  $('lights-list').innerHTML = lights.length
    ? lights.map((l, i) => `<label class="item"><input type="checkbox" data-i="${i}" ${l.on ? 'checked' : ''}>` +
        `<span class="name">${esc(l.name)}</span>${l.light ? '' : '<span class="tag">solo brillo</span>'}</label>`).join('')
    : '<div class="empty">Sin luces. Nombra las lámparas "Luz …" en tu modelo o usa un material "Luz".</div>';
}
function syncLightsUI() { $('lights-list').querySelectorAll('input').forEach((c) => (c.checked = lights[+c.dataset.i].on)); }
$('lights-list').addEventListener('change', (e) => {
  const l = lights[+e.target.dataset.i]; if (!l) return;
  l.on = e.target.checked; applyLight(l);
});
const setAllLights = (on) => { lights.forEach((l) => { l.on = on; applyLight(l); }); syncLightsUI(); };
$('btn-lights-on').onclick = () => setAllLights(true);
$('btn-lights-off').onclick = () => setAllLights(false);
$('light-mult').oninput = (e) => { state.lightMult = +e.target.value; $('light-mult-val').textContent = state.lightMult.toFixed(2); lights.forEach(applyLight); };
$('light-temp').oninput = (e) => { state.lightTemp = +e.target.value; $('light-temp-val').textContent = `${state.lightTemp} K`; lights.forEach((l) => { delete l.temp; applyLight(l); }); };

function buildDoorsUI() {
  $('doors-count').textContent = doors.length ? `(${doors.length})` : '';
  $('doors-list').innerHTML = doors.length
    ? doors.map((d, i) => `<div class="item"><input type="checkbox" data-i="${i}" ${d.open ? 'checked' : ''}>` +
        `<span class="name">${esc(d.name)}</span><span class="tag">${d.fold ? 'plegable' : d.slide ? 'corrediza' : 'abatible'}</span>` +
        `<button class="small" data-flip="${i}" title="Cambiar el sentido de apertura">⇄</button></div>`).join('')
    : '<div class="empty">Sin puertas. Nombra los objetos "Puerta …" en tu modelo.</div>';
}
function syncDoorsUI() { $('doors-list').querySelectorAll('input').forEach((c) => (c.checked = doors[+c.dataset.i].open)); }
$('doors-list').addEventListener('change', (e) => { const d = doors[+e.target.dataset.i]; if (d) d.open = e.target.checked; });
$('doors-list').addEventListener('click', (e) => {
  const i = e.target.dataset.flip; if (i === undefined) return;
  const d = doors[+i]; d.dir *= -1; applyDoor(d); shadowDirty();
});
$('btn-doors-open').onclick = () => { doors.forEach((d) => (d.open = true)); syncDoorsUI(); };
$('btn-doors-close').onclick = () => { doors.forEach((d) => (d.open = false)); syncDoorsUI(); };

// ---------------------------------------------------------------- panel: materiales
const groupKey = (m) => (m?.name && m.name.trim()) || '(sin nombre)';

function buildMaterialGroups() {
  matGroups = new Map();
  const add = (root) => root.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      const k = groupKey(m);
      if (!matGroups.has(k)) matGroups.set(k, new Set());
      matGroups.get(k).add(m);
    }
  });
  if (modelRoot) add(modelRoot);
  add(interactiveGroup);
  add(ground);
}

const firstMat = (k) => matGroups.get(k).values().next().value;

function buildMaterialsUI() {
  const keys = [...matGroups.keys()].sort((a, b) => a.localeCompare(b, 'es'));
  $('mats-count').textContent = keys.length ? `(${keys.length})` : '';
  $('mats-list').innerHTML = keys.map((k) => {
    const m = firstMat(k), sel = k === state.selectedMat;
    let html = `<div class="item${sel ? ' sel' : ''}" data-k="${esc(k)}">` +
      `<input type="color" value="#${m.color.getHexString()}" data-act="color">` +
      `<span class="name" data-act="open">${esc(k)}</span>${m.map ? '<span class="tag">textura</span>' : ''}</div>`;
    if (sel) {
      html += `<div class="mat-edit" data-k="${esc(k)}">
        <div class="row"><label>Rugosidad</label><input type="range" min="0" max="1" step="0.01" value="${m.roughness}" data-act="roughness"></div>
        <div class="row"><label>Metal</label><input type="range" min="0" max="1" step="0.01" value="${m.metalness}" data-act="metalness"></div>
        <div class="row"><label>Opacidad</label><input type="range" min="0.05" max="1" step="0.01" value="${m.opacity}" data-act="opacity"></div>
        <div class="chips">${PALETTE.map((c) => `<button class="chip" style="background:${c}" data-act="chip" data-c="${c}" title="${c}"></button>`).join('')}</div>
        <div class="row"><button class="small" data-act="reset">Restablecer</button></div>
      </div>`;
    }
    return html;
  }).join('');
}

function editMat(k, fn) { for (const m of matGroups.get(k) || []) { fn(m); m.needsUpdate = true; } }

$('mats-list').addEventListener('input', (e) => {
  const act = e.target.dataset.act, k = e.target.closest('[data-k]')?.dataset.k;
  if (!k) return;
  const v = e.target.value;
  if (act === 'color') editMat(k, (m) => m.color.set(v));
  if (act === 'roughness') editMat(k, (m) => (m.roughness = +v));
  if (act === 'metalness') editMat(k, (m) => (m.metalness = +v));
  if (act === 'opacity') editMat(k, (m) => { m.opacity = +v; m.transparent = +v < 0.99 || isGlass(m); });
});
$('mats-list').addEventListener('click', (e) => {
  const act = e.target.dataset.act, k = e.target.closest('[data-k]')?.dataset.k;
  if (!k) return;
  if (act === 'open') { state.selectedMat = state.selectedMat === k ? null : k; buildMaterialsUI(); }
  if (act === 'chip') { editMat(k, (m) => m.color.set(e.target.dataset.c)); buildMaterialsUI(); }
  if (act === 'reset') {
    editMat(k, resetMat);
    buildMaterialsUI();
  }
});

function resetMat(m) {
  const o = m.userData.orig; if (!o) return;
  m.color.setHex(o.color); m.roughness = o.roughness; m.metalness = o.metalness; m.opacity = o.opacity;
  m.map = o.map; m.normalMap = o.normalMap; m.roughnessMap = o.roughnessMap; m.metalnessMap = o.metalnessMap;
}

// ---------------------------------------------------------------- modo edición: abanico de muestras
// Clic derecho sobre un objeto (o una lámpara) abre un abanico. Rueda o ◄ ► recorre, clic confirma, clic derecho cancela.
state.edit = false;
const tip = document.createElement('div'); tip.id = 'mat-tip'; tip.hidden = true; document.body.appendChild(tip);
const fanEl = document.createElement('div'); fanEl.id = 'fan'; fanEl.hidden = true; document.body.appendChild(fanEl);
const barEl = document.createElement('div'); barEl.id = 'fan-bar'; barEl.hidden = true; document.body.appendChild(barEl);
const clean = (k) => pretty(k).replace(/^\//, '').replace(/:/g, ' · ');
const hex = (c) => `#${c.getHexString().toUpperCase()}`;

const COLORES = [
  ['Blanco hueso', '#EEE9DF'], ['Lino', '#E3DCCD'], ['Arena', '#D6C7A9'], ['Greige', '#BDB3A3'],
  ['Gris piedra', '#9C9890'], ['Grafito', '#4A4B4D'], ['Negro carbón', '#232325'],
  ['Verde salvia', '#8E9B87'], ['Verde oliva', '#6F7350'], ['Verde bosque', '#3E5446'],
  ['Azul niebla', '#A9B8C4'], ['Azul petróleo', '#2F4F5A'], ['Rosa empolvado', '#D4B1A8'],
  ['Terracota', '#B9654A'], ['Arcilla', '#C98E6B'], ['Mostaza', '#D2A447'], ['Burdeos', '#6E2F36'],
  ['Caramelo', '#B57A45'], ['Roble', '#A87B50'], ['Nogal', '#5B3B26'],
];
const TEMPS = [
  ['Cálido', 2200], ['Cálido', 2700], ['Cálido', 3000],
  ['Neutro', 3500], ['Neutro', 4000], ['Neutro', 4500],
  ['Frío', 5000], ['Frío', 5700], ['Frío', 6500],
];

const fan = { open: false };

$('btn-edit').onclick = () => {
  state.edit = !state.edit;
  $('btn-edit').classList.toggle('active', state.edit);
  document.body.classList.toggle('editando', state.edit);
  if (!state.edit) { closeFan(false); tip.hidden = true; }
  else { if (state.mode === 'walk') setMode('orbit'); toast('Modo edición: clic derecho sobre un objeto o una lámpara'); }
  updateHints();
};

function thumb(tex) {
  if (!tex?.image) return '';
  if (tex.userData.thumb !== undefined) return tex.userData.thumb;
  try {
    const c = document.createElement('canvas'); c.width = c.height = 96;
    c.getContext('2d').drawImage(tex.image, 0, 0, 96, 96);
    tex.userData.thumb = c.toDataURL('image/jpeg', 0.8);
  } catch { tex.userData.thumb = ''; }
  return tex.userData.thumb;
}

// Opciones de color: el original, 4 tonos del mismo color y la carta de colores
function opcionesColor(m) {
  const o = m.userData.orig || { color: m.color.getHex() };
  const base = new THREE.Color(o.color), hsl = {}; base.getHSL(hsl);
  const conTex = !!(o.map || m.map);
  const tono = (dl, nombre) => {
    const c = new THREE.Color().setHSL(hsl.h, hsl.s, clamp(hsl.l + dl, 0.04, 0.97));
    if (conTex) c.setScalar(clamp(1 + dl * 1.6, 0.25, 1)); // con textura: aclara u oscurece la textura
    return { nombre, color: c };
  };
  return [
    { nombre: 'Original', color: base, original: true, img: conTex ? thumb(o.map || m.map) : '' },
    tono(0.16, 'Tono más claro'), tono(0.08, 'Tono claro'), tono(-0.1, 'Tono oscuro'), tono(-0.22, 'Tono más oscuro'),
    ...COLORES.map(([nombre, h]) => ({ nombre, color: new THREE.Color(h) })),
  ];
}

function openFanMat(key, objName, x, y) {
  const mats = [...(matGroups.get(key) || [])];
  if (!mats.length) return;
  const m = mats[0];
  const backup = mats.map((mm) => ({ mm, color: mm.color.clone(), map: mm.map }));
  const options = opcionesColor(m);
  // empieza en la opción que coincide con el color actual (o el original)
  let idx = options.findIndex((o) => !o.original && o.color.getHex() === m.color.getHex());
  if (idx < 0) idx = 0;
  const nombreMat = clean(key).replace(/\s*(mtl|_mtl)$/i, '').replace(/\s+\d{2,4}\s*cm$/i, '');
  Object.assign(fan, { open: true, kind: 'mat', key, title: `Colores · ${nombreMat}`, options, idx, backup, x, y });
  startFan();
}

function openFanLight(rec, x, y) {
  const options = TEMPS.map(([g, k]) => ({ nombre: `${g} ${k} K`, color: kelvinColor(k), k }));
  const cur = rec.temp ?? state.lightTemp;
  let idx = 0; options.forEach((o, i) => { if (Math.abs(o.k - cur) < Math.abs(options[idx].k - cur)) idx = i; });
  const backup = { on: rec.on, temp: rec.temp, mult: rec.mult };
  if (!rec.on) { rec.on = true; }
  Object.assign(fan, { open: true, kind: 'light', rec, title: `Luz · ${clean(rec.name)}`, options, idx, backup, x, y });
  startFan();
}

function startFan() {
  orbit.enabled = false;
  tip.hidden = true;
  previewFan(); renderFan();
}

function previewFan() {
  const o = fan.options[fan.idx];
  if (fan.kind === 'mat') {
    for (const b of fan.backup) {
      const mm = b.mm, orig = mm.userData.orig;
      if (o.original) { mm.color.setHex(orig ? orig.color : b.color.getHex()); mm.map = orig ? orig.map : b.map; }
      else { mm.color.copy(o.color); mm.map = orig ? orig.map : b.map; }
      mm.needsUpdate = true;
    }
  } else {
    fan.rec.temp = o.k; fan.rec.on = true; applyLight(fan.rec); syncLightsUI();
  }
}

function renderFan() {
  const { options, idx } = fan;
  const n = options.length, VIS = 4; // tarjetas a cada lado
  let cards = '';
  for (let d = -VIS; d <= VIS; d++) {
    const i = idx + d; if (i < 0 || i >= n) continue;
    const o = options[i];
    const bg = o.img ? `background:url(${o.img}) center/cover` : `background:${hex(o.color)}`;
    const hsl = {}; o.color.getHSL(hsl);
    const ink = !o.img && hsl.l > 0.55 ? 'rgba(30,28,25,.75)' : 'rgba(255,255,255,.92)';
    cards += `<button class="card${d === 0 ? ' sel' : ''}" data-i="${i}" style="--d:${d};z-index:${20 - Math.abs(d)};${bg}">
      <span class="lbl" style="color:${ink}">Nº ${String(i + 1).padStart(2, '0')}</span></button>`;
  }
  fanEl.innerHTML = cards;
  fanEl.hidden = false;
  fanEl.style.left = `${clamp(fan.x, 180, window.innerWidth - 180)}px`;
  fanEl.style.top = `${clamp(fan.y - 10, 170, window.innerHeight - 200)}px`;

  const o = options[idx];
  const extra = fan.kind === 'light'
    ? `<div class="fb-int"><span>Intensidad</span><span class="meter"><i style="width:${Math.min(100, (fan.rec.mult ?? 1) / 3 * 100)}%"></i></span><b>${Math.round((fan.rec.mult ?? 1) * 100)}%</b></div>`
    : '';
  const keys = TOUCH
    ? `<div class="fb-btns"><button data-fb="prev">◄</button><button data-fb="next">►</button>` +
      (fan.kind === 'light' ? `<button data-fb="down">−</button><button data-fb="up">+</button>` : '') +
      `<button data-fb="ok" class="ok">✓</button><button data-fb="cancel">✕</button></div>`
    : fan.kind === 'light'
      ? `<kbd>◄ ►</kbd> rueda · tono <kbd>▲ ▼</kbd> intensidad <kbd>Clic</kbd> confirmar <kbd>Clic der.</kbd> cancelar`
      : `<kbd>◄ ►</kbd> rueda <kbd>Clic</kbd> confirmar <kbd>Clic der.</kbd> cancelar`;
  barEl.innerHTML = `
    <div class="fb-title">${esc(fan.title)}</div>
    <div class="fb-name"><span class="dot" style="background:${o.img ? `url(${o.img}) center/cover` : hex(o.color)}"></span>${esc(o.nombre)}</div>
    <div class="fb-sub">${o.original && o.img ? 'textura original' : hex(o.color)} · ${idx + 1} / ${options.length}</div>
    ${extra}
    <div class="fb-keys">${keys}</div>`;
  barEl.hidden = false;
  barEl.style.left = fanEl.style.left;
  barEl.style.top = `${parseFloat(fanEl.style.top) + 48}px`;
}

function stepFan(d) {
  if (!fan.open) return;
  const i = clamp(fan.idx + d, 0, fan.options.length - 1);
  if (i === fan.idx) return;
  fan.idx = i; previewFan(); renderFan();
}
function stepIntensity(d) {
  if (!fan.open || fan.kind !== 'light') return;
  fan.rec.mult = clamp(Math.round(((fan.rec.mult ?? 1) + d) * 10) / 10, 0, 3);
  applyLight(fan.rec); renderFan();
}

function closeFan(confirm) {
  if (!fan.open) return;
  if (!confirm) {
    if (fan.kind === 'mat') for (const b of fan.backup) { b.mm.color.copy(b.color); b.mm.map = b.map; b.mm.needsUpdate = true; }
    else { Object.assign(fan.rec, fan.backup); if (fan.backup.temp === undefined) delete fan.rec.temp; if (fan.backup.mult === undefined) delete fan.rec.mult; applyLight(fan.rec); syncLightsUI(); }
  } else {
    toast(`${fan.title.split(' · ').pop()}: ${fan.options[fan.idx].nombre}`);
    if (fan.kind === 'mat' && state.selectedMat === fan.key) buildMaterialsUI();
  }
  fan.open = false; fanEl.hidden = true; barEl.hidden = true;
  if (state.mode === 'orbit') orbit.enabled = true;
}

fanEl.addEventListener('pointerdown', (e) => e.stopPropagation());
barEl.addEventListener('click', (e) => {
  const b = e.target.closest('[data-fb]'); if (!b) return;
  const a = b.dataset.fb;
  if (a === 'prev') stepFan(-1); else if (a === 'next') stepFan(1);
  else if (a === 'up') stepIntensity(0.1); else if (a === 'down') stepIntensity(-0.1);
  else if (a === 'ok') closeFan(true); else if (a === 'cancel') closeFan(false);
});
fanEl.addEventListener('click', (e) => {
  const b = e.target.closest('.card'); if (!b) return;
  const i = +b.dataset.i;
  if (i === fan.idx) closeFan(true); else { fan.idx = i; previewFan(); renderFan(); }
});
fanEl.addEventListener('contextmenu', (e) => { e.preventDefault(); closeFan(false); });
barEl.addEventListener('contextmenu', (e) => { e.preventDefault(); closeFan(false); });

let wheelAcc = 0;
window.addEventListener('wheel', (e) => {
  if (!fan.open) return;
  e.preventDefault();
  if (fan.kind === 'light' && e.shiftKey) { stepIntensity(e.deltaY < 0 ? 0.1 : -0.1); return; }
  wheelAcc += e.deltaY + e.deltaX;
  if (Math.abs(wheelAcc) >= 60) { stepFan(wheelAcc > 0 ? 1 : -1); wheelAcc = 0; }
}, { passive: false, capture: true });

window.addEventListener('keydown', (e) => {
  if (!fan.open) return;
  if (e.key === 'ArrowRight') { stepFan(1); e.preventDefault(); e.stopPropagation(); }
  else if (e.key === 'ArrowLeft') { stepFan(-1); e.preventDefault(); e.stopPropagation(); }
  else if (e.key === 'ArrowUp') { stepIntensity(0.1); e.preventDefault(); e.stopPropagation(); }
  else if (e.key === 'ArrowDown') { stepIntensity(-0.1); e.preventDefault(); e.stopPropagation(); }
  else if (e.key === 'Enter') closeFan(true);
  else if (e.key === 'Escape') closeFan(false);
}, true);

const matOfHit = (hit) => {
  if (!hit) return null;
  const m = Array.isArray(hit.object.material) ? hit.object.material[hit.face?.materialIndex ?? 0] : hit.object.material;
  const k = groupKey(m);
  return matGroups.has(k) ? k : null;
};
const objName = (hit) => {
  for (let o = hit.object; o && o !== modelRoot; o = o.parent) {
    if (o.name && !/(unido|^Mesh|^Object|^Scene)/i.test(o.name)) return o.name;
  }
  return null;
};

let fanJustClosed = false;
canvas.addEventListener('contextmenu', (e) => {
  if (!state.edit) return;
  e.preventDefault();
  if (fan.open) { closeFan(false); return; }
  if (pointer.moved > 6) return; // fue un arrastre para desplazar la vista
  const hit = pickAt(e.clientX, e.clientY);
  if (!hit) return;
  const it = interactOf(hit);
  if (it?.type === 'light') return openFanLight(it.rec, e.clientX, e.clientY);
  const key = matOfHit(hit);
  if (key) openFanMat(key, objName(hit) || key, e.clientX, e.clientY);
});
canvas.addEventListener('pointerdown', (e) => {
  if (fan.open && e.button === 0) { closeFan(true); fanJustClosed = true; }
}, true);
let tipT = 0;
canvas.addEventListener('pointermove', (e) => {
  if (!state.edit || pointer.down || fan.open) { tip.hidden = true; return; }
  const now = performance.now(); if (now - tipT < 60) return; tipT = now;
  const hit = pickAt(e.clientX, e.clientY);
  const it = interactOf(hit);
  const label = it?.type === 'light' ? `Luz · ${clean(it.rec.name)}` : (matOfHit(hit) ? clean(matOfHit(hit)) : null);
  tip.hidden = !label;
  if (label) { tip.textContent = label; tip.style.left = `${e.clientX + 14}px`; tip.style.top = `${e.clientY + 14}px`; }
});

// Pistas de teclas según el modo (barra inferior)
function updateHints() {
  const h = $('hints'); if (!h) return;
  $('touch-walk')?.toggleAttribute('hidden', !(TOUCH && state.mode === 'walk'));
  if (TOUCH) {
    h.innerHTML = state.edit
      ? `<kbd>Mantener</kbd> muestras de color o luz <kbd>1 dedo</kbd> girar <kbd>2 dedos</kbd> acercar`
      : state.mode === 'walk'
        ? `<kbd>Joystick</kbd> caminar <kbd>Arrastrar</kbd> mirar <kbd>Tocar</kbd> puertas y luces`
        : `<kbd>1 dedo</kbd> girar <kbd>2 dedos</kbd> acercar y mover <kbd>Doble toque</kbd> caminar ahí`;
    return;
  }
  h.innerHTML = state.edit
    ? `<kbd>Clic der.</kbd> muestras de color o luz <kbd>Arrastrar</kbd> girar <kbd>Rueda</kbd> acercar`
    : state.mode === 'walk'
      ? `<kbd>W A S D</kbd> caminar <kbd>Shift</kbd> correr <kbd>Espacio</kbd> saltar <kbd>Clic</kbd> puertas y luces <kbd>Esc</kbd> soltar mouse`
      : `<kbd>Arrastrar</kbd> girar <kbd>Rueda</kbd> acercar <kbd>Clic der.</kbd> desplazar <kbd>Doble clic</kbd> caminar ahí`;
}

// ---------------------------------------------------------------- panel: resto
$('file').onchange = (e) => loadFile(e.target.files[0]);
$('btn-demo').onclick = () => { source = { kind: 'demo' }; loadSource(); };
$('units').onchange = () => loadSource();
$('zup').onchange = () => loadSource();
$('ground').onchange = (e) => { ground.visible = e.target.checked; rebuildColliders(); shadowDirty(); };

$('btn-orbit').onclick = () => { if (state.mode !== 'orbit') setMode('orbit'); else frameAll(true); };
// Caminar desde donde está la cámara (si está a altura de persona) o desde el punto que mira
function walkStartFromView() {
  const cp = camera.position;
  let f = findFloor(cp.x, cp.y, cp.z);
  if (f !== null && cp.y - f < 3.2) return { x: cp.x, z: cp.z, feet: f };
  const t = orbit.target;
  f = findFloor(t.x, t.y + 1.2, t.z);
  if (f !== null && Math.abs(t.y - f) < 4) return { x: t.x, z: t.z, feet: f };
  return null;
}
$('btn-walk').onclick = () => {
  if (state.mode === 'walk') return;
  const p = walkStartFromView();
  setMode('walk', p ? { ...p, keepDir: true } : {});
};
$('btn-panel').onclick = () => $('panel').classList.toggle('hidden');
$('btn-shot').onclick = () => {
  render();
  const a = document.createElement('a');
  a.href = canvas.toDataURL('image/png');
  a.download = `captura-${state.modelName.replace(/\.[^.]+$/, '')}-${Date.now()}.png`;
  a.click();
};

const dateStr = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
$('date').value = dateStr(state.date);
$('lat').value = state.lat;
$('hour').oninput = (e) => { state.hour = +e.target.value; updateSun(); };
$('date').onchange = (e) => { if (e.target.value) { state.date = new Date(`${e.target.value}T12:00`); updateSun(); } };
$('lat').onchange = (e) => { state.lat = clamp(+e.target.value || 0, -90, 90); updateSun(); };
$('north').oninput = (e) => { state.north = +e.target.value; $('north-val').textContent = `${state.north}°`; updateSun(); };
$('btn-play').onclick = () => { state.playing = !state.playing; $('btn-play').textContent = state.playing ? '❚❚ Pausar' : '▶ Animar día'; };
$('btn-now').onclick = () => {
  const n = new Date(); state.date = n; state.hour = n.getHours() + n.getMinutes() / 60;
  $('date').value = dateStr(n); updateSun();
};

$('exposure').oninput = (e) => { renderer.toneMappingExposure = +e.target.value; $('exposure-val').textContent = (+e.target.value).toFixed(2); };
$('env').oninput = (e) => { state.envBase = +e.target.value; $('env-val').textContent = (+e.target.value).toFixed(2); };
$('fov').oninput = (e) => { $('fov-val').textContent = `${e.target.value}°`; if (state.mode === 'walk') { camera.fov = +e.target.value; camera.updateProjectionMatrix(); } };
$('shadow-q').onchange = (e) => {
  const s = +e.target.value; sun.shadow.mapSize.set(s, s);
  sun.shadow.map?.dispose(); sun.shadow.map = null; shadowDirty();
};
scene.environmentIntensity = 0.7;
state.envBase = 0.7;
const bounce = new THREE.AmbientLight(0xffe6cc, 0); scene.add(bounce);
// Bajo techo el cielo no se refleja igual que afuera: se baja la luz/reflejo del cielo (evita madera "plateada")
let roofTimer = 0, indoor = 0;
function updateIndoor(dt) {
  roofTimer -= dt;
  if (roofTimer <= 0) {
    roofTimer = 0.25;
    const h = colliders.length ? castFirst(camera.position, UP, 12) : null;
    indoor = h ? 1 : 0;
  }
  const k = Math.min(1, dt * 3);
  const target = state.envBase * (indoor ? 0.35 : 1);
  scene.environmentIntensity += (target - scene.environmentIntensity) * k;
  // Rebote cálido de paredes y piso (de día): compensa el tono azul del cielo dentro de la casa
  const day = clamp(state.sunDir.y * 4, 0, 1);
  const fill = indoor ? state.envBase * 1.1 * day : 0;
  bounce.intensity += (fill - bounce.intensity) * k;
}

// Corte horizontal: ver la planta desde arriba (altura sobre el piso de inicio)
const corte = new THREE.Plane(new V3(0, -1, 0), 0);
function aplicarCorte() {
  const h = +$('corte-h').value;
  $('corte-val').textContent = `${h.toFixed(1)} m`;
  corte.constant = state.spawn.feet + h;
  renderer.clippingPlanes = $('corte').checked ? [corte] : [];
  shadowDirty();
}
$('corte').onchange = aplicarCorte;
$('corte-h').oninput = aplicarCorte;

$('btn-save-view').onclick = saveView;
$('view-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') saveView(); });

// Arrastrar y soltar
let dragDepth = 0;
window.addEventListener('dragenter', (e) => { e.preventDefault(); dragDepth++; $('drop-overlay').hidden = false; });
window.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; $('drop-overlay').hidden = true; } });
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => {
  e.preventDefault(); dragDepth = 0; $('drop-overlay').hidden = true;
  loadFile(e.dataTransfer.files[0]);
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer?.setSize(window.innerWidth, window.innerHeight);
});

// ---------------------------------------------------------------- oclusión ambiental (N8AO)
let composer = null, aoPass = null;
(async () => {
  try {
    const { N8AOPass } = await import('n8ao');
    composer = new EffectComposer(renderer);
    aoPass = new N8AOPass(scene, camera, window.innerWidth, window.innerHeight);
    Object.assign(aoPass.configuration, { aoRadius: 0.9, distanceFalloff: 0.6, intensity: 2.5, halfRes: true, gammaCorrection: false, screenSpaceRadius: false });
    aoPass.setQualityMode('Medium');
    composer.addPass(aoPass);
    composer.addPass(new OutputPass());
  } catch (err) {
    console.warn('Sin oclusión ambiental:', err); composer = null; $('ao').checked = false; $('ao').disabled = true;
  }
})();
function render() {
  if (composer && $('ao').checked) composer.render(); else renderer.render(scene, camera);
}
$('ao-int').oninput = (e) => { $('ao-int-val').textContent = (+e.target.value).toFixed(1); if (aoPass) aoPass.configuration.intensity = +e.target.value; };

// ---------------------------------------------------------------- resolución (baja sola si va lento)
let resAuto = true, slowTime = 0, loadedAt = 0, aoLow = false;
function setRes(f) {
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2) * f);
  composer?.setPixelRatio(Math.min(window.devicePixelRatio, 2) * f);
  $('res').value = String(f);
}
$('res').onchange = (e) => { resAuto = false; setRes(+e.target.value); localStorage.setItem('visor:res', e.target.value); };
// Si elegiste una resolución a mano, se respeta siempre
if (localStorage.getItem('visor:res')) { resAuto = false; setRes(+localStorage.getItem('visor:res')); }
function autoRes(rawDt) {
  if (!resAuto || document.hidden || !modelRoot || performance.now() - loadedAt < 5000) return;
  slowTime = rawDt > 1 / 24 ? slowTime + rawDt : Math.max(0, slowTime - rawDt);
  if (slowTime > 2) {
    slowTime = 0;
    if (aoPass && !aoLow) { aoLow = true; aoPass.setQualityMode('Low'); toast('Va lento: oclusión en calidad baja'); return; }
    const cur = +$('res').value, next = cur > 0.75 ? 0.75 : null; // nunca baja de 75% sola (al 50% se ve pixelado)
    if (next) { setRes(next); toast(`Va lento: resolución al ${next * 100}% (Ajustes > Resolución)`); }
    else resAuto = false;
  }
}

// ---------------------------------------------------------------- bucle
const clock = new THREE.Clock();
function animate() {
  const rawDt = clock.getDelta();
  const dt = Math.min(rawDt, 0.05);
  autoRes(rawDt);
  if (state.playing) { state.hour = (state.hour + dt * 0.5) % 24; updateSun(); }
  updateDoors(dt);
  if (flight) updateFlight(dt);
  else if (state.mode === 'walk') { updateWalk(dt); updateAimHint(dt); }
  else orbit.update();
  fitShadow();
  updateIndoor(dt);
  if (envDirty) { updateSkyEnv(); envDirty = false; }
  render();
}
renderer.setAnimationLoop(animate);

// Exponer para depurar desde la consola
window.visor = { renderer, state, get fan() { return fan; }, openFanLight, closeFan, get lights() { return lights; }, get doors() { return doors; }, get matGroups() { return matGroups; }, setMode, scene, camera };

// ---------------------------------------------------------------- joystick (celular)
(function joystick() {
  const base = $('joy'), knob = $('joy-knob'); if (!base) return;
  let id = null, cx = 0, cy = 0;
  const R = 52;
  const move = (e) => {
    const dx = e.clientX - cx, dy = e.clientY - cy, d = Math.hypot(dx, dy) || 1, k = Math.min(1, R / d);
    knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
    joy.x = (dx * k) / R; joy.y = (dy * k) / R;
  };
  base.addEventListener('pointerdown', (e) => {
    id = e.pointerId; base.setPointerCapture(id);
    const r = base.getBoundingClientRect(); cx = r.left + r.width / 2; cy = r.top + r.height / 2;
    move(e); e.preventDefault();
  });
  base.addEventListener('pointermove', (e) => { if (e.pointerId === id) move(e); });
  const end = (e) => { if (e.pointerId !== id) return; id = null; joy.x = joy.y = 0; knob.style.transform = ''; };
  base.addEventListener('pointerup', end); base.addEventListener('pointercancel', end);
  $('btn-run').onclick = () => { joy.run = !joy.run; $('btn-run').classList.toggle('active', joy.run); };
  $('btn-jump').onclick = () => { keys.Space = true; setTimeout(() => (keys.Space = false), 120); };
  $('btn-use').onclick = () => { const it = interactOf(pickCenter(4)); if (it) doInteract(it); else toast('Apunta el centro a una puerta o lámpara'); };
})();
// En celular: sin oclusión ambiental y resolución menor de entrada (rinde mejor)
if (TOUCH && !localStorage.getItem('visor:res')) { $('ao').checked = false; setRes(0.75); }

updateHints();

// ?modelo=modelos/archivo.glb abre ese modelo directo (para compartir un link con un cliente)
// Liviana (19 MB, texturas 512) por defecto: la completa (49 MB) se cae en celulares y gráficas integradas
const ALTA = new URLSearchParams(location.search).get('calidad') === 'alta';
const MODELO_POR_DEFECTO = ALTA ? 'modelos/Casa_el_Trigal.glb' : 'modelos/Casa_el_Trigal_liviano.glb';
$('btn-calidad').textContent = ALTA ? 'Usar versión liviana (19 MB)' : 'Calidad alta (49 MB)';
$('btn-calidad').onclick = () => {
  const u = new URL(location.href);
  if (ALTA) u.searchParams.delete('calidad'); else u.searchParams.set('calidad', 'alta');
  u.searchParams.delete('modelo');
  location.href = u.toString();
};
const paramModelo = new URLSearchParams(location.search).get('modelo');
const urlModelo = paramModelo === 'demo' ? null : (paramModelo || MODELO_POR_DEFECTO);
if (urlModelo) {
  (async () => {
    loading(true, `Descargando ${urlModelo}…`);
    try {
      const r = await fetch(urlModelo);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      source = { kind: 'file', buf: await r.arrayBuffer(), name: urlModelo.split('/').pop() };
      await loadSource();
    } catch (err) {
      loading(false); toast(`No se pudo descargar ${urlModelo}: ${err.message}`, 5000);
      source = { kind: 'demo' }; loadSource();
    }
  })();
} else loadSource();
