import * as THREE from 'three';
import { TAU } from './liquids.js';
import { buildMotion } from '../motion.js';
import { CYCLE_VOLUME_L } from '../kinematics.js';

// iPhone・iPad（Quick Look）に書き出す、測定方式くらべの動き
//
// 3 台とも同じ長さ（回転ピストン式の 1 くり返し = 16 秒）にそろえて、継ぎ目なくくり返す。
// - 羽根車式: 羽根車と磁石を回し、粒を入口から出口まで流す。速さの比は画面と同じにする
// - コリオリ式: 曲がる管は渡せないので、輪切りにして 1 切れずつ動かす。切れ目の段差は 0.2 mm ほど

const SECONDS = 16;
const PISTON_TURNS = 4; // 16 秒のあいだに回転ピストンが回る数（../motion.js）
const OFF = 0.001;

const solid = (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0 });
const timesOf = (n) => Array.from({ length: n + 1 }, (_, i) => (SECONDS * i) / n);

function rotary(m) {
  const { group, clip } = buildMotion({ parts: m.parts, fluid: m.fluid, state: m.state });
  m.fluid.group.parent.add(group);
  m.fluid.pockets.visible = false;
  return { group, tracks: clip.tracks };
}

function impeller(m, flow) {
  const group = new THREE.Group();
  m.group.add(group);
  const tracks = [];
  // 回転ピストン式との回る速さの比を保ち、ちょうど割り切れる回数にする
  const piston = flow / 3600 / CYCLE_VOLUME_L;
  const turns = m.q.stopped ? 0 : Math.max(1, Math.round((PISTON_TURNS * m.q.rps) / piston));
  if (turns) {
    const n = turns * 12;
    const up = new THREE.Vector3(0, 1, 0);
    const q = new THREE.Quaternion();
    const values = timesOf(n).flatMap((_, i) => q.setFromAxisAngle(up, m.angle + (i / 12) * TAU).toArray());
    for (const o of m.spin) tracks.push(new THREE.QuaternionKeyframeTrack(`${o.uuid}.quaternion`, timesOf(n), values));
  }
  if (m.show.particles) {
    const n = 120;
    const times = timesOf(n);
    const mat = solid(m.beads.color);
    const v = new THREE.Vector3();
    for (const o of m.beads.list) {
      const bead = new THREE.Mesh(m.beads.geometry, mat);
      group.add(bead);
      const path = [];
      const size = [];
      let last = -1;
      for (let i = 0; i <= n; i++) {
        const p = (o.p + i / n) % 1;
        m.beads.at(o, p, 2, v);
        const wrap = p < last; // 出口から入口へ戻るところは、消えて動かす
        if (wrap) size.fill(OFF, size.length - 3);
        size.push(...Array(3).fill(wrap ? OFF : 1));
        path.push(v.x, v.y, v.z);
        last = p;
      }
      tracks.push(new THREE.VectorKeyframeTrack(`${bead.uuid}.position`, times, path), new THREE.VectorKeyframeTrack(`${bead.uuid}.scale`, times, size));
    }
  }
  return { group, tracks };
}

const SLICE = 4; // 1 切れの長さ（TubeGeometry の区切りの数）
function slices(mesh, rings) {
  const geo = mesh.geometry;
  const { position, normal } = geo.attributes;
  const radial = position.count / (rings + 1);
  const out = [];
  for (let a = 0; a < rings; a += SLICE) {
    const b = Math.min(rings, a + SLICE);
    const g = new THREE.BufferGeometry();
    const from = a * radial;
    const count = (b - a + 1) * radial;
    g.setAttribute('position', new THREE.BufferAttribute(position.array.slice(from * 3, (from + count) * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(normal.array.slice(from * 3, (from + count) * 3), 3));
    const idx = [];
    for (let i = a * (radial - 1) * 6; i < b * (radial - 1) * 6; i++) idx.push(geo.index.getX(i) - from);
    g.setIndex(idx);
    out.push({ geo: g, mid: (a + b) / 2 / rings });
  }
  return out;
}

function coriolis(m, flow) {
  const { disp, tubes, riders, flowPaths, bead, arrows, tubeZ, legX, pickY, rings } = m.rig;
  const group = new THREE.Group();
  m.group.add(group);
  const tracks = [];
  const { st } = m;
  const keep = st.wt;
  const cycles = Math.max(1, Math.round(m.q.f * m.slow * SECONDS));
  const n = cycles * 12;
  const times = timesOf(n);
  const phase = (i) => keep + (i / 12) * TAU;
  // 位相ごとに z のずれを記録する
  const zTrack = (o, x, y, z, at) => {
    const values = [];
    for (let i = 0; i <= n; i++) {
      st.wt = phase(i);
      values.push(x, y, z + at(i));
    }
    tracks.push(new THREE.VectorKeyframeTrack(`${o.uuid}.position`, times, values));
  };

  const hidden = [];
  const hide = (o) => {
    hidden.push([o, o.visible]);
    o.visible = false;
  };
  const p = new THREE.Vector3();
  for (const t of tubes)
    for (const mesh of [t.mesh, t.fluid]) {
      if (!mesh.visible) continue;
      // 管が不透明なら、中の液体は見えない
      if (mesh === t.fluid && m.byId.tubes.mode === 'solid') {
        hide(mesh);
        continue;
      }
      // 今の形はすでに振れているので、その分を引いて動かす
      for (const { geo, mid } of slices(mesh, rings)) {
        t.curve.getPointAt(mid, p);
        const { x, y } = p;
        st.wt = keep;
        const now = disp(x, y, t.sg);
        const s = new THREE.Mesh(geo, mesh.material);
        group.add(s);
        zTrack(s, 0, 0, -now, () => disp(x, y, t.sg));
      }
      hide(mesh);
    }
  for (const r of riders) zTrack(r.mesh, r.mesh.position.x, r.mesh.position.y, r.mesh.userData.base.z, () => disp(r.x, r.y, r.sg));

  if (m.show.particles) {
    const mat = solid(bead.color);
    const N = 26;
    flowPaths.forEach((path, k) => {
      const sg = k === 0 ? 1 : -1;
      for (let j = 0; j < N; j++) {
        const o = new THREE.Mesh(bead.geometry, mat);
        group.add(o);
        const pos = [];
        const size = [];
        let last = -1;
        for (let i = 0; i <= n; i++) {
          st.wt = phase(i);
          const u = (j / N + i / n) % 1;
          path.getPointAt(u, p);
          pos.push(p.x, p.y, p.z + disp(p.x, p.y, sg));
          const wrap = u < last;
          if (wrap) size.fill(OFF, size.length - 3);
          size.push(...Array(3).fill(wrap ? OFF : 1));
          last = u;
        }
        tracks.push(new THREE.VectorKeyframeTrack(`${o.uuid}.position`, times, pos), new THREE.VectorKeyframeTrack(`${o.uuid}.scale`, times, size));
      }
    });
  }

  // コリオリ力の矢印。向きが変わるので、両向きを置いて、片方だけを出す
  for (const a of arrows) hide(a.a);
  if (m.show.arrows && st.flowNorm > 0) {
    const mat = solid(0xffd34d);
    const shaft = new THREE.CylinderGeometry(0.5, 0.5, 1, 8).rotateX(Math.PI / 2).translate(0, 0, 0.5);
    const head = new THREE.ConeGeometry(2.5, 7, 12).rotateX(Math.PI / 2);
    for (const a of arrows)
      for (const dir of [1, -1]) {
        const o = new THREE.Group();
        const line = new THREE.Mesh(shaft, mat);
        const tip = new THREE.Mesh(head, mat);
        o.add(line, tip);
        if (dir < 0) o.rotation.y = Math.PI;
        group.add(o);
        const len = [];
        const at = [];
        const size = [];
        const root = [];
        for (let i = 0; i <= n; i++) {
          st.wt = phase(i);
          const F = a.sg * -a.side * Math.cos(st.wt) * Math.min(1.4, st.flowNorm * 1.6);
          const l = 10 + 28 * Math.abs(F);
          const on = F * dir > 0.06;
          root.push(a.x, a.y, a.sg * tubeZ + disp(a.x, a.y, a.sg));
          size.push(...Array(3).fill(on ? 1 : OFF));
          len.push(1, 1, l - 7);
          at.push(0, 0, l - 3.5);
        }
        tracks.push(
          new THREE.VectorKeyframeTrack(`${o.uuid}.position`, times, root),
          new THREE.VectorKeyframeTrack(`${o.uuid}.scale`, times, size),
          new THREE.VectorKeyframeTrack(`${line.uuid}.scale`, times, len),
          new THREE.VectorKeyframeTrack(`${tip.uuid}.position`, times, at),
        );
      }
  }

  // センサーどうしを結ぶ線。ねじれると傾く
  if (m.show.twistLine) {
    const geo = new THREE.CylinderGeometry(0.6, 0.6, 2 * legX, 8).rotateZ(Math.PI / 2);
    const mat = solid(0x7dffb0);
    const up = new THREE.Vector3(0, 1, 0);
    const q = new THREE.Quaternion();
    for (const t of tubes) {
      const o = new THREE.Mesh(geo, mat);
      group.add(o);
      const pos = [];
      const rot = [];
      for (let i = 0; i <= n; i++) {
        st.wt = phase(i);
        const a = disp(-legX, pickY, t.sg);
        const b = disp(legX, pickY, t.sg);
        pos.push(0, pickY, t.sg * tubeZ + (a + b) / 2);
        rot.push(...q.setFromAxisAngle(up, -Math.atan2(b - a, 2 * legX)).toArray());
      }
      tracks.push(new THREE.VectorKeyframeTrack(`${o.uuid}.position`, times, pos), new THREE.QuaternionKeyframeTrack(`${o.uuid}.quaternion`, times, rot));
    }
  }
  st.wt = keep;
  return { group, tracks, restore: () => hidden.forEach(([o, v]) => (o.visible = v)) };
}

const BUILD = { rotary, impeller, coriolis };

/** 選んだ流量計の動きを作る。restore() で元に戻す */
export function buildMeterMotion(meters, flow) {
  const made = meters.map((m) => BUILD[m.id](m, flow));
  return {
    clip: new THREE.AnimationClip('flow', SECONDS, made.flatMap((x) => x.tracks)),
    restore() {
      for (const x of made) {
        x.group.removeFromParent();
        x.restore?.();
      }
    },
  };
}
