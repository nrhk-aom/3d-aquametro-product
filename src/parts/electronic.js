import { L } from '../i18n.js';
import * as THREE from 'three';
import { Part, plastic, metal, extrude, rect, disk, canvasTexture } from './common.js';

// 電子表示の機種（VZF II / VZFA II / VZF3 / DFM）の部品
// 資料には中の作りが書かれていないので、基板・センサー・表示の配置はどれも推定。

// 回転を読む基板
export function createSensorBoard({ modules = false } = {}) {
  const p = new Part({
    id: 'sensorBoard',
    name: L('電子基板（回転センサー）', 'Electronic board (rotation sensor)'),
    material: L('ガラスエポキシ基板・電子部品', 'Glass-epoxy PCB, electronic components'),
    role:
      L('従動マグネットの真上にある基板。磁石の向きの変化をセンサーで読み取り、ピストンの回転数から体積と流量を計算して、表示や出力に送ります。資料には検出のしかたが書かれていないので、ここでは磁気センサー（ホール素子など）で描いています。', 'A board directly above the follower magnet. Its sensors read the changing direction of the magnet, calculate volume and flow rate from the piston revolutions, and send them to the display and outputs. The documents do not describe the detection method, so magnetic sensors (such as Hall elements) are shown here.'),
    estimate: true,
    explode: new THREE.Vector3(0, 226, 0),
    anchor: new THREE.Vector3(26, 47, 10),
  });
  const pcb = new THREE.MeshStandardMaterial({ color: 0x1f6b3a, roughness: 0.6, metalness: 0.1 });
  p.add(extrude(rect(-24, 24, -16, 16), 44.4, 1.4, 2), pcb);
  const chip = plastic(0x15171a, 0.5);
  // 磁気センサー（従動マグネットの上に 2 つ）
  for (const a of [0, Math.PI / 2]) {
    const g = new THREE.BoxGeometry(2.4, 1, 2.4);
    g.translate(6 * Math.cos(a), 43.8, -6 * Math.sin(a));
    p.add(g, chip);
  }
  // マイコン・部品
  p.add(new THREE.BoxGeometry(9, 1.4, 9).translate(-12, 46.5, 4), chip);
  p.add(new THREE.BoxGeometry(5, 1.2, 3).translate(10, 46.4, 8), chip);
  p.add(new THREE.BoxGeometry(3, 2, 2).translate(16, 46.8, -6), metal(0xc9b46a, 0.4, 0.6));
  p.add(new THREE.CylinderGeometry(2.2, 2.2, 4, 16).translate(-18, 47.8, -9), plastic(0x24324a, 0.4));
  // 端子台
  p.add(new THREE.BoxGeometry(14, 4, 5).translate(4, 47.8, 12), plastic(0x2e8b57, 0.5));
  if (modules) {
    // VZF3 の差し替えできるモジュール（Modbus RS-485 など）
    const slot = new THREE.MeshStandardMaterial({ color: 0x23407a, roughness: 0.6, metalness: 0.1 });
    p.add(extrude(rect(-20, 4, -14, -11.5), 45.8, 9, 2), slot);
    p.add(new THREE.BoxGeometry(8, 3, 2).translate(-14, 52.5, 12.7), chip);
  }
  return p;
}

// 液晶表示（VZF II / VZFA II / VZF3）
export function createDisplay({ model = 'VZF II', extra = '' } = {}) {
  const p = new Part({
    id: 'display',
    name: L('液晶表示・操作ボタン', 'LCD and buttons'),
    material: L('液晶・樹脂', 'LCD, plastic'),
    role: L(`${model} の表示部。積算量・リセットできる積算量・瞬間流量（棒グラフで負荷も）を表示し、ボタンで画面を切り替えます。${extra}画面の文字の並びとボタンの位置は推定です。`, `${model} display. Shows the total, a resettable total and the momentary flow rate (with a bar graph of the load); the buttons switch screens. ${extra}The screen layout and button positions are estimated.`),
    estimate: true,
    moving: true,
    explode: new THREE.Vector3(0, 250, 0),
    anchor: new THREE.Vector3(-30, 58, -4),
  });
  const W = 1024;
  const H = 512;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d');
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const lcd = new THREE.PlaneGeometry(40, 20);
  lcd.rotateX(-Math.PI / 2);
  lcd.translate(0, 56.6, -4);
  p.add(lcd, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.4, emissive: 0x111511, emissiveMap: tex, emissiveIntensity: 0.25 }), {
    cap: false,
  });
  // 液晶の枠
  p.add(extrude(rect(-23, 23, -9, 17), 54.6, 1.8, 2), plastic(0x2a2e34, 0.5));
  // ボタン
  for (const x of [-9, 9]) p.add(disk(3, 58.5, 1.2, 24).translate(x, 0, 20), plastic(0x2f6fd6, 0.45));

  let last = -1;
  p.update = ({ volume, flow, playing }) => {
    const now = performance.now();
    if (now - last < 200) return;
    last = now;
    ctx.fillStyle = '#c3cfae';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#1d2418';
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'right';
    ctx.font = 'bold 170px "Courier New", monospace';
    ctx.fillText(volume.toFixed(3), W - 150, 210);
    ctx.textAlign = 'left';
    ctx.font = 'bold 70px Arial, sans-serif';
    ctx.fillText('L', W - 120, 210);
    ctx.font = 'bold 54px Arial, sans-serif';
    ctx.fillText('Σ', 40, 120);
    const q = playing ? flow : 0;
    ctx.font = 'bold 84px "Courier New", monospace';
    ctx.fillText(`${String(q).padStart(4, ' ')} l/h`, 40, 330);
    if (model === 'VZF3') ctx.fillText('20.0°C', 600, 330);
    // 流量の棒グラフ（Qmax = 600 L/h に対する負荷）
    const n = Math.round((q / 600) * 20);
    for (let i = 0; i < 20; i++) {
      ctx.fillStyle = i < n ? '#1d2418' : 'rgba(29,36,24,0.12)';
      ctx.fillRect(40 + i * 47, 400, 38, 70);
    }
    tex.needsUpdate = true;
  };
  return p;
}

// 温度センサー（Pt1000）: 油の温度で体積を補正し、質量も計算する
export function createTempSensor() {
  const p = new Part({
    id: 'tempSensor',
    name: L('温度センサー（Pt1000）', 'Temperature sensor (Pt1000)'),
    material: L('ステンレスの保護管・白金測温抵抗体', 'Stainless steel sheath, platinum resistance thermometer'),
    role: L('本体の中の油の温度を測るセンサー。温度で体積を基準の温度での体積に直したり、設定した密度から質量を計算したりするのに使います（VZF II / VZFA II / VZF3）。取り付け位置は推定です。', 'Measures the temperature of the oil in the meter. Used to convert volume to volume at reference temperature and to calculate mass from a set density (VZF II / VZFA II / VZF3). The mounting position is estimated.'),
    estimate: true,
    explode: new THREE.Vector3(60, 200, 0),
    anchor: new THREE.Vector3(30, 40, -26),
  });
  const g = new THREE.CylinderGeometry(1.8, 1.8, 14, 16);
  g.translate(26, 37, -22);
  p.add(g, metal(0xc4c9cf, 0.25));
  p.add(new THREE.CylinderGeometry(3.2, 3.2, 3, 6).translate(26, 41.5, -22), metal(0xa9b0b8, 0.3));
  return p;
}
