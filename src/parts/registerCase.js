import { L } from '../i18n.js';
import * as THREE from 'three';
import { Part, plastic, ring, extrude, circlePath, canvasTexture } from './common.js';
import { DIAL } from './counter.js';

function rectPath(u0, u1, w0, w1) {
  const h = new THREE.Path();
  h.moveTo(u0, w0);
  h.lineTo(u0, w1);
  h.lineTo(u1, w1);
  h.lineTo(u1, w0);
  h.closePath();
  return h;
}

// ケースの横に付くケーブルグランドと、外へ出るケーブル。angle は上から見た向き（0 = +X、反時計回り）
export function addGland(p, angle, y, label) {
  const g = new THREE.Group();
  const r = 52;
  g.position.set(r * Math.cos(angle), y, -r * Math.sin(angle));
  g.rotation.y = angle;
  p.body.add(g);
  const dark = plastic(0x1d2025, 0.5);
  const nut = new THREE.CylinderGeometry(5.2, 5.2, 7, 6);
  nut.rotateZ(-Math.PI / 2);
  nut.translate(3.5, 0, 0);
  p.add(nut, dark, { parent: g });
  const cap = new THREE.CylinderGeometry(4.2, 4.6, 5, 24);
  cap.rotateZ(-Math.PI / 2);
  cap.translate(9.5, 0, 0);
  p.add(cap, dark, { parent: g });
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(11, 0, 0),
    new THREE.Vector3(26, -2, 0),
    new THREE.Vector3(36, -16, 0),
    new THREE.Vector3(40, -40, 0),
  ]);
  p.add(new THREE.TubeGeometry(curve, 32, 2.4, 12, false), plastic(label === 'red' ? 0x9b2a24 : 0x3d4652, 0.7), {
    parent: g,
    cap: false,
  });
}

// 積算計・電子表示のケース
//   window: 'drums'（数字ドラムと針の文字盤）, 'lcd'（液晶の窓）, 'none'（表示なし）
//   glands: ケーブルグランドの向きの一覧
export function createRegisterCase({
  name = L('積算計のケース（文字盤・ガラス）', 'Register case (dial, glass)'),
  role,
  window: win = 'drums',
  title = 'CONTOIL',
  model = 'VZO 15',
  bodyColor = 0x2b3036,
  faceColor = 0xeceae4,
  glands = [],
  estimate = false,
} = {}) {
  const p = new Part({
    id: 'registerCase',
    name,
    material: L('樹脂・ガラス', 'Plastic, glass'),
    role:
      role ??
      L('積算計を収めるケース。文字盤の窓から数字ドラムが見え、針の目盛りで 0.01 L まで読めます。ケースは本体と油の通る部分から分かれているので、そのまま取り替えたり、パルス発信器付きのものに替えたりできます。', 'Houses the counter. The number drums show through the dial window, and the pointer scale reads down to 0.01 L. The register is separate from the housing and the oil-filled part, so it can be replaced as it is or exchanged for one with a pulser.'),
    estimate,
    explode: new THREE.Vector3(0, 272, 0),
    anchor: new THREE.Vector3(-36, 62, -30),
  });
  const body = plastic(bodyColor, 0.55);
  p.add(ring(49.6, 52, 38, 24, 96), body);
  p.add(ring(2.2, 43, 38, 1.2, 64), body);

  const face = circlePath(49.6);
  if (win === 'drums') face.holes.push(rectPath(-16, 16, 4.5, 15.5));
  if (win === 'lcd') face.holes.push(rectPath(-21, 21, -7, 15));
  p.add(extrude(face, 57, 1.5, 96), plastic(faceColor, 0.6));

  if (win === 'drums') {
    // 目盛り（針の文字盤）
    const dialTex = canvasTexture(512, 512, (ctx, w) => {
      const c = w / 2;
      ctx.fillStyle = '#f7f5ef';
      ctx.beginPath();
      ctx.arc(c, c, c - 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#222';
      ctx.fillStyle = '#222';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(c, c, c - 6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.font = 'bold 54px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let i = 0; i < 50; i++) {
        const a = (i / 50) * Math.PI * 2 - Math.PI / 2;
        const r0 = i % 5 === 0 ? c - 52 : c - 30;
        ctx.lineWidth = i % 5 === 0 ? 6 : 3;
        ctx.beginPath();
        ctx.moveTo(c + Math.cos(a) * r0, c + Math.sin(a) * r0);
        ctx.lineTo(c + Math.cos(a) * (c - 10), c + Math.sin(a) * (c - 10));
        ctx.stroke();
        if (i % 5 === 0) ctx.fillText(String(i / 5), c + Math.cos(a) * (c - 92), c + Math.sin(a) * (c - 92));
      }
      ctx.font = 'bold 40px Arial, sans-serif';
      ctx.fillText('× 0.01 L', c, c + 60);
    });
    const dial = new THREE.CircleGeometry(DIAL.r, 64);
    dial.rotateX(-Math.PI / 2);
    dial.translate(DIAL.x, DIAL.y - 0.05, DIAL.z);
    p.add(dial, new THREE.MeshStandardMaterial({ map: dialTex, roughness: 0.7 }), { cap: false });
  }

  // 文字（製品名と型式）
  const label = canvasTexture(1024, 256, (ctx, w) => {
    ctx.fillStyle = `#${new THREE.Color(faceColor).getHexString()}`;
    ctx.fillRect(0, 0, w, 256);
    ctx.fillStyle = '#1b3e7a';
    ctx.font = 'bold 120px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(title, w / 2, 90);
    ctx.fillStyle = '#333';
    ctx.font = '64px Arial, sans-serif';
    ctx.fillText(model, w / 2, 200);
  });
  const lg = new THREE.PlaneGeometry(48, 12);
  lg.rotateX(-Math.PI / 2);
  lg.translate(0, win === 'none' ? 61.82 : 58.52, win === 'lcd' ? 27 : win === 'none' ? 0 : -24);
  p.add(lg, new THREE.MeshStandardMaterial({ map: label, roughness: 0.7 }), { cap: false });

  for (const g of glands) addGland(p, g.angle, g.y ?? 48, g.color);

  // ガラス
  if (win !== 'none') {
    const glass = new THREE.MeshStandardMaterial({
      color: 0xddeeff,
      roughness: 0.05,
      metalness: 0.1,
      transparent: true,
      opacity: 0.12,
      depthWrite: false,
    });
    p.add(new THREE.CylinderGeometry(49.6, 49.6, 0.8, 96).translate(0, 61.2, 0), glass, { cap: false });
  } else {
    // 表示のないふた
    p.add(new THREE.CylinderGeometry(49.6, 49.6, 1.2, 96).translate(0, 61.2, 0), plastic(bodyColor, 0.6));
  }
  return p;
}
