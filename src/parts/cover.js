import { L } from '../i18n.js';
import * as THREE from 'three';
import { Part, metal, extrude, circlePath, ring } from './common.js';
import { G } from '../kinematics.js';

// 計量室ふた: 計量室の上を閉じる板。下に、ガイドローラーが周りを転がる固定ガイドがある
export function createCover() {
  const p = new Part({
    id: 'cover',
    name: L('計量室ふた', 'Measuring chamber cover'),
    material: L('黄銅', 'Brass'),
    role:
      L('計量室の上を閉じるふた。下面の中心に固定ガイド（輪）が出ていて、ガイドローラーがこの周りを転がります。中心の穴をドライバーの軸が通ります。', 'Closes the top of the measuring chamber. A fixed guide (ring) projects from the centre of its underside, and the guide roller rolls round it. The driver shaft passes through the central hole.'),
    explode: new THREE.Vector3(0, 132, 0),
    anchor: new THREE.Vector3(-30, 29.5, 20),
  });
  const s = circlePath(40.5);
  s.holes.push(circlePath(2.5, 0, 0, true));
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    s.holes.push(circlePath(1.3, 38.5 * Math.cos(a), 38.5 * Math.sin(a), true));
  }
  const brass = metal(0xcfa95a, 0.38, 0.85);
  p.add(extrude(s, 27, 2.5, 96), brass);
  p.add(ring(2.5, G.bossR, 22.6, 4.4, 32), brass);
  return p;
}
