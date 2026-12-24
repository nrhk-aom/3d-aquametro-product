import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createSharedParts, SHARED_GROUPS } from './parts/index.js';
import { VARIANTS } from './variants.js';
import { clipPlane, clipState, setClipping } from './parts/common.js';
import { createFluid } from './fluid.js';
import { CYCLE_VOLUME_L, TAU, G } from './kinematics.js';
import { setupAR } from './ar.js';
import { createStepper, createArrow, buildDisassemblyClip, disassemblyOrder } from './steps.js';
import { createRide } from './ride.js';
import { L, locale, localizePage } from './i18n.js';
import EN from './i18n/index-en.js';

localizePage(EN);

const isMobile = matchMedia('(max-width: 700px)').matches;

// ------------------------------------------------------------------ 描画の準備

const app = document.getElementById('app');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, isMobile ? 1.5 : 2));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.localClippingEnabled = true;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
app.appendChild(renderer.domElement);

const labelRenderer = new CSS2DRenderer();
labelRenderer.setSize(innerWidth, innerHeight);
labelRenderer.domElement.id = 'labels';
document.body.appendChild(labelRenderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x1a2230);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

const camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 1, 5000);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.minDistance = 40;
controls.maxDistance = 1400;

scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x3a3328, 0.8));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(120, 260, 160);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -200, right: 200, top: 200, bottom: -200, near: 10, far: 800 });
sun.shadow.bias = -0.0005;
scene.add(sun);

// 床（影を受けるだけ）
let grid;
{
  const g = new THREE.CircleGeometry(600, 64);
  g.rotateX(-Math.PI / 2);
  const floor = new THREE.Mesh(g, new THREE.ShadowMaterial({ opacity: 0.25 }));
  floor.position.y = G.bottomY - 1;
  floor.receiveShadow = true;
  scene.add(floor);
  grid = new THREE.PolarGridHelper(300, 12, 8, 64, 0x3a4a60, 0x2a3646);
  grid.position.y = G.bottomY - 0.9;
  scene.add(grid);
}

// ------------------------------------------------------------------ 部品と流れ

const model = new THREE.Group();
scene.add(model);
const fluid = createFluid();
model.add(fluid.group);

// 名前のラベル
const labels = [];
let showLabels = false;
function addLabel(p) {
  const div = document.createElement('div');
  div.className = 'label';
  div.textContent = p.estimate ? L(`${p.name}（推定）`, `${p.name} (est.)`) : p.name;
  div.addEventListener('click', () => select(p));
  const obj = new CSS2DObject(div);
  obj.position.copy(p.anchor);
  p.root.add(obj);
  obj.visible = showLabels;
  labels.push(obj);
}

const shared = createSharedParts();
for (const p of shared) if (p.defaultMode) p.setMode(p.defaultMode);
for (const p of shared) {
  model.add(p.root);
  addLabel(p);
}

// 機種ごとの表示部。はじめて選んだときに作る
const variantSets = new Map();
let variant = null;
let parts = shared;
let byId = {};
function registerPartsOf(v) {
  if (!variantSets.has(v.id)) {
    const group = new THREE.Group();
    const list = v.build();
    for (const p of list) {
      p.register = true;
      group.add(p.root);
      addLabel(p);
    }
    model.add(group);
    variantSets.set(v.id, { group, list });
  }
  return variantSets.get(v.id);
}

// ------------------------------------------------------------------ 状態

const state = {
  theta: 0.6,
  volume: 0,
  flow: 200, // L/h
  speed: 0.05,
  playing: true,
  step: 0,
  explode: 0,
  explodeTarget: 0,
};

// ------------------------------------------------------------------ 画面の部品

const $ = (id) => document.getElementById(id);

$('panel-toggle').addEventListener('click', () => $('panel').classList.toggle('open'));
if (isMobile) $('panel').classList.remove('open');

// 分解
const explodeInput = $('explode');
explodeInput.addEventListener('input', () => {
  stepper.stop();
  state.explodeTarget = explodeInput.value / 100;
});
const setExplode = (k) => {
  state.explodeTarget = k;
  explodeInput.value = k * 100;
};
$('btn-assemble').addEventListener('click', () => {
  stepper.stop();
  setExplode(0);
});
$('btn-explode').addEventListener('click', () => {
  stepper.stop();
  setExplode(1);
});

// 断面
const CLIP_AXES = {
  z: { normal: new THREE.Vector3(0, 0, -1), min: -55, max: 55, def: 0 },
  x: { normal: new THREE.Vector3(-1, 0, 0), min: -125, max: 125, def: 0 },
  y: { normal: new THREE.Vector3(0, -1, 0), min: G.bottomY - 3, max: 65, def: 10 },
};
let clipAxis = 'z';
const clipPos = $('clip-pos');
const chkClip = $('chk-clip');
function updateClipPlane() {
  const a = CLIP_AXES[clipAxis];
  clipPlane.normal.copy(a.normal);
  clipPlane.constant = Number(clipPos.value);
}
function setClipAxis(axis) {
  clipAxis = axis;
  const a = CLIP_AXES[axis];
  clipPos.min = a.min;
  clipPos.max = a.max;
  clipPos.value = a.def;
  for (const b of $('clip-axis').querySelectorAll('button')) b.classList.toggle('on', b.dataset.axis === axis);
  updateClipPlane();
}
function setClip(on) {
  chkClip.checked = on;
  setClipping(on);
}
chkClip.addEventListener('change', () => setClip(chkClip.checked));
clipPos.addEventListener('input', () => {
  updateClipPlane();
  if (!chkClip.checked) setClip(true);
});
for (const b of $('clip-axis').querySelectorAll('button'))
  b.addEventListener('click', () => {
    setClipAxis(b.dataset.axis);
    if (!chkClip.checked) setClip(true);
  });
setClipAxis('z');

// 動き
const flowInput = $('flow');
flowInput.addEventListener('input', () => {
  state.flow = Number(flowInput.value);
  $('flow-label').textContent = `${state.flow} L/h`;
});
$('speed').addEventListener('change', (e) => (state.speed = Number(e.target.value)));
const btnPlay = $('btn-play');
function setPlaying(on) {
  state.playing = on;
  btnPlay.textContent = on ? L('一時停止', 'Pause') : L('再生', 'Play');
}
btnPlay.addEventListener('click', () => setPlaying(!state.playing));
$('btn-step').addEventListener('click', () => {
  setPlaying(false);
  state.step += Math.PI / 4;
});
$('btn-reset-total').addEventListener('click', () => (state.volume = 0));

// 流れの表示
const bindCheck = (id, fn) => {
  const el = $(id);
  el.addEventListener('change', () => fn(el.checked));
  fn(el.checked);
};
bindCheck('chk-oil', (v) => (fluid.show.oil = v));
bindCheck('chk-pockets', (v) => (fluid.show.pockets = v));
bindCheck('chk-particles', (v) => (fluid.show.particles = v));
bindCheck('chk-labels', (v) => {
  showLabels = v;
  labels.forEach((l) => (l.visible = v));
});

// 部品リスト
const rows = new Map();
const MODES = [
  ['solid', L('表示', 'Show')],
  ['ghost', L('透明', 'Transparent')],
  ['hidden', L('隠す', 'Hide')],
];
function buildPartList(registerParts) {
  $('parts').textContent = '';
  rows.clear();
  const groups = [...SHARED_GROUPS, { name: L(`表示部（${variant.name}）`, `Register (${variant.name})`), ids: registerParts.map((p) => p.id) }];
  for (const g of groups) {
    const h = document.createElement('div');
    h.className = 'part-group';
    h.textContent = g.name;
    $('parts').appendChild(h);
    for (const id of g.ids) {
      const p = byId[id];
      const row = document.createElement('div');
      row.className = 'part-row';
      const name = document.createElement('span');
      name.className = 'name';
      name.textContent = p.name;
      if (p.estimate) {
        const est = document.createElement('em');
        est.className = 'est';
        est.textContent = L('推定', 'est.');
        name.appendChild(est);
      }
      name.addEventListener('click', () => reveal(p));
      const seg = document.createElement('div');
      seg.className = 'seg';
      const btns = {};
      for (const [m, label] of MODES) {
        const b = document.createElement('button');
        b.textContent = label;
        b.addEventListener('click', () => setMode(p, m));
        seg.appendChild(b);
        btns[m] = b;
      }
      row.append(name, seg);
      $('parts').appendChild(row);
      rows.set(p, { row, btns });
    }
  }
}

function setMode(p, m) {
  p.setMode(m);
  const r = rows.get(p);
  for (const [k, b] of Object.entries(r.btns)) b.classList.toggle('on', k === m);
}
// 「表示」に戻すときの状態。接続継手は写真の姿に合わせてはじめは隠す
const baseMode = (p) => p.defaultMode ?? 'solid';
const setModes = (fn) => parts.forEach((p) => setMode(p, fn(p)));
$('btn-all-solid').addEventListener('click', () => setModes(() => 'solid'));
$('btn-all-ghost').addEventListener('click', () => setModes(() => 'ghost'));
$('btn-compare').addEventListener('click', () => setCompare(!comparing));

// ------------------------------------------------------------------ 機種

const variantButtons = new Map();
for (const v of VARIANTS) {
  const b = document.createElement('button');
  b.textContent = v.name;
  b.addEventListener('click', () => {
    if (comparing) setCompare(false);
    useVariant(v.id);
    // 1 つずつ分解している途中なら、選んだ機種で手順をはじめからやり直す
    if (stepper.on) stepper.start();
    else showChanged();
  });
  $('variants').appendChild(b);
  variantButtons.set(v.id, b);
}

// 切り替えたときに、機種で変わる部品（表示部）へ寄って、ケースを透かして光らせる
let flashUntil = 0;
function showChanged() {
  setExplode(0);
  setClip(false);
  for (const p of parts) if (p.register) setMode(p, p.id === 'registerCase' ? 'ghost' : 'solid');
  if (byId.topLid) setMode(byId.topLid, 'ghost');
  flashUntil = performance.now() + 1800;
  flyTo([110, 150, 190], [10, 40, 0]);
}

// 全機種の表示部を並べて比べる
let comparing = false;
const tags = new Map();
function setCompare(on) {
  if (on) stepper.stop();
  comparing = on;
  $('btn-compare').textContent = on ? L('並べるのをやめる', 'Stop comparing') : L('全機種の表示部を並べて比べる', 'Compare the registers of all models side by side');
  $('btn-compare').classList.toggle('on', on);
  select(null);
  setExplode(0);
  setClip(false);
  for (const p of shared) p.root.visible = on ? false : p.mode !== 'hidden';
  fluid.group.visible = !on;
  VARIANTS.forEach((v, i) => {
    const set = registerPartsOf(v);
    if (!tags.has(v.id)) {
      const div = document.createElement('div');
      div.className = 'label tag';
      div.textContent = v.name;
      div.addEventListener('click', () => {
        setCompare(false);
        useVariant(v.id);
        showChanged();
      });
      const obj = new CSS2DObject(div);
      obj.position.set(0, 82, 0);
      set.group.add(obj);
      tags.set(v.id, obj);
    }
    const tag = tags.get(v.id);
    tag.visible = on;
    if (on) {
      set.group.visible = true;
      set.group.position.set(((i % 4) - 1.5) * 128, 0, (Math.floor(i / 4) - 0.5) * 150);
      for (const p of set.list) p.setMode(p.id === 'registerCase' ? 'ghost' : 'solid');
    } else {
      set.group.position.set(0, 0, 0);
      set.group.visible = variant && v.id === variant.id;
    }
  });
  if (on) flyTo([75, 420, 470], [75, 15, 10]);
  else if (variant) {
    useVariant(variant.id);
    VIEWS.overview();
  }
}

function useVariant(id) {
  const v = VARIANTS.find((x) => x.id === id) ?? VARIANTS[0];
  const keep = new Map(shared.map((p) => [p.id, p.mode]));
  variant = v;
  for (const [vid, set] of variantSets) set.group.visible = vid === v.id;
  const set = registerPartsOf(v);
  set.group.visible = true;
  parts = [...shared, ...set.list];
  byId = Object.fromEntries(parts.map((p) => [p.id, p]));
  if (selected && !parts.includes(selected)) select(null);
  buildPartList(set.list);
  for (const p of parts) setMode(p, keep.get(p.id) ?? baseMode(p));
  for (const [vid, b] of variantButtons) b.classList.toggle('on', vid === v.id);
  $('mode-label').textContent = L(`CONTOIL ${v.name}（DN 15）・回転ピストン式 油用流量計`, `CONTOIL ${v.name} (DN 15) · rotary piston oil meter`);
  const dl = $('variant-info');
  dl.textContent = '';
  for (const [k, val] of [
    [L('表示', 'Display'), v.kind],
    [L('精度', 'Accuracy'), v.accuracy],
    [L('出力', 'Outputs'), v.outputs],
    [L('電源', 'Power supply'), v.power],
  ]) {
    const dt = document.createElement('dt');
    dt.textContent = k;
    const dd = document.createElement('dd');
    dd.textContent = val;
    dl.append(dt, dd);
  }
  $('variant-note').textContent = v.note;
  $('variant-est').textContent = v.estimate;
  $('variant-est').hidden = !v.estimate;
  try {
    history.replaceState(null, '', `#${v.id}`);
  } catch {
    /* 使えなくても動く */
  }
}

// ------------------------------------------------------------------ 部品を選ぶ

let selected = null;
function select(p, focus = false) {
  if (selected) {
    // 分解の手順で今外している部品は光らせたままにする
    if (selected !== stepper.current) selected.setHighlight(false);
    rows.get(selected).row.classList.remove('selected');
  }
  selected = p;
  if (!p) {
    $('part-info').hidden = true;
    return;
  }
  p.setHighlight(true);
  rows.get(p).row.classList.add('selected');
  $('pi-name').textContent = p.name;
  $('pi-mat').textContent = L(`材質: ${p.material}`, `Material: ${p.material}`);
  $('pi-role').textContent = p.role;
  $('pi-est').hidden = !p.estimate;
  $('part-info').hidden = false;
  if (focus) focusOn(p);
}
// 中の部品を選んだときは、外側の部品を透かして見えるようにする
const SHELLS = ['housing', 'chamber', 'cover', 'coverScrews', 'smallGasket', 'bigGasket', 'topLid', 'lidScrews', 'registerCase'];
function reveal(p) {
  stepper.stop();
  setExplode(0);
  for (const id of SHELLS) if (byId[id] && id !== p.id && byId[id].mode === 'solid') setMode(byId[id], 'ghost');
  if (p.mode !== 'solid') setMode(p, 'solid');
  select(p, true);
}

$('part-info-close').addEventListener('click', () => select(null));
$('pi-solo').addEventListener('click', () => {
  if (!selected) return;
  setModes((p) => (p === selected ? 'solid' : 'hidden'));
  focusOn(selected);
});
$('pi-ghost').addEventListener('click', () => selected && setMode(selected, 'ghost'));
$('pi-hide').addEventListener('click', () => selected && setMode(selected, 'hidden'));

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let downAt = null;
renderer.domElement.addEventListener('pointerdown', (e) => (downAt = [e.clientX, e.clientY]));
renderer.domElement.addEventListener('pointerup', (e) => {
  if (ride.riding || !downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 5) return;
  pointer.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  raycaster.setFromCamera(pointer, camera);
  const meshes = parts.filter((p) => p.mode === 'solid').flatMap((p) => p.meshes);
  const hit = raycaster
    .intersectObjects(meshes, false)
    .find((h) => !(clipState.on && h.object.userData.part.clip && clipPlane.distanceToPoint(h.point) < 0));
  select(hit ? hit.object.userData.part : null);
});

// ------------------------------------------------------------------ 視点

const tween = { t: 1, from: null, to: null };
function flyTo(pos, target, { fit: autoFit = true } = {}) {
  tween.from = { pos: camera.position.clone(), target: controls.target.clone() };
  const t = new THREE.Vector3(...target);
  // 縦長の画面（スマホ）では引いて全体が入るようにする
  const fit = autoFit ? Math.max(1, 1.15 / camera.aspect) : 1;
  tween.to = { pos: new THREE.Vector3(...pos).sub(t).multiplyScalar(fit).add(t), target: t };
  tween.t = 0;
}
function focusOn(p) {
  const box = new THREE.Box3().setFromObject(p.root);
  if (box.isEmpty()) return;
  const c = box.getCenter(new THREE.Vector3());
  const r = Math.max(30, box.getSize(new THREE.Vector3()).length());
  const dir = camera.position.clone().sub(controls.target).normalize();
  flyTo(c.clone().addScaledVector(dir, r * 2.2).toArray(), c.toArray());
}

const VIEWS = {
  overview() {
    if (comparing) setCompare(false);
    setExplode(0);
    setClip(false);
    setModes(baseMode);
    flyTo([230, 160, 280], [25, -5, 0]);
  },
  top() {
    setExplode(0);
    setClip(false);
    const hide = new Set(['cover', 'coverScrews', 'driveMagnet', 'bigGasket', 'topLid', 'lidScrews']);
    setModes((p) => (hide.has(p.id) || p.register ? 'hidden' : p.id === 'housing' ? 'ghost' : baseMode(p)));
    flyTo([28, 175, 55], [28, 8, -4]);
  },
  section() {
    setExplode(0);
    setModes(baseMode);
    setClipAxis('z');
    setClip(true);
    flyTo([100, 90, 250], [25, -2, 0]);
  },
  exploded() {
    setClip(false);
    setModes(baseMode);
    setExplode(1);
    flyTo([460, 360, 600], [40, 140, 0]);
  },
  flow() {
    setExplode(0);
    setClip(false);
    const ghost = new Set(['housing', 'chamber', 'cover', 'topLid', 'registerCase', 'bigGasket', 'smallGasket', 'lidScrews', 'coverScrews']);
    setModes((p) => (ghost.has(p.id) ? 'ghost' : baseMode(p)));
    flyTo([160, 160, 220], [20, -5, 0]);
  },
  reset() {
    VIEWS.overview();
    select(null);
    state.flow = 200;
    flowInput.value = 200;
    $('flow-label').textContent = '200 L/h';
    setPlaying(true);
  },
};
for (const b of document.querySelectorAll('[data-view]'))
  b.addEventListener('click', () => {
    stepper.stop();
    if (comparing) setCompare(false);
    VIEWS[b.dataset.view]();
  });

// 1 つずつ分解する。AR の間は外す部品の上に矢印を出す
const stepArrow = createArrow();
model.add(stepArrow);
const stepper = createStepper({
  arrow: stepArrow,
  isAR: () => ar.xr,
  camera,
  getParts: () => parts,
  getVariant: () => variant,
  setMode,
  baseMode,
  flyTo,
  onStart() {
    if (comparing) setCompare(false);
    select(null);
    flashUntil = 0;
    for (const p of parts) if (p.register) p.setHighlight(false);
    setExplode(0);
    setClip(false);
    setModes(baseMode);
    if (isMobile) $('panel').classList.remove('open');
    queueMicrotask(updateXrSteps);
  },
  onStop: () => updateXrSteps(),
});
$('btn-steps').addEventListener('click', () => stepper.start());

// 油の粒になって中を通る
const ride = createRide({
  scene,
  model,
  camera,
  controls,
  fluid,
  state,
  housing: () => byId.housing,
  canvas: renderer.domElement,
  onStart() {
    stepper.stop();
    if (comparing) setCompare(false);
    select(null);
    flashUntil = 0;
    for (const p of parts) if (p.register) p.setHighlight(false);
    setClip(false);
    setModes(baseMode);
    setExplode(0);
    state.explode = 0;
    tween.t = 1;
  },
  // 出口から出たら、振り返って全体を見る
  onArrive() {
    controls.target.set(G.pipeEnd, G.pipeY, 0);
    VIEWS.overview();
  },
  onStop(early) {
    if (!early) return;
    // 途中でやめたときは、壁を突き抜けて見えないように、すぐに外へ戻る
    VIEWS.overview();
    tween.t = 0.999;
  },
});
$('btn-ride').addEventListener('click', () => ride.start());

camera.position.set(230, 160, 280);
controls.target.set(25, -5, 0);
useVariant(decodeURIComponent(location.hash.slice(1)) || 'VZO');
VIEWS.overview();
tween.t = 0.999;

// ------------------------------------------------------------------ 毎フレーム

const timer = new THREE.Timer();
timer.connect(document);
const fmt = (n, d) => n.toLocaleString(locale, { minimumFractionDigits: d, maximumFractionDigits: d });

function frame(time, xrFrame) {
  timer.update(time);
  ar.update(xrFrame);
  const dt = Math.max(0, Math.min(timer.getDelta(), 0.05));

  // ピストンの回転: 1 回転 = CYCLE_VOLUME_L
  const rps = state.flow / 3600 / CYCLE_VOLUME_L;
  let dTheta = 0;
  if (ride.riding) dTheta = ride.advance(dt);
  else if (state.playing) dTheta = rps * state.speed * TAU * dt;
  else if (state.step > 0) {
    dTheta = Math.min(state.step, dt * 2.5);
    state.step -= dTheta;
  }
  state.theta += dTheta;
  state.volume += (dTheta / TAU) * CYCLE_VOLUME_L;

  state.explode += (state.explodeTarget - state.explode) * Math.min(1, dt * 5);
  if (Math.abs(state.explodeTarget - state.explode) < 1e-4) state.explode = state.explodeTarget;
  stepper.update(dt);
  let lifted = 0;
  for (const p of parts) {
    const k = Math.max(state.explode, stepper.lift(p));
    if (p.id !== 'couplings') lifted = Math.max(lifted, k);
    p.setExplode(k);
    p.update(state);
  }
  if (comparing) for (const { list } of variantSets.values()) for (const p of list) if (!parts.includes(p)) p.update(state);
  // 切り替えた直後は、変わった部品を点滅させる
  if (flashUntil) {
    const now = performance.now();
    const on = now < flashUntil && Math.floor((flashUntil - now) / 300) % 2 === 0;
    for (const p of parts) if (p.register && p !== selected) p.setHighlight(on);
    if (now >= flashUntil) flashUntil = 0;
  }
  fluid.update(state.theta, byId.chamber.root.position, lifted);

  // WebXR の間は端末の動きが視点になる
  if (ride.riding) ride.update(dt);
  else if (!ar.xr) {
    if (tween.t < 1) {
      tween.t = Math.min(1, tween.t + dt / 0.9);
      const k = 1 - (1 - tween.t) ** 3;
      camera.position.lerpVectors(tween.from.pos, tween.to.pos, k);
      controls.target.lerpVectors(tween.from.target, tween.to.target, k);
    }
    controls.update();
  }

  $('ro-flow').textContent = `${fmt(state.flow, 0)} L/h`;
  $('ro-rps').textContent = L(`${fmt(rps, 2)} 回/秒`, `${fmt(rps, 2)} rev/s`);
  $('ro-speed').textContent = state.playing ? L(`${fmt(rps * state.speed, 2)} 回/秒`, `${fmt(rps * state.speed, 2)} rev/s`) : L('停止中', 'Paused');
  $('ro-total').textContent = `${fmt(state.volume, 3)} L`;

  renderer.render(scene, camera);
  labelRenderer.render(scene, camera);
}

// カメラの映像に重ねる（AR）
// AR（WebXR）の上の帯に、1 つずつ分解するボタンを足す
const xrSteps = document.createElement('button');
xrSteps.type = 'button';
function updateXrSteps() {
  xrSteps.textContent = stepper.on ? L('分解をやめる', 'Stop steps') : L('1 つずつ分解', 'Step by step');
  xrSteps.classList.toggle('on', stepper.on);
}
xrSteps.addEventListener('click', () => (stepper.on ? stepper.stop() : stepper.start()));
updateXrSteps();
const ar = setupAR({
  renderer,
  scene,
  camera,
  floorY: G.bottomY - 1,
  hideInAR: [grid],
  clipPlanes: [clipPlane],
  center: new THREE.Vector3(0, 0, 0),
  tools: [xrSteps],
  // 分解の手順の間は、置き直す目印を出さない（部品が見えにくくなるので）
  hideReticle: () => stepper.on,
  onLeave: () => stepper.refresh(),
});

// 分解の手順の中から AR を始める
// - Android など（WebXR）: 今の手順のまま机に置いて、AR の中で「次へ」「前へ」を続ける
// - iPhone・iPad（Quick Look）: 上から順に外していく通しのアニメーションを、実物大で机に置く
const stAr = $('st-ar');
const stArLabel = stAr.querySelector('span');
const ST_QL = L('分解の流れを机の上で見る（AR）', 'Watch the disassembly on your table (AR)');
function updateStAr() {
  if (ar.quickLook) {
    stAr.hidden = false;
    stArLabel.textContent = ST_QL;
  } else if (ar.xrSupported) {
    stAr.hidden = false;
    stArLabel.textContent = L('AR で机に置いて続ける', 'Continue in AR on your table');
  } else stAr.hidden = true;
}
ar.onSupport(updateStAr);
updateStAr();
// 書き出す間だけ、手順で透かした部品を元に戻し、流れの表示を隠す
function stepsExport() {
  let keep = [];
  let fluidShown = true;
  let arrowShown = false;
  return {
    prepare() {
      keep = parts.map((p) => [p, p.mode]);
      for (const p of parts) if (p.mode === 'ghost') p.setMode(baseMode(p));
      for (const p of parts) p.setHighlight(false);
      fluidShown = fluid.group.visible;
      fluid.group.visible = false;
      arrowShown = stepArrow.visible;
      stepArrow.visible = true;
      return { animations: [buildDisassemblyClip(disassemblyOrder(parts), stepArrow)] };
    },
    restore() {
      for (const [p, m] of keep) p.setMode(m);
      stepper.current?.setHighlight(true);
      fluid.group.visible = fluidShown;
      stepArrow.visible = arrowShown;
    },
  };
}
if (ar.quickLook) ar.bindQuickLook(stAr, stArLabel, ST_QL, stepsExport);
else
  stAr.addEventListener('click', () => {
    if (ar.xrSupported) ar.startXR();
  });
renderer.setAnimationLoop(frame);

addEventListener('resize', () => {
  if (renderer.xr.isPresenting) return;
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  labelRenderer.setSize(innerWidth, innerHeight);
});

// 確認用
window.__contoil = { ar, ride, stepper, stepsExport, stepArrow, camera, controls, setCompare, showChanged, state, get parts() { return byId; }, VIEWS, setClipAxis, setClip, setMode, select, useVariant };
