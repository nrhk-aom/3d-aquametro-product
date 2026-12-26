import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createRotary } from './rotary.js';
import { createImpeller } from './impeller.js';
import { createCoriolis, DT_PER_KGH } from './coriolis.js';
import { LIQUIDS, TAU } from './liquids.js';
import { clipPlane, setClipping } from '../parts/common.js';
import { G } from '../kinematics.js';
import { setupAR } from '../ar.js';
import { createARCard } from '../ar-card.js';
import { saveInputs, loadInputs, saveModes, loadModes } from '../share.js';
import { buildMeterMotion } from './motion.js';
import { L, lang, locale, localizePage } from '../i18n.js';
import EN from '../i18n/compare-en.js';

localizePage(EN);

const isMobile = matchMedia('(max-width: 700px)').matches;
const $ = (id) => document.getElementById(id);

// ------------------------------------------------------------------ 描画の準備

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, isMobile ? 1.5 : 2));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.localClippingEnabled = true;
renderer.shadowMap.enabled = true;
$('app').appendChild(renderer.domElement);

const labelRenderer = new CSS2DRenderer();
labelRenderer.setSize(innerWidth, innerHeight);
labelRenderer.domElement.id = 'labels';
document.body.appendChild(labelRenderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x1a2230);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

const camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 1, 8000);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.minDistance = 40;
controls.maxDistance = 2400;

scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x3a3328, 0.8));
const sun = new THREE.DirectionalLight(0xffffff, 1.5);
sun.position.set(200, 500, 300);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -600, right: 600, top: 400, bottom: -400, near: 10, far: 1600 });
scene.add(sun);

let ar = null;
const FLOOR_Y = -185;
let grid;
{
  const g = new THREE.PlaneGeometry(1600, 900);
  g.rotateX(-Math.PI / 2);
  const floor = new THREE.Mesh(g, new THREE.ShadowMaterial({ opacity: 0.25 }));
  floor.position.y = FLOOR_Y;
  floor.receiveShadow = true;
  scene.add(floor);
  grid = new THREE.GridHelper(1600, 32, 0x3a4a60, 0x2a3646);
  grid.position.y = FLOOR_Y + 0.1;
  scene.add(grid);
}

// ------------------------------------------------------------------ 3 台を同じ配管に直列に並べる

const X = { rotary: -310, impeller: -45, coriolis: 250 };
const meters = { rotary: createRotary(), impeller: createImpeller(), coriolis: createCoriolis() };
for (const [id, m] of Object.entries(meters)) {
  m.group.position.x = X[id];
  m.group.traverse((o) => {
    if (o.isMesh && !o.userData.isCap) o.castShadow = true;
  });
  scene.add(m.group);
}

// つなぎの配管と、流れの向きの矢印
const line = [];
{
  const mat = new THREE.MeshStandardMaterial({ color: 0x6f7b8a, roughness: 0.5, metalness: 0.6 });
  const pipe = (x0, x1, r) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, x1 - x0, 32), mat);
    m.rotation.z = Math.PI / 2;
    m.position.x = (x0 + x1) / 2;
    m.receiveShadow = true;
    scene.add(m);
    line.push(m);
  };
  pipe(-520, X.rotary - 82, 11);
  pipe(X.rotary + 82, X.impeller - 82, 12);
  pipe(X.impeller + 82, X.coriolis - 110, 12);
  pipe(X.coriolis + 110, 520, 11);
  for (const x of [-470, X.impeller - 120, X.coriolis - 150, 460]) {
    const a = new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), new THREE.Vector3(x - 20, 26, 0), 40, 0x7fd1ff, 12, 8);
    scene.add(a);
    line.push(a);
  }
}

// 方式の名前（いつも出す）と部品の名前（切り替え）
const TITLES = {
  rotary: { name: L('回転ピストン式', 'Rotary piston'), sub: 'CONTOIL VZO 15 / DOMINO ARD', y: 110 },
  impeller: { name: L('羽根車式', 'Impeller'), sub: 'DOMINO AMD 25 / PMD', y: 110 },
  coriolis: { name: L('コリオリ式', 'Coriolis'), sub: L('AOM-CM（DN 15 クラス）', 'AOM-CM (DN 15 class)'), y: 110 },
};
for (const [id, t] of Object.entries(TITLES)) {
  const div = document.createElement('div');
  div.className = 'meter-title';
  div.innerHTML = `<b>${t.name}</b><span>${t.sub}</span>`;
  div.addEventListener('click', () => setFocus(id));
  const o = new CSS2DObject(div);
  o.position.set(0, t.y, 0);
  meters[id].group.add(o);
}
const partLabels = [];
let showLabels = false;
for (const m of Object.values(meters))
  for (const l of m.labels) {
    const div = document.createElement('div');
    div.className = 'label';
    div.textContent = l.text;
    const o = new CSS2DObject(div);
    o.position.copy(l.pos ?? new THREE.Vector3());
    l.obj.add(o);
    o.visible = false;
    o.userData.meter = m.id;
    partLabels.push(o);
  }

// ------------------------------------------------------------------ 状態

const state = {
  flow: 300,
  liquid: LIQUIDS[0],
  rho: null, // コリオリ式の密度を手で変えたとき
  playing: true,
  speed: 0.05,
  focus: 'all',
};

// ------------------------------------------------------------------ 方式の説明

const METHODS = {
  rotary: {
    title: L('回転ピストン式（容積式）', 'Rotary piston (positive displacement)'),
    moves: L('計量室の中のリングピストンが、中心を小さな円を描くように回る', 'The ring-shaped piston in the measuring chamber rotates with its centre travelling round a small circle'),
    why: L('1 周ごとに計量室の決まった体積（VZO 15 で 12 cm³）を入口から出口へ送り出すので、回った数 × 体積 = 流れた体積', 'Each revolution moves a fixed chamber volume (12 cm³ for VZO 15) from inlet to outlet, so revolutions × volume = volume passed'),
    gets: L('体積（積算量）と、回る速さから流量', 'Volume (total), and flow rate from the speed of rotation'),
    acc: L('CONTOIL VZO ±1 %、VZOA ±0.5 %。DOMINO ARD ±0.5 %（繰り返し ±0.1 %）', 'CONTOIL VZO ±1 %, VZOA ±0.5 %. DOMINO ARD ±0.5 % (repeatability ±0.1 %)'),
    good: L('粘い油ほどすき間から漏れにくく正確（ARD は 5000 mPa·s までの曲線あり）。前後の直管が要らない', 'The more viscous the oil, the less leaks through the gaps, so it stays accurate (ARD has curves up to 5000 mPa·s). No straight inlet or outlet runs needed'),
    weak: L('動く部品があり、ごみをかむと止まる（入口にストレーナー）。体積を測るので、温度で油が膨らむと質量は別に計算が要る', 'Has moving parts that can jam on dirt (hence the inlet safety filter). It measures volume, so mass must be calculated separately when the oil expands with temperature'),
    note: L('ピストン 1 周の体積と回転数で測ります。CONTOIL のページと同じ 3D 部品です。', 'Measures by the volume per piston revolution and the number of revolutions. Uses the same 3D parts as the CONTOIL page.'),
  },
  impeller: {
    title: L('羽根車式（速度式・マルチジェット）', 'Impeller (velocity type, multi-jet)'),
    moves: L('計量カップの穴から出る複数の噴流で、羽根車が回る', 'Several jets from the holes of the measuring cup turn the impeller'),
    why: L('羽根車の回る速さが液体の流れる速さにほぼ比例する。断面積が決まっているので、速さ → 流量', 'The impeller speed is roughly proportional to the liquid velocity. With a fixed cross-section, velocity → flow rate'),
    gets: L('体積（積算量）と流量', 'Volume (total) and flow rate'),
    acc: L('DOMINO AMD / PMD ±2 %（Qt〜Qmax）、±5 %（Qmin〜Qt）。繰り返し ±0.3 %', 'DOMINO AMD / PMD ±2 % (Qt–Qmax), ±5 % (Qmin–Qt). Repeatability ±0.3 %'),
    good: L('構造が簡単で軽い。水や薬液のような、さらさらした液体（主に 4 cSt まで）', 'Simple and light. Thin liquids such as water or chemicals (mainly up to 4 cSt)'),
    weak: L('液体が羽根の間をすり抜けるので、少ない流量や粘い液体では少なめに数える。AMD DN 25 は 140 L/h（Qmin）より少ないと誤差が大きい', 'Liquid slips past the blades, so it under-reads at low flow and with viscous liquids. AMD DN 25 has large errors below 140 L/h (Qmin)'),
    note: L('噴流で回る羽根車の速さで測ります。少ない流量や粘い液体では読みが少なめになるのを、下の「流量計の読み」で確かめられます。', 'Measures by the speed of an impeller driven by jets. Check under “Meter reading” how it under-reads at low flow or with viscous liquids.'),
  },
  coriolis: {
    title: L('コリオリ式（質量流量計）', 'Coriolis (mass flow meter)'),
    moves: L('何も回らない。2 本の管が音叉のように振動し、流れがあるとわずかにねじれる', 'Nothing rotates. Two tubes vibrate like a tuning fork and twist slightly when liquid flows'),
    why: L('振れている管の中を流れる液体は、入口側と出口側で逆向きのコリオリ力を管に与える。そのせいで入口側と出口側の振れる時刻がずれ、その時間差が質量流量に比例する', 'Liquid flowing through the vibrating tubes exerts opposite Coriolis forces on the inlet and outlet sides. The two sides therefore swing at slightly different times, and that time difference is proportional to the mass flow'),
    gets: L('質量流量、密度（振動数から）、温度、体積流量（質量 ÷ 密度）', 'Mass flow, density (from frequency), temperature, volume flow (mass ÷ density)'),
    acc: L('AOM-CM 0.20 %（データシート）', 'AOM-CM 0.20 % (data sheet)'),
    good: L('質量を直接測るので、温度や油の種類が変わっても補正が要らない。密度も同時に分かる。摩耗する動く部品がない', 'Measures mass directly, so no correction is needed when temperature or oil type changes. Gives density at the same time. No moving parts to wear'),
    weak: L('気泡が入ると振動が乱れる（液体は管を下向きに付ける）。大きく重く、値段も高め。ゼロ点合わせが要る', 'Gas bubbles disturb the vibration (for liquids, install with the tubes pointing down). Large, heavy and more expensive. Needs zero-point adjustment'),
    note: L('管の振れ方の「時間差」で質量を、「振動数」で密度を測ります。振れは見えるように何百倍にも大きく、ゆっくりにしています。', 'Measures mass from the time difference of the tube motion and density from the frequency. The vibration is magnified hundreds of times and slowed down so you can see it.'),
  },
};

function renderMethod() {
  const f = state.focus;
  const ids = f === 'all' ? ['rotary', 'impeller', 'coriolis'] : [f];
  $('method-info').innerHTML = ids
    .map((id) => {
      const m = METHODS[id];
      return `<div class="mcard ${id}"><h3>${m.title}</h3>
      <dl>
        <dt>${L('動くもの', 'What moves')}</dt><dd>${m.moves}</dd>
        <dt>${L('なぜ測れる', 'Why it works')}</dt><dd>${m.why}</dd>
        ${f === 'all' ? '' : `<dt>${L('分かる量', 'Outputs')}</dt><dd>${m.gets}</dd><dt>${L('精度（資料）', 'Accuracy (documents)')}</dt><dd>${m.acc}</dd><dt>${L('得意', 'Strengths')}</dt><dd>${m.good}</dd><dt>${L('苦手', 'Weaknesses')}</dt><dd>${m.weak}</dd>`}
      </dl></div>`;
    })
    .join('');
  $('focus-note').textContent = f === 'all' ? L('同じ配管に 3 台を直列に入れて、同じ流れを 3 つの方式で測っています。名前を押すとその方式に寄ります。', 'Three meters are installed in series in one pipeline, measuring the same flow by three principles. Click a name to zoom in on that meter.') : METHODS[f].note;
}

// ------------------------------------------------------------------ カメラ

const VIEWS = {
  all: [[-30, 330, 1050], [-20, -40, 0]],
  rotary: [[X.rotary + 150, 150, 230], [X.rotary + 5, 0, 0]],
  impeller: [[X.impeller + 140, 80, 190], [X.impeller, -10, 0]],
  coriolis: [[X.coriolis + 300, 40, 400], [X.coriolis + 40, -62, 0]],
  'c-side': [[X.coriolis + 430, -80, 18], [X.coriolis, -82, 0]],
  'c-bottom': [[X.coriolis + 6, -460, 40], [X.coriolis, -90, 0]],
  'c-front': [[X.coriolis + 20, -50, 420], [X.coriolis, -62, 0]],
};
if (isMobile) {
  // 縦長の画面では、寄りすぎないように少し離れる
  for (const v of Object.values(VIEWS)) for (let k = 0; k < 3; k++) v[0][k] = v[1][k] + (v[0][k] - v[1][k]) * 1.9;
  VIEWS.all = [[-30, 620, 2100], [-20, -40, 0]];
}
const tween = { t: 1, from: {}, to: {} };
function flyTo(name) {
  const [p, t] = VIEWS[name];
  tween.from = { pos: camera.position.clone(), target: controls.target.clone() };
  tween.to = { pos: new THREE.Vector3(...p), target: new THREE.Vector3(...t) };
  tween.t = 0;
}

function setFocus(f) {
  state.focus = f;
  for (const b of document.querySelectorAll('#focus button')) b.classList.toggle('on', b.dataset.focus === f);
  for (const el of document.querySelectorAll('[data-for]')) el.hidden = !el.dataset.for.split(' ').includes(f);
  history.replaceState(null, '', f === 'all' ? location.pathname + location.search : `#${f}`);
  renderMethod();
  buildPartList();
  updateLabels();
  flyTo(f);
  ar?.settle();
}
for (const b of document.querySelectorAll('#focus button')) b.addEventListener('click', () => setFocus(b.dataset.focus));
for (const b of document.querySelectorAll('[data-view]')) b.addEventListener('click', () => flyTo(b.dataset.view));

function updateLabels() {
  for (const o of partLabels) o.visible = showLabels && (state.focus === 'all' ? false : o.userData.meter === state.focus);
}

// ------------------------------------------------------------------ 操作

const flowInput = $('flow');
function setFlow(v) {
  state.flow = v;
  flowInput.value = v;
  $('flow-label').textContent = `${v} L/h`;
}
flowInput.addEventListener('input', () => setFlow(Number(flowInput.value)));
let savedFlow = 300;
let scopeOn = true;
$('btn-stop-flow').addEventListener('click', () => {
  if (state.flow > 0) {
    savedFlow = state.flow;
    setFlow(0);
  } else setFlow(savedFlow || 300);
});

const liqSel = $('liquid');
for (const l of LIQUIDS) liqSel.add(new Option(`${l.name}  ${l.nu} cSt${L('・', ', ')}${l.rho} kg/m³`, l.id));
liqSel.addEventListener('change', () => {
  state.liquid = LIQUIDS.find((l) => l.id === liqSel.value);
  state.rho = null;
  $('rho').value = state.liquid.rho;
  meters.coriolis.setLiquidColor(state.liquid.color);
});
$('rho').addEventListener('input', (e) => (state.rho = Number(e.target.value)));
$('speed').addEventListener('change', (e) => (state.speed = Number(e.target.value)));
$('slow').addEventListener('change', (e) => (meters.coriolis.slow = Number(e.target.value)));

const btnPlay = $('btn-play');
btnPlay.addEventListener('click', () => {
  state.playing = !state.playing;
  btnPlay.textContent = state.playing ? L('一時停止', 'Pause') : L('再生', 'Play');
});

const cor = meters.coriolis;
$('amp').addEventListener('input', (e) => (cor.ampScale = Number(e.target.value)));
$('twist').addEventListener('input', (e) => (cor.twistScale = Number(e.target.value)));
const bind = (id, fn) => {
  const el = $(id);
  el.addEventListener('change', () => fn(el.checked));
  fn(el.checked);
};
bind('chk-twist-only', (v) => (cor.st.twistOnly = v));
$('chk-tube-see').addEventListener('change', (e) => setPartMode(cor.byId.tubes, e.target.checked ? 'ghost' : 'solid'));
bind('chk-arrows', (v) => (cor.show.arrows = v));
bind('chk-twist-line', (v) => (cor.show.twistLine = v));
bind('chk-scope', (v) => (scopeOn = v));
bind('chk-particles', (v) => {
  for (const m of Object.values(meters)) m.show.particles = v;
});
bind('chk-labels', (v) => {
  showLabels = v;
  updateLabels();
});
$('shell').addEventListener('change', (e) => {
  for (const m of Object.values(meters)) for (const p of m.parts) if (p.shell) setPartMode(p, e.target.value);
});

// ------------------------------------------------------------------ 部品ごとの 表示・透明・隠す

const MODES = [
  ['solid', L('表示', 'Show')],
  ['ghost', L('透明', 'Transparent')],
  ['hidden', L('隠す', 'Hide')],
];
const rows = new Map();
function setPartMode(p, m) {
  p.setMode(m);
  const r = rows.get(p);
  if (r) for (const [k, b] of Object.entries(r)) b.classList.toggle('on', k === m);
  if (p === cor.byId.tubes) $('chk-tube-see').checked = m === 'ghost';
}
function showInfo(i) {
  $('pi-name').textContent = i.name;
  $('pi-mat').textContent = i.material ? L(`材質: ${i.material}`, `Material: ${i.material}`) : '';
  $('pi-role').textContent = i.role ?? '';
  $('pi-est').hidden = !i.estimate;
  $('part-info').hidden = false;
}
function buildPartList() {
  const box = $('parts');
  box.textContent = '';
  rows.clear();
  const m = meters[state.focus];
  if (!m) return;
  for (const p of m.parts) {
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
    const i = p.info ?? { name: p.name, material: p.material, role: p.role, estimate: p.estimate };
    name.addEventListener('click', () => showInfo(i));
    const seg = document.createElement('div');
    seg.className = 'seg';
    const btns = {};
    for (const [k, label] of MODES) {
      const b = document.createElement('button');
      b.textContent = label;
      b.classList.toggle('on', p.mode === k);
      b.addEventListener('click', () => setPartMode(p, k));
      seg.appendChild(b);
      btns[k] = b;
    }
    row.append(name, seg);
    box.appendChild(row);
    rows.set(p, btns);
  }
}
const focusedParts = () => meters[state.focus]?.parts ?? [];
$('btn-all-solid').addEventListener('click', () => focusedParts().forEach((p) => setPartMode(p, 'solid')));
$('btn-all-ghost').addEventListener('click', () => focusedParts().forEach((p) => setPartMode(p, 'ghost')));
$('btn-default').addEventListener('click', () => focusedParts().forEach((p) => setPartMode(p, p.defaultMode)));

// ------------------------------------------------------------------ 断面

let clipAxis = 'z';
const NORMALS = { z: [0, 0, -1], y: [0, -1, 0] };
function updateClip() {
  const v = Number($('clip-pos').value);
  clipPlane.normal.set(...NORMALS[clipAxis]);
  clipPlane.constant = clipAxis === 'y' ? v * 2 : v;
}
$('chk-clip').addEventListener('change', (e) => {
  setClipping(e.target.checked);
  updateClip();
});
$('clip-pos').addEventListener('input', updateClip);
for (const b of document.querySelectorAll('#clip-axis button'))
  b.addEventListener('click', () => {
    clipAxis = b.dataset.axis;
    for (const x of document.querySelectorAll('#clip-axis button')) x.classList.toggle('on', x === b);
    updateClip();
  });

// 部品をクリックすると説明
const ray = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let down = null;
renderer.domElement.addEventListener('pointerdown', (e) => (down = [e.clientX, e.clientY]));
renderer.domElement.addEventListener('pointerup', (e) => {
  if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
  pointer.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  ray.setFromCamera(pointer, camera);
  const all = Object.values(meters).flatMap((m) => m.pickables.filter((o) => isShown(o)));
  const hit = ray.intersectObjects(all, false)[0];
  if (!hit) return ($('part-info').hidden = true);
  showInfo(hit.object.userData.info);
});
$('part-info-close').addEventListener('click', () => ($('part-info').hidden = true));
function isShown(o) {
  for (let p = o; p; p = p.parent) if (!p.visible) return false;
  const m = o.material;
  return !(m.transparent && m.opacity < 0.2);
}

$('panel-toggle').addEventListener('click', () => $('panel').classList.toggle('open'));
if (isMobile) $('panel').classList.remove('open');

// ------------------------------------------------------------------ センサーの信号（オシロスコープ）

const scope = $('scope');
const sctx = scope.getContext('2d');
function drawScope() {
  const show = scopeOn && (state.focus === 'coriolis' || (state.focus === 'all' && !isMobile));
  // AR の案内を開いている間は、見えている物を隠さないように出さない
  $('scope-box').hidden = !show || !$('ar-card').hidden;
  if (!show) return;
  const dpr = Math.min(devicePixelRatio, 2);
  const w = scope.clientWidth;
  const h = scope.clientHeight;
  if (scope.width !== w * dpr) {
    scope.width = w * dpr;
    scope.height = h * dpr;
  }
  const c = sctx;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, w, h);
  c.strokeStyle = 'rgba(255,255,255,0.12)';
  c.lineWidth = 1;
  for (let i = 1; i < 4; i++) {
    c.beginPath();
    c.moveTo(0, (h * i) / 4);
    c.lineTo(w, (h * i) / 4);
    c.stroke();
  }
  const span = TAU * 2; // 2 周期分を表示
  const yOf = (v) => h / 2 - v * (h * 0.38);
  const trace = (side, color) => {
    c.strokeStyle = color;
    c.lineWidth = 2;
    c.beginPath();
    for (let px = 0; px <= w; px += 2) {
      const lag = ((w - px) / w) * span;
      const v = cor.signal(side, lag);
      px === 0 ? c.moveTo(px, yOf(v)) : c.lineTo(px, yOf(v));
    }
    c.stroke();
  };
  trace(-1, '#4d9bff');
  trace(1, '#ff8a3a');
  // 上向きにゼロを横切る点に印をつけて、時間差を見せる
  const cross = (side) => {
    for (let px = w - 2; px > 2; px -= 1) {
      const a = cor.signal(side, ((w - px) / w) * span);
      const b = cor.signal(side, ((w - px + 1) / w) * span);
      if (b < 0 && a >= 0) return px;
    }
    return null;
  };
  if (!cor.st.twistOnly) {
    const a = cross(-1);
    const b = cross(1);
    if (a != null && b != null && Math.abs(a - b) < w / 4) {
      c.fillStyle = 'rgba(125,255,176,0.25)';
      c.fillRect(Math.min(a, b), 8, Math.max(2, Math.abs(b - a)), h - 16);
      c.fillStyle = '#7dffb0';
      c.font = '600 11px system-ui, sans-serif';
      c.fillText(L('時間差', 'Δt'), Math.min(a, b) + 4, 18);
    }
  }
}

// ------------------------------------------------------------------ 表示する値

const fmt = (n, d = 0) => n.toLocaleString(locale, { minimumFractionDigits: d, maximumFractionDigits: d });
const sign = (e) => (Math.abs(e) < 0.05 ? '' : e > 0 ? '+' : '−') + fmt(Math.abs(e), 1) + ' %';
let lastText = 0;
function updateReadout() {
  const r = meters.rotary.q;
  const i = meters.impeller.q;
  const c = cor.q;
  $('ro-flow').textContent = `${fmt(state.flow)} L/h`;
  $('ro-liq').textContent = state.liquid.name;
  $('ro-rotary').textContent = `${fmt(r.read, 1)} L/h`;
  $('ro-rotary-e').textContent = state.flow ? sign(r.e) : '-';
  $('ro-imp').textContent = i.stopped ? L('止まっている', 'Stopped') : `${fmt(i.read, 1)} L/h`;
  $('ro-imp-e').textContent = state.flow ? sign(i.e) : '-';
  $('ro-imp-e').classList.toggle('bad', state.flow > 0 && (i.stopped || Math.abs(i.e) > 2));
  $('ro-cor').textContent = `${fmt(c.qm, 1)} kg/h`;
  $('ro-cor-v').textContent = `${fmt(c.qv, 1)} L/h`;
  $('ro-rps').textContent = L(`${fmt(r.rps, 2)} 回/秒`, `${fmt(r.rps, 2)} rev/s`);
  $('ro-imp-rps').textContent = i.stopped ? L(`0 回/秒（${fmt(i.start)} L/h 未満）`, `0 rev/s (below ${fmt(i.start)} L/h)`) : L(`${fmt(i.rps, 2)} 回/秒`, `${fmt(i.rps, 2)} rev/s`);
  $('ro-freq').textContent = `${fmt(c.f, 1)} Hz`;
  $('ro-rho').textContent = `${fmt(c.rho, 1)} kg/m³`;
  $('ro-dt').textContent = `${fmt(c.dt * 1e6, 2)} µs`;
  $('rho-label').textContent = `${fmt(state.rho ?? state.liquid.rho)} kg/m³`;
  $('nu-warn').hidden = state.liquid.nu <= 4;
  $('scope-dt').textContent = L(`時間差 ${fmt(c.dt * 1e6, 2)} µs（実際の目安）`, `Time difference ${fmt(c.dt * 1e6, 2)} µs (approx. real)`);
}

// ------------------------------------------------------------------ 毎フレーム

const timer = new THREE.Timer();
timer.connect(document);
function frame(time, xrFrame) {
  timer.update(time);
  ar.update(xrFrame);
  const dt = Math.max(0, Math.min(timer.getDelta(), 0.05));
  for (const m of Object.values(meters)) m.update(dt, state);
  if (time - lastText > 200) {
    lastText = time;
    updateReadout();
    for (const m of Object.values(meters)) m.drawDisplay();
  }
  drawScope();
  if (!$('ar-card').hidden) arCard.update();
  if (ar.quickLook) ar.refreshLabels();
  // WebXR の間は端末の動きが視点になる
  if (!ar.xr) {
    if (tween.t < 1) {
      tween.t = Math.min(1, tween.t + dt / 1.0);
      const k = 1 - (1 - tween.t) ** 3;
      camera.position.lerpVectors(tween.from.pos, tween.to.pos, k);
      controls.target.lerpVectors(tween.from.target, tween.to.target, k);
    }
    controls.update();
  }
  renderer.render(scene, camera);
  labelRenderer.render(scene, camera);
}

// カメラの映像に重ねる（AR）。配管の下の床を現実の床・机に合わせる
// 1 台を選んでいるときは、その 1 台だけを出す（となりの流量計と、つなぎの配管は出さない）
const chosen = () => (state.focus === 'all' ? Object.values(meters) : [meters[state.focus]]);
function shown(o) {
  if (state.focus === 'all') return true;
  if (line.includes(o)) return false;
  const m = Object.values(meters).find((x) => x.group === o);
  return !m || m.id === state.focus;
}
// 机に合わせる点。それぞれの流量計の、いちばん下の高さ (mm)
const BOTTOM = { all: -170, rotary: G.bottomY - G.pipeY, impeller: -54, coriolis: -170 };
const ORIGIN = Object.fromEntries(Object.keys(BOTTOM).map((id) => [id, new THREE.Vector3(X[id] ?? 0, BOTTOM[id], 0)]));
const NAMES = { all: L('3 台', 'All three'), rotary: L('回転ピストン式（1 台）', 'Rotary piston (one meter)'), impeller: L('羽根車式（1 台）', 'Impeller (one meter)'), coriolis: L('コリオリ式（1 台）', 'Coriolis (one meter)') };
const closed = () => chosen().every((m) => m.parts.every((p) => !p.shell || p.mode === 'solid'));
// 置いたあとに動くか。断面は、動く物を切れないので止める
const inMotion = () => state.playing && state.flow > 0 && !closed();
const stillInQuickLook = () => $('chk-clip').checked || !inMotion();
ar = setupAR({
  renderer,
  scene,
  camera,
  origin: () => ORIGIN[state.focus],
  hideInAR: [grid],
  clipPlanes: [clipPlane],
  onShow() {
    for (const o of [...line, ...Object.values(meters).map((m) => m.group)]) o.visible = shown(o);
  },
  onLeave() {
    for (const o of [...line, ...Object.values(meters).map((m) => m.group)]) o.visible = true;
  },
  quickLookOptions() {
    if (stillInQuickLook()) return { still: true, only: shown };
    let motion;
    return {
      only: shown,
      prepare() {
        motion = buildMeterMotion(chosen(), state.flow);
        return { animations: [motion.clip] };
      },
      restore: () => motion.restore(),
    };
  },
});

function describeView() {
  const clip = $('chk-clip').checked;
  const moves = ar.quickLook ? !stillInQuickLook() : inMotion();
  const notes = [];
  if (!state.playing) notes.push(L('再生を止めているので、この形のまま出ます。', 'Playback is paused, so it stays like this.'));
  else if (!state.flow) notes.push(L('流れを止めているので、この形のまま出ます。', 'The flow is stopped, so it stays like this.'));
  if (clip) {
    notes.push(L('切った形です。', 'Cut open.'));
    if (inMotion()) notes.push(ar.quickLook ? L('AR では動きが止まります。', 'It does not move in AR.') : ar.xrSupported ? '' : L('iPhone では動きが止まります。', 'It does not move on an iPhone.'));
  }
  notes.push(state.focus === 'all' ? L('幅は約 1 m です。床か大きな机に置いてください。', 'About 1 m wide. Use the floor or a large table.') : L('つながっている灰色の管は出ません。', 'The grey pipes on both sides are left out.'));
  if (ar.quickLook && state.focus === 'all') notes.push(L('名前の札は AR には出ません。', 'The name labels are not shown in AR.'));
  return { name: NAMES[state.focus], moves, note: notes.filter(Boolean).join(lang === 'en' ? ' ' : '') };
}
// 今の見え方を、スマホで開く URL にする（QR コード）
const SHARED_INPUTS = ['flow', 'liquid', 'speed', 'slow', 'amp', 'twist', 'chk-twist-only', 'chk-arrows', 'chk-twist-line', 'chk-particles', 'clip-pos', 'chk-clip'];
const ALL_PARTS = Object.values(meters).flatMap((m) => m.parts);
function viewLink(short = false) {
  const q = new URLSearchParams({ lang, ar: '' });
  saveInputs(q, SHARED_INPUTS);
  if (state.rho != null) q.set('rho', state.rho);
  if ($('chk-clip').checked && clipAxis !== 'z') q.set('axis', clipAxis);
  const modes = short ? '' : saveModes(ALL_PARTS, (p) => p.defaultMode ?? 'solid');
  if (modes) q.set('m', modes);
  if (!state.playing) q.set('stop', '1');
  const url = new URL(location.href);
  url.search = q;
  url.hash = state.focus === 'all' ? '' : state.focus;
  return url.href;
}
function openLink(q) {
  if (q.has('axis')) document.querySelector(`#clip-axis [data-axis="${CSS.escape(q.get('axis'))}"]`)?.click();
  loadInputs(q, [...SHARED_INPUTS, 'rho']);
  loadModes(q.get('m'), ALL_PARTS, setPartMode);
  if (q.get('stop') === '1' && state.playing) btnPlay.click();
}

const arCard = createARCard({ root: $('ar-card-body'), ar, describe: describeView, link: viewLink });
function setARCard(on) {
  $('ar-card').hidden = !on;
  $('ar-open').classList.toggle('on', on);
  $('ar-open').setAttribute('aria-expanded', String(on));
  if (on) {
    if (isMobile) $('panel').classList.remove('open');
    arCard.update();
  }
}
$('ar-open').addEventListener('click', () => setARCard($('ar-card').hidden));
$('ar-card-close').addEventListener('click', () => {
  setARCard(false);
  $('ar-open').focus({ preventScroll: true });
});
$('ar-btn').addEventListener('click', () => setARCard(false));
// 狭い画面では、メニューと AR の案内が重なるので、片方だけを開く
$('panel-toggle').addEventListener('click', () => isMobile && setARCard(false));

const start = decodeURIComponent(location.hash.slice(1));
camera.position.set(...VIEWS.all[0]);
controls.target.set(...VIEWS.all[1]);
setFlow(300);
setFocus(METHODS[start] ? start : 'all');
tween.t = start && METHODS[start] ? 0 : 1;
{
  const q = new URLSearchParams(location.search);
  if (q.has('ar')) {
    openLink(q);
    setARCard(true);
  }
}
renderer.setAnimationLoop(frame);

addEventListener('resize', () => {
  if (renderer.xr.isPresenting) return;
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  labelRenderer.setSize(innerWidth, innerHeight);
});

// 確認用
window.__compare = { ar, state, meters, setFocus, flyTo, setFlow, DT_PER_KGH };
