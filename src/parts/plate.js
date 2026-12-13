import { L } from '../i18n.js';
import * as THREE from 'three';
import { Part, metal, extrude, rect } from './common.js';
import { G } from '../kinematics.js';

// 仕切り板: 入口側と出口側を分ける板。ピストンの切り欠きがこの板をまたいで滑る
export function createPlate() {
  const p = new Part({
    id: 'plate',
    name: L('仕切り板', 'Separating plate'),
    material: L('ステンレス', 'Stainless steel'),
    role:
      L('ハブから外壁まで渡した板で、入口ポートと出口ポートの間をふさぎます。リングピストンはこの板を切り欠きでまたぎ、板に沿って滑りながら首を振るように動くので、油は板を越えて近道できず、必ず計量室を一周して出口へ向かいます。', 'A plate from the hub to the outer wall that closes the gap between the inlet and outlet ports. The ring piston straddles it with its slot and slides along it as it wobbles, so the oil cannot take a short cut across the plate and must travel round the chamber to the outlet.'),
    chamberFrame: true,
    explode: new THREE.Vector3(0, 66, 0),
    anchor: new THREE.Vector3(0, 20, -26),
  });
  p.add(extrude(rect(G.Rh - 0.2, G.Ro + 0.2, -G.plateHalf, G.plateHalf), 0, G.H, 4), metal(0xaab1b9, 0.3));
  return p;
}
