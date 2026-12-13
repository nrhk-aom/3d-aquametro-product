import { L } from '../i18n.js';
import * as THREE from 'three';
import { Part, plastic, metal, extrude, circlePath, disk } from './common.js';
import { GEAR_A, GEAR_B, GEAR_B_POS } from './gears.js';

// パルス発信器（VZO RV / VZO IN）: 歯車の回転を電気のパルスに変えて外へ送る
//   RV: 円板の磁石がリードスイッチを開け閉めする（電源なし、遠方の積算用）
//   IN: 切り欠きのある金属の円板を誘導形センサー（NAMUR）が数える（制御用）
export function createPulser(kind) {
  const rv = kind === 'RV';
  const p = new Part({
    id: 'pulser',
    name: rv ? L('パルス発信器（リードスイッチ RV）', 'Reed pulser (RV)') : L('パルス発信器（誘導形 IN）', 'Inductive pulser (IN)'),
    material: rv ? L('磁石・リードスイッチ', 'Magnet, reed switch') : L('金属の円板・誘導形センサー', 'Metal disc, inductive sensor'),
    role: rv
      ? L('歯車と一緒に回る円板の磁石が近づくたびにリードスイッチが閉じ、1 パルス送ります（VZO 15 では 0.1 L または 1 L ごと）。電源がいらず、離れた場所で積算するのに使います。円板と接点の位置は推定です。', 'Each time the magnet on a disc turning with the gears passes, the reed switch closes and sends one pulse (every 0.1 L or 1 L on VZO 15). Needs no power supply; used for remote totalising. The positions of the disc and contact are estimated.')
      : L('切り欠きのある金属の円板が歯車と一緒に回り、誘導形センサー（NAMUR、5〜25 V）がその切り欠きを数えます（VZO 15 では 0.01 L ごと）。細かいパルスが出るので、バーナーの制御などに使います。円板とセンサーの位置は推定です。', 'A slotted metal disc turns with the gears and an inductive sensor (NAMUR, 5–25 V) counts the slots (every 0.01 L on VZO 15). The fine pulse resolution suits applications such as burner control. The positions of the disc and sensor are estimated.'),
    estimate: true,
    moving: true,
    explode: new THREE.Vector3(0, 236, 0),
    anchor: new THREE.Vector3(GEAR_B_POS.x - 26, 52, GEAR_B_POS.z),
  });
  const wheel = new THREE.Group();
  wheel.position.set(GEAR_B_POS.x, 0, GEAR_B_POS.z);
  p.body.add(wheel);
  if (rv) {
    p.add(disk(6, 49.2, 1, 40), plastic(0xd9d4c4, 0.5), { parent: wheel });
    const m = disk(1.6, 50.2, 1.2, 16);
    m.translate(4.4, 0, 0);
    p.add(m, metal(0xd8433b, 0.45, 0.3), { parent: wheel });
  } else {
    const s = circlePath(6.5);
    s.holes.push(circlePath(1.3, 0, 0, true));
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      s.holes.push(circlePath(1.2, 4.6 * Math.cos(a), 4.6 * Math.sin(a), true));
    }
    p.add(extrude(s, 49.2, 1, 48), metal(0xb8bec6, 0.3), { parent: wheel });
  }
  // センサー（リードスイッチ / 誘導形センサー）
  const sensor = new THREE.BoxGeometry(6, 5, 5);
  sensor.translate(GEAR_B_POS.x - 9.5, 50, GEAR_B_POS.z);
  p.add(sensor, plastic(rv ? 0x2f5f9e : 0x3a3f46, 0.5));

  p.update = ({ theta }) => {
    wheel.rotation.y = -(theta * GEAR_A.teeth) / GEAR_B.teeth;
  };
  return p;
}
