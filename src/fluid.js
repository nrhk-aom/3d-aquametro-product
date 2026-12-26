import * as THREE from 'three';
import { G, outerFrom, innerTo, mod, chamberToWorld, TAU } from './kinematics.js';
import { CHAMBER_ROT, registerClipped } from './parts/common.js';

// 油の流れの見える化
//   - 流路の油（入口の配管 → 本体の下の流路 → 入口ポート / 出口ポート → 流路 → 出口の配管）
//   - 計量室の中の区画（入口につながってふくらんでいる区画 = 青、出口へ押し出されている区画 = 橙）
//   - 流れに乗って動く粒

export const COLORS = {
  oil: 0xf2b134,
  filling: 0x2f9bff,
  emptying: 0xff7a2f,
  particle: 0xfff4cf,
};

const portWorld = (sign, y) => chamberToWorld(G.portR * Math.cos(G.portAngle), y, sign * G.portR * Math.sin(G.portAngle), new THREE.Vector3());

function inletPoints() {
  const p = portWorld(1, 0);
  const y = G.pipeY;
  return [
    new THREE.Vector3(-G.pipeEnd, y, 0),
    new THREE.Vector3(-66, y, 0),
    new THREE.Vector3(-50, y, 0),
    new THREE.Vector3(-36, y, 0),
    new THREE.Vector3(-22, y, -5),
    new THREE.Vector3(p.x - 3, y + 1, p.z + 4),
    new THREE.Vector3(p.x, -8, p.z),
    new THREE.Vector3(p.x, -2, p.z),
    new THREE.Vector3(p.x, 1, p.z),
  ];
}

export function createFluid() {
  const group = new THREE.Group();
  const ductGroup = new THREE.Group();
  const chamberGroup = new THREE.Group();
  group.add(ductGroup, chamberGroup);

  const inPts = inletPoints();
  const inlet = new THREE.CatmullRomCurve3(inPts, false, 'centripetal');
  const outlet = new THREE.CatmullRomCurve3(
    inPts.map((v) => new THREE.Vector3(-v.x, v.y, v.z)).reverse(),
    false,
    'centripetal',
  );

  // 流路の油
  const oilMat = new THREE.MeshStandardMaterial({
    color: COLORS.oil,
    roughness: 0.25,
    metalness: 0,
    transparent: true,
    opacity: 0.38,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  registerClipped(oilMat);
  for (const c of [inlet, outlet]) {
    const m = new THREE.Mesh(new THREE.TubeGeometry(c, 160, 3.8, 20, false), oilMat);
    m.renderOrder = 2;
    ductGroup.add(m);
  }
  for (const s of [-1, 1]) {
    const len = G.pipeEnd - 36;
    const g = new THREE.CylinderGeometry(9.6, 9.6, len, 32, 1, true);
    g.rotateZ(Math.PI / 2);
    g.translate(s * (36 + len / 2), G.pipeY, 0);
    const m = new THREE.Mesh(g, oilMat);
    m.renderOrder = 2;
    ductGroup.add(m);
  }

  // ---------------------------------------------------------------- 計量室の区画
  const N = 200;
  const a0 = G.plateHalf / G.Rh + 0.02;
  const phis = Array.from({ length: N + 1 }, (_, i) => a0 + ((TAU - 2 * a0) * i) / N);
  const yB = 0.4;
  const yT = G.H - 0.4;
  const pockets = [];
  const pocketMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.4,
    metalness: 0,
    transparent: true,
    opacity: 0.5,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  registerClipped(pocketMat);
  const frame = new THREE.Group();
  frame.rotation.y = CHAMBER_ROT;
  chamberGroup.add(frame);
  for (let k = 0; k < 2; k++) {
    const pos = new Float32Array((N + 1) * 4 * 3);
    const col = new Float32Array((N + 1) * 4 * 3);
    const idx = [];
    for (let i = 0; i < N; i++) {
      for (let s = 0; s < 4; s++) {
        const a = i * 4 + s;
        const b = i * 4 + ((s + 1) % 4);
        const c = (i + 1) * 4 + ((s + 1) % 4);
        const d = (i + 1) * 4 + s;
        idx.push(a, b, c, a, c, d);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setIndex(idx);
    const mesh = new THREE.Mesh(geo, pocketMat);
    mesh.renderOrder = 3;
    mesh.frustumCulled = false;
    frame.add(mesh);
    pockets.push({ geo, pos, col, outer: k === 0 });
  }
  const cFill = new THREE.Color(COLORS.filling);
  const cEmpty = new THREE.Color(COLORS.emptying);

  function updatePockets(theta) {
    for (const pk of pockets) {
      const contact = mod(pk.outer ? theta : theta + Math.PI);
      for (let i = 0; i <= N; i++) {
        const phi = phis[i];
        let r0, r1;
        if (pk.outer) {
          r0 = outerFrom(phi, theta) + 0.15;
          r1 = G.Ro - 0.15;
        } else {
          r0 = G.Rh + 0.15;
          r1 = innerTo(phi, theta) - 0.15;
        }
        if (r1 < r0) r1 = r0;
        const c = Math.cos(phi);
        const sn = Math.sin(phi);
        const quad = [
          [r0, yB],
          [r1, yB],
          [r1, yT],
          [r0, yT],
        ];
        const color = phi < contact ? cFill : cEmpty;
        for (let s = 0; s < 4; s++) {
          const j = (i * 4 + s) * 3;
          const [r, y] = quad[s];
          pk.pos[j] = r * c;
          pk.pos[j + 1] = y;
          pk.pos[j + 2] = -r * sn;
          pk.col[j] = color.r;
          pk.col[j + 1] = color.g;
          pk.col[j + 2] = color.b;
        }
      }
      pk.geo.attributes.position.needsUpdate = true;
      pk.geo.attributes.color.needsUpdate = true;
      pk.geo.computeVertexNormals();
    }
  }

  // ---------------------------------------------------------------- 粒
  // 粒は「位相」で動く。位相はピストンの角度と同じだけ進み、
  // 入口の流路 → 計量室（ピストンの後ろについて一周弱） → 出口の流路 の順に通る。
  const SPEED = 13; // 流路の中を、ピストン 1 rad あたりに進む距離 (mm)
  const T1 = inlet.getLength() / SPEED;
  const T2 = TAU - 2 * G.portAngle;
  const T3 = outlet.getLength() / SPEED;
  const T = T1 + T2 + T3;
  const COUNT = 520;
  const frames = {
    in: inlet.computeFrenetFrames(200, false),
    out: outlet.computeFrenetFrames(200, false),
  };
  const particles = Array.from({ length: COUNT }, (_, i) => ({
    t0: (i / COUNT) * T * 3,
    a: Math.random() * TAU,
    rr: Math.sqrt(Math.random()) * 2.8,
    lane: 0.18 + Math.random() * 0.64,
    h: 0.12 + Math.random() * 0.76,
  }));
  const inst = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.75, 8, 6),
    new THREE.MeshBasicMaterial({ color: COLORS.particle }),
    COUNT,
  );
  inst.frustumCulled = false;
  inst.renderOrder = 4;
  group.add(inst);
  const ORIGIN = new THREE.Vector3();
  const m4 = new THREE.Matrix4();
  const v = new THREE.Vector3();
  const tmp = new THREE.Vector3();
  const hiddenM = new THREE.Matrix4().makeScale(0, 0, 0);

  function onCurve(curve, fr, s, p, out) {
    curve.getPointAt(s, out);
    const k = Math.min(200, Math.round(s * 200));
    out.addScaledVector(fr.normals[k], Math.cos(p.a) * p.rr);
    out.addScaledVector(fr.binormals[k], Math.sin(p.a) * p.rr);
    return out;
  }

  // 粒 p が道のりの ph の所にいるときの場所。計量室の中なら true
  function locate(p, ph, theta, turn, chamberOffset, out) {
    if (ph < T1) {
      onCurve(inlet, frames.in, ph / T1, p, out);
      return false;
    }
    if (ph >= T1 + T2) {
      onCurve(outlet, frames.out, (ph - T1 - T2) / T3, p, out);
      return false;
    }
    // 計量室に入った時のピストンの角度で、外側・内側のどちらの区画に入るかを決める
    const tIn = ph - T1;
    const thetaIn = theta - tIn;
    const okOuter = mod(thetaIn) > G.portAngle + 0.1;
    const okInner = mod(thetaIn + Math.PI) > G.portAngle + 0.1;
    const outer = okOuter && okInner ? turn % 2 === 0 : okOuter;
    const phi = G.portAngle + tIn;
    let r0, r1;
    if (outer) {
      r0 = outerFrom(phi, theta);
      r1 = G.Ro;
    } else {
      r0 = G.Rh;
      r1 = innerTo(phi, theta);
    }
    // 入口・出口ポートの近くでは、ポートから上がってくる / 下りていくように高さを変える
    const near = Math.min(tIn, T2 - tIn);
    const rise = Math.min(1, near / 0.25);
    const r = r0 + (r1 - r0) * p.lane;
    const rp = G.portR + (r - G.portR) * rise;
    const y = 0.6 + (G.H - 1.2) * p.h * rise;
    chamberToWorld(rp * Math.cos(phi), y, rp * Math.sin(phi), out);
    out.add(chamberOffset);
    return true;
  }

  function updateParticles(theta, chamberOffset, showChamber, showDucts) {
    for (let i = 0; i < COUNT; i++) {
      const p = particles[i];
      const total = p.t0 + theta;
      const chamber = locate(p, mod(total, T), theta, i + Math.floor(total / T), chamberOffset, v);
      let visible = chamber ? showChamber : showDucts;
      if (visible && api.clear && v.distanceToSquared(api.clear.at) < api.clear.r ** 2) visible = false;
      if (visible) {
        m4.makeTranslation(v.x, v.y, v.z);
        inst.setMatrixAt(i, m4);
      } else inst.setMatrixAt(i, hiddenM);
    }
    inst.instanceMatrix.needsUpdate = true;
    tmp.set(0, 0, 0);
  }

  // 粒の目線で近くから見るとき（ride.js）: 粒をつやのある油の玉にし、区画の色を薄くして壁を見やすくする
  const far = { geometry: inst.geometry, material: inst.material };
  let near = null;
  function setClose(clear) {
    api.clear = clear;
    if (clear && !near)
      near = {
        geometry: new THREE.SphereGeometry(0.5, 18, 12),
        material: new THREE.MeshStandardMaterial({ color: 0xffc24a, roughness: 0.12, metalness: 0.1, transparent: true, opacity: 0.8 }),
      };
    Object.assign(inst, clear ? near : far);
    pocketMat.opacity = clear ? 0.2 : 0.5;
  }

  const api = {
    group,
    pockets: chamberGroup,
    show: { oil: true, pockets: true, particles: true },
    // 粒の通り道。長さはピストンの角度 (rad) で測る（ride.js が使う）
    path: { inlet, outlet, T1, T2, T3 },
    // k 番目の粒が道のりの ph の所にいるときの場所を out に入れる。出口を過ぎていたら false（motion.js が使う）
    trace(k, ph, theta, out) {
      if (ph >= T) {
        onCurve(inlet, frames.in, 0, particles[k], out);
        return false;
      }
      locate(particles[k], ph, theta, k, ORIGIN, out);
      return true;
    },
    // { at, r }: この場所の近くの粒を隠す（粒の目線のときに、視界をふさがないように）
    clear: null,
    setClose,
    update(theta, chamberOffset, explode) {
      const joined = explode < 0.02;
      ductGroup.visible = api.show.oil;
      chamberGroup.position.copy(chamberOffset);
      // 分解しているときは、計量室の区画と粒は出さない（ピストンが外れているので）
      chamberGroup.visible = api.show.pockets && joined;
      inst.visible = api.show.particles && joined;
      if (chamberGroup.visible) updatePockets(theta);
      if (inst.visible) updateParticles(theta, chamberOffset, true, true);
    },
  };
  return api;
}
