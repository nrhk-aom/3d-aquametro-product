import * as THREE from 'three';
import { L } from './i18n.js';

// 1 つずつ分解する手順。部品の分解の向き（explode）で、上にある部品から順に外す。
// 手順はこの 3D モデルの組み立て順を逆にたどったもので、メーカーの整備手順ではない。

// 外し方。書いていない部品は「外す」
const VERBS = {
  strainer: () => L('引き抜く', 'Pull out'),
  chamber: () => L('取り出す', 'Lift out'),
  plate: () => L('取り出す', 'Lift out'),
  piston: () => L('取り出す', 'Lift out'),
  roller: () => L('取り出す', 'Lift out'),
  driver: () => L('取り出す', 'Lift out'),
  tempSensor: () => L('抜く', 'Pull out'),
};
const verbOf = (p) => (VERBS[p.id] ?? (() => L('外す', 'Remove')))();

// 区切りで添える一言
const NOTES = {
  topLid: () => L('ここから下は、油が入っている本体の中です。', 'Below this point is the inside of the housing, which is filled with oil.'),
  cover: () => L('計量室が開いて、中のピストンが見えるようになります。', 'The measuring chamber is now open and the piston inside can be seen.'),
  smallGasket: () => L('計量室の下で、入口・出口の流路との間をふさいでいたガスケットです。', 'This gasket sealed the measuring chamber against the inlet and outlet passages below it.'),
};
const REGISTER_END = () => L('ここまでが機種ごとに違う表示部です。この下は全機種で共通の計量部です。', 'That was the last part of the register, which differs by model. Everything below is the measuring part, common to all models.');

// 本体の中にあって、外から見えにくい部品。外すときは本体を透かす
const INSIDE = new Set(['strainer', 'smallGasket', 'chamber', 'plate']);

// 外す順。分解の向きが上にあるものから。上に動かない部品（入口ストレーナー）は最後
export function disassemblyOrder(parts) {
  return parts
    .filter((p) => p.mode !== 'hidden' && p.explode.lengthSq() > 0)
    .sort((a, b) => b.explode.y - a.explode.y || Math.abs(b.explode.x) - Math.abs(a.explode.x));
}

// 今外す部品は、まず少しだけ（PEEK mm）持ち上げて近くで見せる。次の手順で分解の位置まで上げる
const PEEK = 75;
const peekOf = (p) => Math.min(1, PEEK / p.explode.length());

const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const VIEW_DIR = new THREE.Vector3(205, 165, 280).normalize();

// ------------------------------------------------------------------ AR 用の矢印
//
// AR（WebXR）の間はカメラがスマホそのものなので、外す部品へ寄れない。代わりに部品の上に下向きの矢印を出す。
// iPhone の Quick Look に書き出す通しのアニメーションでも、同じ矢印を部品から部品へ動かす。

const ARROW_LEN = 34; // mm
export function createArrow() {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffb21e, emissive: 0x8a5200, roughness: 0.4, metalness: 0.1 });
  const g = new THREE.Group();
  g.name = 'stepArrow';
  const head = new THREE.Mesh(new THREE.ConeGeometry(8, 15, 24).rotateX(Math.PI), mat);
  head.position.y = 7.5;
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, ARROW_LEN - 15, 16), mat);
  shaft.position.y = 15 + (ARROW_LEN - 15) / 2;
  g.add(head, shaft);
  g.visible = false;
  return g;
}

// 部品の上の真ん中（組み立てた位置、mm）
function topOf(p) {
  const pos = p.root.position.clone();
  p.root.position.set(0, 0, 0);
  p.root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  p.root.traverseVisible((o) => {
    if (!o.isMesh || o.userData.isCap) return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    box.union(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld));
  });
  p.root.position.copy(pos);
  p.root.updateMatrixWorld(true);
  if (box.isEmpty()) return new THREE.Vector3();
  // 親（model）の座標に直す
  const c = box.getCenter(new THREE.Vector3());
  c.y = box.max.y;
  return p.root.parent ? p.root.parent.worldToLocal(c) : c;
}

// ------------------------------------------------------------------ iPhone（Quick Look）用の通しのアニメーション
//
// 上の部品から順に、1 つずつ分解の位置まで持ち上げる。最後に、はじめの形まで組み立て直して、くり返す。
// 途中の手順から始めるときは、残りの部品だけを渡し、今持ち上げている量を from で決める。
// Quick Look はページから操作できないので、「次へ」の代わりに一定の間隔で進む。

const HOLD = 0.6; // 矢印で示してから持ち上げはじめるまで（秒）
const MOVE = 1.1; // 持ち上げる時間
const GAP = 0.2;
const END_HOLD = 2.5;
const REASSEMBLE = 2.0;
const LOOP_HOLD = 1.2;
const SAMPLES = 8;

export function buildDisassemblyClip(order, arrow, from = () => 0) {
  const per = HOLD + MOVE + GAP;
  const tDone = order.length * per;
  const tBack = tDone + END_HOLD;
  const duration = tBack + REASSEMBLE + LOOP_HOLD;
  const eps = 1 / 60;
  const tracks = [];
  const arrowT = [];
  const arrowV = [];
  const pushArrow = (t, v) => {
    arrowT.push(t);
    arrowV.push(v.x, v.y, v.z);
  };
  const off = new THREE.Vector3(0, 10, 0);
  let first = null;
  order.forEach((p, i) => {
    const t0 = i * per;
    const k0 = from(p);
    const times = [];
    const values = [];
    const key = (t, k) => {
      times.push(t);
      values.push(p.explode.x * k, p.explode.y * k, p.explode.z * k);
    };
    const top = topOf(p).add(off).addScaledVector(p.explode, k0);
    first ??= top;
    key(0, k0);
    if (i > 0) pushArrow(t0 - eps, arrowV.length ? new THREE.Vector3(...arrowV.slice(-3)) : top);
    pushArrow(t0, top);
    key(t0 + HOLD, k0);
    pushArrow(t0 + HOLD, top);
    for (let s = 1; s <= SAMPLES; s++) {
      const k = THREE.MathUtils.lerp(k0, 1, ease(s / SAMPLES));
      const t = t0 + HOLD + (MOVE * s) / SAMPLES;
      key(t, k);
      pushArrow(t, top.clone().addScaledVector(p.explode, k - k0));
    }
    key(tBack, 1);
    for (let s = 1; s <= SAMPLES; s++) key(tBack + (REASSEMBLE * s) / SAMPLES, THREE.MathUtils.lerp(1, k0, ease(s / SAMPLES)));
    key(duration, k0);
    tracks.push(new THREE.VectorKeyframeTrack(`${p.root.uuid}.position`, times, values));
  });
  if (arrow && order.length) {
    // 最後の部品を持ち上げたら、矢印は消す（大きさを 0 にする）
    pushArrow(tDone, new THREE.Vector3(...arrowV.slice(-3)));
    pushArrow(tDone + eps, first);
    pushArrow(duration, first);
    tracks.push(new THREE.VectorKeyframeTrack(`${arrow.uuid}.position`, arrowT, arrowV));
    tracks.push(new THREE.VectorKeyframeTrack(`${arrow.uuid}.scale`, [0, tDone - GAP, tDone, duration], [1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0]));
  }
  return new THREE.AnimationClip('disassembly', duration, tracks);
}

export function createStepper({ camera, getParts, getVariant, setMode, baseMode, flyTo, onStart, onStop, arrow = null, isAR = () => false }) {
  const $ = (id) => document.getElementById(id);
  const el = $('stepper');
  const st = { on: false, list: [], i: 0, current: null };

  // 組み立てた位置（k = 0）の箱。k = 1 なら分解した位置
  function restBox(p, k = 0) {
    const box = new THREE.Box3().setFromObject(p.root);
    if (box.isEmpty()) return box;
    return box.translate(p.root.position.clone().negate().addScaledVector(p.explode, k));
  }

  // 箱が、メニューと説明に隠れない場所に収まるように寄る
  function frameBox(box, minSize = 70) {
    // AR の間はスマホがカメラなので寄れない（矢印で示す）
    if (box.isEmpty() || isAR()) return;
    const W = innerWidth;
    const H = innerHeight;
    let right = W;
    const panel = document.getElementById('panel');
    if (panel.classList.contains('open') && W > 700) right = Math.min(right, panel.getBoundingClientRect().left);
    const top = W > 700 ? 64 : 56;
    // 横にしたスマホでは説明が左に出る（src/menu.css）。その右側を使う
    const beside = W > 700 && H <= 480;
    const left = beside ? el.getBoundingClientRect().right : 0;
    const bottom = beside ? H : Math.min(H, el.getBoundingClientRect().top);
    const c = box.getCenter(new THREE.Vector3());
    // 端に貼り付かないよう、箱を少し大きくとる
    const diag = box.getSize(new THREE.Vector3()).length();
    box = box.clone().expandByScalar(Math.max(diag * 0.12, (minSize - diag) / 3.5));
    const tanH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const tanW = tanH * camera.aspect;
    const fwd = VIEW_DIR.clone().negate();
    const r = new THREE.Vector3().crossVectors(fwd, camera.up).normalize();
    const u = new THREE.Vector3().crossVectors(r, fwd);
    // 空いている場所（-1〜1）。少し余白をとる
    const x0 = (left / W) * 2 - 1 + 0.1;
    const x1 = (right / W) * 2 - 1 - 0.1;
    const y1 = 1 - (top / H) * 2 - 0.06;
    const y0 = 1 - (bottom / H) * 2 + 0.08;
    const nx = (x0 + x1) / 2;
    const ny = (y0 + y1) / 2;
    const corners = [];
    for (const X of [box.min.x, box.max.x]) for (const Y of [box.min.y, box.max.y]) for (const Z of [box.min.z, box.max.z]) corners.push(new THREE.Vector3(X, Y, Z));
    // 角がすべて空き場所に入る距離を探し、映った範囲の中心が空き場所の中心に来るように注視点をずらす（数回くり返す）
    let or = -nx;
    let ou = -ny;
    const place = (dist) => {
      const target = c.clone().addScaledVector(r, or * dist * tanW).addScaledVector(u, ou * dist * tanH);
      const eye = target.clone().addScaledVector(VIEW_DIR, dist);
      let ok = true;
      const ext = [Infinity, -Infinity, Infinity, -Infinity];
      for (const q of corners) {
        const d = q.clone().sub(eye);
        const z = d.dot(fwd);
        if (z <= 1) {
          ok = false;
          continue;
        }
        const px = d.dot(r) / (z * tanW);
        const py = d.dot(u) / (z * tanH);
        ext[0] = Math.min(ext[0], px);
        ext[1] = Math.max(ext[1], px);
        ext[2] = Math.min(ext[2], py);
        ext[3] = Math.max(ext[3], py);
      }
      const fits = ok && ext[0] >= x0 && ext[1] <= x1 && ext[2] >= y0 && ext[3] <= y1;
      return { target, fits, ext };
    };
    let dist = 3000;
    for (let it = 0; it < 4; it++) {
      let lo = 20;
      let hi = 3000;
      for (let k = 0; k < 28; k++) {
        const mid = (lo + hi) / 2;
        if (place(mid).fits) hi = mid;
        else lo = mid;
      }
      dist = hi;
      const { ext } = place(dist);
      or += ((ext[0] + ext[1]) / 2 - nx) * 0.9;
      ou += ((ext[2] + ext[3]) / 2 - ny) * 0.9;
    }
    {
      let lo = 20;
      let hi = 3000;
      for (let k = 0; k < 28; k++) {
        const mid = (lo + hi) / 2;
        if (place(mid).fits) hi = mid;
        else lo = mid;
      }
      dist = hi;
    }
    const { target } = place(dist);
    flyTo(target.clone().addScaledVector(VIEW_DIR, dist).toArray(), target.toArray(), { fit: false });
  }

  function partFrame(p) {
    // 組み立てた位置と外した位置の両方が入るように寄る
    frameBox(restBox(p, 0).union(restBox(p, peekOf(p))));
  }

  function allBox(k) {
    const box = new THREE.Box3();
    for (const p of getParts()) if (p.mode !== 'hidden') box.union(restBox(p, p.liftTarget ? k : 0));
    return box;
  }

  // 矢印を今外す部品の上に置く（AR の間だけ）
  let arrowTop = null;
  let bob = 0;
  function placeArrow(dt) {
    if (!arrow) return;
    const cur = st.on && isAR() ? st.current : null;
    arrow.visible = !!cur;
    if (!cur) return;
    if (!arrowTop || arrowTop.part !== cur) arrowTop = { part: cur, top: topOf(cur) };
    bob += dt;
    arrow.position.copy(arrowTop.top).addScaledVector(cur.explode, lift(cur));
    arrow.position.y += 10 + 5 * (1 + Math.sin(bob * 4));
  }

  function setHighlight(p) {
    if (st.current && st.current !== p) st.current.setHighlight(false);
    st.current = p;
    if (p) p.setHighlight(true);
  }

  function render() {
    const n = st.list.length;
    const i = st.i;
    const v = getVariant();
    const housing = getParts().find((p) => p.id === 'housing');
    // 外した部品は上に浮かべる。今外す部品より前のものは透かす
    st.list.forEach((p, k) => {
      p.liftTarget = k < i - 1 || i > n ? 1 : k === i - 1 ? peekOf(p) : 0;
      const m = i <= n && k < i - 1 ? 'ghost' : baseMode(p);
      if (p.mode !== m) setMode(p, m);
    });
    const cur = i >= 1 && i <= n ? st.list[i - 1] : null;
    if (housing) setMode(housing, cur && INSIDE.has(cur.id) ? 'ghost' : baseMode(housing));
    setHighlight(cur);

    $('st-est').hidden = !cur?.estimate;
    $('st-bar').style.width = `${(Math.min(i, n) / n) * 100}%`;
    $('st-prev').disabled = i === 0;
    $('st-next').textContent = i > n ? L('はじめから', 'Start over') : L('次へ →', 'Next →');
    if (i === 0) {
      $('st-count').textContent = L(`分解の手順（全 ${n} ステップ）`, `Disassembly (${n} steps)`);
      $('st-title').textContent = L(`${v.name} を上から順に分解します`, `Take the ${v.name} apart from the top down`);
      $('st-note').textContent = L('「次へ」を押すたびに部品を 1 つ外して、その部品の役目を説明します。「前へ」で元に戻せます。', 'Each time you press Next, one part is removed and its role is explained. Press Back to put it back.');
      const keys = matchMedia('(pointer: fine)').matches ? L('キーボードの ← → でも進められます。', ' You can also use the ← and → keys.') : '';
      $('st-role').textContent = L('順番はこの 3D モデルの組み立て順を逆にたどったもので、メーカーの整備手順ではありません。', 'The order simply reverses how this 3D model is put together; it is not the manufacturer’s maintenance procedure.') + keys;
      if (isAR()) $('st-role').textContent = L('外す部品は光らせて、上に矢印を出します。スマホを近づけたり、まわりを歩いたりして見てください。', 'The part to remove lights up and has an arrow above it. Move your phone closer or walk around to look at it.');
      frameBox(allBox(0));
    } else if (cur) {
      $('st-count').textContent = L(`ステップ ${i} / ${n}・${verbOf(cur)}`, `Step ${i} of ${n} · ${verbOf(cur)}`);
      $('st-title').textContent = cur.name;
      const next = st.list[i];
      const notes = [];
      if (NOTES[cur.id]) notes.push(NOTES[cur.id]());
      if (cur.register && !next?.register) notes.push(REGISTER_END());
      $('st-note').textContent = notes.join(' ');
      $('st-note').hidden = !notes.length;
      $('st-role').textContent = cur.role;
      partFrame(cur);
    } else {
      $('st-count').textContent = L('分解の終わり', 'Finished');
      $('st-title').textContent = L('ハウジング（本体）だけが残りました', 'Only the housing is left');
      $('st-note').textContent = L(`${n} 個の部品を外しました。「前へ」で 1 つずつ組み立て直せます。`, `${n} parts have been removed. Press Back to put them back one at a time.`);
      $('st-role').textContent = housing?.role ?? '';
      frameBox(allBox(1));
    }
    if (i === 0 || !cur) $('st-note').hidden = false;
  }

  function go(i) {
    if (!st.on) return;
    const n = st.list.length;
    st.i = Math.max(0, Math.min(n + 1, i));
    render();
  }

  function start() {
    onStart();
    st.on = true;
    st.list = disassemblyOrder(getParts());
    st.i = 0;
    el.hidden = false;
    document.body.classList.add('stepping');
    render();
  }

  function stop({ assemble = true } = {}) {
    if (!st.on) return;
    st.on = false;
    setHighlight(null);
    for (const p of getParts()) {
      if (assemble) p.liftTarget = 0;
      if (p.mode === 'ghost') setMode(p, baseMode(p));
    }
    el.hidden = true;
    document.body.classList.remove('stepping');
    onStop?.();
  }

  $('st-next').addEventListener('click', () => go(st.i > st.list.length ? 0 : st.i + 1));
  $('st-prev').addEventListener('click', () => go(st.i - 1));
  $('st-close').addEventListener('click', () => stop());
  addEventListener('keydown', (e) => {
    if (!st.on || e.target.closest?.('input, select, textarea')) return;
    if (e.key === 'ArrowRight') go(st.i + 1);
    else if (e.key === 'ArrowLeft') go(st.i - 1);
    else if (e.key === 'Escape') stop();
  });

  // 毎フレーム: 浮かべる量を動かす（1 部品 1.1 秒）
  function update(dt) {
    for (const p of getParts()) {
      const target = p.liftTarget ?? 0;
      const t = p.liftT ?? 0;
      if (t !== target) p.liftT = t < target ? Math.min(target, t + dt / 1.1) : Math.max(target, t - dt / 1.1);
    }
    placeArrow(dt);
  }
  const lift = (p) => ease(p.liftT ?? 0);

  return {
    start,
    stop,
    go,
    update,
    refresh: () => st.on && render(),
    lift,
    // この部品が、今の手順で持ち上がっている量（動いている途中なら、着いた先）
    targetOf: (p) => ease(p.liftTarget ?? 0),
    get on() {
      return st.on;
    },
    get current() {
      return st.current;
    },
    get state() {
      return st;
    },
  };
}
