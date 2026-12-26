import { L } from '../i18n.js';
import * as THREE from 'three';
import { TAU } from './liquids.js';
import { createPartSet } from './partset.js';

// 羽根車式（DOMINO AMD / PMD、DN 25 の目安）
//
// 資料（5200e データシート）で分かること:
//   - 「速度で測る方式。マルチジェット（複数の噴流）の羽根車」
//   - 計量部と表示部は分かれていて、信号は計量室の密閉したふたごしに磁気で伝える
//   - AMD DN 25: Qmin 140 / Qt 280 / Qcont 3500 / Qmax 5000 L/h、動き始め 22 L/h
//   - 誤差 ±2 %（Qt〜Qmax）、±5 %（Qmin〜Qt）。主に粘度 4 cSt まで
//   - AMD: 本体と計量室はステンレス（CrNiMo）、軸受は PTFE かグラファイト。面間 165 mm
// 計量室の中の形（噴流の穴の数・羽根の枚数）は資料に図がないので推定。
//
// 単位は mm。配管の中心を y = 0、流れは -x → +x。

const R_BODY = 54;
const R_CUP_IN = 34;
const R_CUP_OUT = 38;
const R_ANN = 46; // 計量カップの外側の通り道
const Y_JET_IN = -24; // 入口の噴流の高さ
const Y_JET_OUT = 7; // 出口の穴の高さ
const SLOTS = 6;
const VANES = 8;
export const VOLUME_PER_REV_L = 0.0143; // 1 回転あたりの量（推定）

// 誤差の目安（推定）: 少ない流量では軸受の摩擦や羽根のすべりで少なめに数え、
// 粘度が上がるとさらに少なめになる。資料の誤差の帯（±5 % / ±2 %）に収まるように選んだ曲線
export function impellerError(q, nu) {
  const start = 22 * (1 + 0.15 * (nu - 1));
  if (q < start) return { stopped: true, e: -100, start };
  const e = 1.0 - 9 * Math.exp(-(q - start) / 90) - 0.8 * (nu - 1);
  return { stopped: false, e, start };
}

const steel = (o = {}) => new THREE.MeshStandardMaterial({ color: 0xc4cad2, roughness: 0.32, metalness: 0.9, ...o });

function arcBand(r0, r1, y0, h, a0, a1) {
  const s = new THREE.Shape();
  s.absarc(0, 0, r1, a0, a1, false);
  s.absarc(0, 0, r0, a1, a0, true);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false, curveSegments: 24 });
  g.rotateX(-Math.PI / 2);
  g.translate(0, y0, 0);
  return g;
}
const band = (r0, r1, y0, h) => arcBand(r0, r1, y0, h, 0, TAU - 1e-4);

export function createImpeller() {
  const group = new THREE.Group();
  group.name = 'impeller';
  const pickables = [];
  const labels = [];
  const ps = createPartSet();
  const info = (obj, i) => {
    ps.add(obj, i);
    obj.traverse((o) => {
      if (o.isMesh) {
        o.userData.info = i;
        pickables.push(o);
      }
    });
    if (i.label !== false) labels.push({ text: i.estimate ? L(`${i.name}（推定）`, `${i.name} (est.)`) : i.name, obj, pos: i.anchor });
    return obj;
  };

  // ---------------------------------------------------------------- 本体（外側）
  const shellMat = steel({ side: THREE.DoubleSide });
  const shell = new THREE.Group();
  {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(R_BODY, R_BODY, 72, 64, 1, true), shellMat);
    body.position.y = -12;
    shell.add(body);
    const bottom = new THREE.Mesh(new THREE.CylinderGeometry(R_BODY, R_BODY - 4, 6, 64), shellMat);
    bottom.position.y = -51;
    shell.add(bottom);
    for (const sx of [-1, 1]) {
      const stub = new THREE.Mesh(new THREE.CylinderGeometry(17, 17, 34, 40, 1, true), shellMat);
      stub.rotation.z = Math.PI / 2;
      stub.position.x = sx * 66;
      shell.add(stub);
      const end = new THREE.Mesh(new THREE.CylinderGeometry(20, 20, 12, 6), steel());
      end.rotation.z = Math.PI / 2;
      end.position.x = sx * 76.5;
      shell.add(end);
    }
  }
  group.add(shell);
  info(shell, {
    id: 'housing', shell: true, defaultMode: 'ghost', name: L('本体（ハウジング）', 'Housing'),
    material: L('ステンレス鋼（CrNiMo）。水用の PMD は黄銅', 'Stainless steel (CrNiMo); brass for the PMD water version'),
    role: L('入口から来た液体は、計量カップの下半分の周りを回ってから、カップの穴から噴流になって中へ入ります。面間は AMD DN 25 で 165 mm。下の通り道と上の通り道は仕切りで分かれています（中の形は推定）。', 'Liquid from the inlet flows round the lower half of the measuring cup, then enters through the cup’s holes as jets. Face-to-face length 165 mm for AMD DN 25. A partition separates the lower and upper passages (internal shape estimated).'),
    anchor: new THREE.Vector3(0, -60, 50),
  });

  // 下（入口側）と上（出口側）の通り道を分ける仕切り
  {
    const m = new THREE.Mesh(band(R_CUP_OUT, R_BODY - 0.5, -9, 3), steel({ color: 0xaab1ba }));
    group.add(m);
    info(m, {
      id: 'partition', name: L('仕切り', 'Partition'),
      material: L('ステンレス鋼', 'Stainless steel'),
      role: L('計量カップの外側の通り道を、入口側（下）と出口側（上）に分けます。液体は必ずカップの中を通り、羽根車を回してから出口へ向かいます。', 'Divides the passage around the measuring cup into an inlet side (lower) and an outlet side (upper), so the liquid must pass through the cup and turn the impeller before reaching the outlet.'),
      anchor: new THREE.Vector3(-R_BODY, -8, 0),
      estimate: true,
    });
  }

  // ---------------------------------------------------------------- 計量カップ（噴流の穴）
  {
    const g = new THREE.Group();
    const mat = steel({ color: 0x8fa0b2, roughness: 0.4 });
    const add = (geo) => g.add(new THREE.Mesh(geo, mat));
    add(band(R_CUP_IN, R_CUP_OUT, -36, 6));
    add(band(R_CUP_IN, R_CUP_OUT, -18, 20));
    add(band(R_CUP_IN, R_CUP_OUT, 12, 6));
    add(band(0, R_CUP_OUT, -40, 4)); // 底
    const slot = 0.42; // 穴の幅（rad）
    for (let k = 0; k < SLOTS; k++) {
      const a = (k / SLOTS) * TAU;
      add(arcBand(R_CUP_IN, R_CUP_OUT, -30, 12, a + slot, a + TAU / SLOTS));
      add(arcBand(R_CUP_IN, R_CUP_OUT, 2, 10, a + slot + 0.2, a + TAU / SLOTS + 0.2));
    }
    group.add(g);
    info(g, {
      id: 'cup', shell: true, defaultMode: 'ghost', name: L('計量カップ（噴流の穴）', 'Measuring cup (jet holes)'),
      material: L('ステンレス鋼（CrNiMo）', 'Stainless steel (CrNiMo)'),
      role: L('下の段の穴（入口）から、液体が斜めの噴流になって羽根車に当たります。噴流が複数あるので「マルチジェット」。羽根車を回した液体は上の段の穴から出ていきます。穴が周りに均等にあるので、羽根車に力が片寄らずにかかります。穴の数と形は推定です。', 'Liquid from the lower row of holes (inlet) strikes the impeller as angled jets; several jets make it a multi-jet meter. After turning the impeller the liquid leaves through the upper row of holes. The holes are evenly spaced round the cup so the force on the impeller is balanced. The number and shape of the holes are estimated.'),
      anchor: new THREE.Vector3(R_CUP_OUT, -30, 20),
      estimate: true,
    });
  }

  // ---------------------------------------------------------------- 羽根車
  const wheel = new THREE.Group();
  {
    const mat = new THREE.MeshStandardMaterial({ color: 0xe8ecf2, roughness: 0.5, metalness: 0.05 });
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(6, 6, 40, 28), mat);
    hub.position.y = -10;
    wheel.add(hub);
    for (let k = 0; k < VANES; k++) {
      const a = (k / VANES) * TAU;
      const v = new THREE.Mesh(new THREE.BoxGeometry(25, 38, 1.8), mat);
      v.position.set(Math.cos(a) * 19, -10, -Math.sin(a) * 19);
      v.rotation.y = a;
      wheel.add(v);
    }
    // 1 枚だけ色を変えて、回る速さを目で追いやすくする
    wheel.children[1].material = new THREE.MeshStandardMaterial({ color: 0xff7a2f, roughness: 0.5 });
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(2, 2, 34, 16), steel());
    shaft.position.y = 12;
    wheel.add(shaft);
  }
  group.add(wheel);
  info(wheel, {
    id: 'wheel', name: L('羽根車', 'Impeller'),
    material: L('軸受は PTFE（90 °C まで）かグラファイト（180 °C まで）。羽根車の材質は資料に記載なし', 'Bearings PTFE (up to 90 °C) or graphite (up to 180 °C). Impeller material not stated in the documents'),
    role: L('噴流に押されて回る羽根車。回る速さが流れの速さ（＝流量）にほぼ比例するので、回った数を数えれば流量が分かります（速度で測る方式）。ただし液体が羽根の間をすり抜けたり、軸受の摩擦があったりするので、少ない流量や粘い液体では少なめに数えます。羽根の枚数と形は推定です。', 'An impeller turned by the jets. Its speed is roughly proportional to the flow velocity (= flow rate), so counting its turns gives the flow (velocity principle). But liquid slips between the blades and the bearings have friction, so it under-reads at low flow and with viscous liquids. The number and shape of the blades are estimated.'),
    anchor: new THREE.Vector3(0, 12, 26),
    estimate: true,
  });

  // ---------------------------------------------------------------- 磁石・ふた・表示部
  const magnet = new THREE.Group();
  {
    for (const [c, a] of [
      [0xd23b3b, 0],
      [0x2e5fd2, Math.PI],
    ]) {
      const s = new THREE.Shape();
      s.moveTo(0, 0);
      s.absarc(0, 0, 14, a, a + Math.PI, false);
      s.closePath();
      const g = new THREE.ExtrudeGeometry(s, { depth: 5, bevelEnabled: false, curveSegments: 24 });
      g.rotateX(-Math.PI / 2);
      g.translate(0, 18, 0);
      magnet.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: c, roughness: 0.4 })));
    }
  }
  group.add(magnet);
  info(magnet, {
    id: 'magnet', name: L('駆動マグネット', 'Drive magnet'),
    material: L('永久磁石', 'Permanent magnet'),
    role: L('羽根車の軸の上の磁石。計量室の密閉したふたごしに、表示部の従動マグネットを回します（資料: 信号は密閉したふたごしに磁気で伝える）。回転ピストン式の CONTOIL と同じしくみです。', 'A magnet on top of the impeller shaft. Through the sealed cover of the measuring part it turns the follower magnet of the register (documents: the signal is transmitted magnetically through the sealed cover). The same principle as the rotary piston CONTOIL.'),
    anchor: new THREE.Vector3(14, 22, 0),
  });
  {
    const lid = new THREE.Mesh(band(0, R_BODY, 24, 6), steel());
    group.add(lid);
    info(lid, {
      id: 'lid', name: L('密閉ぶた', 'Sealed cover'),
      material: L('ステンレス鋼（非磁性）', 'Stainless steel (non-magnetic)'),
      role: L('液体の入っている計量部と、乾いた表示部を分けるふた。磁力だけが通り抜けます。', 'Separates the liquid-filled measuring part from the dry register. Only the magnetic force passes through.'),
      anchor: new THREE.Vector3(-R_BODY, 28, 0),
    });
  }
  const regCanvas = document.createElement('canvas');
  regCanvas.width = 256;
  regCanvas.height = 64;
  const regTex = new THREE.CanvasTexture(regCanvas);
  regTex.colorSpace = THREE.SRGBColorSpace;
  const register = new THREE.Group();
  {
    const black = new THREE.MeshStandardMaterial({ color: 0x23272e, roughness: 0.55 });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(46, 48, 26, 56), black);
    body.position.y = 43;
    register.add(body);
    const faceMat = new THREE.MeshStandardMaterial({ color: 0xf4f4f0, roughness: 0.7 });
    const face = new THREE.Mesh(new THREE.CircleGeometry(42, 56), faceMat);
    face.rotation.x = -Math.PI / 2;
    face.position.y = 56.2;
    register.add(face);
    const win = new THREE.Mesh(new THREE.PlaneGeometry(52, 13), new THREE.MeshBasicMaterial({ map: regTex, toneMapped: false }));
    win.rotation.x = -Math.PI / 2;
    win.position.set(0, 56.4, 8);
    register.add(win);
    const brand = new THREE.Mesh(
      new THREE.PlaneGeometry(40, 8),
      new THREE.MeshBasicMaterial({ map: labelTex('DOMINO  AMD 25'), transparent: true, toneMapped: false }),
    );
    brand.rotation.x = -Math.PI / 2;
    brand.position.set(0, 56.4, -12);
    register.add(brand);
  }
  group.add(register);
  info(register, {
    id: 'register', shell: true, defaultMode: 'ghost', name: L('積算計（ローラー式）', 'Register (roller counter)'),
    material: L('樹脂のケース、数字ローラー', 'Plastic case, number rollers'),
    role: L('従動マグネットの回転を歯車で減らし、数字ローラーで積算量を出します（RW）。リードスイッチ（RV）や誘導式パルサー（IN / INA）で離れた所へ信号を出す形もあります。表示部は 360° 回せます。', 'Gears reduce the rotation of the follower magnet and the number rollers show the total (RW). Versions with a reed switch (RV) or inductive pulser (IN / INA) send signals to remote equipment. The register can be rotated 360°.'),
    anchor: new THREE.Vector3(0, 70, 0),
  });

  // ---------------------------------------------------------------- 流れに乗る粒
  const N = 90;
  const inst = new THREE.InstancedMesh(new THREE.SphereGeometry(1.8, 10, 8), new THREE.MeshBasicMaterial({ color: 0xfff1c2 }), N);
  inst.frustumCulled = false;
  group.add(inst);
  const P = Array.from({ length: N }, (_, i) => ({
    p: i / N,
    slot: Math.floor(Math.random() * SLOTS),
    lane: Math.random(),
    dy: (Math.random() - 0.5) * 6,
  }));
  const mod = (a) => ((a % TAU) + TAU) % TAU;
  const lerp = (a, b, t) => a + (b - a) * t;
  const polar = (r, phi, y, v) => v.set(r * Math.cos(phi), y, -r * Math.sin(phi));
  function particlePos(o, swirl, v) {
    const p = o.p;
    const aSlot = (o.slot / SLOTS) * TAU + 0.21;
    const aIn = Math.PI; // 入口（-x）
    const a1 = aSlot;
    const a2 = a1 + 0.7;
    const a3 = a2 + swirl;
    const yj = Y_JET_IN + o.dy * 0.6;
    if (p < 0.12) return v.set(lerp(-82, -R_ANN, p / 0.12), lerp(0, yj * 0.3, p / 0.12), o.dy);
    if (p < 0.3) {
      const t = (p - 0.12) / 0.18;
      const r = R_ANN + o.lane * 4 - 2;
      const ang = aIn + mod(a1 - aIn) * t;
      return polar(r, ang, lerp(yj * 0.3, yj, Math.min(1, t * 2)), v);
    }
    if (p < 0.38) {
      const t = (p - 0.3) / 0.08;
      return polar(lerp(R_ANN, 22, t), lerp(a1, a2, t), yj, v);
    }
    if (p < 0.72) {
      const t = (p - 0.38) / 0.34;
      return polar(22 + o.lane * 8 - 2, lerp(a2, a3, t), lerp(yj, Y_JET_OUT + o.dy * 0.4, t), v);
    }
    if (p < 0.78) {
      const t = (p - 0.72) / 0.06;
      return polar(lerp(24, R_ANN, t), a3 + t * 0.3, Y_JET_OUT + o.dy * 0.4, v);
    }
    if (p < 0.9) {
      const t = (p - 0.78) / 0.12;
      const s = a3 + 0.3;
      return polar(R_ANN + o.lane * 4 - 2, s + mod(-s) * t, Y_JET_OUT + o.dy * 0.4, v);
    }
    const t = (p - 0.9) / 0.1;
    return v.set(lerp(R_ANN, 82, t), lerp(Y_JET_OUT, 0, t), o.dy * (1 - t) * 0.5);
  }

  const api = {
    id: 'impeller',
    group,
    pickables,
    labels,
    show: { particles: true },
    angle: 0,
    q: { e: 0, stopped: false, rps: 0, read: 0, total: 0 },
    parts: ps.list,
    byId: ps.byId,
    // 書き出し用（motion.js）: 回る物と、粒の通り道
    spin: [wheel, magnet],
    beads: { geometry: inst.geometry, color: 0xfff1c2, list: P, at: (o, p, swirl, v) => particlePos({ ...o, p }, swirl, v) },
    update(dt, s) {
      const { flow, liquid, playing, speed } = s;
      const err = impellerError(flow, liquid.nu);
      const read = err.stopped ? 0 : flow * (1 + err.e / 100);
      const rps = read / 3600 / VOLUME_PER_REV_L;
      api.q = { ...err, rps, read, total: api.q.total };
      if (playing) {
        api.angle += rps * speed * TAU * dt;
        api.q.total += (read / 3600) * speed * dt;
      }
      wheel.rotation.y = api.angle;
      magnet.rotation.y = api.angle;

      inst.visible = api.show.particles && flow > 0;
      if (inst.visible) {
        const dp = playing ? Math.min(0.5, (flow / 600) * 0.1 * dt * (speed / 0.05) ** 0.3) : 0;
        const swirl = 1.2 + Math.min(4, rps * speed * 3);
        const m4 = new THREE.Matrix4();
        const v = new THREE.Vector3();
        for (let i = 0; i < N; i++) {
          const o = P[i];
          o.p += dp;
          if (o.p >= 1) {
            o.p -= 1;
            o.slot = Math.floor(Math.random() * SLOTS);
          }
          particlePos(o, swirl, v);
          m4.makeTranslation(v.x, v.y, v.z);
          inst.setMatrixAt(i, m4);
        }
        inst.instanceMatrix.needsUpdate = true;
      }
    },
    drawDisplay() {
      const c = regCanvas.getContext('2d');
      c.fillStyle = '#111';
      c.fillRect(0, 0, 256, 64);
      const digits = Math.floor(api.q.total * 100).toString().padStart(7, '0').slice(-7);
      c.font = '700 40px ui-monospace, monospace';
      c.textAlign = 'center';
      for (let i = 0; i < 7; i++) {
        c.fillStyle = i >= 5 ? '#c62828' : '#fafafa';
        c.fillText(digits[i], 22 + i * 35, 46);
      }
      regTex.needsUpdate = true;
    },
  };
  for (const p of ps.list) p.setMode(p.defaultMode);
  api.drawDisplay();
  return api;
}

function labelTex(text) {
  const c = document.createElement('canvas');
  c.width = 320;
  c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#1b2a44';
  g.font = '700 34px system-ui, sans-serif';
  g.textAlign = 'center';
  g.fillText(text, 160, 44);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
