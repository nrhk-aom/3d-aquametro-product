import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { G, TAU, mod, outerFrom, innerTo, chamberToWorld } from './kinematics.js';
import { registerClipped } from './parts/common.js';
import { L, locale } from './i18n.js';

// 壊してみる: 流量計の具合が悪くなると、中で何が起きて、読みがどうずれるかを見せる
//   wear   ピストンのすり減り: すき間を通る油は数えられない → 読みが少ない
//   clog   網の詰まり: 流れる量そのものが減る → 読みは合っている
//   magnet 磁石が外れる: ピストンは回るが、積算計へ回転が伝わらない → 読みが増えない
// 漏れる割合・流れが減る割合は公開資料に値がないので、見て分かる大きさにした仮の値（画面にも目安と書く）。

const lerp = (a, b, k) => a + (b - a) * k;
export const LEAK = [0.01, 0.11]; // 漏れる割合（軽い → ひどい）
export const BLOCK = [0.2, 0.7]; // 流れが減る割合

const CASES = {
  none: {
    title: L('正常なとき', 'When everything works'),
    text: L('油はすべてピストンを押して通るので、実際に流れた量と流量計の読みがそろいます。', 'All the oil pushes the piston as it passes, so the reading matches the actual flow.'),
  },
  wear: {
    level: true,
    title: L('ピストンがすり減ると', 'When the piston wears'),
    text: L('すき間を油がすり抜けます。ピストンを押さずに通るので、その分は数えられません。', 'Oil slips through the gap. It passes without pushing the piston, so it is not counted.'),
  },
  clog: {
    level: true,
    title: L('入口の網が詰まると', 'When the inlet filter blocks'),
    text: L('ごみが油の通り道をふさぎ、流れる量そのものが減ります。読みは合っています。', 'Dirt blocks the way, so less oil flows. The reading itself is still right.'),
  },
  magnet: {
    title: L('磁石のつながりが切れると', 'When the magnets lose their grip'),
    text: L('ピストンと下の磁石は回っているのに、上の磁石がついて来ません。読みは止まったままです。', 'The piston and the lower magnet turn, but the upper magnet does not follow. The reading stands still.'),
  },
};

// 量は、差が早く見えるように mL で出す
const ml = (v) => `${fmt(v * 1000, 1)} mL`;
const fmt = (n, d) => n.toLocaleString(locale, { minimumFractionDigits: d, maximumFractionDigits: d });

export function createBreaker({ model, state, fluid, onPick }) {
  const $ = (id) => document.getElementById(id);
  const st = { on: false, kind: 'wear', level: 0.7, actual: 0, healthy: 0, slip: 0, keep: 0 };
  const leak = () => (st.on && st.kind === 'wear' ? lerp(...LEAK, st.level) : 0);
  const block = () => (st.on && st.kind === 'clog' ? lerp(...BLOCK, st.level) : 0);
  const slipping = () => st.on && st.kind === 'magnet';

  // 止めている間に「回っている」と書かない
  const turning = () => (state.playing ? L('下の磁石：回っている', 'Lower magnet: turning') : L('下の磁石：回る側', 'Lower magnet: turns'));

  // ---------------------------------------------------------------- 立体。はじめて使うときに作る
  let art = null;
  function build() {
    // 乱数の並びを固定して、いつも同じ散らばり方にする
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const m4 = new THREE.Matrix4();
    const group = new THREE.Group();
    model.add(group);

    // すき間をすり抜ける油。ピストンやふたに隠れないように、いつも手前に描く
    const drops = new THREE.InstancedMesh(new THREE.SphereGeometry(0.75, 10, 8), new THREE.MeshBasicMaterial({ color: 0xff3b5c, depthTest: false, transparent: true }), 64);
    drops.frustumCulled = false;
    drops.renderOrder = 9;
    const seeds = Array.from({ length: drops.count }, () => [rnd(), rnd(), rnd()]);

    // 網にたまったごみ。網の奥（x = -44）から手前へ積もる
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.95, side: THREE.DoubleSide });
    registerClipped(mat);
    const dirt = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), mat, 520);
    dirt.frustumCulled = false;
    const color = new THREE.Color();
    const list = Array.from({ length: dirt.count }, () => rnd() ** 1.6).sort((a, b) => a - b);
    list.forEach((depth, i) => {
      const a = rnd() * TAU;
      const r = Math.sqrt(rnd()) * 7.4;
      const s = 0.7 + rnd() * 0.9;
      m4.makeRotationY(rnd() * 3).scale(new THREE.Vector3(s, s, s));
      m4.setPosition(-45.6 - depth * 21, G.pipeY + r * Math.sin(a), r * Math.cos(a));
      dirt.setMatrixAt(i, m4);
      dirt.setColorAt(i, color.setHex([0x3d2817, 0x553820, 0x261810][i % 3]));
    });
    group.add(drops, dirt);

    // 引き出し線の付いた名札。side: 線の先から見て、文字を置く側
    const call = (text, side) => {
      const div = document.createElement('div');
      div.className = `callout ${side}`;
      const span = document.createElement('span');
      span.textContent = text;
      div.append(span);
      const obj = new CSS2DObject(div);
      group.add(obj);
      return obj;
    };
    const calls = {
      wear: [call(L('すき間から漏れる', 'Leaks through the gap'), 'right')],
      clog: [call(L('ごみがたまる', 'Dirt builds up'), 'right')],
      magnet: [call(L('上の磁石：止まっている', 'Upper magnet: stopped'), 'left'), call(turning(), 'right')],
      none: [],
    };
    calls.clog[0].position.set(-50, G.pipeY + 7, 0);
    calls.magnet[0].position.set(0, 41, 0);
    calls.magnet[1].position.set(0, 31.5, 0);
    return { group, drops, seeds, dirt, calls, m4, v: new THREE.Vector3() };
  }

  function show() {
    const { kind, level } = st;
    art.group.visible = st.on;
    art.drops.visible = kind === 'wear';
    art.dirt.visible = kind === 'clog';
    art.dirt.count = Math.round(lerp(60, 520, level));
    for (const [k, list] of Object.entries(art.calls)) for (const c of list) c.visible = k === kind;
  }

  const DROP_RATE = 0.35;
  const dropCount = () => Math.round(lerp(16, art.drops.instanceMatrix.count, st.level));
  // i 番目の漏れる油の場所を out に入れて、大きさを返す
  function dropAt([a, b, c], i, th, rate, out) {
    const outer = i % 3 !== 0;
    const k = (a + th * rate) % 1;
    const phi = mod(outer ? th : th + Math.PI) + (k - 0.5) * 1.6;
    // 仕切り板をまたぐ所には出さない
    const s = phi < 0.12 || phi > TAU - 0.12 ? 0 : Math.min(1, Math.min(k, 1 - k) * 8);
    const r = outer ? Math.min(G.Ro - 0.6, lerp(outerFrom(phi, th), G.Ro, 0.3 + b * 0.4)) : Math.max(G.Rh + 0.6, lerp(G.Rh, innerTo(phi, th), 0.3 + b * 0.4));
    chamberToWorld(r * Math.cos(phi), 1 + c * (G.H - 1), r * Math.sin(phi), out);
    return s;
  }

  // 漏れる油は、ピストンが壁に接する所（外側は theta、内側はその反対）を、入口側から出口側へ追い越していく
  function moveDrops() {
    const { drops, seeds, m4, v } = art;
    const n = dropCount();
    drops.count = n;
    const th = state.theta;
    for (let i = 0; i < n; i++) {
      const s = dropAt(seeds[i], i, th, DROP_RATE, v);
      drops.setMatrixAt(i, m4.makeScale(s, s, s).setPosition(v));
    }
    drops.instanceMatrix.needsUpdate = true;
    chamberToWorld(G.Ro * Math.cos(th), G.H, G.Ro * Math.sin(th), art.calls.wear[0].position);
  }

  // ---------------------------------------------------------------- 画面の文字
  const buttons = [...document.querySelectorAll('#brk-kind button')];
  function paint() {
    const c = CASES[st.kind];
    $('brk-title').textContent = c.title;
    $('brk-text').textContent = c.text;
    $('brk-level-box').hidden = !c.level;
    $('brk-healthy').hidden = st.kind !== 'clog';
    $('brk-note').hidden = st.kind === 'none';
    $('brk-diff').classList.toggle('ok', st.kind === 'none');
    for (const b of buttons) {
      const on = b.dataset.kind === st.kind;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    }
  }
  const put = (id, text) => {
    if ($(id).textContent !== text) $(id).textContent = text;
  };
  function numbers() {
    const { actual, healthy } = st;
    const read = state.volume;
    // 棒の右端の量。流れた量に合わせて 0.02 → 0.05 → 0.1 L … と広げる
    let full = 0.02;
    for (let i = 0; full < healthy; i++) full *= i % 3 === 0 ? 2.5 : 2;
    put('brk-actual', ml(actual));
    put('brk-read', ml(read));
    $('brk-actual-bar').style.width = `${(actual / full) * 100}%`;
    $('brk-read-bar').style.width = `${(read / full) * 100}%`;
    const gap = ml(actual - read);
    const pct = fmt(leak() * 100, 0);
    const left = fmt((1 - block()) * 100, 0);
    put(
      'brk-diff',
      {
        none: L('差はありません', 'No difference'),
        wear: L(`${pct}% 少なく出る（差 ${gap}）`, `Reads ${pct}% low (${gap} missed)`),
        clog: L(`読みは合うが、流れは ${left}% に減る`, `Right reading, but only ${left}% of the flow`),
        magnet: L(`まったく数えない（差 ${gap}）`, `Counts nothing (${gap} missed)`),
      }[st.kind],
    );
    put('brk-healthy', L(`正常なら、同じ時間に ${ml(healthy)} 流れます`, `A healthy meter would pass ${ml(healthy)} in the same time`));
  }

  // 0 から数え直す（症状や程度を変えたとき）
  function restart() {
    st.actual = st.healthy = st.slip = 0;
    state.volume = 0;
    show();
    numbers();
  }
  function pick(kind) {
    st.kind = kind;
    paint();
    restart();
    onPick(kind);
  }
  for (const b of buttons) b.addEventListener('click', () => pick(b.dataset.kind));
  $('brk-level').addEventListener('input', (e) => {
    st.level = e.target.value / 100;
    restart();
  });

  return {
    get on() {
      return st.on;
    },
    get kind() {
      return st.kind;
    },
    get level() {
      return st.level;
    },
    // 磁石が外れていて、表示部へ回転が伝わらない
    slipping,
    // 書き出し用（motion.js）: 漏れている油。漏れていなければ null
    leaking: () =>
      st.on && st.kind === 'wear' ? { count: dropCount(), color: 0xff3b5c, rate: DROP_RATE, at: (i, th, rate, out) => dropAt(art.seeds[i], i, th, rate, out), lap: (i, th, rate) => Math.floor(art.seeds[i][0] + th * rate) } : null,
    // 具合の悪い流量計を実際に通る流量と、ピストンを回す流量（どちらも L/h）
    flow: () => state.flow * (1 - block()),
    pistonFlow: () => state.flow * (1 - block()) * (1 - leak()),
    start() {
      art ??= build();
      if (!st.on) st.keep = state.volume;
      st.on = true;
      $('break-card').hidden = false;
      pick(st.kind);
    },
    // 機種を替えたとき: 同じ症状のまま、はじめから見せ直す
    refresh: () => pick(st.kind),
    // 修理モードで、中の様子だけを見せる。選んでいた症状と程度は stop で元に戻す
    demo(kind) {
      st.back = [st.kind, st.level];
      [st.kind, st.level] = [kind, 0.7];
      this.start();
    },
    stop() {
      if (!st.on) return;
      st.on = false;
      state.volume = st.keep;
      $('break-card').hidden = true;
      show();
      if (st.back) [st.kind, st.level] = st.back;
      st.back = null;
    },
    // ピストンが dTheta だけ回り、dV だけ押し出したとき。読みに足す量を返す
    advance(dTheta, dV) {
      if (!st.on) return dV;
      st.actual += dV / (1 - leak());
      st.healthy += dV / (1 - leak()) / (1 - block());
      if (!slipping()) return dV;
      st.slip += dTheta;
      return 0;
    },
    // 積算計の側の部品に渡す状態。磁石が外れている間は、回転が伝わらない
    registerState: () => (st.on ? { ...state, theta: state.theta - st.slip, flow: slipping() ? 0 : Math.round(state.flow * (1 - block()) * (1 - leak())) } : state),
    update() {
      if (!st.on) return;
      if (st.kind === 'wear') {
        art.drops.visible = fluid.show.particles;
        moveDrops();
      }
      const label = art.calls.magnet[1].element.firstChild;
      if (label.textContent !== turning()) label.textContent = turning();
      numbers();
    },
  };
}
