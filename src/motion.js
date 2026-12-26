import * as THREE from 'three';
import { G, innerTo, outerFrom, mod, TAU } from './kinematics.js';
import { CHAMBER_ROT } from './parts/common.js';
import { COLORS } from './fluid.js';

// iPhone・iPad（Quick Look）に書き出す、中が動くアニメーション
//
// Quick Look はページから操作できないので、ピストン・磁石・歯車・油の粒・計量室の区画の動きを、
// くり返しても継ぎ目が見えない長さにまとめて、位置・向き・大きさの変化として渡す。
// - 部品: 角度を少しずつ進めて、動いた物の位置と向きを記録する
// - 油の粒: 1 粒ずつ、入口から出口までの道のりをたどらせる
// - 区画（青・橙）: 形が変わるものは渡せないので、細い板に分けて 1 枚ずつ伸び縮みさせる

const FPS = 30; // ar.js の animationFrameRate と同じ
const STEPS = 40; // ピストン 1 周のコマ数
const FRAMES = 3; // 1 コマの長さ（FPS 単位）。1 周 4 秒
const BEADS = 64;
const BARS = 48; // 区画を分ける数
const POOL = 3; // 区画の色を出す高さ (mm)。粒とピストンが見えるように低くする
const OFF = 0.001; // 消しておくときの大きさ（0 だと向きが決まらなくなる）

export const animated = (parts) => parts.some((p) => p.mode === 'ghost' || (p.id === 'topLid' && p.mode === 'hidden'));

/**
 * 今の見た目のまま動かすアニメーションを作る。返す group は、書き出す間だけシーンに足す
 * @param {object} o
 * @param {object[]} o.parts
 * @param {object} o.fluid
 * @param {object} o.state 今の状態。この角度から動きはじめる
 * @param {boolean} [o.oil] 油の粒と計量室の区画も動かす（分解しているときは false）
 * @param {boolean} [o.registerStopped] 表示部へ回転が伝わらない（磁石が外れている）
 * @param {object | null} [o.leak] すき間から漏れる油（breaker.leaking()）
 */
export function buildMotion({ parts, fluid, state, oil = true, registerStopped = false, leak = null }) {
  const { T1, T2, T3 } = fluid.path;
  const cycles = Math.ceil((T1 + T2 + T3) / TAU);
  const n = cycles * STEPS;
  const at = (i) => (i * FRAMES) / FPS;
  const times = Array.from({ length: n + 1 }, (_, i) => at(i));
  const theta = (i) => state.theta + (i / STEPS) * TAU;
  const tracks = [];

  // ---- 部品
  const nodes = [];
  for (const p of parts) if (p.moving && p.mode !== 'hidden') p.body.traverse((o) => !o.isMesh && nodes.push({ o, pos: [], quat: [] }));
  for (let i = 0; i <= n; i++) {
    for (const p of parts) if (p.moving && !(registerStopped && p.register)) p.update({ ...state, theta: theta(i) });
    for (const r of nodes) {
      r.pos.push(r.o.position.clone());
      r.quat.push(r.o.quaternion.clone());
    }
  }
  const up = new THREE.Vector3(0, 1, 0);
  const extra = new THREE.Quaternion();
  for (const { o, pos, quat } of nodes) {
    if (quat.some((q) => q.angleTo(quat[0]) > 1e-3)) {
      // 1 周の回転数が割り切れない物（ローラーなど）は、ごくわずかに速さを変えて継ぎ目を合わせる
      const gap = quat[n].clone().invert().multiply(quat[0]);
      const rest = Math.atan2(gap.y, gap.w) * 2;
      const fix = rest > Math.PI ? rest - TAU : rest < -Math.PI ? rest + TAU : rest;
      const values = [];
      let last = null;
      quat.forEach((q, i) => {
        q.multiply(extra.setFromAxisAngle(up, (fix * i) / n));
        if (last && last.dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w);
        last = q;
        values.push(q.x, q.y, q.z, q.w);
      });
      tracks.push(new THREE.QuaternionKeyframeTrack(`${o.uuid}.quaternion`, times, values));
    }
    if (pos.some((v) => v.distanceTo(pos[0]) > 1e-3)) tracks.push(new THREE.VectorKeyframeTrack(`${o.uuid}.position`, times, pos.flatMap((v) => v.toArray())));
  }

  const group = new THREE.Group();

  // ---- 油の粒
  if (oil && fluid.show.particles) {
    const geo = new THREE.SphereGeometry(1.1, 10, 8);
    const mat = new THREE.MeshStandardMaterial({ color: COLORS.particle, roughness: 0.4, metalness: 0 });
    const period = cycles * TAU;
    const v = new THREE.Vector3();
    for (let k = 0; k < BEADS; k++) {
      const bead = new THREE.Mesh(geo, mat);
      group.add(bead);
      const offset = (k / BEADS) * period;
      const path = [];
      const size = [];
      let end = null;
      for (let i = 0; i <= n; i++) {
        const shown = fluid.trace(k, mod(offset + theta(i), period), theta(i), v);
        size.push(...Array(3).fill(shown ? 1 : OFF));
        // 出口を出た直後は、その場で消えてから入口へ戻る
        if (!shown && end) v.copy(end);
        end = shown ? v.clone() : null;
        path.push(v.x, v.y, v.z);
      }
      tracks.push(new THREE.VectorKeyframeTrack(`${bead.uuid}.position`, times, path));
      tracks.push(new THREE.VectorKeyframeTrack(`${bead.uuid}.scale`, times, size));
    }
  }

  // ---- ピストンのすき間から漏れる油
  if (oil && leak && fluid.show.particles) {
    // 画面ではいつも手前に描いているが、AR ではピストンの陰に隠れるので、上の面の少し上に出す
    const y = G.H + 1.6;
    const geo = new THREE.SphereGeometry(1.5, 10, 8);
    const mat = new THREE.MeshStandardMaterial({ color: leak.color, emissive: leak.color, emissiveIntensity: 0.5, roughness: 0.5 });
    const rate = Math.round(leak.rate * cycles * TAU) / (cycles * TAU); // 継ぎ目が合う速さにする
    const v = new THREE.Vector3();
    for (let k = 0; k < leak.count; k++) {
      const drop = new THREE.Mesh(geo, mat);
      group.add(drop);
      const path = [];
      const size = [];
      for (let i = 0; i <= n; i++) {
        size.push(...Array(3).fill(Math.max(OFF, leak.at(k, theta(i % n), rate, v))));
        // 一回りして後ろへ戻るときは、消えてから動かす
        if (i && leak.lap(k, theta(i), rate) !== leak.lap(k, theta(i - 1), rate)) size.fill(OFF, i * 3 - 3);
        path.push(v.x, y, v.z);
      }
      tracks.push(new THREE.VectorKeyframeTrack(`${drop.uuid}.position`, times, path));
      tracks.push(new THREE.VectorKeyframeTrack(`${drop.uuid}.scale`, times, size));
    }
  }

  // ---- 計量室の区画
  // 部屋を細い放射状の板に分け、1 枚ずつ長さを変える。外側は外壁から、内側はハブから伸びる。
  // 青から橙へまとめて変わる瞬間（ピストンが仕切り板を過ぎたとき）に、すき間も重なりのちらつきも
  // 出ないように、橙を青のすぐ下に先に出してから、青を消す。
  if (oil && fluid.show.pockets) {
    const frame = new THREE.Group();
    frame.rotation.y = CHAMBER_ROT;
    group.add(frame);
    const mats = [COLORS.filling, COLORS.emptying].map((color) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0 }));
    const a0 = G.plateHalf / G.Rh + 0.02;
    const width = (TAU - 2 * a0) / BARS;
    for (const outer of [true, false]) {
      const from = outer ? G.Ro - 0.1 : G.Rh + 0.1;
      const geo = barGeometry(outer ? -1 : 1, (outer ? G.Ro : G.Ro - 3) * Math.tan(width / 2));
      for (let b = 0; b < BARS; b++) {
        const phi = a0 + width * (b + 0.5);
        const lengths = [];
        const blue = [];
        for (let i = 0; i <= n; i++) {
          const th = mod(theta(i % n));
          lengths.push(Math.max(OFF, outer ? from - outerFrom(phi, th) : innerTo(phi, th) - from));
          blue.push(phi < mod(outer ? th : th + Math.PI));
        }
        for (const side of [0, 1]) {
          const mesh = new THREE.Mesh(geo, mats[side]);
          mesh.position.set(from * Math.cos(phi), POOL - side * 0.3, -from * Math.sin(phi));
          mesh.rotation.y = phi;
          frame.add(mesh);
          const size = lengths.flatMap((len, i) => {
            const on = side ? !blue[i] || !blue[(i + 1) % n] : blue[i];
            return on ? [len, 1, 1] : [OFF, OFF, OFF];
          });
          tracks.push(new THREE.VectorKeyframeTrack(`${mesh.uuid}.scale`, times, size));
        }
      }
    }
  }

  return { group, clip: new THREE.AnimationClip('flow', at(n), tracks) };
}

/**
 * 外から見たとき: 文字盤の針と数字だけを動かす。1 L 進んだら、はじめに戻る
 * @param {object} counter 積算計の部品
 * @param {object} state
 */
export function buildCounterClip(counter, state) {
  const TURNS = 10; // 針は 1 周 0.1 L
  const n = TURNS * 24;
  const seconds = 120;
  const times = Array.from({ length: n + 1 }, (_, i) => (seconds * i) / n);
  const nodes = [];
  counter.body.traverse((o) => !o.isMesh && o !== counter.body && nodes.push({ o, values: [] }));
  for (let i = 0; i <= n; i++) {
    counter.update({ ...state, volume: state.volume + i / n });
    for (const { o, values } of nodes) values.push(...o.quaternion.toArray());
  }
  counter.update(state);
  return new THREE.AnimationClip('counter', seconds, nodes.map(({ o, values }) => new THREE.QuaternionKeyframeTrack(`${o.uuid}.quaternion`, times, values)));
}

// 上から見える細い板。長さ 1（dir の向き）、幅は half の 2 倍
function barGeometry(dir, half) {
  const x0 = Math.min(0, dir);
  const x1 = Math.max(0, dir);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([x0, 0, half, x1, 0, half, x1, 0, -half, x0, 0, half, x1, 0, -half, x0, 0, -half], 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(Array(6).fill([0, 1, 0]).flat(), 3));
  return geo;
}
