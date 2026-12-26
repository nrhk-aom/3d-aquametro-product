import { L } from './i18n.js';
import * as THREE from 'three';

// カメラの映像に 3D モデルを重ねる（AR）
//
// - WebXR の immersive-ar が使える端末（Android の Chrome など）: 床や机を見つけて、タップした所に置く。
//   画面の上の操作パネル（DOM オーバーレイ）はそのまま使えるので、分解・透明・断面・動きも AR の中で切り替えられる。
// - 使えない端末（iPhone、パソコンなど）: カメラの映像を背景にして、その上にモデルを描く（床には固定されない）。
//
// モデルは mm、WebXR は m で表すので、AR の間はシーン全体を 1/1000 にして置いた場所へ動かす。

// 作りかけの機能。公開中のページには出さず、URL に ?ar-test を付けたときだけ使う（実機で確かめたら外す）
export const AR_TEST = new URLSearchParams(location.search).has('ar-test');

const MM = 0.001;
const QL_LABEL = L('机に実物大で置く', 'Place life-size on a table');
// AR の間も押せる操作。ここを触ったときは、モデルを置いたり動かしたりしない
const AR_UI = '#panel, #ar-bar, #stepper, #part-info, #readout, #scope-box, #bottom, #break-card, .label, .meter-title, button, input, select, a, label';
const SCALES = [
  [1, L('実物大', 'Life-size')],
  [2, L('2 倍', '2×')],
  [5, L('5 倍', '5×')],
];

/**
 * @param {object} o
 * @param {THREE.WebGLRenderer} o.renderer
 * @param {THREE.Scene} o.scene
 * @param {THREE.PerspectiveCamera} o.camera
 * @param {number} o.floorY モデルの床の高さ（mm）。現実の床・机の面に合わせる
 * @param {THREE.Object3D[]} [o.hideInAR] AR の間は隠すもの（方眼など）
 * @param {THREE.Plane[]} [o.clipPlanes] 断面に使う平面（モデルの座標で決めたもの）
 * @param {THREE.Vector3} [o.center] 置く場所に合わせるモデルの中心（mm、床の上の点）
 * @param {HTMLElement[]} [o.tools] WebXR の間、上の帯に足すボタン
 * @param {() => void} [o.onLeave] AR を終えたあとに呼ぶ
 * @param {() => object} [o.quickLookOptions] iPhone の「机に実物大で置く」で exportUSDZ に渡すもの
 * @param {() => boolean} [o.hideReticle] 置いたあと、置き直す目印（青い輪）を隠すとき true
 */
export function setupAR({ renderer, scene, camera, floorY, hideInAR = [], clipPlanes = [], center = new THREE.Vector3(), exportNote = '', tools = [], onLeave, hideReticle = () => false, quickLookOptions }) {
  renderer.xr.enabled = true;

  const ui = buildUI();
  // 指で回す・拡大できるので、ボタンは「実物大に戻す」だけにする
  if (AR_TEST) for (const b of [ui.rotate, ...ui.scales.slice(1)]) b.hidden = true;
  ui.xrTools.prepend(...tools);
  const ar = { mode: null, xr: false };

  // ------------------------------------------------------------------ 共通

  // 案内の帯の高さ。機種などのタブを、その下に置く（menu.css）
  new ResizeObserver(() => {
    if (ui.bar.offsetHeight) document.body.style.setProperty('--ar-bar', `${ui.bar.offsetHeight}px`);
  }).observe(ui.bar);

  let saved = null;
  function enter(mode) {
    ar.mode = mode;
    ar.xr = mode === 'xr';
    saved = {
      background: scene.background,
      hidden: hideInAR.map((o) => [o, o.visible]),
      camPos: camera.position.clone(),
      camQuat: camera.quaternion.clone(),
      near: camera.near,
      far: camera.far,
    };
    for (const o of hideInAR) o.visible = false;
    document.body.classList.add('ar-on', `ar-${mode}`);
    ui.bar.hidden = false;
    ui.xrTools.hidden = mode !== 'xr';
  }
  function leave() {
    if (!saved) return;
    scene.background = saved.background;
    for (const [o, v] of saved.hidden) o.visible = v;
    camera.position.copy(saved.camPos);
    camera.quaternion.copy(saved.camQuat);
    camera.near = saved.near;
    camera.far = saved.far;
    camera.updateProjectionMatrix();
    saved = null;
    document.body.classList.remove('ar-on', 'ar-xr', 'ar-camera');
    ui.bar.hidden = true;
    ar.mode = null;
    ar.xr = false;
    onLeave?.();
  }
  function say(text) {
    ui.msg.textContent = text;
  }
  function fail(text) {
    leave();
    toast(ui, text);
  }

  // ------------------------------------------------------------------ WebXR（床に置く）

  let session = null;
  let hitSource = null;
  let placed = false;
  let hasHit = false;
  let anchorPoint = new THREE.Vector3();
  let yaw = 0;
  let scaleK = 1;
  let moving = false; // 置く場所を選び直しているとき
  const reticle = new THREE.Mesh(
    new THREE.RingGeometry(0.035, 0.05, 40).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x7fd1ff, transparent: true, opacity: 0.9 }),
  );
  reticle.matrixAutoUpdate = false;
  reticle.renderOrder = 999;
  reticle.visible = false;
  const reticleWorld = new THREE.Matrix4();
  let contentHidden = [];
  let lights = [];

  function setContentVisible(on) {
    if (!on) {
      contentHidden = scene.children.filter((o) => o !== reticle && !o.isLight && o.visible);
      for (const o of contentHidden) o.visible = false;
    } else {
      for (const o of contentHidden) o.visible = true;
      contentHidden = [];
    }
  }

  // シーン全体を、置いた場所・向き・大きさに合わせる
  function applyPlacement() {
    const s = MM * scaleK;
    scene.scale.setScalar(s);
    scene.rotation.set(0, yaw, 0);
    const off = new THREE.Vector3(-center.x, -floorY, -center.z).multiplyScalar(s).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    scene.position.copy(anchorPoint).add(off);
    scene.updateMatrixWorld(true);
    // 影を落とす光の範囲も同じだけ縮める
    for (const l of lights) {
      const c = l.light.shadow.camera;
      for (const k of ['left', 'right', 'top', 'bottom', 'near', 'far']) c[k] = l.cam[k] * s;
      c.updateProjectionMatrix();
    }
  }

  function resetPlacement() {
    scene.position.set(0, 0, 0);
    scene.rotation.set(0, 0, 0);
    scene.scale.setScalar(1);
    scene.updateMatrixWorld(true);
  }

  // 断面の平面はワールド座標で効くので、描く間だけシーンの動きに合わせる
  const planeBackup = clipPlanes.map(() => new THREE.Plane());
  scene.onBeforeRender = () => {
    if (!ar.xr) return;
    clipPlanes.forEach((p, i) => {
      planeBackup[i].copy(p);
      p.applyMatrix4(scene.matrixWorld);
    });
  };
  scene.onAfterRender = () => {
    if (!ar.xr) return;
    clipPlanes.forEach((p, i) => p.copy(planeBackup[i]));
  };

  async function startXR() {
    try {
      session = await navigator.xr.requestSession('immersive-ar', {
        requiredFeatures: ['hit-test'],
        optionalFeatures: ['dom-overlay'],
        domOverlay: { root: document.body },
      });
    } catch (e) {
      // AR を始められないときは、カメラ映像に重ねる方へ切り替える
      console.warn(e);
      return startCamera();
    }
    enter('xr');
    scene.background = null;
    camera.near = 0.01;
    camera.far = 50;
    camera.updateProjectionMatrix();
    lights = [];
    scene.traverse((o) => {
      if (o.isDirectionalLight && o.castShadow) {
        const c = o.shadow.camera;
        lights.push({ light: o, cam: { left: c.left, right: c.right, top: c.top, bottom: c.bottom, near: c.near, far: c.far }, hadTarget: !!o.target.parent });
        if (!o.target.parent) scene.add(o.target);
      }
    });
    scene.add(reticle);
    placed = false;
    moving = false;
    ui.replace.hidden = true;
    reticle.material.opacity = 0.9;
    scaleK = 1;
    updateScaleButtons();
    setContentVisible(false);
    say(L('床や机にカメラを向けてゆっくり動かし、青い輪が出たら画面をタップして置きます。', 'Point the camera at the floor or a table and move it slowly. When the blue ring appears, tap the screen to place the model.'));

    renderer.xr.setReferenceSpaceType('local');
    await renderer.xr.setSession(session);
    session.addEventListener('end', endXR);
    session.addEventListener('select', onSelect);
    const viewer = await session.requestReferenceSpace('viewer');
    hitSource = await session.requestHitTestSource({ space: viewer });
  }

  function onSelect() {
    // 置いたあとの指の操作は、下の「指で動かす」で受ける
    if (AR_TEST && placed && !moving) return;
    if (hasHit) anchorPoint.setFromMatrixPosition(reticleWorld);
    else {
      // 面が見つからないときは、目の前 60 cm・少し下に置く
      const cam = renderer.xr.getCamera();
      const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
      dir.y = 0;
      if (dir.lengthSq() < 1e-6) dir.set(0, 0, -1);
      dir.normalize();
      anchorPoint.copy(cam.position).addScaledVector(dir, 0.6);
      anchorPoint.y -= 0.35;
    }
    // こちらを向くように置く
    const cam = renderer.xr.getCamera();
    yaw = Math.atan2(cam.position.x - anchorPoint.x, cam.position.z - anchorPoint.z) - Math.PI / 6;
    if (!placed || moving) setContentVisible(true);
    placed = true;
    if (AR_TEST) {
      moving = false;
      ui.replace.hidden = false;
      applyPlacement();
      say(L('置きました。1 本指で動かす・2 本指でひねって回す・つまんで大きさを変える。', 'Placed. Drag with one finger to move it; twist or pinch with two fingers to turn or resize it.'));
      return;
    }
    // 置いたあとは、輪を薄くしてモデルの邪魔をしない（置き直す場所の目印として残す）
    reticle.material.opacity = 0.3;
    applyPlacement();
    say(L('置きました。まわりを歩いて見られます。別の場所をタップすると置き直します。', 'Placed. Walk around to look at it. Tap somewhere else to move it.'));
  }

  // 置いたあと、指で動かす。1 本指: 置いた面の上をすべらせる / 2 本指: ひねって回す・つまんで拡大縮小
  const fingers = new Map();
  let grip = null;
  const ray = new THREE.Raycaster();
  // 画面の点の先にある、置いた面の上の場所。遠すぎる・上を向いているときは null
  function onSurface(x, y) {
    const cam = renderer.xr.getCamera();
    const eye = cam.cameras[0] ?? cam;
    const from = new THREE.Vector3().setFromMatrixPosition(eye.matrixWorld);
    const to = new THREE.Vector3((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2, 0.5).applyMatrix4(eye.projectionMatrixInverse).applyMatrix4(eye.matrixWorld);
    ray.set(from, to.sub(from).normalize());
    const hit = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -anchorPoint.y), new THREE.Vector3());
    return hit && hit.distanceTo(from) < 5 ? hit : null;
  }
  // 指の数が変わるたびに、そのときの位置をつかみ直す（モデルが飛ばないように）
  function regrip() {
    const [a, b] = [...fingers.values()];
    if (!a) grip = null;
    else if (!b) {
      const p = onSurface(a.x, a.y);
      grip = p && { offset: anchorPoint.clone().sub(p) };
    } else grip = { angle: Math.atan2(b.y - a.y, b.x - a.x), dist: Math.max(20, Math.hypot(b.x - a.x, b.y - a.y)), yaw, scaleK };
  }
  const isUI = (t) => t instanceof Element && !!t.closest(AR_UI);
  document.addEventListener('pointerdown', (e) => {
    if (!AR_TEST || !ar.xr || !placed || moving || isUI(e.target) || fingers.size > 1) return;
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    regrip();
  });
  document.addEventListener('pointermove', (e) => {
    const f = fingers.get(e.pointerId);
    if (!f) return;
    f.x = e.clientX;
    f.y = e.clientY;
    if (!grip) return regrip();
    const [a, b] = [...fingers.values()];
    if (b) {
      if (grip.dist == null) return regrip();
      yaw = grip.yaw - (Math.atan2(b.y - a.y, b.x - a.x) - grip.angle);
      scaleK = THREE.MathUtils.clamp((grip.scaleK * Math.hypot(b.x - a.x, b.y - a.y)) / grip.dist, 0.3, 10);
      updateScaleButtons();
    } else {
      const p = onSurface(a.x, a.y);
      if (!p) return;
      anchorPoint.copy(p).add(grip.offset);
    }
    applyPlacement();
  });
  for (const type of ['pointerup', 'pointercancel'])
    document.addEventListener(type, (e) => {
      if (fingers.delete(e.pointerId)) regrip();
    });
  // 別の机や床へ移すとき。もう一度、青い輪で場所を選ぶ
  ui.replace.addEventListener('click', () => {
    if (!placed || moving) return;
    moving = true;
    fingers.clear();
    grip = null;
    ui.replace.hidden = true;
    setContentVisible(false);
    say(L('置きたい場所にカメラを向け、青い輪が出たら画面をタップします。', 'Point the camera at the new place. When the blue ring appears, tap the screen.'));
  });

  function endXR() {
    hitSource?.cancel?.();
    hitSource = null;
    session = null;
    if (!placed || moving) setContentVisible(true);
    moving = false;
    fingers.clear();
    grip = null;
    contentHidden = [];
    reticle.removeFromParent();
    for (const l of lights) {
      const c = l.light.shadow.camera;
      Object.assign(c, l.cam);
      c.updateProjectionMatrix();
      if (!l.hadTarget) {
        l.light.target.removeFromParent();
        l.light.target.updateMatrixWorld(true);
      }
    }
    lights = [];
    resetPlacement();
    leave();
  }

  // 毎フレーム、描く前に呼ぶ（renderer.setAnimationLoop の 2 番目の引数を渡す）
  ar.update = (xrFrame) => {
    if (!ar.xr || !xrFrame || !hitSource) return;
    const results = xrFrame.getHitTestResults(hitSource);
    const pose = results.length ? results[0].getPose(renderer.xr.getReferenceSpace()) : null;
    hasHit = !!pose;
    reticle.visible = hasHit && !(placed && !moving && (AR_TEST || hideReticle()));
    if (pose) {
      reticleWorld.fromArray(pose.transform.matrix);
      scene.updateMatrixWorld();
      reticle.matrix.copy(scene.matrixWorld).invert().multiply(reticleWorld);
      reticle.matrixWorldNeedsUpdate = true;
    }
  };

  // ------------------------------------------------------------------ カメラの映像を背景にする

  let stream = null;
  let video = null;
  function fitVideo() {
    const tex = scene.background;
    if (!video || !tex?.isVideoTexture || !video.videoWidth) return;
    const va = video.videoWidth / video.videoHeight;
    const sa = innerWidth / innerHeight;
    // 画面いっぱいに切り取る（cover）
    if (va > sa) tex.repeat.set(sa / va, 1);
    else tex.repeat.set(1, va / sa);
    tex.offset.set((1 - tex.repeat.x) / 2, (1 - tex.repeat.y) / 2);
  }

  async function startCamera() {
    if (!navigator.mediaDevices?.getUserMedia) {
      toast(ui, L('このブラウザではカメラを使えません（https で開いているか確認してください）。', 'This browser cannot use the camera (check that the page is opened over https).'));
      return;
    }
    enter('camera');
    say(L('カメラの映像の上にモデルを重ねています。床には固定されないので、指で回して見てください。', 'The model is drawn over the camera image. It is not anchored to the floor, so rotate it with your finger.'));
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false,
      });
    } catch (e) {
      console.warn(e);
      fail(e?.name === 'NotAllowedError' ? L('カメラの使用が許可されませんでした。ブラウザの設定でカメラを許可してください。', 'Camera access was not allowed. Please allow the camera in your browser settings.') : L('カメラを開けませんでした。', 'Could not open the camera.'));
      return;
    }
    if (ar.mode !== 'camera') return stopStream();
    video = document.createElement('video');
    video.playsInline = true;
    video.muted = true;
    video.setAttribute('playsinline', '');
    video.srcObject = stream;
    try {
      await video.play();
    } catch (e) {
      console.warn(e);
    }
    const tex = new THREE.VideoTexture(video);
    tex.colorSpace = THREE.SRGBColorSpace;
    scene.background = tex;
    video.addEventListener('loadedmetadata', fitVideo);
    video.addEventListener('resize', fitVideo);
    fitVideo();
  }

  function stopStream() {
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    if (scene.background?.isVideoTexture) scene.background.dispose();
    video = null;
  }

  function endCamera() {
    stopStream();
    leave();
  }

  addEventListener('resize', fitVideo);

  // ------------------------------------------------------------------ ボタン

  // ------------------------------------------------------------------ iPhone・iPad: Quick Look で机に実物大で置く
  //
  // 画面に出ている形（機種・分解・表示/透明/隠す）をそのまま USDZ に書き出し、iOS の AR Quick Look で開く。
  // 単位は m（実物大）。Quick Look の中では形は固定で、指で動かす・回す・拡大縮小ができる。

  const quickLook = (() => {
    const a = document.createElement('a');
    return !!a.relList?.supports?.('ar');
  })();
  let exporterPromise = null;
  const loadExporter = () => (exporterPromise ??= import('three/addons/exporters/USDZExporter.js').then((m) => new m.USDZExporter()));
  const backGeos = new WeakMap();
  // USDZ には両面の材料がないので、両面で描く部品には裏向きの面を足す
  function backFaces(geo) {
    if (!backGeos.has(geo)) {
      const g = geo.index ? geo.toNonIndexed() : geo.clone();

      const swap = (attr) => {
        if (!attr) return;
        for (let i = 0; i < attr.count; i += 3)
          for (let k = 0; k < attr.itemSize; k++) {
            const a = attr.getComponent(i + 1, k);
            attr.setComponent(i + 1, k, attr.getComponent(i + 2, k));
            attr.setComponent(i + 2, k, a);
          }
      };
      for (const name of Object.keys(g.attributes)) swap(g.attributes[name]);
      const n = g.attributes.normal;
      if (n) for (let i = 0; i < n.count; i++) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i));
      backGeos.set(geo, g);
    }
    return backGeos.get(geo);
  }

  // animations: 部品の動き（AnimationClip）。prepare / restore: 書き出す直前・直後に形を整える
  async function exportUSDZ({ animations = [], prepare, restore: after } = {}) {
    const exporter = await loadExporter();
    // prepare は動き（{ animations }）を返してもよい。形を整えたあとで作るため
    animations = prepare?.()?.animations ?? animations;
    scene.updateMatrixWorld(true);
    const skip = new Set(hideInAR);
    const roots = scene.children.filter((o) => !o.isLight && !skip.has(o) && !o.userData.noExport && !(o.isMesh && o.material?.isShadowMaterial) && o.visible);
    // 書き出すあいだだけ、切り口用の面・流れの粒を隠し、両面の部品に裏の面を足す
    // （半透明の物は、裏の面と重なる順が入れ替わってちらつくので足さない）
    const restore = [];
    const added = [];
    for (const r of roots)
      r.traverse((o) => {
        if (!o.visible) return;
        if (o.userData.isCap || o.isInstancedMesh || o.isPoints || o.isLine || o.isSprite) {
          restore.push(o);
          return;
        }
        if (o.isMesh && !Array.isArray(o.material) && o.material.side === THREE.DoubleSide && !o.userData.isBack && !(AR_TEST && o.material.transparent)) {
          const b = new THREE.Mesh(backFaces(o.geometry), o.material);
          b.userData.isBack = true;
          added.push([o, b]);
        }
      });
    for (const o of restore) o.visible = false;
    for (const [o, b] of added) o.add(b);
    // 実物大（mm → m）。床の上に載るように、いちばん下を 0、真ん中を原点にする
    const box = new THREE.Box3();
    const gb = new THREE.Box3();
    for (const r of roots)
      r.traverseVisible((o) => {
        if (!o.isMesh || o.userData.isCap || o.userData.isBack || o.isInstancedMesh) return;
        if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
        box.union(gb.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld));
      });
    const c = box.getCenter(new THREE.Vector3());
    const root = new THREE.Group();
    root.scale.setScalar(MM);
    root.position.set(-c.x * MM, -box.min.y * MM, -c.z * MM);
    root.updateMatrix();
    // 生きているシーンの親子関係は変えずに、書き出す木だけを作る
    root.children = roots;
    let promise;
    try {
      promise = exporter.parseAsync(root, {
        quickLookCompatible: true,
        includeAnchoringProperties: true,
        ar: { anchoring: { type: 'plane' }, planeAnchoring: { alignment: 'horizontal' } },
        animations,
        animationFrameRate: 30,
      });
    } finally {
      root.children = [];
      for (const o of restore) o.visible = true;
      for (const [o, b] of added) o.remove(b);
      after?.();
    }
    const buf = await promise;
    return { buffer: buf, size: box.getSize(new THREE.Vector3()) };
  }

  // 書き出しに時間がかかると、タップの直後でなくなって Quick Look が開かないことがあるので、
  // すぐに終わらなかったときは「開く」ボタンにして、もう一度タップしてもらう
  function launchQuickLook(url) {
    const a = document.createElement('a');
    a.rel = 'ar';
    a.href = url;
    a.download = 'model.usdz';
    a.appendChild(document.createElement('img'));
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      a.remove();
      URL.revokeObjectURL(url);
    }, 60000);
  }
  // Quick Look で開くボタン。getOptions は exportUSDZ に渡すもの（毎回作る）
  const qlButtons = [];
  function bindQuickLook(btn, labelEl, defaultText, getOptions = () => ({})) {
    const q = { btn, busy: false, ready: null };
    const setLabel = (text, ready = false) => {
      labelEl.textContent = text;
      btn.classList.toggle('ready', ready);
    };
    q.drop = () => {
      if (!q.ready) return;
      URL.revokeObjectURL(q.ready);
      q.ready = null;
      setLabel(defaultText);
    };
    btn.addEventListener('click', async () => {
      if (q.ready) {
        const url = q.ready;
        q.ready = null;
        setLabel(defaultText);
        launchQuickLook(url);
        return;
      }
      if (q.busy) return;
      q.busy = true;
      const t0 = performance.now();
      setLabel(L('実物大のモデルを準備中…', 'Preparing the life-size model…'));
      if (clipPlanes.length && document.querySelector('#chk-clip')?.checked) toast(ui, L('断面（半分に切る）は Quick Look では表示されません。切らない形で開きます。', 'Sections (cut in half) are not shown in Quick Look. The model opens uncut.'));
      try {
        const { buffer } = await exportUSDZ(getOptions());
        const url = URL.createObjectURL(new Blob([buffer], { type: 'model/vnd.usdz+zip' }));
        if (performance.now() - t0 < 900) {
          setLabel(defaultText);
          launchQuickLook(url);
        } else {
          q.ready = url;
          setLabel(L('準備できました。タップで開く', 'Ready. Tap to open'), true);
        }
      } catch (e) {
        console.warn(e);
        setLabel(defaultText);
        toast(ui, L('Quick Look 用のモデルを作れませんでした。', 'Could not create the model for Quick Look.'));
      } finally {
        q.busy = false;
      }
    });
    qlButtons.push(q);
  }
  bindQuickLook(ui.ql, ui.qlLabel, QL_LABEL, quickLookOptions);
  // 形を変えたら、準備したモデルは捨てる
  const dropReady = (e) => {
    for (const q of qlButtons) if (q.ready && !(e.target instanceof Element && q.btn.contains(e.target))) q.drop();
  };
  document.addEventListener('click', dropReady, true);
  document.addEventListener('input', dropReady, true);
  if (quickLook) {
    ui.ql.hidden = false;
    loadExporter();
  }
  if (exportNote) ui.ql.title = exportNote;

  let xrSupported = false;
  const supportFns = [];
  ui.btn.addEventListener('click', () => (xrSupported ? startXR() : startCamera()));
  ui.exit.addEventListener('click', () => {
    if (ar.mode === 'xr') session?.end();
    else if (ar.mode === 'camera') endCamera();
  });
  ui.rotate.addEventListener('click', () => {
    yaw += Math.PI / 4;
    if (placed) applyPlacement();
  });
  function updateScaleButtons() {
    for (const b of ui.scales) b.classList.toggle('on', Number(b.dataset.k) === scaleK);
  }
  for (const b of ui.scales)
    b.addEventListener('click', () => {
      scaleK = Number(b.dataset.k);
      updateScaleButtons();
      if (placed) applyPlacement();
    });

  // 操作パネルを押したときは、AR の「タップして置く」にしない
  document.body.addEventListener('beforexrselect', (e) => {
    if (e.target instanceof Element && e.target.closest(AR_UI))
      e.preventDefault();
  });

  if (navigator.xr?.isSessionSupported) {
    navigator.xr
      .isSessionSupported('immersive-ar')
      .then((ok) => {
        xrSupported = ok;
        for (const fn of supportFns) fn(ok);
        ui.btnLabel.textContent = ok ? L('AR で床に置く', 'Place on the floor in AR') : L('カメラ映像に重ねる', 'Overlay on camera');
      })
      .catch(() => {});
  }

  ar.start = () => (xrSupported ? startXR() : startCamera());
  ar.startXR = startXR;
  ar.bindQuickLook = bindQuickLook;
  Object.defineProperty(ar, 'xrSupported', { get: () => xrSupported });
  ar.onSupport = (fn) => supportFns.push(fn);
  ar.startCamera = startCamera;
  ar.exportUSDZ = exportUSDZ; // 確認用
  ar.quickLook = quickLook;
  ar.place = onSelect; // 確認用（画面をタップしたのと同じ）
  Object.defineProperty(ar, 'scale', { get: () => scaleK }); // 確認用
  Object.defineProperty(ar, 'anchor', { get: () => ({ point: anchorPoint.toArray(), yaw }) }); // 確認用
  ar.stop = () => ui.exit.click();
  return ar;
}

// ------------------------------------------------------------------ 画面の部品

function buildUI() {
  const btn = document.createElement('button');
  btn.id = 'ar-btn';
  btn.type = 'button';
  btn.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M9 4 7.2 6H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-3.2L15 4H9Zm3 5a4 4 0 1 1 0 8 4 4 0 0 1 0-8Zm0 2a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z"/></svg><span>' + L('カメラ映像に重ねる', 'Overlay on camera') + '</span>';
  const btnLabel = btn.querySelector('span');
  const ql = document.createElement('button');
  ql.id = 'ar-ql';
  ql.type = 'button';
  ql.hidden = true;
  ql.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M12 2 3 7v10l9 5 9-5V7l-9-5Zm0 2.3 6.5 3.6L12 11.5 5.5 7.9 12 4.3ZM5 9.6l6 3.3v6.6l-6-3.3V9.6Zm8 9.9v-6.6l6-3.3v6.6l-6 3.3Z"/></svg><span>${QL_LABEL}</span>`;
  const btns = document.createElement('div');
  btns.id = 'ar-btns';
  btns.append(ql, btn);
  document.body.appendChild(btns);

  const bar = document.createElement('div');
  bar.id = 'ar-bar';
  bar.hidden = true;
  bar.innerHTML = `
    <p id="ar-msg"></p>
    <div class="row">
      <span id="ar-xr-tools">
        <button type="button" id="ar-replace" hidden>${L('置き直す', 'Move')}</button>
        <button type="button" id="ar-rotate">${L('↻ 回す', '↻ Rotate')}</button>
        ${SCALES.map(([k, t]) => `<button type="button" class="ar-scale" data-k="${k}">${t}</button>`).join('')}
      </span>
      <button type="button" id="ar-exit" class="primary">${L('AR を終わる', 'Exit AR')}</button>
    </div>`;
  document.body.appendChild(bar);

  const t = document.createElement('div');
  t.id = 'ar-toast';
  t.hidden = true;
  document.body.appendChild(t);

  return {
    btn,
    btnLabel,
    ql,
    qlLabel: ql.querySelector('span'),
    bar,
    msg: bar.querySelector('#ar-msg'),
    xrTools: bar.querySelector('#ar-xr-tools'),
    replace: bar.querySelector('#ar-replace'),
    rotate: bar.querySelector('#ar-rotate'),
    scales: [...bar.querySelectorAll('.ar-scale')],
    exit: bar.querySelector('#ar-exit'),
    toast: t,
  };
}

let toastTimer = 0;
function toast(ui, text) {
  ui.toast.textContent = text;
  ui.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (ui.toast.hidden = true), 5000);
}
