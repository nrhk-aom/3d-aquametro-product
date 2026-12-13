import { L } from '../i18n.js';
import * as THREE from 'three';
import { Part, metal, ring } from './common.js';
import { G } from '../kinematics.js';

// X 方向に x0 から長さ h の筒を、side（-1: 左, 1: 右）の側に配管の高さで置く
function alongX(geo, side) {
  geo.rotateZ(-Math.PI / 2);
  if (side < 0) geo.rotateY(Math.PI);
  geo.translate(0, G.pipeY, 0);
  return geo;
}

// ハウジング（本体）: 黄銅の鋳物を赤く塗ったもの。上から見て丸い、背の低い胴の下寄りに
// 左右の接続ねじ（G 3/4）が短く出ていて、中に計量室が入る
export function createHousing() {
  const p = new Part({
    id: 'housing',
    name: L('ハウジング（本体）', 'Housing'),
    material: L('黄銅の鋳物（フランジ形は球状黒鉛鋳鉄 GJS 400-15）、外側は赤のエナメル塗装（RAL 3013）', 'Cast brass (flanged version: nodular cast iron GJS 400-15), enamelled red outside (RAL 3013)'),
    role:
      L('配管につなぐ本体。上から見て丸い、背の低い胴の下寄りに、左右の接続ねじ（G 3/4）が短く出ています。左（入口）から入った油は本体の下の流路を通って計量室の入口ポートへ上がり、計量室を出た油は出口ポートから下の流路を通って右（出口）へ出ます。DN15 のねじ込み形で、ねじの端から端まで 165 mm、幅 105 mm（カタログの寸法表）。', 'The body that connects to the pipeline: a low, round body with short threaded ends (G 3/4) on the left and right, near the bottom. Oil entering on the left (inlet) runs through the channel in the bottom of the housing and rises to the inlet port of the measuring chamber; oil leaving the chamber through the outlet port runs through the lower channel and out on the right (outlet). DN 15 with threaded ends: 165 mm end to end, 105 mm wide (catalogue dimension table).'),
    anchor: new THREE.Vector3(-30, G.bottomY + 10, 40),
    capColor: 0xd9b46a,
  });
  // 外側は赤のエナメル塗装（RAL 3013 トマトレッド、CONTOIL のカタログ VD 4-410 e の「Housing finish」）
  const red = new THREE.MeshStandardMaterial({ color: 0x8e1f12, roughness: 0.42, metalness: 0.05 });
  // ねじの部分は塗らずに黄銅のまま
  const brass = metal(0xc9a14e, 0.4, 0.85);

  const R = G.bodyR;
  const b = G.bottomY;
  // 胴の下の厚い部分（流路が通る）。底の角は丸める
  const lower = new THREE.LatheGeometry(
    [
      [0, b],
      [R - 12, b],
      [R - 6, b + 1.2],
      [R - 2.2, b + 4],
      [R - 0.4, b + 8],
      [R, b + 12],
      [R, -4],
      [0, -4],
    ].map(([r, y]) => new THREE.Vector2(r, y)),
    96,
  );
  p.add(lower, red);
  // 計量室が入る筒
  p.add(ring(37, R, -4, 27.5, 96), red);
  // 上のつば（上ぶたを留める）
  p.add(ring(41, R, 23.5, 10.5, 96), red);
  // 胴とつばの境の細い段
  p.add(ring(R - 0.5, R + 1.2, 21.5, 2, 96), red);

  // 左右の接続: 胴から出る赤い首と、塗らない黄銅のおねじ G 3/4（端から端まで L = 165 mm）
  const xNeck = 36;
  const xThread = 62;
  for (const side of [-1, 1]) {
    p.add(alongX(ring(10.5, 17.5, xNeck, xThread - xNeck, 48), side), red);
    // ねじの根もとの六角の当たり面
    const hex = new THREE.CylinderGeometry(16, 16, 4, 6);
    hex.rotateY(Math.PI / 6);
    p.add(alongX(hex.translate(0, xThread + 2, 0), side), brass, { cap: false });
    p.add(alongX(ring(10.5, 12.6, xThread + 4, G.pipeEnd - xThread - 4, 48), side), brass);
    // ねじ山
    for (let x = xThread + 5.2; x < G.pipeEnd - 1; x += 1.81) {
      p.add(alongX(ring(12.5, 13.25, x, 0.9, 48), side), brass, { cap: false });
    }
  }
  return p;
}
