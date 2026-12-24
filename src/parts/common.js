import * as THREE from 'three';

// 計量室の部品をまとめて回す角度（kinematics.js の説明を参照）
export const CHAMBER_ROT = Math.PI / 2;

// ------------------------------------------------------------------ 断面（クリッピング）

export const clipPlane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 0);
export const clipState = { on: false };
const clipped = new Set();

export function registerClipped(mat) {
  clipped.add(mat);
  applyClip(mat);
}

function applyClip(mat) {
  mat.clippingPlanes = clipState.on ? [clipPlane] : [];
  if (mat.userData.isCap) mat.polygonOffset = clipState.on;
  mat.needsUpdate = true;
}

export function setClipping(on) {
  clipState.on = on;
  for (const m of clipped) applyClip(m);
}

// ------------------------------------------------------------------ 材料

export const metal = (color, roughness = 0.35, metalness = 0.9) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness });
export const plastic = (color, roughness = 0.55) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.05 });

// ------------------------------------------------------------------ 形

// 平面の形 (u, w) を y0 から高さ h だけ押し出す。three.js の (x, z) = (u, -w)
export function extrude(shape, y0, h, curveSegments = 64) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false, curveSegments });
  g.rotateX(-Math.PI / 2);
  g.translate(0, y0, 0);
  return g;
}

export function circlePath(r, cx = 0, cy = 0, hole = false) {
  const p = hole ? new THREE.Path() : new THREE.Shape();
  p.absarc(cx, cy, r, 0, Math.PI * 2, hole);
  return p;
}

export function annulus(rIn, rOut) {
  const s = circlePath(rOut);
  s.holes.push(circlePath(rIn, 0, 0, true));
  return s;
}

export const ring = (rIn, rOut, y0, h, seg = 64) => extrude(annulus(rIn, rOut), y0, h, seg);
export const disk = (r, y0, h, seg = 64) => extrude(circlePath(r), y0, h, seg);

export function rect(u0, u1, w0, w1) {
  const s = new THREE.Shape();
  s.moveTo(u0, w0);
  s.lineTo(u1, w0);
  s.lineTo(u1, w1);
  s.lineTo(u0, w1);
  s.closePath();
  return s;
}

// 半円（N 極・S 極の色分け用）
export function halfDisk(r, start) {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.absarc(0, 0, r, start, start + Math.PI, false);
  s.closePath();
  return s;
}

// 歯車。rPitch はピッチ円の半径
export function gearShape(rPitch, teeth, rHole) {
  const m = (2 * rPitch) / teeth;
  const ra = rPitch + m * 0.9;
  const rf = rPitch - m * 1.1;
  const s = new THREE.Shape();
  const step = (Math.PI * 2) / teeth;
  for (let k = 0; k < teeth; k++) {
    const a = k * step;
    const pts = [
      [rf, a],
      [ra, a + step * 0.22],
      [ra, a + step * 0.48],
      [rf, a + step * 0.7],
    ];
    pts.forEach(([r, t], i) => {
      const x = r * Math.cos(t);
      const y = r * Math.sin(t);
      if (k === 0 && i === 0) s.moveTo(x, y);
      else s.lineTo(x, y);
    });
  }
  s.closePath();
  if (rHole) s.holes.push(circlePath(rHole, 0, 0, true));
  return s;
}

// ------------------------------------------------------------------ 部品

// 1 つの部品。root を分解のときに動かし、body の中に形を入れる。
// chamberFrame の部品は body を計量室の向きに回す。
export class Part {
  constructor(o) {
    Object.assign(this, { clip: true, chamberFrame: false, moving: false }, o);
    this.explode = o.explode ?? new THREE.Vector3();
    this.anchor = o.anchor ?? new THREE.Vector3();
    this.root = new THREE.Group();
    this.root.name = this.id;
    this.body = new THREE.Group();
    if (this.chamberFrame) this.body.rotation.y = CHAMBER_ROT;
    this.root.add(this.body);
    this.meshes = [];
    this.materials = new Set();
    this.caps = [];
    this.mode = 'solid';
  }

  // cap: 断面で切り口が見えるように、裏面を単色で描くメッシュを重ねる（閉じた形だけ）
  add(geo, mat, { cap = true, parent = this.body } = {}) {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    m.userData.part = this;
    parent.add(m);
    this.meshes.push(m);
    if (!this.materials.has(mat)) {
      this.materials.add(mat);
      mat.userData.base = { opacity: mat.opacity, transparent: mat.transparent, depthWrite: mat.depthWrite };
      if (this.clip) {
        clipped.add(mat);
        applyClip(mat);
      }
    }
    if (cap) {
      if (!this.capMat) {
        // 塗装した部品は、切り口に地の金属の色を出す（capColor）
        const c = this.capColor != null ? new THREE.Color(this.capColor) : (mat.color ?? new THREE.Color(0x888888)).clone().lerp(new THREE.Color(0xffffff), 0.15);
        // 切っている間は、ぴったり接した面（塗装の赤など）と重なって筋が出ないように、切り口を少し手前に描く
        this.capMat = new THREE.MeshBasicMaterial({ color: c, side: THREE.BackSide });
        this.capMat.polygonOffsetUnits = -32;
        this.capMat.userData.isCap = true;
        clipped.add(this.capMat);
        applyClip(this.capMat);
      }
      const c = new THREE.Mesh(geo, this.capMat);
      c.userData.isCap = true;
      c.raycast = () => {};
      m.add(c);
      this.caps.push(c);
    }
    return m;
  }

  // solid: ふつう / ghost: 半透明 / hidden: 隠す
  setMode(mode) {
    this.mode = mode;
    this.root.visible = mode !== 'hidden';
    const ghost = mode === 'ghost';
    for (const mat of this.materials) {
      const b = mat.userData.base;
      mat.transparent = ghost || b.transparent;
      mat.opacity = ghost ? Math.min(0.16, b.opacity) : b.opacity;
      mat.depthWrite = ghost ? false : b.depthWrite;
      mat.needsUpdate = true;
    }
    for (const c of this.caps) c.visible = !ghost;
  }

  setHighlight(on) {
    for (const mat of this.materials) if (mat.emissive) mat.emissive.setHex(on ? 0x24477a : 0x000000);
  }

  setExplode(k) {
    this.root.position.copy(this.explode).multiplyScalar(k);
  }

  update() {}
}

// 数字や目盛りを描いたテクスチャ
export function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
