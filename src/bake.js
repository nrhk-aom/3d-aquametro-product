import * as THREE from 'three';

// 画面に見えている姿を、止まった形のまま写し取る（iPhone の Quick Look に書き出すとき）
//
// 断面（クリッピング）・粒（InstancedMesh）・頂点の色は USDZ に渡せないので、
// 実際に切った形・1 粒ずつの物・色ごとに分けた物に置き換える。元のシーンは変えない。

const INSET = 0.06; // 切り口を、ぴったり接した面より少し手前に出す量 (mm)

const cutting = (mat) => mat.clippingPlanes?.[0] ?? null;

/**
 * 平面の裏側（distance < 0）を切り落とす。残らなければ null、切れなければ元の形をそのまま返す
 * @param {THREE.BufferGeometry} geo
 * @param {THREE.Plane | null} plane geo の座標での平面
 * @param {{ start?: number, count?: number, flip?: boolean, keep?: (a: number) => boolean }} [o]
 *   start / count: 使う面の範囲、flip: 裏返す（切り口用）、keep: 使う面を最初の頂点の番号で選ぶ
 */
export function cutGeometry(geo, plane, { start = 0, count = Infinity, flip = false, keep } = {}) {
  const { position, normal, uv } = geo.attributes;
  const index = geo.index;
  const total = index ? index.count : position.count;
  const end = Math.min(total, start + count);
  const p = new THREE.Vector3();
  const dist = new Float32Array(position.count);
  let low = Infinity;
  let high = -Infinity;
  if (plane)
    for (let i = 0; i < position.count; i++) {
      dist[i] = plane.distanceToPoint(p.fromBufferAttribute(position, i));
      low = Math.min(low, dist[i]);
      high = Math.max(high, dist[i]);
    }
  if (plane && high <= 0) return null;
  if (!plane || low >= 0) {
    if (!flip && !keep && start === 0 && end === total) return geo;
    dist.fill(1);
  }

  const pos = [];
  const nor = [];
  const tex = [];
  const idx = [];
  const old = new Map(); // 元の頂点 → 新しい番号
  const cuts = new Map(); // 切った辺 → 新しい番号
  const n = new THREE.Vector3();
  const m = new THREE.Vector3();
  const q = new THREE.Vector3();
  const push = () => {
    if (flip) p.addScaledVector(n, -INSET);
    pos.push(p.x, p.y, p.z);
    const s = flip ? -1 : 1;
    nor.push(n.x * s, n.y * s, n.z * s);
    return pos.length / 3 - 1;
  };
  const vertex = (i) => {
    if (!old.has(i)) {
      p.fromBufferAttribute(position, i);
      n.fromBufferAttribute(normal, i);
      old.set(i, push());
      if (uv) tex.push(uv.getX(i), uv.getY(i));
    }
    return old.get(i);
  };
  const cross = (a, b) => {
    const key = a < b ? a * position.count + b : b * position.count + a;
    if (!cuts.has(key)) {
      const k = dist[a] / (dist[a] - dist[b]);
      p.fromBufferAttribute(position, a).lerp(q.fromBufferAttribute(position, b), k);
      n.fromBufferAttribute(normal, a).lerp(m.fromBufferAttribute(normal, b), k).normalize();
      cuts.set(key, push());
      if (uv) tex.push(THREE.MathUtils.lerp(uv.getX(a), uv.getX(b), k), THREE.MathUtils.lerp(uv.getY(a), uv.getY(b), k));
    }
    return cuts.get(key);
  };
  for (let f = start; f + 2 < end; f += 3) {
    const tri = [0, 1, 2].map((k) => (index ? index.getX(f + k) : f + k));
    if (keep && !keep(tri[0])) continue;
    const poly = [];
    for (let k = 0; k < 3; k++) {
      const a = tri[k];
      const b = tri[(k + 1) % 3];
      if (dist[a] >= 0) poly.push(vertex(a));
      if (dist[a] >= 0 !== dist[b] >= 0) poly.push(cross(a, b));
    }
    for (let k = 1; k + 1 < poly.length; k++) idx.push(poly[0], ...(flip ? [poly[k + 1], poly[k]] : [poly[k], poly[k + 1]]));
  }
  if (!idx.length) return null;
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  if (uv) out.setAttribute('uv', new THREE.Float32BufferAttribute(tex, 2));
  out.setIndex(idx);
  return out;
}

/**
 * 見えている物を写し取って、1 つのまとまりにして返す（ワールド座標）
 * @param {THREE.Object3D[]} roots
 * @param {(geo: THREE.BufferGeometry) => THREE.BufferGeometry} backFaces 裏返した形を作る
 */
export function bakeStill(roots, backFaces) {
  const out = new THREE.Group();
  const made = new Map();
  const put = (geo, mat, matrix) => {
    const m = new THREE.Mesh(geo, mat);
    m.matrixAutoUpdate = false;
    m.matrix.copy(matrix);
    out.add(m);
  };
  const flat = (mat, color) => {
    const key = `${mat.uuid}/${color.getHexString()}`;
    if (!made.has(key)) made.set(key, new THREE.MeshStandardMaterial({ color, roughness: 0.75, metalness: 0, transparent: mat.transparent, opacity: mat.opacity, side: mat.side }));
    return made.get(key);
  };
  const localPlane = (plane, o) => plane && plane.clone().applyMatrix4(o.matrixWorld.clone().invert());
  const m4 = new THREE.Matrix4();
  const at = new THREE.Vector3();
  const color = new THREE.Color();

  for (const r of roots)
    r.traverseVisible((o) => {
      if (!o.isMesh) return;
      if (o.isInstancedMesh) {
        const plane = cutting(o.material);
        for (let i = 0; i < o.count; i++) {
          o.getMatrixAt(i, m4);
          if (m4.elements[0] === 0 && m4.elements[5] === 0) continue; // 隠した粒
          m4.premultiply(o.matrixWorld);
          if (plane && plane.distanceToPoint(at.setFromMatrixPosition(m4)) < 0) continue;
          if (o.instanceColor) o.getColorAt(i, color);
          else color.copy(o.material.color);
          put(o.geometry, flat(o.material, color), m4);
        }
        return;
      }
      if (o.userData.isCap) {
        // 切った部品の裏の面を、切り口の色で塗る（画面と同じ見せ方）
        const plane = cutting(o.material);
        if (!plane) return;
        const cap = cutGeometry(o.geometry, localPlane(plane, o), { flip: true });
        const mat = flat(o.material, o.material.color);
        mat.side = THREE.FrontSide;
        if (cap) put(cap, mat, o.matrixWorld);
        return;
      }
      if (Array.isArray(o.material)) {
        for (const g of o.geometry.groups) {
          const mat = o.material[g.materialIndex];
          const geo = cutGeometry(o.geometry, localPlane(cutting(mat), o), { start: g.start, count: g.count });
          if (geo) put(geo, mat, o.matrixWorld);
        }
        return;
      }
      const plane = localPlane(cutting(o.material), o);
      if (o.material.vertexColors) {
        // 計量室の区画（青・橙）
        const c = o.geometry.attributes.color;
        const seen = new Set();
        for (let i = 0; i < c.count; i++) seen.add(color.fromBufferAttribute(c, i).getHex());
        for (const hex of seen) {
          const geo = cutGeometry(o.geometry, plane, { keep: (i) => color.fromBufferAttribute(c, i).getHex() === hex });
          if (geo) put(geo, flat(o.material, new THREE.Color(hex)), o.matrixWorld);
        }
        return;
      }
      const geo = cutGeometry(o.geometry, plane);
      if (!geo) return;
      put(geo, o.material, o.matrixWorld);
      if (o.material.side === THREE.DoubleSide && !o.material.transparent) put(backFaces(geo), o.material, o.matrixWorld);
    });
  return out;
}
