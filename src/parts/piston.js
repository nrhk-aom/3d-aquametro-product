import { L } from '../i18n.js';
import * as THREE from 'three';
import { Part, metal, extrude, rect, disk } from './common.js';
import { G, pistonPose } from '../kinematics.js';

// 回転ピストン（リングピストン）: 計量室の中で偏心して回る輪。これが回る数が流れた量になる
export function createPiston() {
  const p = new Part({
    id: 'piston',
    name: L('回転ピストン（リングピストン）', 'Rotary piston (ring piston)'),
    material: L('アルマイト処理したアルミニウム', 'Anodised aluminium'),
    role:
      L('切り欠きのある輪。外側は外壁に、内側はハブに、それぞれ 1 本の線で接したまま、中心が小さな円を描いて回ります（自分自身は首を振るだけで、1 回転はしません）。入口側の区画が油で押し広げられ、反対側の区画の油が出口へ押し出されます。1 周ごとに決まった量を送るので、回った数を数えれば流量が分かります。', 'A slotted ring. Its outside touches the outer wall and its inside touches the hub along a line, while its centre travels round a small circle (the piston itself only wobbles and never turns a full revolution). Oil widens the pocket on the inlet side and the oil in the opposite pocket is pushed to the outlet. Each cycle moves a fixed volume, so counting cycles gives the flow.'),
    chamberFrame: true,
    moving: true,
    explode: new THREE.Vector3(0, 86, 0),
    anchor: new THREE.Vector3(0, 21, 0),
  });
  const alu = metal(0xbfc8d6, 0.28, 0.75);
  p.pivot = new THREE.Group();
  p.body.add(p.pivot);

  // 切り欠きのある輪
  const s = G.slotHalf / G.rMid;
  const shape = new THREE.Shape();
  shape.absarc(0, 0, G.rOut, s, Math.PI * 2 - s, false);
  shape.absarc(0, 0, G.rIn, Math.PI * 2 - (s * G.rMid) / G.rIn, (s * G.rMid) / G.rIn, true);
  shape.closePath();
  p.add(extrude(shape, 0.2, G.H - 0.2, 96), alu, { parent: p.pivot });
  // 上の橋（切り欠きと直角の向き）と中心のピン
  p.add(extrude(rect(-1.6, 1.6, -G.rIn - 0.6, G.rIn + 0.6), G.H, 1.4, 4), alu, { parent: p.pivot });
  p.add(disk(3.4, G.H, 1.4, 32), alu, { parent: p.pivot });
  p.add(disk(1.8, G.H + 1.4, 4.6, 24), metal(0xd0d4da, 0.25), { parent: p.pivot });

  p.update = ({ theta }) => {
    const { cu, cw, alpha } = pistonPose(theta);
    p.pivot.position.set(cu, 0, -cw);
    p.pivot.rotation.y = alpha;
  };
  return p;
}
