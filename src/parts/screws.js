import { L } from '../i18n.js';
import * as THREE from 'three';
import { Part, metal, disk, extrude, rect } from './common.js';

function screws(p, r, n, a0, yHead, shank) {
  const steel = metal(0x9aa1aa, 0.3);
  for (let i = 0; i < n; i++) {
    const a = a0 + (i * Math.PI * 2) / n;
    const g = new THREE.Group();
    g.position.set(r * Math.cos(a), 0, -r * Math.sin(a));
    g.rotation.y = a;
    p.body.add(g);
    p.add(disk(2.3, yHead, 2, 20), steel, { parent: g });
    p.add(disk(1.2, yHead - shank, shank, 12), steel, { parent: g });
    // 頭のみぞ
    p.add(extrude(rect(-2, 2, -0.35, 0.35), yHead + 2, 0.15, 2), metal(0x4a4f55, 0.6, 0.5), { parent: g, cap: false });
  }
}

// 計量室ふたを計量室のつばに留めるねじ
export function createCoverScrews() {
  const p = new Part({
    id: 'coverScrews',
    name: L('ねじ（計量室ふた）', 'Screws (measuring chamber cover)'),
    material: L('ステンレス', 'Stainless steel'),
    role: L('計量室ふたを計量室のつばに留める 4 本のねじ。これを外すと計量室の中を掃除できます。', 'Four screws that fix the measuring chamber cover to the chamber flange. Remove them to clean the inside of the chamber.'),
    explode: new THREE.Vector3(0, 150, 0),
    anchor: new THREE.Vector3(27, 31.5, 27),
  });
  screws(p, 38.5, 4, Math.PI / 4, 29.5, 5.5);
  return p;
}

// 上ぶたをハウジングに留めるねじ
export function createLidScrews() {
  const p = new Part({
    id: 'lidScrews',
    name: L('ねじ（上ぶた）', 'Screws (top cover)'),
    material: L('ステンレス', 'Stainless steel'),
    role: L('上ぶたと大ガスケットをハウジングのつばに締め付ける 6 本のねじ。', 'Six screws that clamp the top cover and the big gasket to the housing flange.'),
    explode: new THREE.Vector3(0, 196, 0),
    anchor: new THREE.Vector3(45, 40, 0),
  });
  screws(p, 45.5, 6, 0, 38, 8);
  return p;
}
