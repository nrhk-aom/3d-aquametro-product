import { L } from '../i18n.js';
import * as THREE from 'three';
import { Part, plastic, extrude, gearShape, disk, metal } from './common.js';

export const GEAR_A = { teeth: 16, r: 6 };
export const GEAR_B = { teeth: 40, r: 15 };
export const GEAR_B_POS = { x: -12.6, z: 16.8 };

// 歯車列: 従動マグネットの回転を減速して、数字ドラムと針へ伝える
export function createGears() {
  const p = new Part({
    id: 'gears',
    name: L('歯車列（減速）', 'Reduction gear train'),
    material: L('樹脂', 'Plastic'),
    role: L('従動マグネットの速い回転を歯車で減速して、数字ドラムと針に伝えます。ピストン 1 回転 = 12 cm³ になるように歯数が決めてあります。', 'Reduces the fast rotation of the follower magnet and passes it to the number drums and pointer. The tooth counts are chosen so that one piston revolution = 12 cm³.'),
    moving: true,
    explode: new THREE.Vector3(0, 226, 0),
    anchor: new THREE.Vector3(GEAR_B_POS.x - 14, 46, GEAR_B_POS.z),
  });
  const a = new THREE.Group();
  const b = new THREE.Group();
  b.position.set(GEAR_B_POS.x, 0, GEAR_B_POS.z);
  p.body.add(a, b);
  p.add(extrude(gearShape(GEAR_A.r, GEAR_A.teeth, 1.3), 44.2, 1.6, 8), plastic(0xe8e1cf, 0.5), { parent: a });
  p.add(extrude(gearShape(GEAR_B.r, GEAR_B.teeth, 1.3), 44.2, 1.6, 8), plastic(0xe8e1cf, 0.5), { parent: b });
  p.add(extrude(gearShape(3, 8, 0), 45.8, 3, 8), plastic(0xd6cdb6, 0.5), { parent: b });
  p.add(disk(1.2, 40, 10, 12), metal(0xb8bec6, 0.25), { parent: b });
  p.update = ({ theta }) => {
    a.rotation.y = theta;
    b.rotation.y = -(theta * GEAR_A.teeth) / GEAR_B.teeth + Math.PI / GEAR_B.teeth;
  };
  return p;
}
