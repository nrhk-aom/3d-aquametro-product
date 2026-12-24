import * as THREE from 'three';

// 画面の空いている場所（メニューに隠れない所）に、箱がちょうど収まる視点を決める。
// 中心のずれは camera.setViewOffset で合わせるので、注視点は箱の中心のままでよい（回しても中心が動かない）。

const UP = new THREE.Vector3(0, 1, 0);

/**
 * @param box 見せたい範囲（THREE.Box3）
 * @param dir 箱の中心からカメラへの向き
 * @param free 空いている場所 { l, t, r, b }（px）
 * @param pad 1 より大きいほど引く
 */
export function fitView({ box, dir, free, height, fov, pad = 1.15, min = 0 }) {
  const target = box.getCenter(new THREE.Vector3());
  const z = dir.clone().normalize();
  const x = new THREE.Vector3().crossVectors(UP, z);
  if (x.lengthSq() < 1e-6) x.set(1, 0, 0);
  x.normalize();
  const y = new THREE.Vector3().crossVectors(z, x);
  const tan = Math.tan(THREE.MathUtils.degToRad(fov / 2)) / pad;
  const tw = (tan * Math.max(80, free.r - free.l)) / height;
  const th = (tan * Math.max(80, free.b - free.t)) / height;
  let dist = min;
  const q = new THREE.Vector3();
  for (const X of [box.min.x, box.max.x])
    for (const Y of [box.min.y, box.max.y])
      for (const Z of [box.min.z, box.max.z]) {
        q.set(X, Y, Z).sub(target);
        dist = Math.max(dist, Math.abs(q.dot(x)) / tw + q.dot(z), Math.abs(q.dot(y)) / th + q.dot(z));
      }
  return { pos: target.clone().addScaledVector(z, dist), target };
}
