import * as THREE from 'three';

// 組み立てパズルと修理モードで使う、選択肢のカード

const TW = 132;
const TH = 84;
// 部品を小さな絵にする。list の 1 つ（id と、一緒に描く parts）が 1 枚になる。場面とは別の描画で、終わったら片付ける
// shift を渡すと、その部品を動かした姿で描く（部品 → 動かす向きと量）
export function drawThumbs(list) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(2);
  renderer.setSize(TW, TH);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  const key = new THREE.DirectionalLight(0xffffff, 3);
  key.position.set(80, 200, 120);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x667788, 3.2), key);
  const camera = new THREE.OrthographicCamera();
  camera.position.set(120, 170, 200);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const hsl = {};
  // 黒い部品も形が分かるように、暗い色は明るくする
  const plain = (m) =>
    new THREE.MeshStandardMaterial({ color: m.color.clone().lerp(new THREE.Color(0xffffff), m.color.getHSL(hsl).l < 0.3 && !m.map ? 0.3 : 0.04), map: m.map, metalness: Math.min(0.3, m.metalness), roughness: 0.5, side: THREE.DoubleSide });
  const out = new Map();
  const v = new THREE.Vector3();
  const at = new THREE.Box3();
  for (const { id, parts, shift } of list) {
    const g = new THREE.Group();
    const box = new THREE.Box3();
    const add = (p) => (o) => {
      if (!o.isMesh || o.userData.isCap) return;
      // 継手は左右に離れているので、片方だけを大きく描く
      if (p.id === 'couplings' && at.setFromObject(o).max.x < 0) return;
      const m = new THREE.Mesh(o.geometry, Array.isArray(o.material) ? o.material.map(plain) : plain(o.material));
      m.matrixAutoUpdate = false;
      m.matrix.copy(o.matrixWorld);
      if (shift?.has(p)) m.matrix.premultiply(new THREE.Matrix4().makeTranslation(shift.get(p)));
      g.add(m);
      const pos = o.geometry.attributes.position;
      for (let i = 0; i < pos.count; i += 1) box.expandByPoint(v.fromBufferAttribute(pos, i).applyMatrix4(m.matrix).applyMatrix4(camera.matrixWorldInverse));
    };
    for (const p of parts) {
      p.root.updateMatrixWorld(true);
      p.root.traverse(add(p));
    }
    scene.add(g);
    // 絵の枠いっぱいに収める
    const c = box.getCenter(new THREE.Vector3());
    const s = box.getSize(new THREE.Vector3());
    const h = Math.max(s.y, (s.x * TH) / TW) * 0.58;
    const w = (h * TW) / TH;
    Object.assign(camera, { left: c.x - w, right: c.x + w, top: c.y + h, bottom: c.y - h, near: -box.max.z - 10, far: -box.min.z + 10 });
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
    out.set(id, renderer.domElement.toDataURL());
    scene.remove(g);
    for (const m of g.children) for (const x of [m.material].flat()) x.dispose();
  }
  renderer.dispose();
  renderer.forceContextLoss();
  return out;
}

export function shuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
