import { L } from '../i18n.js';
import * as THREE from 'three';
import { Part, metal, extrude, circlePath, ring, disk } from './common.js';
import { G } from '../kinematics.js';

// 計量室: ピストンが動く円筒の部屋。床に入口・出口のポート、中心にハブがある
export function createChamber() {
  const p = new Part({
    id: 'chamber',
    name: L('計量室', 'Measuring chamber'),
    material: L('黄銅 または アルミ青銅（PN40 はステンレス）', 'Brass or aluminium bronze (stainless steel for PN 40)'),
    role:
      L('外壁（内径）と中心のハブにはさまれた輪の形の部屋。床には仕切り板の両側に入口ポートと出口ポートがあります。ピストンが 1 周すると、この部屋の決まった体積（VZO 15 で 12 cm³）が入口から出口へ送られます。', 'A ring-shaped chamber between the outer wall and the central hub. In its floor, the inlet port and outlet port lie on either side of the separating plate. Each revolution of the piston moves a fixed volume of this chamber (12 cm³ for VZO 15) from inlet to outlet.'),
    chamberFrame: true,
    explode: new THREE.Vector3(0, 46, 0),
    anchor: new THREE.Vector3(0, 6, 36),
  });
  const bronze = metal(0xb98257, 0.4, 0.85);
  // 床（ポートの穴あき）
  const floor = circlePath(36);
  for (const s of [1, -1]) {
    const a = s * G.portAngle;
    floor.holes.push(circlePath(G.portHole, G.portR * Math.cos(a), G.portR * Math.sin(a), true));
  }
  p.add(extrude(floor, -4, 4, 96), bronze);
  // 外壁
  p.add(ring(G.Ro, 36, 0, 27, 96), bronze);
  // ハウジングの段に載るつば
  p.add(ring(36, 40.5, 24, 3, 96), bronze);
  // 中心のハブ
  p.add(disk(G.Rh, 0, G.H, 64), metal(0xc08d62, 0.35, 0.85));
  return p;
}
