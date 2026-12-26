import { L } from '../i18n.js';
import * as THREE from 'three';
import { TAU } from './liquids.js';
import { createPartSet } from './partset.js';

// コリオリ式 質量流量計（AOM-CM、DN 15 クラスの目安）
//
// 資料（7800e データシート、7825e / 7826e 取扱説明書）で分かること:
//   - 平行に並んだ精密な管（parallel construction）を、電磁式の駆動で振動させる
//   - 流れがあると、管の振れが流れた質量に応じて左右非対称になる
//   - 本体の中の 2 つの速度センサーがその振れを拾い、2 つの信号の時間差が質量流量に比例する
//   - 「ねじれ振動子（Torsion oscillator）」の構造。動く部品がない
//   - 測るもの: 質量流量・密度・温度・体積流量。精度 0.20 %
//   - 液体のときは「計量ループ（measuring loops）を下向き」に付ける
// 管の形・本数・センサーの位置は資料に図がないので推定（2 本の輪の形の管として描く）。
//
// 単位は mm。配管の中心を y = 0、流れは -x → +x。2 本の管は z = ±TUBE_Z の面にある。

const TUBE_Z = 16;
const R_TUBE = 4.2;
const R_FLUID = 3.1;
const TOP = -12; // 管が分流ブロックから出る高さ（ここが固定端）
const DEPTH = 138; // 固定端から輪の底まで
const X_LEG = 54; // 輪のいちばん外側（入口側・出口側の脚）
const PICK_Y = -98; // センサーの高さ（推定）
const LOOP = [
  [-30, -2],
  [-30, -12],
  [-30, -34],
  [-46, -62],
  [-54, -98],
  [-44, -130],
  [-22, -146],
  [0, -150],
  [22, -146],
  [44, -130],
  [54, -98],
  [46, -62],
  [30, -34],
  [30, -12],
  [30, -2],
];

// 振動数: 管の中の液体が重いほど、振動する質量が増えて振動数が下がる。
// f = F_EMPTY / √(1 + C·ρ)。数値は原理を見せるための目安（推定）
export const F_EMPTY = 120; // Hz、空の管
const C_RHO = 5.97e-4; // 水（998 kg/m³）でおよそ 95 Hz になるように選んだ値
export const freqOf = (rho) => F_EMPTY / Math.sqrt(1 + C_RHO * rho);
export const rhoOf = (f) => ((F_EMPTY / f) ** 2 - 1) / C_RHO;
// 時間差 Δt = K·質量流量（推定の目安）
export const DT_PER_KGH = 0.02e-6; // s / (kg/h)

const stainless = (o = {}) => new THREE.MeshStandardMaterial({ color: 0xc9ced6, roughness: 0.28, metalness: 0.92, ...o });

export function createCoriolis() {
  const group = new THREE.Group();
  group.name = 'coriolis';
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

  // ---------------------------------------------------------------- 振れの計算
  const st = { wt: 0, amp: 7, delta: 0, twistOnly: false, flowNorm: 0 };
  const shapeAt = (y) => {
    const d = (TOP - y) / DEPTH;
    return d <= 0 ? 0 : Math.pow(Math.min(d, 1.1), 1.6);
  };
  // 管 sg（+1 / -1）の点 (x, y) が z 方向にずれる量。
  // 2 本の管は逆向きに振れる（音叉と同じ）。流れがあると、入口側（x < 0）が早く、出口側が遅れて振れる
  function disp(x, y, sg) {
    const s = shapeAt(y);
    if (!s) return 0;
    const xn = x / X_LEG;
    if (st.twistOnly) return sg * st.amp * s * -Math.sin(xn * st.delta) * Math.cos(st.wt) * 3;
    return sg * st.amp * s * Math.sin(st.wt - xn * st.delta);
  }

  // ---------------------------------------------------------------- 配管・フランジ
  const pipeMat = stainless();
  {
    const g = new THREE.Group();
    for (const sx of [-1, 1]) {
      const stub = new THREE.Mesh(new THREE.CylinderGeometry(10.5, 10.5, 50, 40), pipeMat);
      stub.rotation.z = Math.PI / 2;
      stub.position.x = sx * 82;
      g.add(stub);
      // フランジ（DN 15、外径 95 mm）
      const fl = new THREE.Mesh(new THREE.CylinderGeometry(47.5, 47.5, 16, 56), pipeMat);
      fl.rotation.z = Math.PI / 2;
      fl.position.x = sx * 102;
      g.add(fl);
      const face = new THREE.Mesh(new THREE.CylinderGeometry(22, 22, 1.5, 40), stainless({ color: 0xaab0b8, roughness: 0.6 }));
      face.rotation.z = Math.PI / 2;
      face.position.x = sx * 110.5;
      g.add(face);
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * TAU + Math.PI / 4;
        const bolt = new THREE.Mesh(new THREE.CylinderGeometry(7, 7, 17, 16), new THREE.MeshStandardMaterial({ color: 0x1a1f26, roughness: 0.8 }));
        bolt.rotation.z = Math.PI / 2;
        bolt.position.set(sx * 102, Math.cos(a) * 32.5, Math.sin(a) * 32.5);
        g.add(bolt);
      }
    }
    group.add(g);
    info(g, {
      id: 'flanges',
      name: L('フランジ（DN 15）', 'Flanges (DN 15)'),
      material: L('ステンレス鋼（接液部 1.4571 / SS 316Ti）', 'Stainless steel (wetted parts 1.4571 / SS 316Ti)'),
      role: L('配管につなぐ口。面間（フランジの端から端まで）は 220 mm で、フランジは DIN EN 1092-1。入口と出口は配管の向きでどちらでも構いませんが、ここでは左を入口にしています。', 'The pipe connections. Face-to-face length is 220 mm; flanges to DIN EN 1092-1. Either end can be the inlet depending on the piping; here the left side is the inlet.'),
      anchor: new THREE.Vector3(-102, 52, 0),
    });
  }

  // ---------------------------------------------------------------- 分流ブロック（固定端）
  {
    const block = new THREE.Mesh(new THREE.BoxGeometry(84, 22, 52), stainless({ color: 0xb8bec7 }));
    block.position.y = -2;
    group.add(block);
    info(block, {
      id: 'block',
      name: L('分流ブロック', 'Flow splitter'),
      material: L('ステンレス鋼', 'Stainless steel'),
      role: L('入口から来た液体を 2 本の管に半分ずつ分け、出口側でまた 1 本にまとめます。管の根元をがっちり固定する「固定端」でもあり、管はここを支点にして振れます。', 'Splits the incoming liquid equally between the two tubes and joins it again on the outlet side. It is also the rigid clamp at the tube roots, the pivot about which the tubes vibrate.'),
      anchor: new THREE.Vector3(0, 10, 26),
      estimate: true,
    });
  }

  // ---------------------------------------------------------------- 測定管（2 本の輪）
  const tubeMat = stainless({ color: 0xdfe3ea, roughness: 0.22, side: THREE.DoubleSide });
  const fluidMat = new THREE.MeshStandardMaterial({ color: 0xf2c94c, roughness: 0.3, metalness: 0, transparent: true, opacity: 0.85 });
  const deformers = [];
  function deformable(geo, sg) {
    const pos = geo.attributes.position;
    const base = Float32Array.from(pos.array);
    deformers.push({ geo, base, sg });
  }
  const tubes = [];
  for (const sg of [1, -1]) {
    const curve = new THREE.CatmullRomCurve3(
      LOOP.map(([x, y]) => new THREE.Vector3(x, y, sg * TUBE_Z)),
      false,
      'centripetal',
    );
    const g = new THREE.TubeGeometry(curve, 260, R_TUBE, 16, false);
    deformable(g, sg);
    const m = new THREE.Mesh(g, tubeMat);
    m.castShadow = true;
    group.add(m);
    const fg = new THREE.TubeGeometry(curve, 260, R_FLUID, 10, false);
    deformable(fg, sg);
    const fm = new THREE.Mesh(fg, fluidMat);
    group.add(fm);
    info(fm, {
      id: 'fluid',
      name: L('管の中の液体', 'Liquid in the tubes'),
      role: L('2 本の管に半分ずつ分かれて流れる液体。管を透明にすると見えます。液体が重い（密度が大きい）ほど、振動する質量が増えて振動数が下がります。', 'The liquid, split equally between the two tubes. Make the tubes transparent to see it. The heavier (denser) the liquid, the greater the vibrating mass and the lower the frequency.'),
      anchor: new THREE.Vector3(-30, -40, sg * TUBE_Z),
      label: false,
    });
    tubes.push({ sg, curve, mesh: m, fluid: fm });
    info(m, {
      id: 'tubes',
      partName: L('測定管（2 本）', 'Measuring tubes (2)'),
      name: sg > 0 ? L('測定管（奥）', 'Measuring tube (rear)') : L('測定管（手前）', 'Measuring tube (front)'),
      material: L('ステンレス鋼（1.4571 / SS 316Ti）、肉厚を厚くした精密管', 'Stainless steel (1.4571 / SS 316Ti), thick-walled precision tubes'),
      role:
        L('液体が通る 2 本の管。根元を固定したまま、駆動コイルで 2 本を逆向きに（音叉のように）振動させます。流れがないと管全体が同じ時刻に振れますが、流れがあるとコリオリ力で入口側と出口側の振れる時刻がずれ、管がわずかにねじれます。資料には管の形の図がないため、輪の形は推定です（取扱説明書は「計量ループを下向きに」付けるよう書いています）。', 'The two tubes the liquid flows through. With their roots clamped, the drive coil makes them vibrate against each other (like a tuning fork). Without flow the whole tube swings in phase; with flow the Coriolis force shifts the timing of the inlet and outlet sides, and the tubes twist slightly. The documents have no drawing of the tube shape, so the loop shape is estimated (the operating instructions say to install with the measuring loops pointing down).'),
      anchor: new THREE.Vector3(sg * 4, -150, sg * TUBE_Z),
      estimate: true,
      label: sg > 0,
    });
  }

  // ---------------------------------------------------------------- 駆動コイル・センサー・温度センサー
  // 管にくっついて一緒に動く小物。base は振れていないときの位置
  const riders = [];
  function rider(mesh, x, y, sg) {
    mesh.userData.base = new THREE.Vector3(x, y, mesh.position.z);
    riders.push({ mesh, x, y, sg });
    group.add(mesh);
    return mesh;
  }
  const magnetMat = new THREE.MeshStandardMaterial({ color: 0x8d97a3, roughness: 0.35, metalness: 0.8, emissive: 0x000000 });
  const coilMat = new THREE.MeshStandardMaterial({ color: 0xc8742c, roughness: 0.45, metalness: 0.6, emissive: 0x000000 });
  const pickMats = [];
  const zAxis = (geo) => geo.rotateX(Math.PI / 2);
  // 駆動: 片方の管に磁石、もう片方にコイル。電流を流すと 2 本が引き合い・離れ合う
  const drive = new THREE.Group();
  {
    const mag = new THREE.Mesh(zAxis(new THREE.CylinderGeometry(3.6, 3.6, 7, 24)), magnetMat);
    mag.position.z = TUBE_Z - R_TUBE - 3.5;
    rider(mag, 0, -150 + 0, 1);
    const coil = new THREE.Mesh(zAxis(new THREE.CylinderGeometry(6, 6, 9, 28)), coilMat);
    coil.position.z = -TUBE_Z + R_TUBE + 4.5;
    rider(coil, 0, -150, -1);
    drive.add(mag, coil);
    for (const m of [mag, coil])
      info(m, {
        id: 'drive',
        name: L('駆動コイルと磁石', 'Drive coil and magnet'),
        material: L('銅線のコイル、永久磁石', 'Copper wire coil, permanent magnet'),
        role: L('2 本の管の間（輪の底）にあって、電流で 2 本を周期的に引き寄せたり離したりし、管をその固有振動数で振動させ続けます（電磁式の駆動）。振動数は変換器（AOM-CMT45）が自動で合わせます。位置は推定です。', 'Sits between the two tubes (at the bottom of the loops) and, driven by current, pulls them together and apart periodically to keep them vibrating at their natural frequency (electromagnetic drive). The transmitter (AOM-CMT45) tracks the frequency automatically. The position is estimated.'),
        anchor: new THREE.Vector3(0, -160, 0),
        estimate: true,
        label: m === mag,
      });
  }
  // センサー（速度センサー）: 入口側と出口側の脚
  const pickups = [];
  for (const side of [-1, 1]) {
    const x = side * X_LEG;
    const mat = new THREE.MeshStandardMaterial({ color: side < 0 ? 0x3a8dff : 0xff8a3a, roughness: 0.4, metalness: 0.3, emissive: 0x000000 });
    pickMats.push(mat);
    const a = new THREE.Mesh(zAxis(new THREE.CylinderGeometry(3, 3, 6, 20)), mat);
    a.position.z = TUBE_Z - R_TUBE - 3;
    rider(a, x, PICK_Y, 1);
    const b = new THREE.Mesh(zAxis(new THREE.CylinderGeometry(5, 5, 8, 24)), mat);
    b.position.z = -TUBE_Z + R_TUBE + 4;
    rider(b, x, PICK_Y, -1);
    pickups.push({ side, a, b, mat });
    for (const m of [a, b])
      info(m, {
        id: 'pickups',
        partName: L('センサー（入口側・出口側）', 'Sensors (inlet, outlet)'),
        name: side < 0 ? L('入口側センサー', 'Inlet sensor') : L('出口側センサー', 'Outlet sensor'),
        material: L('コイルと磁石（速度センサー）', 'Coil and magnet (velocity sensor)'),
        role: L(`${side < 0 ? '入口' : '出口'}側の脚にある振れのセンサー。2 本の管がすれ違う速さを電圧として拾います。資料には「本体の中の 2 つのセンサーが振れを拾い、2 つの信号の時間差が質量流量に比例する」とあります。位置は推定です。`, `Vibration sensor on the ${side < 0 ? 'inlet' : 'outlet'} leg. It picks up the relative velocity of the two tubes as a voltage. The documents say that two sensors in the body pick up the vibration and the time difference between their signals is proportional to the mass flow. The position is estimated.`),
        anchor: new THREE.Vector3(x + side * 8, PICK_Y, 0),
        estimate: true,
        label: m === a,
      });
  }
  {
    const t = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.4, 10, 16), new THREE.MeshStandardMaterial({ color: 0x3c8f5a, roughness: 0.5 }));
    t.position.set(0, -18, 0);
    group.add(t);
    info(t, {
      id: 'temp',
      name: L('温度センサー', 'Temperature sensor'),
      material: L('測温抵抗体（種類は資料に記載なし）', 'Resistance thermometer (type not stated in the documents)'),
      role: L('温度は出力する量の 1 つです。温度で管の硬さ（ばね）が変わり振動数や感度が変わるので、変換器はその補正にも使います（一般的なコリオリ式の考え方）。位置は推定です。', 'Temperature is one of the outputs. Temperature changes the tube stiffness, which changes frequency and sensitivity, so the transmitter also uses it for compensation (general Coriolis practice). The position is estimated.'),
      anchor: new THREE.Vector3(0, -24, 10),
      estimate: true,
    });
  }

  // ---------------------------------------------------------------- ケース（ハウジング）・変換器
  const shellMat = stainless({ color: 0xd3d8df, roughness: 0.38, side: THREE.DoubleSide });
  const shell = new THREE.Group();
  {
    const pts = [
      [-46, -14],
      [-46, -34],
      [-62, -62],
      [-70, -98],
      [-60, -138],
      [-30, -160],
      [0, -165],
      [30, -160],
      [60, -138],
      [70, -98],
      [62, -62],
      [46, -34],
      [46, -14],
    ].map(([x, y]) => new THREE.Vector2(x, y));
    const sp = new THREE.SplineCurve(pts);
    const shape = new THREE.Shape(sp.getPoints(80));
    shape.closePath();
    const g = new THREE.ExtrudeGeometry(shape, { depth: 76, bevelEnabled: true, bevelThickness: 4, bevelSize: 4, bevelSegments: 4, curveSegments: 40 });
    g.translate(0, 0, -38);
    shell.add(new THREE.Mesh(g, shellMat));
    const top = new THREE.Mesh(new THREE.BoxGeometry(124, 40, 90), shellMat);
    top.position.y = 2;
    shell.add(top);
  }
  group.add(shell);
  info(shell, {
    id: 'shell',
    shell: true,
    defaultMode: 'ghost',
    name: L('ケース', 'Housing'),
    material: L('ステンレス鋼 SS 304', 'Stainless steel SS 304'),
    role: L('管とセンサーを包む密閉のケース（保護等級 IP66）。中で管だけが振動しています。外から見ても何も動いていないように見えるのがコリオリ式の特徴です（資料: 摩耗する動く部品がない）。形は寸法表の大きさに合わせた推定です。', 'Sealed housing around the tubes and sensors (protection class IP66). Only the tubes vibrate inside. From outside nothing seems to move, which is typical of a Coriolis meter (documents: no moving parts to wear). The shape is estimated to match the dimension table.'),
    anchor: new THREE.Vector3(66, -60, 40),
    estimate: true,
  });

  // 変換器（AOM-CMT45）と表示
  const tx = new THREE.Group();
  const dispCanvas = document.createElement('canvas');
  dispCanvas.width = 320;
  dispCanvas.height = 160;
  const dispTex = new THREE.CanvasTexture(dispCanvas);
  dispTex.colorSpace = THREE.SRGBColorSpace;
  {
    const alu = new THREE.MeshStandardMaterial({ color: 0x9aa3ad, roughness: 0.45, metalness: 0.7 });
    const box = new THREE.Mesh(new THREE.BoxGeometry(90, 30, 70), alu);
    box.position.y = 37;
    tx.add(box);
    const lid = new THREE.Mesh(new THREE.BoxGeometry(94, 4, 74), alu);
    lid.position.y = 53;
    tx.add(lid);
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(64, 26), new THREE.MeshBasicMaterial({ map: dispTex, toneMapped: false }));
    screen.position.set(0, 37, 35.2);
    tx.add(screen);
    const m12 = new THREE.Mesh(new THREE.CylinderGeometry(5, 5, 14, 20), new THREE.MeshStandardMaterial({ color: 0x30353c, roughness: 0.6 }));
    m12.rotation.z = Math.PI / 2;
    m12.position.set(51, 37, 0);
    tx.add(m12);
  }
  group.add(tx);
  info(tx, {
    id: 'transmitter',
    name: L('変換器 AOM-CMT45（表示付き）', 'Transmitter AOM-CMT45 (with display)'),
    material: L('アルミのケース、カラー液晶（バックライト付き、オプション）', 'Aluminium housing, colour LCD (backlit, optional)'),
    role:
      L('駆動コイルに電流を送って管を振動させ続け、2 つのセンサーの信号の時間差から質量流量を、振動数から密度を計算します。体積流量（= 質量 ÷ 密度）と温度も出します。出力はパルス／状態の 2 点、Modbus RTU（RS-485）、オプションで 4–20 mA を 2 点。電源 DC 12–24 V、M12 の 12 ピンコネクター。', 'Feeds current to the drive coil to keep the tubes vibrating, and calculates mass flow from the time difference between the two sensor signals and density from the frequency. Also outputs volume flow (= mass ÷ density) and temperature. Outputs: 2 × pulse/status, Modbus RTU (RS-485), optional 2 × 4–20 mA. Power supply 12–24 V DC, M12 12-pin connector.'),
    anchor: new THREE.Vector3(0, 60, 0),
  });

  // ---------------------------------------------------------------- 流れに乗る粒
  const N = 46;
  const pGeo = new THREE.SphereGeometry(1.7, 10, 8);
  const pMat = new THREE.MeshBasicMaterial({ color: 0xfff1c2 });
  const flowPaths = [1, -1].map((sg) => {
    const pts = [
      [-112, 0, 0],
      [-80, 0, 0],
      [-50, 0, 0],
      [-36, -2, sg * 9],
      ...LOOP.slice(1, -1).map(([x, y]) => [x, y, sg * TUBE_Z]),
      [36, -2, sg * 9],
      [50, 0, 0],
      [80, 0, 0],
      [112, 0, 0],
    ].map(([x, y, z]) => new THREE.Vector3(x, y, z));
    return new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  });
  const inst = new THREE.InstancedMesh(pGeo, pMat, N * 2);
  inst.frustumCulled = false;
  group.add(inst);
  const pu = Float32Array.from({ length: N * 2 }, (_, i) => (i % N) / N + Math.random() * 0.01);

  // ---------------------------------------------------------------- コリオリ力の矢印・ねじれを見る線
  const arrows = [];
  for (const t of tubes)
    for (const side of [-1, 1]) {
      const a = new THREE.ArrowHelper(new THREE.Vector3(0, 0, 1), new THREE.Vector3(), 20, 0xffd34d, 7, 5);
      a.line.material.linewidth = 2;
      a.visible = false;
      group.add(a);
      arrows.push({ a, sg: t.sg, side, x: side * 50, y: -76 });
    }
  const twistLines = tubes.map((t) => {
    const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
    const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0x7dffb0, depthTest: false }));
    l.renderOrder = 10;
    group.add(l);
    const ref = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-X_LEG, PICK_Y, t.sg * TUBE_Z), new THREE.Vector3(X_LEG, PICK_Y, t.sg * TUBE_Z)]),
      new THREE.LineDashedMaterial({ color: 0x7dffb0, dashSize: 3, gapSize: 3, transparent: true, opacity: 0.45, depthTest: false }),
    );
    ref.computeLineDistances();
    ref.renderOrder = 10;
    group.add(ref);
    return { l, ref, sg: t.sg };
  });

  // ---------------------------------------------------------------- 状態と毎フレーム
  const api = {
    id: 'coriolis',
    group,
    pickables,
    labels,
    show: { particles: true, arrows: true, twistLine: true },
    slow: 1 / 125,
    ampScale: 7,
    twistScale: 1,
    st,
    // 物理量（毎フレーム更新）
    q: { f: 95, rho: 998, qm: 0, dt: 0, qv: 0 },
    parts: ps.list,
    byId: ps.byId,
    // 書き出し用（motion.js）: 振れる管、管と一緒に動く物、粒の通り道、力の矢印、ねじれを見る線
    rig: { disp, tubes, riders, flowPaths, bead: { geometry: pGeo, color: 0xfff1c2 }, arrows, tubeZ: TUBE_Z, legX: X_LEG, pickY: PICK_Y, rings: 260 },
    setLiquidColor(c) {
      fluidMat.color.setHex(c);
    },
    // センサーの信号（2 本の管の相対的な速さ）。lag は時間を位相で戻した量
    signal(side, lag = 0) {
      const xn = side;
      const phase = st.wt - lag;
      if (st.twistOnly) return -Math.sin(xn * st.delta) * -Math.sin(phase) * 3;
      return Math.cos(phase - xn * st.delta);
    },
    update(dt, s) {
      const { flow, liquid, playing } = s;
      const rho = s.rho ?? liquid.rho;
      const f = freqOf(rho);
      const qm = (flow * rho) / 1000; // kg/h
      api.q = { f, rho: rhoOf(f), qm, dt: qm * DT_PER_KGH, qv: qm / rho * 1000 };
      if (playing) st.wt += TAU * f * api.slow * dt;
      st.wt %= TAU * 1000;
      st.amp = api.ampScale;
      // 見た目のずれ（位相）は質量流量に比例させ、見やすく誇張する
      st.flowNorm = qm / 600;
      st.delta = api.twistScale * 0.38 * st.flowNorm;

      for (const d of deformers) {
        const pos = d.geo.attributes.position.array;
        const b = d.base;
        for (let i = 0; i < pos.length; i += 3) pos[i + 2] = b[i + 2] + disp(b[i], b[i + 1], d.sg);
        d.geo.attributes.position.needsUpdate = true;
        d.geo.computeBoundingSphere();
      }
      for (const r of riders) r.mesh.position.z = r.mesh.userData.base.z + disp(r.x, r.y, r.sg);

      // センサーの光り方 = 拾っている信号の大きさ
      for (const p of pickups) {
        const v = api.signal(p.side);
        p.mat.emissive.setHex(p.side < 0 ? 0x2a6dff : 0xff6a1a).multiplyScalar(Math.max(0, v) * 0.9);
      }
      const drv = Math.cos(st.wt);
      coilMat.emissive.setRGB(0.9, 0.45, 0.1).multiplyScalar(Math.abs(drv) * 0.6);

      // 粒
      inst.visible = api.show.particles && flow > 0;
      if (inst.visible) {
        const du = playing ? (flow / 600) * 0.11 * dt : 0;
        const m4 = new THREE.Matrix4();
        const v = new THREE.Vector3();
        for (let k = 0; k < 2; k++) {
          const sg = k === 0 ? 1 : -1;
          const c = flowPaths[k];
          for (let i = 0; i < N; i++) {
            const j = k * N + i;
            pu[j] = (pu[j] + du) % 1;
            c.getPointAt(pu[j], v);
            v.z += disp(v.x, v.y, sg);
            m4.makeTranslation(v.x, v.y, v.z);
            inst.setMatrixAt(j, m4);
          }
        }
        inst.instanceMatrix.needsUpdate = true;
      }

      // コリオリ力: 管の振れる速さ × 流れ。入口側の脚と出口側の脚で逆向き
      const omega = Math.cos(st.wt);
      for (const ar of arrows) {
        const F = ar.sg * -ar.side * omega * Math.min(1.4, st.flowNorm * 1.6);
        ar.a.visible = api.show.arrows && Math.abs(F) > 0.06;
        if (!ar.a.visible) continue;
        const z = ar.sg * TUBE_Z + disp(ar.x, ar.y, ar.sg);
        ar.a.position.set(ar.x, ar.y, z);
        ar.a.setDirection(new THREE.Vector3(0, 0, Math.sign(F)));
        ar.a.setLength(10 + 28 * Math.abs(F), 7, 5);
      }
      for (const t of twistLines) {
        t.l.visible = t.ref.visible = api.show.twistLine;
        if (!t.l.visible) continue;
        const p = t.l.geometry.attributes.position;
        p.setXYZ(0, -X_LEG, PICK_Y, t.sg * TUBE_Z + disp(-X_LEG, PICK_Y, t.sg));
        p.setXYZ(1, X_LEG, PICK_Y, t.sg * TUBE_Z + disp(X_LEG, PICK_Y, t.sg));
        p.needsUpdate = true;
      }
    },
    drawDisplay() {
      const c = dispCanvas.getContext('2d');
      const { width: w, height: h } = dispCanvas;
      c.fillStyle = '#0b1a2b';
      c.fillRect(0, 0, w, h);
      c.fillStyle = '#7fd1ff';
      c.font = '600 20px system-ui, sans-serif';
      c.fillText('AOM-CM  Mass flow', 14, 30);
      c.fillStyle = '#ffffff';
      c.font = '700 46px ui-monospace, monospace';
      c.textAlign = 'right';
      c.fillText(api.q.qm.toFixed(1), w - 92, 88);
      c.font = '600 22px system-ui, sans-serif';
      c.textAlign = 'left';
      c.fillText('kg/h', w - 84, 88);
      c.fillStyle = '#ffd34d';
      c.font = '600 20px ui-monospace, monospace';
      c.fillText(`ρ ${api.q.rho.toFixed(1)} kg/m³`, 14, 128);
      c.fillStyle = '#9fb3c8';
      c.fillText(`${api.q.f.toFixed(1)} Hz`, 222, 128);
      dispTex.needsUpdate = true;
    },
  };
  for (const p of ps.list) p.setMode(p.defaultMode);
  api.drawDisplay();
  return api;
}
