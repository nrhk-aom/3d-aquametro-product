import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { L } from './i18n.js';

// 組み立てパズル: 空の本体から始めて、次に入れる部品を選びながら 8 問で組み立てる。
// 順番は分解の手順（steps.js）を逆にしたもので、メーカーの整備手順ではない。
// ねじやガスケットなどの小さな部品は、近くの部品と一緒に入れる（with）。

// name: カードの名前、job: 役目を一言で、ask: 問題の手がかり、near: 手がかりに出てくる、もう入っている部品、
// early: まだ早いときに選んだ人へ、done: 入れたあとの説明
const STEPS = [
  {
    id: 'chamber',
    with: ['smallGasket', 'plate', 'strainer'],
    name: L('計量室', 'Measuring chamber'),
    job: L('油を量る部屋', 'Room that measures the oil'),
    near: 'housing',
    ask: L('「本体」の中に入って、油の量を量る部屋になる部品です。', 'It goes inside the housing and becomes the room that measures the oil.'),
    done: L('ピストンが 1 周するごとに、ここを 12 cm³ の油が通ります。仕切り板・ガスケット・入口の網も一緒に入れました。', 'Each turn of the piston passes 12 cm³ of oil through here. The dividing plate, gasket and inlet filter went in too.'),
  },
  {
    id: 'piston',
    with: ['roller'],
    name: L('ピストン', 'Piston'),
    job: L('油に押されて回る', 'Turned by the oil'),
    near: 'chamber',
    ask: L('「計量室」の中で、油に押されて回る部品です。', 'The oil pushes it round inside the measuring chamber.'),
    early: L('ピストンが回るための部屋が、まだありません。', 'There is no room for the piston to turn in yet.'),
    done: L('油に押されて、壁に沿って小さな円を描くように回ります。', 'Pushed by the oil, it moves in a small circle along the wall.'),
  },
  {
    id: 'driver',
    name: L('ドライバー', 'Driver'),
    job: L('回転を伝える軸', 'Shaft that passes on the turning'),
    near: 'piston',
    ask: L('「ピストン」の真ん中のピンに押されて回る部品です。', 'The pin in the middle of the piston pushes it round.'),
    early: L('ドライバーは、ピストンに押されて回ります。押してくれるピストンが、まだありません。', 'The piston pushes the driver round, and the piston is not there yet.'),
    done: L('ピストンのピンに押されて回り、その回転を上の磁石へ伝えます。', 'The piston pin pushes it round, and it passes the turning up to the magnet.'),
  },
  {
    id: 'cover',
    with: ['coverScrews'],
    name: L('計量室ふた', 'Chamber cover'),
    job: L('計量室を閉じる', 'Closes the chamber'),
    near: 'piston',
    ask: L('「ピストン」が回る部屋を、すぐ上から閉じる部品です。', 'It closes the room the piston turns in, from just above.'),
    early: L('いま閉めると、計量室の中に部品を入れられなくなります。', 'If you close it now, nothing more fits inside the chamber.'),
    done: L('計量室を閉じて、油がピストンを押して通るようにします。ねじも一緒に留めました。', 'It closes the chamber so that the oil has to push the piston. The screws went in too.'),
  },
  {
    id: 'driveMagnet',
    name: L('駆動マグネット', 'Drive magnet'),
    job: L('ふた越しに回す磁石', 'Turns things through the cover'),
    near: 'driver',
    ask: L('ふたの上に出た「ドライバー」の軸の先に付いて、一緒に回る部品です。', 'It sits on the end of the driver shaft, above the cover, and turns with it.'),
    early: L('この磁石は、計量室ふたの上に出たドライバーの軸に付きます。ふたと軸が、まだそろっていません。', 'This magnet sits on the driver shaft, above the chamber cover. The shaft and cover are not both there yet.'),
    done: L('磁石の力で、上ぶた越しに外側の磁石を回します。軸が本体を突き抜けないので、油が漏れません。', 'It turns the outer magnet through the top cover by magnetic force. No shaft passes through, so no oil leaks.'),
  },
  {
    id: 'topLid',
    with: ['bigGasket', 'lidScrews'],
    name: L('上ぶた', 'Top cover'),
    job: L('本体を閉じる', 'Closes the housing'),
    near: 'housing',
    ask: L('油が入る「本体」を閉じる部品です。', 'It closes the housing, which is filled with oil.'),
    early: L('いま閉めると、本体の中に部品を入れられなくなります。', 'If you close it now, nothing more fits inside the housing.'),
    done: L('この下は油の中、この上は油が入らない場所です。ガスケットとねじも一緒に付けました。', 'Below it is oil; above it stays dry. The gasket and screws went in too.'),
  },
  {
    id: 'counter',
    with: ['followerMagnet', 'gears', 'pulser'],
    name: L('積算計', 'Counter'),
    job: L('回った数を数える', 'Counts the turns'),
    near: 'topLid',
    ask: L('「上ぶた」の外側で、回った数を数える部品です。', 'It sits outside the top cover and counts the turns.'),
    early: L('数える部品は、上ぶたの外側に載ります。上ぶたが、まだありません。', 'This counts from outside the top cover, and the top cover is not there yet.'),
    done: L('外側の磁石と歯車も一緒に入れました。磁石が歯車を回し、流れた量を数字で見せます。', 'The outer magnet and gears went in too. The magnet turns the gears, and the numbers show how much has flowed.'),
  },
  {
    id: 'registerCase',
    name: L('ケース', 'Case'),
    job: L('上からかぶせる', 'Goes on top'),
    near: 'counter',
    ask: L('いちばん上にかぶせて、中を守る部品です。', 'It goes on top of everything and protects the inside.'),
    early: L('ケースは、最後にかぶせます。中に入れる部品が、まだ残っています。', 'The case goes on last. Some parts still have to go inside.'),
  },
];

// 電子式の機種は、積算計の代わりに基板と液晶で数える
const ELECTRONIC = {
  with: ['followerMagnet', 'tempSensor', 'sensorBoard'],
  name: L('電子表示', 'Electronic display'),
  done: L('外側の磁石と基板も一緒に入れました。基板が磁石の回転を読み取り、流れた量を表示します。', 'The outer magnet and board went in too. The board reads the turning magnet, and the display shows how much has flowed.'),
};
const BLIND = {
  with: ['followerMagnet'],
  name: L('電子基板', 'Electronic board'),
  done: L('外側の磁石も一緒に入れました。基板が磁石の回転を読み取り、信号で外へ送ります。', 'The outer magnet went in too. The board reads the turning magnet and sends pulses out.'),
};
// 流量計の部品ではないもの。選べる部品が少なくなる終わりのほうで混ぜる
const COUPLING = {
  id: 'couplings',
  name: L('継手', 'Fittings'),
  job: L('配管につなぐ', 'Joins the pipes'),
  early: L('継手は、できあがった流量計を配管につなぐときに使います。組み立てには使いません。', 'Fittings join the finished meter to the pipes. They are not used in the assembly.'),
};

function stepsFor(byId) {
  return STEPS.map((s) => {
    if (s.id !== 'counter' || byId.counter) return s;
    return byId.display ? { ...s, ...ELECTRONIC, id: 'display' } : { ...s, ...BLIND, id: 'sensorBoard' };
  }).map((s) => (s.near === 'counter' && !byId.counter ? { ...s, near: byId.display ? 'display' : 'sensorBoard' } : s));
}

// ------------------------------------------------------------------ カードの絵

const TW = 132;
const TH = 84;
// 部品を 1 つずつ小さな絵にする。場面とは別の描画で、終わったら片付ける
function drawThumbs(list) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(2);
  renderer.setSize(TW, TH);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  const key = new THREE.DirectionalLight(0xffffff, 3);
  key.position.set(80, 200, 120);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x667788, 3.2), key);
  const camera = new THREE.OrthographicCamera();
  camera.position.set(120, 170, 200);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const hsl = {};
  // 黒い部品も形が分かるように、暗い色は明るくする
  const plain = (m) =>
    new THREE.MeshStandardMaterial({ color: m.color.clone().lerp(new THREE.Color(0xffffff), m.color.getHSL(hsl).l < 0.3 && !m.map ? 0.3 : 0.04), map: m.map, metalness: Math.min(0.3, m.metalness), roughness: 0.5, side: THREE.DoubleSide });
  const out = new Map();
  const v = new THREE.Vector3();
  const at = new THREE.Box3();
  for (const p of list) {
    const g = new THREE.Group();
    const box = new THREE.Box3();
    p.root.updateMatrixWorld(true);
    p.root.traverse((o) => {
      if (!o.isMesh || o.userData.isCap) return;
      // 継手は左右に離れているので、片方だけを大きく描く
      if (p.id === 'couplings' && at.setFromObject(o).max.x < 0) return;
      const m = new THREE.Mesh(o.geometry, Array.isArray(o.material) ? o.material.map(plain) : plain(o.material));
      m.matrixAutoUpdate = false;
      m.matrix.copy(o.matrixWorld);
      g.add(m);
      const pos = o.geometry.attributes.position;
      for (let i = 0; i < pos.count; i += 1) box.expandByPoint(v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld).applyMatrix4(camera.matrixWorldInverse));
    });
    scene.add(g);
    // 絵の枠いっぱいに収める
    const c = box.getCenter(new THREE.Vector3());
    const s = box.getSize(new THREE.Vector3());
    const h = Math.max(s.y, (s.x * TH) / TW) * 0.58;
    const w = (h * TW) / TH;
    Object.assign(camera, { left: c.x - w, right: c.x + w, top: c.y + h, bottom: c.y - h, near: -box.max.z - 10, far: -box.min.z + 10 });
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
    out.set(p.id, renderer.domElement.toDataURL());
    scene.remove(g);
    for (const m of g.children) for (const x of [m.material].flat()) x.dispose();
  }
  renderer.dispose();
  renderer.forceContextLoss();
  return out;
}

// ------------------------------------------------------------------ パズル

const DROP = 60; // 正解した部品を落とす高さ (mm)
const DROP_TIME = 0.9;
const ease = (t) => 1 - (1 - t) ** 3;

export function createPuzzle({ model, state, fluid, getParts, getById, setMode, setPlaying, frameView, showInside, onStart, onStop, onBreak }) {
  const $ = (id) => document.getElementById(id);
  const root = $('puzzle');
  const st = { on: false, i: 0, phase: 'ask', steps: STEPS, first: 0, missed: false, dropping: new Set(), t: 1, lit: null, playing: true };
  let thumbs = new Map();

  // もう入っている部品と、入れた部品の名札
  let tag = null;
  function label(id, text, kind) {
    if (!tag) {
      const div = document.createElement('div');
      div.append(document.createElement('span'));
      tag = new CSS2DObject(div);
      model.add(tag);
    }
    tag.visible = !!id;
    if (!id) return;
    const small = getById()[id].root;
    const keep = small.position.clone();
    small.position.set(0, 0, 0);
    const box = new THREE.Box3().setFromObject(small);
    small.position.copy(keep);
    const c = box.getCenter(new THREE.Vector3());
    const w = Math.min(box.max.x - box.min.x, 96); // 本体は左右の接続口を除いた太さで見る
    tag.element.className = `callout left ${kind}`;
    tag.element.firstChild.textContent = text;
    tag.position.set(c.x - (w > 30 ? w * (getById()[id].register ? 0.25 : 0.46) : 0), box.max.y, c.z);
  }
  function light(p) {
    st.lit?.setHighlight(false);
    st.lit = p;
    p?.setHighlight(true);
  }

  const step = () => st.steps[st.i];
  const groupOf = (s) => [s.id, ...(s.with ?? [])].map((id) => getById()[id]).filter(Boolean);

  function say(kind, title, text) {
    $('pz-say').className = kind;
    $('pz-title').textContent = title;
    $('pz-text').textContent = text;
  }
  function paint() {
    const n = st.steps.length;
    const done = st.phase === 'end' ? n : st.i;
    $('pz-count').textContent = `${Math.min(n, st.i + 1)} / ${n}`;
    [...$('pz-dots').children].forEach((d, i) => (d.className = i < done || (i === st.i && st.phase === 'right') ? 'done' : i === st.i ? 'now' : ''));
    $('pz-cards').hidden = $('pz-help').hidden = st.phase !== 'ask';
    $('pz-go').hidden = st.phase !== 'right';
    $('pz-end').hidden = $('pz-key').hidden = st.phase !== 'end';
    $('pz-note').hidden = !(st.phase === 'ask' && st.i === 0);
  }

  function ask() {
    const s = step();
    st.phase = 'ask';
    st.missed = false;
    light(null);
    $('pz-hint').disabled = false;
    say('', L('次に入れる部品はどれ？', 'Which part goes in next?'), s.ask);
    // 正解と、このあとに入れる部品から 2 つ
    const rest = [...st.steps.slice(st.i + 1), COUPLING];
    const others = rest.length > 3 ? shuffle(rest.slice(0, 4)).slice(0, 2) : rest.slice(0, 2);
    $('pz-cards').replaceChildren(
      ...shuffle([s, ...others]).map((c) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.dataset.part = c.id;
        const img = document.createElement('img');
        img.src = thumbs.get(c.id);
        img.alt = '';
        const name = document.createElement('span');
        name.textContent = c.name;
        const job = document.createElement('small');
        job.textContent = c.job;
        b.append(img, name, job);
        b.addEventListener('click', () => pick(c, b));
        return b;
      }),
    );
    paint();
    label(s.near, nameOf(s.near), 'near');
    frameView(new THREE.Box3(new THREE.Vector3(-60, -20, -50), new THREE.Vector3(60, st.i > 6 ? 62 : 45, 50)), [60, 230, 200], { pad: 1.05 });
  }
  const nameOf = (id) => (id === 'housing' ? L('本体', 'Housing') : st.steps.find((s) => s.id === id).name);

  function pick(c, button) {
    if (c === step()) return place(L(`正解！ ${c.name}`, `Correct! ${c.name}`));
    st.missed = true;
    for (const b of $('pz-cards').children) b.classList.toggle('miss', b === button);
    button.disabled = true;
    say('miss', c === COUPLING ? L(`${c.name}は使いません`, `${c.name}: not needed`) : L(`${c.name}は、まだ早い`, `${c.name}: too early`), c.early);
  }

  function place(title) {
    const s = step();
    const p = getById()[s.id];
    if (!st.missed) st.first++;
    for (const q of groupOf(s)) {
      setMode(q, 'solid');
      st.dropping.add(q);
    }
    st.t = 0;
    light(p);
    if (st.i === st.steps.length - 1) return finish();
    st.phase = 'right';
    say('right', title, s.done);
    paint();
    label(s.id, s.name, 'done');
    frameView(new THREE.Box3(new THREE.Vector3(-46, st.i > 5 ? 10 : -4, -44), new THREE.Vector3(46, st.i > 5 ? 62 : 40, 44)), [60, 230, 200], { pad: 1.05 });
    $('pz-next').focus({ preventScroll: true });
  }

  function finish() {
    const n = st.steps.length;
    st.phase = 'end';
    const mech = !!getById().counter;
    say(
      'right',
      L('完成！ 油が流れました', 'Done! The oil is flowing'),
      mech
        ? L(`油がピストンを回す → 磁石 → 歯車 → 数字。回った数で、流れた量が分かります。${n} 問のうち ${st.first} 問を、1 回で正解しました。`, `Oil turns the piston → magnets → gears → numbers. Counting the turns tells how much oil has passed. You got ${st.first} of ${n} right first time.`)
        : L(`油がピストンを回す → 磁石 → 電子基板。回った数で、流れた量が分かります。${n} 問のうち ${st.first} 問を、1 回で正解しました。`, `Oil turns the piston → magnets → electronic board. Counting the turns tells how much oil has passed. You got ${st.first} of ${n} right first time.`),
    );
    paint();
    label(null);
    light(null);
    st.dropping.clear();
    st.t = 1;
    fluid.group.visible = true;
    setPlaying(true);
    showInside();
    $('pz-again').focus({ preventScroll: true });
  }

  function start() {
    if (!st.on) {
      st.playing = state.playing;
      onStart();
    }
    st.on = true;
    st.i = st.first = 0;
    st.steps = stepsFor(getById());
    st.dropping.clear();
    st.t = 1;
    setPlaying(false);
    state.step = 0;
    fluid.group.visible = false;
    for (const p of getParts()) setMode(p, p.id === 'housing' ? 'solid' : 'hidden');
    thumbs = drawThumbs([...st.steps, COUPLING].map((s) => getById()[s.id]));
    $('pz-dots').replaceChildren(...st.steps.map(() => document.createElement('i')));
    document.body.classList.add('puzzling');
    root.hidden = false;
    ask();
  }
  function stop() {
    if (!st.on) return;
    st.on = false;
    light(null);
    label(null);
    st.dropping.clear();
    st.t = 1;
    fluid.group.visible = true;
    setPlaying(st.playing);
    document.body.classList.remove('puzzling');
    root.hidden = true;
    onStop();
  }

  $('pz-next').addEventListener('click', () => {
    st.i++;
    ask();
    $('pz-cards').firstChild.focus({ preventScroll: true });
  });
  $('pz-hint').addEventListener('click', () => {
    // 入る場所に、部品を透かして光らせる
    const p = getById()[step().id];
    setMode(p, 'ghost');
    light(p);
    $('pz-hint').disabled = true;
  });
  $('pz-answer').addEventListener('click', () => {
    st.missed = true;
    place(L(`答えは ${step().name}`, `Answer: ${step().name}`));
  });
  $('pz-again').addEventListener('click', start);
  $('pz-break').addEventListener('click', () => {
    stop();
    onBreak();
  });
  $('pz-close').addEventListener('click', stop);
  addEventListener('keydown', (e) => {
    if (st.on && e.key === 'Escape') stop();
  });

  return {
    get on() {
      return st.on;
    },
    state: st,
    start,
    stop,
    update(dt) {
      if (st.t < 1) st.t = Math.min(1, st.t + dt / DROP_TIME);
    },
    // 正解した部品が上から入ってくる間の、持ち上げる割合
    lift: (p) => (st.t < 1 && st.dropping.has(p) ? Math.min(1, DROP / p.explode.length()) * (1 - ease(st.t)) : 0),
  };
}

function shuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
