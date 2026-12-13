import { L } from '../i18n.js';
import * as THREE from 'three';
import { Part, metal, ring, canvasTexture } from './common.js';
import { G } from '../kinematics.js';

// 入口の安全フィルター（ストレーナー）: ごみが計量室に入ってピストンが止まるのを防ぐ
export function createStrainer() {
  const p = new Part({
    id: 'strainer',
    name: L('入口ストレーナー（安全フィルター）', 'Inlet safety filter (strainer)'),
    material: L('ステンレスの金網', 'Stainless steel mesh'),
    role: L('入口の配管の中に入っている網のかご。ごみや異物が計量室に入って、すき間の小さいピストンが引っかかるのを防ぎます。分解では左へ引き抜きます。', 'A mesh basket inside the inlet. It stops dirt and foreign matter from entering the measuring chamber and jamming the close-fitting piston. In the exploded view it is pulled out to the left.'),
    explode: new THREE.Vector3(-95, 0, 0),
    anchor: new THREE.Vector3(-58, G.pipeY + 12, 0),
  });
  const mesh = canvasTexture(64, 64, (ctx, w, h) => {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#fff';
    for (let i = 0; i < w; i += 8) {
      ctx.fillRect(i, 0, 3, h);
      ctx.fillRect(0, i, w, 3);
    }
  });
  mesh.wrapS = mesh.wrapT = THREE.RepeatWrapping;
  mesh.repeat.set(10, 4);
  const net = new THREE.MeshStandardMaterial({
    color: 0xd8dde3,
    metalness: 0.9,
    roughness: 0.35,
    alphaMap: mesh,
    alphaTest: 0.5,
    side: THREE.DoubleSide,
  });
  const cyl = new THREE.CylinderGeometry(8.5, 8.5, 26, 40, 1, true);
  cyl.rotateZ(Math.PI / 2);
  cyl.translate(-57, G.pipeY, 0);
  p.add(cyl, net, { cap: false });
  const end = new THREE.CircleGeometry(8.5, 40);
  end.rotateY(Math.PI / 2);
  end.translate(-44, G.pipeY, 0);
  p.add(end, net, { cap: false });
  // 入口側のふち
  const rim = ring(7.5, 10.4, 0, 2.5, 40);
  rim.rotateZ(Math.PI / 2);
  rim.translate(-70, G.pipeY, 0);
  p.add(rim, metal(0xb9bec5, 0.3));
  return p;
}
