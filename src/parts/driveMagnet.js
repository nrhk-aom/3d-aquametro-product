import { L } from '../i18n.js';
import * as THREE from 'three';
import { Part, metal, extrude, halfDisk } from './common.js';

// 磁石の半分ずつを N 極（赤）・S 極（青）で塗った円板
export function magnetDisk(part, y0, h, parent) {
  part.add(extrude(halfDisk(9, 0), y0, h, 32), metal(0xd8433b, 0.45, 0.3), { parent });
  part.add(extrude(halfDisk(9, Math.PI), y0, h, 32), metal(0x2f6fd6, 0.45, 0.3), { parent });
}

// 駆動マグネット: ドライバーの軸の上の磁石。上ぶたごしに積算計の磁石を回す
export function createDriveMagnet() {
  const p = new Part({
    id: 'driveMagnet',
    name: L('駆動マグネット', 'Drive magnet'),
    material: L('永久磁石', 'Permanent magnet'),
    role:
      L('ドライバーの軸の先に付いた磁石（赤が N 極、青が S 極）。油の中で回り、磁力で上ぶたの向こうにある積算計の従動マグネットを同じ速さで回します（マグネットカップリング）。軸が本体を突き抜けないので、油が漏れません。', 'A magnet on the end of the driver shaft (red: north pole, blue: south pole). It turns in the oil and, by magnetic force, turns the register’s follower magnet on the other side of the top cover at the same speed (magnetic coupling). No shaft passes through the housing, so no oil can leak.'),
    chamberFrame: true,
    moving: true,
    explode: new THREE.Vector3(0, 146, 0),
    anchor: new THREE.Vector3(10, 33, 0),
  });
  p.pivot = new THREE.Group();
  p.body.add(p.pivot);
  magnetDisk(p, 30, 3, p.pivot);
  p.update = ({ theta }) => {
    p.pivot.rotation.y = theta;
  };
  return p;
}
