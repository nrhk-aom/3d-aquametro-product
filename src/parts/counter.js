import { L } from '../i18n.js';
import * as THREE from 'three';
import { Part, plastic, metal, canvasTexture, extrude, registerClipped } from './common.js';

const DRUM_R = 6.5;
const DRUM_W = 4.6;
const AXIS_Y = 50;
const AXIS_Z = -10;
export const DIAL = { x: 0, z: 22, r: 12, y: 58.6 };

function drumTexture(red) {
  return canvasTexture(1280, 128, (ctx, w, h) => {
    ctx.fillStyle = red ? '#b3261e' : '#15171a';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 112px "Helvetica Neue", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let d = 0; d < 10; d++) {
      ctx.save();
      ctx.translate(d * 128 + 64, 64);
      // ドラムを上から見たときに正しい向きになるように 90° 回して描く
      ctx.rotate(Math.PI / 2);
      ctx.scale(0.8, 1);
      ctx.fillText(String(d), 0, 6);
      ctx.restore();
    }
  });
}

// 積算計（数字ドラムと針）: 流れた量を数字で表す
export function createCounter() {
  const p = new Part({
    id: 'counter',
    name: L('積算計（数字ドラム・針）', 'Counter (number drums, pointer)'),
    material: L('樹脂', 'Plastic'),
    role:
      L('歯車で減速された回転で数字ドラムが回り、流れた量の合計をリットルで表示します（右端の赤いドラムが 0.1 L）。針は 1 周で 0.1 L です。この模型では、画面の動きに合わせて数えています。', 'The number drums, driven by the reduction gears, show the total volume in litres (the red drum on the right is 0.1 L). One turn of the pointer is 0.1 L. In this model it counts along with the animation.'),
    moving: true,
    explode: new THREE.Vector3(0, 242, 0),
    anchor: new THREE.Vector3(-18, AXIS_Y + 4, AXIS_Z),
  });
  const drums = [];
  const geo = new THREE.CylinderGeometry(DRUM_R, DRUM_R, DRUM_W, 48, 1, false);
  geo.rotateZ(Math.PI / 2);
  for (let i = 0; i < 5; i++) {
    const g = new THREE.Group();
    g.position.set((i - 2) * (DRUM_W + 0.6), AXIS_Y, AXIS_Z);
    p.body.add(g);
    const red = i === 4;
    const side = plastic(red ? 0x8f1f19 : 0x101214, 0.6);
    const face = new THREE.MeshStandardMaterial({ map: drumTexture(red), roughness: 0.6 });
    const m = p.add(geo, side, { parent: g });
    m.receiveShadow = false;
    m.material = [face, side, side];
    p.materials.add(face);
    registerClipped(face);
    face.userData.base = { opacity: 1, transparent: false, depthWrite: true };
    drums.push(g);
  }
  // ドラムの軸
  const axle = new THREE.CylinderGeometry(0.8, 0.8, 32, 12);
  axle.rotateZ(Math.PI / 2);
  axle.translate(0, AXIS_Y, AXIS_Z);
  p.add(axle, metal(0xb8bec6, 0.25));

  // 針
  const needle = new THREE.Group();
  needle.position.set(DIAL.x, DIAL.y, DIAL.z);
  p.body.add(needle);
  const red = plastic(0xd8352a, 0.45);
  const ns = new THREE.Shape();
  ns.moveTo(-0.7, 2.5);
  ns.lineTo(0.7, 2.5);
  ns.lineTo(0.25, -10.5);
  ns.lineTo(-0.25, -10.5);
  ns.closePath();
  p.add(extrude(ns, 0.1, 0.5, 4), red, { parent: needle });
  p.add(new THREE.CylinderGeometry(1.3, 1.3, 1, 16).translate(0, 0.6, 0), red, { parent: needle });

  p.update = ({ volume }) => {
    // 下の桁がくり上がるときだけ、上の桁がいっしょに回る（オドメーターと同じ）
    const v = Math.max(0, volume);
    let lower = (v * 10) % 10;
    drums[4].rotation.x = angle(lower);
    for (let k = 1; k < 5; k++) {
      const x = v / 10 ** (k - 1);
      const pos = (Math.floor(x) % 10) + (lower > 9 ? lower - 9 : 0);
      drums[4 - k].rotation.x = angle(pos);
      lower = pos;
    }
    needle.rotation.y = -((v % 0.1) / 0.1) * Math.PI * 2;
  };
  return p;
}

// 数字 d（小数も可）を真上に向けるドラムの角度
const angle = (d) => (2 * Math.PI * (d + 0.5)) / 10 - Math.PI / 2;
