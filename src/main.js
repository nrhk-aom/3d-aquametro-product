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
import { animated, buildMotion } from './motion.js';
import { qrSvg } from './qr.js';
import { createTour } from './tour.js';
import { createStepper, createArrow, buildDisassemblyClip, disassemblyOrder } from './steps.js';
import { createRide } from './ride.js';
import { createBreaker } from './breaker.js';
import { createPuzzle } from './puzzle.js';
import { createRepair } from './repair.js';
import { fitView } from './view-fit.js';
import { L, lang, locale, localizePage } from './i18n.js';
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
controls.maxDistance = 2200;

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
const fmt = (n, d) => n.toLocaleString(locale, { minimumFractionDigits: d, maximumFractionDigits: d });

// 右上のタブと引き出し。閉じるときは null
const TAB_TITLES = {
  model: L('機種', 'Model'),
  parts: L('部品の表示', 'Parts'),
  howto: L('流量を測るしくみ', 'How it measures flow'),
  ar: L('AR（カメラに重ねて見る）', 'AR (view through your camera)'),
};
let openTab = null;
function setTab(tab) {
  openTab = tab;
  $('panel').classList.toggle('open', !!tab);
  document.body.classList.toggle('panel-open', !!tab);
  for (const b of document.querySelectorAll('#tabs button')) {
    b.classList.toggle('on', b.dataset.tab === tab);
    b.setAttribute('aria-expanded', String(b.dataset.tab === tab));
  }
  if (!tab) return;
  $('panel-title').textContent = TAB_TITLES[tab];
  for (const el of document.querySelectorAll('[data-pane]')) el.hidden = el.dataset.pane !== tab;
  document.querySelector('.panel-body').scrollTop = 0;
  setReadoutOpen(false);
}
for (const b of document.querySelectorAll('#tabs button')) b.addEventListener('click', () => setTab(openTab === b.dataset.tab ? null : b.dataset.tab));
function closePanel() {
  const b = document.querySelector(`#tabs [data-tab="${openTab}"]`);
  setTab(null);
  b?.focus({ preventScroll: true });
}
$('panel-close').addEventListener('click', closePanel);
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && openTab && !stepper.on && !ride.riding && !puzzle.on && !repair.on) closePanel();
});

// 狭い画面では、流量・速さの操作を 1 行に畳んでおく
function setReadoutOpen(on) {
  $('readout').classList.toggle('open', on);
  $('ro-more').setAttribute('aria-expanded', String(on));
}
$('ro-more').addEventListener('click', () => {
  const on = !$('readout').classList.contains('open');
  if (on) setTab(null);
  setReadoutOpen(on);
});

// 今の見方。下のボタンの色と、その見方で使う操作・色の説明を合わせる。'' はどれでもないとき
let view = '';
function setView(v) {
  if (v !== 'break' && breaker.on) {
    breaker.stop();
    updateMini();
  }
  view = v;
  document.body.dataset.mode = v;
  for (const b of document.querySelectorAll('#dock [data-view]')) {
    b.classList.toggle('on', b.dataset.view === v);
    b.setAttribute('aria-pressed', String(b.dataset.view === v));
  }
  $('legend').hidden = !['section', 'flow', 'top'].includes(v);
  if (v !== 'overview') $('tip').hidden = true;
}

// 回し方の案内。はじめて触るまで出す
// 狭い画面で折り返すときに語句の途中で切れないように、語句ごとに分けて入れる
const tipParts = matchMedia('(pointer: coarse)').matches
  ? L('指で回す・|2 本指で拡大・|部品を押すと説明', 'Drag to turn · |pinch to zoom · |tap a part')
  : L('ドラッグで回す・|ホイールで拡大・|右ドラッグで移動・|部品を押すと説明', 'Drag to turn · |scroll to zoom · |right-drag to move · |click a part for details');
$('tip').append(
  ...tipParts.split('|').flatMap((t) => {
    const span = document.createElement('span');
    span.textContent = t.trimEnd();
    return [span, t.endsWith(' ') ? ' ' : document.createElement('wbr')];
  }),
);
$('tip').hidden = false;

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
  document.body.classList.toggle('clip-on', on);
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
  updateMini();
});
$('speed').addEventListener('change', (e) => {
  state.speed = Number(e.target.value);
  updateMini();
});
// 網が詰まって流れが減っているときは「設定した流量 → 実際の流量」
function flowText() {
  const q = breaker.flow();
  return q < state.flow ? `${fmt(state.flow, 0)} → ${fmt(q, 0)} L/h` : `${fmt(state.flow, 0)} L/h`;
}
function updateMini() {
  $('ro-mini').textContent = `${fmt(breaker.flow(), 0)} L/h・${$('speed').selectedOptions[0].textContent}`; // i18n-ignore: 選択肢の文字は訳してある
}
const btnPlay = $('btn-play');
function setPlaying(on) {
  state.playing = on;
  btnPlay.textContent = on ? L('一時停止', 'Pause') : L('再生', 'Play');
  btnPlay.classList.toggle('paused', !on);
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
  ['ghost', L('透かす', 'Ghost')],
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
$('btn-compare-end').addEventListener('click', () => setCompare(false));
$('btn-reset-view').addEventListener('click', () => {
  stepper.stop();
  if (comparing) setCompare(false);
  for (const id of ['chk-oil', 'chk-pockets', 'chk-particles', 'chk-labels']) {
    $(id).checked = id !== 'chk-labels';
    $(id).dispatchEvent(new Event('change'));
  }
  VIEWS.reset();
});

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
    else if (breaker.on) breaker.refresh();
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
  setView('');
  const box = boxOf(parts.filter((p) => p.register));
  box.min.y -= 25;
  frameView(box, [100, 110, 190]);
}

// 全機種の表示部を並べて比べる
let comparing = false;
const tags = new Map();
function setCompare(on) {
  if (on) stepper.stop();
  comparing = on;
  document.body.classList.toggle('comparing', on);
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
  if (on) {
    setView('');
    if (small.matches) setTab(null);
    frameView(new THREE.Box3(new THREE.Vector3(-250, 10, -130), new THREE.Vector3(250, 85, 130)), [0, 405, 460], { pad: 1.05 });
  } else if (variant) {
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
  $('mode-label').textContent = L(`油の量を測る機械・${v.name}（回転ピストン式）`, `Measures how much oil flows · ${v.name} (rotary piston)`);
  $('tab-model').textContent = v.name;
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
  document.body.classList.toggle('part-selected', !!p);
  layout.dirty = true;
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
  if (view === 'overview' || view === 'exploded') setView('');
  if (small.matches) setTab(null);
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
  if (ride.riding || puzzle.on || repair.on || tour.on || !downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 5) return;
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
function startTween(pos, target) {
  tween.from = { pos: camera.position.clone(), target: controls.target.clone() };
  tween.to = { pos, target };
  tween.t = 0;
}
// 位置を直接決めて動かす（分解の手順。メニューをよけるのは手順の側でする）
function flyTo(pos, target) {
  framing = null;
  startTween(new THREE.Vector3(...pos), new THREE.Vector3(...target));
}

// 見せたい範囲を、メニューに隠れない場所に収める。場所はメニューが並び終わってから測るので、
// 次のフレームで動かしはじめる。自分で回すまでは、画面の向きや引き出しが変わったら合わせ直す
let framing = null;
function frameView(box, dir, { pad = 1.15, min = 0, jump = false } = {}) {
  if (box.isEmpty()) return;
  framing = { box, dir: dir.isVector3 ? dir : new THREE.Vector3(...dir), pad, min, jump, fresh: true };
  layout.dirty = true;
}
controls.addEventListener('start', () => {
  if (framing && !framing.fresh) framing = null;
  $('tip').hidden = true;
  tour.touched();
});

// 部品を合わせた箱（k = 0 は組み立てた位置、1 は分解した位置）
function boxOf(list, k = 0) {
  const box = new THREE.Box3();
  for (const p of list) {
    if (p.mode === 'hidden') continue;
    const b = new THREE.Box3().setFromObject(p.root);
    if (!b.isEmpty()) box.union(b.translate(p.explode.clone().multiplyScalar(k).sub(p.root.position)));
  }
  return box;
}
function focusOn(p) {
  const box = boxOf([p]);
  const r = Math.max(30, box.getSize(new THREE.Vector3()).length());
  frameView(box, camera.position.clone().sub(controls.target), { pad: 1.6, min: r * 1.6 });
}

// メニューに隠れない場所を測る
const small = matchMedia('(max-width: 700px), (max-height: 480px)');
const narrow = matchMedia('(max-width: 700px)');
const low = matchMedia('(min-width: 560px) and (max-height: 480px)');
const layout = { dirty: true, free: { l: 0, t: 0, r: innerWidth, b: innerHeight }, x: 0, y: 0 };
new MutationObserver(() => (layout.dirty = true)).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class', 'hidden', 'data-mode'] });
const shift = { x: 0, y: 0 };
function measureFree() {
  const W = innerWidth;
  const H = innerHeight;
  const free = { l: 0, t: 0, r: W, b: H };
  // 分解の手順・油の目線・AR では、画面の全体を使う
  if (stepper.on || ride.riding || ar.mode) return free;
  const rect = (id) => {
    const q = $(id).getBoundingClientRect();
    return q.height ? q : null;
  };
  const top = (id) => (free.t = Math.max(free.t, rect(id)?.bottom ?? 0));
  const bottom = (id) => (free.b = Math.min(free.b, rect(id)?.top ?? H));
  const quiz = puzzle.on ? 'puzzle' : repair.on ? 'repair' : null;
  if (quiz) {
    // 低い画面では左、ほかでは下に出る
    if (low.matches) free.l = rect(quiz).right;
    else bottom(quiz);
    if (narrow.matches) top('title');
    return free;
  }
  if (tour.on) {
    top('tabs');
    if (low.matches) {
      free.l = rect('tour').right;
      top('break-card');
    } else {
      bottom('tour');
      if (narrow.matches) {
        top('title');
        top('break-card');
      } else free.l = (view === 'exploded' ? rect('title') : rect('break-card'))?.right ?? 0; // 分解では、左に名札を出す
    }
    return free;
  }
  top('tabs');
  bottom('dock');
  if (low.matches) free.l = rect('tour')?.right ?? 0;
  else bottom('tour');
  bottom('ctx');
  if (narrow.matches) {
    top('legend');
    top('break-card');
    for (const id of ['readout', 'panel', 'part-info']) bottom(id);
  } else {
    free.r = Math.min(free.r, rect('panel')?.left ?? W);
    if (small.matches) free.l = Math.max(free.l, rect('legend')?.right ?? 0);
    free.l = Math.max(free.l, rect('break-card')?.right ?? 0);
    if (small.matches || openTab) free.l = Math.max(free.l, rect('part-info')?.right ?? 0);
  }
  return free;
}
function updateLayout(dt) {
  if (layout.dirty) {
    layout.dirty = false;
    const free = measureFree();
    const moved = Object.keys(free).some((k) => Math.abs(free[k] - layout.free[k]) > 1);
    layout.free = free;
    layout.x = innerWidth / 2 - (free.l + free.r) / 2;
    layout.y = innerHeight / 2 - (free.t + free.b) / 2;
    if (framing && (moved || framing.fresh)) {
      const { pos, target } = fitView({ ...framing, free, height: innerHeight, fov: camera.fov });
      startTween(pos, target);
      if (framing.jump) {
        tween.t = 0.999;
        Object.assign(shift, { x: layout.x, y: layout.y });
        layout.applied = null;
      }
      framing.fresh = framing.jump = false;
    }
  }
  const full = stepper.on || ride.riding || ar.mode;
  if (ride.riding || ar.mode) shift.x = shift.y = 0;
  else {
    const k = Math.min(1, dt * 6);
    for (const a of ['x', 'y']) {
      shift[a] += (layout[a] - shift[a]) * k;
      if (Math.abs(layout[a] - shift[a]) < 0.5) shift[a] = layout[a];
    }
  }
  const key = [shift.x, shift.y, innerWidth, innerHeight, full].join();
  if (key === layout.applied) return;
  layout.applied = key;
  if (shift.x || shift.y) camera.setViewOffset(innerWidth, innerHeight, shift.x, shift.y, innerWidth, innerHeight);
  else camera.clearViewOffset();
}

// 真上から: ふたと表示部を外して、計量室の中を見せる
const TOP_HIDE = new Set(['cover', 'coverScrews', 'driveMagnet', 'bigGasket', 'topLid', 'lidScrews']);
const topMode = (p) => (TOP_HIDE.has(p.id) || p.register ? 'hidden' : p.id === 'housing' ? 'ghost' : baseMode(p));

const VIEWS = {
  overview() {
    if (comparing) setCompare(false);
    setView('overview');
    setExplode(0);
    setClip(false);
    setModes(baseMode);
    frameView(boxOf(parts), [205, 165, 280], { pad: 1.1 });
  },
  top(name = 'top') {
    setView(name);
    setExplode(0);
    setClip(false);
    setModes(topMode);
    frameView(boxOf([byId.chamber]), [0, 167, 59], { pad: 1.45 });
  },
  section(name = 'section') {
    setView(name);
    setExplode(0);
    setModes(baseMode);
    setClipAxis('z');
    setClip(true);
    frameView(boxOf(parts), [75, 92, 250], { pad: 1.02 });
  },
  exploded() {
    setView('exploded');
    setClip(false);
    setModes(baseMode);
    setExplode(1);
    frameView(boxOf(parts, 1), [420, 220, 600], { pad: 1.05 });
  },
  flow(name = 'flow') {
    setView(name);
    setExplode(0);
    setClip(false);
    const ghost = new Set(['housing', 'chamber', 'cover', 'topLid', 'registerCase', 'bigGasket', 'smallGasket', 'lidScrews', 'coverScrews']);
    setModes((p) => (ghost.has(p.id) ? 'ghost' : baseMode(p)));
    frameView(boxOf(parts), [140, 165, 220], { pad: 1.02 });
  },
  break() {
    if (comparing) setCompare(false);
    select(null);
    setPlaying(true);
    breaker.start();
  },
  reset() {
    VIEWS.overview();
    select(null);
    state.flow = 200;
    flowInput.value = 200;
    updateMini();
    setPlaying(true);
  },
};
for (const b of document.querySelectorAll('[data-view]'))
  b.addEventListener('click', () => {
    stepper.stop();
    if (comparing) setCompare(false);
    if (narrow.matches) setTab(null);
    VIEWS[b.dataset.view]();
  });

// 壊してみる: 症状ごとに、悪い所が見える見方にして寄る
const breaker = createBreaker({
  model,
  state,
  fluid,
  onPick(kind) {
    updateMini();
    if (kind === 'wear') VIEWS.top('break');
    else if (kind === 'clog') {
      VIEWS.section('break');
      frameView(new THREE.Box3(new THREE.Vector3(-84, G.bottomY, -40), new THREE.Vector3(50, 58, 0)), [45, 70, 250], { pad: 1.02 });
    } else {
      VIEWS.flow('break');
      if (kind === 'magnet') frameView(new THREE.Box3(new THREE.Vector3(-52, -5, -40), new THREE.Vector3(52, 60, 40)), [90, 75, 220], { pad: 1.02 });
    }
  },
});
$('brk-level').addEventListener('input', updateMini);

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
    setView('');
    if (small.matches) setTab(null);
    queueMicrotask(updateXrSteps);
  },
  // 組み立て直して全体に戻る。別の見方に移るときは、続けて呼ぶ側の視点で上書きされる
  onStop() {
    updateXrSteps();
    if (!ar.xr) VIEWS.overview();
  },
});
$('btn-steps').addEventListener('click', () => stepper.start());

// 組み立てパズルと修理モードを始める前に、ほかの見方を片付ける
function clearStage() {
  stepper.stop();
  if (comparing) setCompare(false);
  select(null);
  setTab(null);
  setView('');
  flashUntil = 0;
  for (const p of parts) if (p.register) p.setHighlight(false);
  setClip(false);
  setExplode(0);
  state.explode = 0;
}

// 組み立てパズル
const puzzle = createPuzzle({
  model,
  state,
  fluid,
  getParts: () => parts,
  getById: () => byId,
  setMode,
  setPlaying,
  frameView,
  // 完成したら、外側を透かして油の流れを見せる
  showInside: () => VIEWS.flow(''),
  onStart: clearStage,
  onStop: () => VIEWS.overview(),
  onBreak: () => VIEWS.break(),
});
$('btn-puzzle').addEventListener('click', () => puzzle.start());

// 修理モード: 悪い所を当てて、直して、読みがそろうのを確かめる
const repair = createRepair({
  model,
  state,
  fluid,
  breaker,
  getParts: () => parts,
  getById: () => byId,
  setMode,
  setPlaying,
  frameView,
  showOutside: () => VIEWS.overview(),
  showInside: () => VIEWS.flow(''),
  onStart: clearStage,
});
$('btn-repair').addEventListener('click', () => repair.start());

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
    setTab(null);
    setView('');
    framing = null;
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
    framing.jump = true;
  },
});
$('btn-ride').addEventListener('click', () => ride.start());

// 初回の案内
const tour = createTour({
  model,
  getPart: (id) => byId[id],
  boxOf: (id) => boxOf([byId[id]], 1),
  onStart() {
    clearStage();
    // 数字の出ない機種（DFM）では説明と合わないので、基本の機種で見せる
    if (!byId.counter && !byId.display) useVariant('VZO');
    setPlaying(true);
  },
  showStep(name) {
    if (name === 'break') breaker.demo('wear');
    else VIEWS[name]();
  },
  go: {
    ride: () => ride.start(),
    puzzle: () => puzzle.start(),
    repair: () => repair.start(),
    ar: () => setTab('ar'),
  },
});

updateMini();
useVariant(decodeURIComponent(location.hash.slice(1)) || 'VZO');
VIEWS.overview();
framing.jump = true;

// ------------------------------------------------------------------ 毎フレーム

const timer = new THREE.Timer();
timer.connect(document);

function frame(time, xrFrame) {
  timer.update(time);
  ar.update(xrFrame);
  const dt = Math.max(0, Math.min(timer.getDelta(), 0.05));

  // ピストンの回転: 1 回転 = CYCLE_VOLUME_L
  const rps = breaker.pistonFlow() / 3600 / CYCLE_VOLUME_L;
  let dTheta = 0;
  if (ride.riding) dTheta = ride.advance(dt);
  else if (state.playing) dTheta = rps * state.speed * TAU * dt;
  else if (state.step > 0) {
    dTheta = Math.min(state.step, dt * 2.5);
    state.step -= dTheta;
  }
  state.theta += dTheta;
  state.volume += breaker.advance(dTheta, (dTheta / TAU) * CYCLE_VOLUME_L);

  state.explode += (state.explodeTarget - state.explode) * Math.min(1, dt * 5);
  if (Math.abs(state.explodeTarget - state.explode) < 1e-4) state.explode = state.explodeTarget;
  stepper.update(dt);
  puzzle.update(dt);
  repair.update(dt);
  let lifted = 0;
  const registerState = breaker.registerState();
  for (const p of parts) {
    const k = Math.max(state.explode, stepper.lift(p), puzzle.lift(p), repair.lift(p));
    if (p.id !== 'couplings') lifted = Math.max(lifted, k);
    p.setExplode(k);
    p.update(p.register ? registerState : state);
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
  breaker.update();

  updateLayout(dt);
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

  $('ro-flow').textContent = flowText();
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
  onLeave: () => stepper.refresh(),
  // 中が見えているときは、動いたまま置く
  quickLookOptions: () => (!stepper.on && !comparing && state.explode < 0.02 && animated(parts) ? motionExport() : {}),
});
$('ar-slot').append($('ar-btns'));
// AR が始まったら、机の上のモデルが見えるように引き出しを閉じる
$('ar-btn').addEventListener('click', () => {
  if (small.matches) setTab(null);
});

// iPhone・iPad: ピストンと油が動いたまま、机に置く。書き出す間だけ、動きの物を足して区画の表示を隠す
function motionExport(look) {
  let keep = [];
  let group = null;
  return {
    prepare() {
      if (look) {
        keep = parts.map((p) => [p, p.mode]);
        for (const p of parts) p.setMode(look(p));
      }
      const m = buildMotion({ parts, fluid, state });
      group = m.group;
      model.add(group);
      fluid.pockets.visible = false;
      return { animations: [m.clip] };
    },
    restore() {
      group.removeFromParent();
      group.traverse((o) => o.geometry?.dispose());
      for (const [p, m] of keep) p.setMode(m);
    },
  };
}
if (ar.quickLook) {
  const text = L('中が動く流量計を机に置く', 'Place it with the inside moving');
  const btn = $('ar-ql').cloneNode(true);
  btn.id = 'ar-ql-inside';
  btn.hidden = false;
  const label = btn.querySelector('span');
  label.textContent = text;
  $('ar-ql').before(btn);
  ar.bindQuickLook(btn, label, text, () => {
    if (stepper.on) stepper.stop();
    if (comparing) setCompare(false);
    setExplode(0);
    state.explode = 0;
    for (const p of parts) p.setExplode(0);
    return motionExport(topMode);
  });
}
// パソコン: スマホで続きを開くための QR コード
const drawQr = () => {
  const url = new URL(location.href);
  url.search = `?lang=${lang}&ar`;
  url.hash = variant.id;
  $('ar-qr-code').innerHTML = qrSvg(url.href);
};
if (!ar.quickLook && matchMedia('(hover: hover) and (pointer: fine)').matches) {
  ar.onSupport((ok) => ($('ar-qr').hidden = ok));
  $('ar-qr').hidden = false;
  for (const b of document.querySelectorAll('#tabs [data-tab=ar]')) b.addEventListener('click', drawQr);
  $('variants').addEventListener('click', drawQr);
}
// QR コードから来たときは、すぐ始められるように AR の引き出しを開いておく
if (new URLSearchParams(location.search).has('ar')) setTab('ar');
else tour.greet();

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
  layout.dirty = true;
});

// 確認用
window.__contoil = { layout, setTab, ar, ride, breaker, puzzle, repair, tour, stepper, stepsExport, stepArrow, camera, controls, setCompare, showChanged, state, get parts() { return byId; }, VIEWS, setClipAxis, setClip, setMode, select, useVariant };
