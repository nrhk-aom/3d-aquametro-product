import { L } from '../i18n.js';
import * as THREE from 'three';
import { Part, plastic, ring } from './common.js';

const fpm = () => plastic(0x23262a, 0.8);

export function createSmallGasket() {
  const p = new Part({
    id: 'smallGasket',
    name: L('ガスケット（小）', 'Gasket small'),
    material: L('FPM（フッ素ゴム）', 'FPM (fluoroelastomer)'),
    role: L('計量室のつばとハウジングの段の間をふさぐパッキン。入口側の油が計量室を通らずに出口側へ回り込むのを防ぎます。', 'Seals between the measuring chamber flange and the step in the housing, so oil on the inlet side cannot bypass the chamber to the outlet side.'),
    explode: new THREE.Vector3(0, 30, 0),
    anchor: new THREE.Vector3(-39, 24, 0),
  });
  p.add(ring(37, 41, 23.5, 0.5, 96), fpm());
  return p;
}

export function createBigGasket() {
  const p = new Part({
    id: 'bigGasket',
    name: L('ガスケット（大）', 'Gasket big'),
    material: L('FPM（フッ素ゴム）', 'FPM (fluoroelastomer)'),
    role: L('ハウジングのつばと上ぶたの間をふさぐパッキン。本体の中の油が外へ漏れないようにします（定格圧力 PN16）。', 'Seals between the housing flange and the top cover so oil cannot leak out of the meter (nominal pressure PN 16).'),
    explode: new THREE.Vector3(0, 166, 0),
    anchor: new THREE.Vector3(-47, 35, 0),
  });
  p.add(ring(41, 49, 34, 1, 96), fpm());
  return p;
}
