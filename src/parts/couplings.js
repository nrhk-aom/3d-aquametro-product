import { L } from '../i18n.js';
import * as THREE from 'three';
import { Part, metal, ring, extrude, circlePath } from './common.js';
import { G } from '../kinematics.js';

function hexRing(rHex, rHole) {
  const s = new THREE.Shape();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    if (i === 0) s.moveTo(rHex * Math.cos(a), rHex * Math.sin(a));
    else s.lineTo(rHex * Math.cos(a), rHex * Math.sin(a));
  }
  s.closePath();
  s.holes.push(circlePath(rHole, 0, 0, true));
  return s;
}

// X 方向に x0 から長さ h の部品を、side（-1: 左, 1: 右）の側に置く
function alongX(geo, side) {
  geo.rotateZ(-Math.PI / 2);
  if (side < 0) geo.rotateY(Math.PI);
  geo.translate(0, G.pipeY, 0);
  return geo;
}

// 接続継手: 本体のおねじ G 3/4 にかぶせる袋ナットと、配管側のおねじ G 1/2 の付いたテールピース
export function createCouplings() {
  const p = new Part({
    id: 'couplings',
    name: L('接続継手（袋ナット・テールピース）', 'Fittings (union nut, tailpiece)'),
    material: L('黄銅', 'Brass'),
    role: L('本体のおねじ（G 3/4）に袋ナットで締め付け、配管側はテールピースのおねじ（G 1/2）でつなぎます。継手まで含めた長さは 240 mm です（データシートの寸法 a、ガスケットを除く）。製品の写真は継手なしの姿なので、はじめは隠しています。', 'The union nut is tightened onto the housing’s male thread (G 3/4); the pipe connects to the tailpiece’s male thread (G 1/2). Length including fittings is 240 mm (data sheet dimension a, without gaskets). Product photos show the meter without fittings, so they are hidden at first.'),
    explode: new THREE.Vector3(0, 0, 0),
    // カタログの写真は継手なしの姿なので、はじめは隠しておく（部品の一覧で表示できる）
    defaultMode: 'hidden',
    anchor: new THREE.Vector3(104, G.pipeY + 16, 0),
  });
  const brass = metal(0xc9a14e, 0.4, 0.85);
  const dark = metal(0xa9853a, 0.5, 0.8);
  p.sides = [];
  for (const side of [-1, 1]) {
    const g = new THREE.Group();
    p.body.add(g);
    p.sides.push({ g, side });
    p.add(alongX(extrude(hexRing(17, 13.1), 72, 18, 48), side), dark, { parent: g });
    p.add(alongX(ring(8.6, 11, 84, 36, 40), side), brass, { parent: g });
    p.add(alongX(extrude(hexRing(13, 10.9), 96, 7, 32), side), dark, { parent: g });
  }
  // 分解するときは左右に引き離す
  p.setExplode = (k) => {
    for (const { g, side } of p.sides) g.position.x = side * 70 * k;
  };
  return p;
}
