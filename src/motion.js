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
// - 区画（青・橙）: 形が変わるものは渡せないので、コマごとの形を作って順に見せる（ぱらぱら漫画）

const FPS = 30; // ar.js の animationFrameRate と同じ
const STEPS = 40; // ピストン 1 周のコマ数
const FRAMES = 3; // 1 コマの長さ（FPS 単位）。1 周 4 秒
const BEADS = 64;
const SEG = 48;
const OFF = 0.001; // 消しておくときの大きさ（0 だと向きが決まらなくなる）

export const animated = (parts) => parts.some((p) => p.mode === 'ghost' || (p.id === 'topLid' && p.mode === 'hidden'));

/**
 * 今の見た目のまま動かすアニメーションを作る。返す group は、書き出す間だけシーンに足す
 * @param {{ parts: object[], fluid: object, state: object }} o
 */
export function buildMotion({ parts, fluid, state }) {
  const { T1, T2, T3 } = fluid.path;
  const cycles = Math.ceil((T1 + T2 + T3) / TAU);
  const n = cycles * STEPS;
  const at = (i) => (i * FRAMES) / FPS;
  const times = Array.from({ length: n + 1 }, (_, i) => at(i));
  const theta = (i) => (i / STEPS) * TAU;
  const tracks = [];

  // ---- 部品
  const nodes = [];
  for (const p of parts) if (p.moving && p.mode !== 'hidden') p.body.traverse((o) => !o.isMesh && nodes.push({ o, pos: [], quat: [] }));
  for (let i = 0; i <= n; i++) {
    for (const p of parts) if (p.moving) p.update({ ...state, theta: theta(i) });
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
  if (fluid.show.particles) {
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

  // ---- 計量室の区画
  if (fluid.show.pockets) {
    const frame = new THREE.Group();
    frame.rotation.y = CHAMBER_ROT;
    group.add(frame);
    const mats = [COLORS.filling, COLORS.emptying].map((color) => new THREE.MeshStandardMaterial({ color, roughness: 0.4, metalness: 0, transparent: true, opacity: 0.55 }));
    const cut = 0.1 / FPS; // コマの切り替えにかける時間。2 つのコマが重なって見えないように、ごく短くする
    for (let k = 0; k < STEPS; k++) {
      const t = [];
      const s = [];
      const key = (time, on) => {
        t.push(time);
        s.push(...Array(3).fill(on ? 1 : OFF));
      };
      key(0, k === 0);
      for (let c = 0; c < cycles; c++) {
        const t0 = at(c * STEPS + k);
        const t1 = at(c * STEPS + k + 1);
        if (t0 > 0) {
          key(t0 - cut, false);
          key(t0, true);
        }
        key(t1 - cut, true);
        key(t1, false);
      }
      // 終わりは、はじめと同じコマにそろえる
      if (k === 0) {
        key(at(n) - cut, false);
        key(at(n), true);
      } else if (t.at(-1) < at(n)) key(at(n), false);
      pocketShapes(theta(k)).forEach((geo, side) => {
        if (!geo) return;
        const mesh = new THREE.Mesh(geo, mats[side]);
        frame.add(mesh);
        tracks.push(new THREE.VectorKeyframeTrack(`${mesh.uuid}.scale`, t, s));
      });
    }
  }

  return { group, clip: new THREE.AnimationClip('flow', at(n), tracks) };
}

// 角度 theta のときの、入口側（青）と出口側（橙）の区画の形
function pocketShapes(theta) {
  const pos = [[], []];
  const a0 = G.plateHalf / G.Rh + 0.02;
  const y0 = 0.4;
  const y1 = G.H - 0.4;
  for (const outer of [true, false]) {
    const contact = mod(outer ? theta : theta + Math.PI);
    const radii = (phi) => {
      const r0 = outer ? outerFrom(phi, theta) + 0.15 : G.Rh + 0.15;
      const r1 = outer ? G.Ro - 0.15 : innerTo(phi, theta) - 0.15;
      return [r0, Math.max(r0, r1)];
    };
    for (const side of [0, 1]) {
      const from = side ? Math.max(a0, contact) : a0;
      const to = side ? TAU - a0 : Math.min(TAU - a0, contact);
      if (to - from < 0.02) continue;
      const m = Math.max(2, Math.ceil((SEG * (to - from)) / TAU));
      const p = (r, y, phi) => [r * Math.cos(phi), y, -r * Math.sin(phi)];
      const quad = (a, b, c, d) => pos[side].push(...a, ...b, ...c, ...a, ...c, ...d);
      for (let i = 0; i < m; i++) {
        const f0 = from + ((to - from) * i) / m;
        const f1 = from + ((to - from) * (i + 1)) / m;
        const [a, b] = radii(f0);
        const [c, d] = radii(f1);
        quad(p(a, y1, f0), p(b, y1, f0), p(d, y1, f1), p(c, y1, f1)); // 上
        quad(p(b, y0, f0), p(d, y0, f1), p(d, y1, f1), p(b, y1, f0)); // 外側
        quad(p(a, y1, f0), p(c, y1, f1), p(c, y0, f1), p(a, y0, f0)); // 内側
      }
    }
  }
  return pos.map((list) => {
    if (!list.length) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(list, 3));
    geo.computeVertexNormals();
    return geo;
  });
}
