import * as THREE from 'three';
import { G, CYCLE_VOLUME_L, TAU, outerFrom, chamberToWorld } from './kinematics.js';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { canvasTexture } from './parts/common.js';
import { COLORS } from './fluid.js';
import { L, locale } from './i18n.js';

// 油の粒になって、流量計の中を入口から出口まで通り抜ける
//
// 進み具合 s は、流れの粒（fluid.js）と同じく「ピストンの角度」(rad) で測る。
// ピストンが 1 rad 回ると s も 1 進むので、粒・区画・ピストンと必ず同じ速さで動く。
//   外から近づく → 入口の流路 → 計量室（外側の区画） → 出口の流路 → 外へ出る
// 計量室に入るときに、ピストンの接点が自分の反対側に来るように、外から近づく間のピストンの回り方で合わせる
// （区画がいちばん広く、視点がピストンや壁に当たらない）。

const THETA_IN = G.portAngle + Math.PI; // 計量室に入るときのピストンの角度
const INTRO_SEC = 3.6;
const INTRO_MIN = 3; // 外から近づく間に、ピストンが少なくとも回る角度
const EXIT_S = 2; // 出口の配管から外へ出る間
const FOV = 78;
const FOV_TALL = 94; // 縦長の画面
const STRAINER_END = -40; // ストレーナーを抜けた所の x
const WIDE = 9.4; // 接続口の流路の半径（ストレーナーが入る太さ）
const NARROW = 3.9; // 本体の中の流路の半径

const INSTANT = 1e3;
const smooth = THREE.MathUtils.smoothstep;
const mix = THREE.MathUtils.lerp;

// 場面ごとの説明と、進む速さ（1 秒あたりのピストンの角度 rad）
const SCENES = [
  {
    id: 'intro',
    title: () => L('あなたは油の一滴です', 'You are a drop of oil'),
    text: () => L('配管を流れて、これから流量計の入口に入ります。ドラッグすると、まわりを見回せます。', 'You are flowing along the pipe towards the meter inlet. Drag to look around.'),
  },
  {
    id: 'strainer',
    rate: 0.75,
    title: () => L('入口ストレーナー', 'Inlet safety filter'),
    text: () => L('網のかごを通り抜けます。ごみはここで止まり、すき間の小さいピストンに引っかかるのを防ぎます。', 'You slip through a mesh basket. Dirt stops here, so it cannot jam the close-fitting piston.'),
  },
  {
    id: 'inlet',
    rate: 1.05,
    title: () => L('本体の下の流路', 'Channel under the chamber'),
    text: () => L('計量室の床下をくぐり、入口ポートから上がります。', 'You pass beneath the chamber floor, then rise through the inlet port.'),
  },
  {
    id: 'fill',
    rate: 0.55,
    title: () => L('計量室: 入口側の区画', 'Measuring chamber: inlet side'),
    text: () =>
      L('左の壁が回転ピストンです。あなたと仲間の油の圧力がピストンを押し、回しています。区画はまだ入口とつながっています。', 'The wall on your left is the rotary piston. You and the oil around you push it round. This pocket is still open to the inlet.'),
  },
  {
    id: 'empty',
    rate: 0.42,
    title: () => L('計量室: 出口側の区画', 'Measuring chamber: outlet side'),
    text: () =>
      L('区画が入口から切れ、出口につながりました。今度はピストンに押し出されます。1 周ごとに決まって 12 cm³ が送られます。', 'The pocket has closed to the inlet and opened to the outlet. Now the piston pushes you out. Every revolution moves a fixed 12 cm³.'),
  },
  {
    id: 'outlet',
    rate: 1.05,
    title: () => L('出口ポートから配管へ', 'Outlet port and pipe'),
    text: () => L('正面の仕切り板で行き止まりになり、床の出口ポートへ下ります。その間も、ピストンの回った数が積算計に伝わっています。', 'The separating plate blocks the way ahead, so you drop through the outlet port in the floor. Meanwhile the piston revolutions are passed on to the register.'),
  },
];

export function createRide({ scene, model, camera, controls, fluid, state, housing, canvas, onStart, onStop, onArrive }) {
  const $ = (id) => document.getElementById(id);
  const el = $('ride');
  const { inlet, outlet, T1, T2, T3 } = fluid.path;
  const st = { on: false, done: false, playing: true, s: 0, T0: 0, scene: null };
  let world = null; // はじめて使うときに作る（流路の内側の壁、灯り、霧）
  let saved = null;
  const look = { yaw: 0, pitch: 0, id: null, x: 0, y: 0 };

  // 流路の内側の壁。流れに乗っている速さが分かるように、鋳物の肌のむらと輪の筋を付ける
  function tunnel(curve) {
    const N = 240;
    const R = 28;
    const geo = new THREE.TubeGeometry(curve, N, 1, R, false);
    const pos = geo.attributes.position;
    const c = new THREE.Vector3();
    const v = new THREE.Vector3();
    for (let i = 0; i <= N; i++) {
      curve.getPointAt(i / N, c);
      const r = mix(NARROW, WIDE, smooth(Math.abs(c.x), 30, -STRAINER_END + 3));
      for (let j = 0; j <= R; j++) {
        const k = i * (R + 1) + j;
        v.fromBufferAttribute(pos, k).sub(c).multiplyScalar(r).add(c);
        // 計量室の床から上には出さない
        pos.setXYZ(k, v.x, Math.min(v.y, -0.02), v.z);
      }
    }
    geo.computeVertexNormals();
    return geo;
  }

  function build() {
    const tex = canvasTexture(256, 256, (ctx, w, h) => {
      ctx.fillStyle = '#b9b9b9';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 900; i++) {
        const g = 130 + ((i * 53) % 100);
        ctx.fillStyle = `rgba(${g},${g},${g},0.35)`;
        ctx.beginPath();
        ctx.arc((i * 97.3) % w, (i * 61.7) % h, 1.5 + ((i * 7) % 5), 0, TAU);
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(60,60,60,0.55)';
      ctx.fillRect(0, 0, 9, h);
    });
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(22, 2);
    const wall = new THREE.MeshStandardMaterial({ color: 0xb06a3c, map: tex, bumpMap: tex, bumpScale: 1.5, roughness: 0.5, metalness: 0.35, side: THREE.BackSide });
    const group = new THREE.Group();
    for (const c of [inlet, outlet]) group.add(new THREE.Mesh(tunnel(c), wall));
    // 計量室の外壁の目盛り。進んでいることが分かるように、縦の筋を付ける
    const marksTex = canvasTexture(256, 64, (ctx, w, h) => {
      ctx.fillStyle = '#a4683c';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#5d3417';
      ctx.fillRect(0, 0, 14, h);
      for (let k = 1; k < 4; k++) ctx.fillRect((k * w) / 4, 0, 4, h * 0.3);
    });
    marksTex.wrapS = THREE.RepeatWrapping;
    marksTex.repeat.set(16, 1);
    const band = new THREE.CylinderGeometry(G.Ro - 0.06, G.Ro - 0.06, G.H, 128, 1, true);
    band.translate(0, G.H / 2, 0);
    group.add(new THREE.Mesh(band, new THREE.MeshStandardMaterial({ map: marksTex, roughness: 0.45, metalness: 0.4, side: THREE.BackSide })));
    // 計量室の中で見えるものの名前
    const label = (text) => {
      const div = document.createElement('div');
      div.className = 'label rd-label';
      div.textContent = text;
      const o = new CSS2DObject(div);
      group.add(o);
      return o;
    };
    const tags = { piston: label(L('回転ピストン', 'Rotary piston')), wall: label(L('計量室の壁', 'Chamber wall')) };
    const lamp = new THREE.PointLight(0xfff0d6, 160, 0, 1.6);
    const fog = new THREE.FogExp2(0x000000, 0);
    const approach = new THREE.CatmullRomCurve3(
      [
        [-250, 70, 150],
        [-190, 25, 70],
        [-140, -4, 18],
        [-108, G.pipeY, 1],
        [-G.pipeEnd, G.pipeY, 0],
      ].map((p) => new THREE.Vector3(...p)),
      false,
      'centripetal',
    );
    world = { group, lamp, fog, approach, tags };
  }

  const marks = () => {
    const a = st.T0;
    const b = a + T1;
    const c = b + T2;
    const d = c + T3;
    return { a, b, c, d, end: d + EXIT_S };
  };

  // 進み具合 s での位置（部品と同じ mm の座標）
  function pointAt(s, out) {
    const { a, b, c, d } = marks();
    if (s < a) return world.approach.getPointAt(1 - (1 - Math.max(0, s / a)) ** 1.6, out);
    if (s < b) return inlet.getPointAt((s - a) / T1, out);
    if (s < c) {
      const t = s - b;
      const phi = G.portAngle + t;
      const mid = mix(outerFrom(phi, THETA_IN + t), G.Ro, 0.5);
      // ポートの上では、床から上がってくる / 床へ下りていく
      const k = smooth(Math.min(t, T2 - t), 0, 0.6);
      const r = mix(G.portR, mid, k);
      chamberToWorld(r * Math.cos(phi), mix(1, G.H * 0.5, k), r * Math.sin(phi), out);
      return out;
    }
    if (s < d) return outlet.getPointAt((s - c) / T3, out);
    return out.set(G.pipeEnd + (s - d) * 13, G.pipeY, 0);
  }

  function sceneAt(s) {
    const { a, b, c } = marks();
    if (s < a) return SCENES[0];
    if (s < b) return pointAt(s, new THREE.Vector3()).x < STRAINER_END ? SCENES[1] : SCENES[2];
    // 接点が仕切り板を過ぎると、区画は入口から切れて出口につながる
    if (s < b + TAU - THETA_IN) return SCENES[3];
    if (s < c - 0.5) return SCENES[4];
    return SCENES[5];
  }

  // ------------------------------------------------------------------ 視点

  const here = new THREE.Vector3();
  const ahead = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const fwd = new THREE.Vector3();
  const up = new THREE.Vector3();
  const right = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const turn = new THREE.Quaternion();
  const base = new THREE.Quaternion(); // 見回す分を含まない向き
  const X = new THREE.Vector3(1, 0, 0);
  const Y = new THREE.Vector3(0, 1, 0);

  // 進む向きへ少しずつ向ける。ポートで真上・真下を向くので、前の向きから最短で回し、
  // 水平に近いときだけ頭の上を上に戻す
  function aim(dt) {
    const { b, c } = marks();
    pointAt(st.s, here);
    pointAt(st.s + 0.45, ahead);
    dir.subVectors(ahead, here).normalize();
    // 計量室の中では、左のピストンが見えるように少し内側を向く
    const inside = smooth(st.s, b + 0.5, b + 1.2) * (1 - smooth(st.s, c - 1.4, c - 0.8));
    // 縦長の画面では左右が狭いので、もっと内側を向く
    dir.applyAxisAngle(Y, (camera.aspect < 0.8 ? 0.72 : 0.3) * inside);
    const ease = 1 - Math.exp(-dt * 4.5);
    fwd.set(0, 0, -1).applyQuaternion(base);
    q.setFromUnitVectors(fwd, dir);
    base.premultiply(turn.identity().slerp(q, ease));
    fwd.set(0, 0, -1).applyQuaternion(base);
    const level = 1 - Math.abs(fwd.y);
    if (level > 0.05) {
      up.set(0, 1, 0).applyQuaternion(base);
      right.crossVectors(fwd, Y).normalize();
      const roll = Math.atan2(up.dot(right), up.dot(ahead.crossVectors(right, fwd)));
      base.premultiply(turn.setFromAxisAngle(fwd, -roll * (1 - Math.exp(-dt * 5 * level))));
    }
    base.normalize();
    if (look.id === null) {
      const back = Math.exp(-dt * 1.2);
      look.yaw *= back;
      look.pitch *= back;
    }
    camera.position.copy(here);
    camera.quaternion.copy(base).multiply(turn.setFromAxisAngle(Y, look.yaw)).multiply(q.setFromAxisAngle(X, look.pitch));
  }

  const cOil = new THREE.Color(0x9a5f14);
  const cFill = new THREE.Color(COLORS.filling).multiplyScalar(0.45);
  const cEmpty = new THREE.Color(COLORS.emptying).multiplyScalar(0.45);
  // 油の中のかすみ。計量室では区画の色（青 → 橙）に染まる
  function tint() {
    const { a, b, c, d } = marks();
    const { fog, lamp } = world;
    const s = st.s;
    fog.density = 0.016 * smooth(s, a - 0.6, a + 1) * (1 - smooth(s, d - 1.2, d + 0.2));
    const flip = b + TAU - THETA_IN;
    const inside = smooth(s, b - 0.4, b + 0.6) * (1 - smooth(s, c - 0.4, c + 0.6));
    fog.color.copy(cFill).lerp(cEmpty, smooth(s, flip - 0.25, flip + 0.25));
    fog.color.lerpColors(cOil, fog.color, inside);
    lamp.position.copy(here);
    // ストレーナーの底の網をくぐる瞬間は、近すぎて白く光らないように灯りを落とす
    const net = 0.03 + 0.97 * smooth(Math.abs(here.x + 44), 0.5, 7);
    lamp.intensity = 160 * net * smooth(s, a - 1, a + 0.5) * (1 - smooth(s, d - 0.5, d + 0.8));
  }

  // 本体は中まで詰まった形なので、近づく間は配管の穴をあけて見せ、中に入ったら隠す
  function bore(on) {
    const p = housing();
    for (const m of [...p.materials, p.capMat]) {
      if (on)
        m.onBeforeCompile = (sh) => {
          sh.vertexShader = sh.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec2 vBore;')
            .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBore = (modelMatrix * vec4(position, 1.0)).yz;');
          sh.fragmentShader = sh.fragmentShader
            .replace('#include <common>', '#include <common>\nvarying vec2 vBore;')
            .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\nif (distance(vBore, vec2(${G.pipeY.toFixed(1)}, 0.0)) < ${(WIDE + 0.3).toFixed(1)}) discard;`);
        };
      else delete m.onBeforeCompile;
      if (on) m.customProgramCacheKey = () => 'ride-bore';
      else delete m.customProgramCacheKey;
      m.needsUpdate = true;
    }
    if (!on) p.root.visible = p.mode !== 'hidden';
  }

  function dress() {
    const { a, b, c, d } = marks();
    housing().root.visible = st.s < a || st.s > d;
    const t = st.s - b;
    const inside = st.s > b + 0.9 && st.s < c - 1.1;
    for (const o of Object.values(world.tags)) o.visible = inside;
    if (!inside) return;
    const phi = G.portAngle + t + 0.62;
    const put = (o, r) => chamberToWorld(r * Math.cos(phi), G.H * 0.62, r * Math.sin(phi), o.position);
    put(world.tags.piston, outerFrom(phi, THETA_IN + t));
    put(world.tags.wall, G.Ro);
  }

  // ------------------------------------------------------------------ 見回す

  canvas.addEventListener('pointerdown', (e) => {
    if (!st.on || st.done || look.id !== null) return;
    Object.assign(look, { id: e.pointerId, x: e.clientX, y: e.clientY });
    canvas.setPointerCapture?.(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (look.id !== e.pointerId) return;
    look.yaw = THREE.MathUtils.clamp(look.yaw + (e.clientX - look.x) * 0.005, -2.8, 2.8);
    look.pitch = THREE.MathUtils.clamp(look.pitch + (e.clientY - look.y) * 0.005, -1.2, 1.2);
    look.x = e.clientX;
    look.y = e.clientY;
  });
  const release = (e) => {
    if (look.id === e.pointerId) look.id = null;
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);

  // ------------------------------------------------------------------ 説明

  function setPlaying(on) {
    st.playing = on;
    $('rd-play').textContent = on ? L('一時停止', 'Pause') : L('再生', 'Play');
  }

  function render() {
    const sc = st.done ? null : sceneAt(st.s);
    if (sc && sc === st.scene) return;
    st.scene = sc;
    $('rd-play').hidden = st.done;
    if (sc) {
      const n = SCENES.indexOf(sc) + 1;
      $('rd-count').textContent = L(`油の粒の旅 ${n} / ${SCENES.length}`, `Ride with the oil ${n} of ${SCENES.length}`);
      $('rd-title').textContent = sc.title();
      $('rd-text').textContent = sc.text();
      return;
    }
    const perTurn = CYCLE_VOLUME_L / (state.flow / 3600);
    const fmt = (x) => x.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    $('rd-bar').style.width = '100%';
    $('rd-count').textContent = L('油の粒の旅 ゴール', 'Ride with the oil: finish');
    $('rd-title').textContent = L('流量計を通り抜けました', 'You made it through the meter');
    $('rd-text').textContent = L(
      `今の旅はゆっくりにした動きです。実際に ${state.flow} L/h で流れていると、ピストンは約 ${fmt(perTurn)} 秒で 1 周し、この模型では計量室を約 ${fmt((perTurn * T2) / TAU)} 秒で通り抜けます。流路の形は推定です。`,
      `The ride was slowed down. At ${state.flow} L/h the piston really makes one revolution in about ${fmt(perTurn)} s, and in this model you would cross the chamber in about ${fmt((perTurn * T2) / TAU)} s. The channel shape is estimated.`,
    );
  }

  // ------------------------------------------------------------------ はじめる・終わる

  function enter() {
    if (!world) build();
    if (!saved) saved = { fov: camera.fov, near: camera.near, show: { ...fluid.show } };
    Object.assign(fluid.show, { oil: false, pockets: true, particles: true });
    fluid.setClose({ at: here, r: 5 });
    bore(true);
    controls.enabled = false;
    camera.fov = camera.aspect < 0.8 ? FOV_TALL : FOV;
    camera.near = 0.3;
    camera.updateProjectionMatrix();
    model.add(world.group);
    scene.add(world.lamp);
    scene.fog = world.fog;
  }
  function leave() {
    if (!saved) return;
    camera.fov = saved.fov;
    camera.near = saved.near;
    camera.updateProjectionMatrix();
    Object.assign(fluid.show, saved.show);
    saved = null;
    fluid.setClose(null);
    bore(false);
    look.id = null;
    controls.enabled = true;
    model.remove(world.group);
    scene.remove(world.lamp);
    scene.fog = null;
  }

  function start() {
    onStart();
    enter();
    st.on = true;
    st.done = false;
    st.scene = null;
    st.s = 0;
    // 計量室に着いたときにピストンが THETA_IN に来るように、外から近づく間に回る角度を決める
    st.T0 = INTRO_MIN + THREE.MathUtils.euclideanModulo(THETA_IN - T1 - state.theta - INTRO_MIN, TAU);
    look.yaw = look.pitch = 0;
    setPlaying(true);
    base.setFromRotationMatrix(new THREE.Matrix4().lookAt(pointAt(0, here), pointAt(0.45, ahead), Y));
    aim(INSTANT);
    tint();
    dress();
    el.hidden = false;
    document.body.classList.add('riding');
    render();
    $('rd-play').focus({ preventScroll: true });
  }

  function stop() {
    if (!st.on) return;
    const early = !st.done;
    st.on = false;
    st.done = false;
    leave();
    el.hidden = true;
    document.body.classList.remove('riding');
    onStop(early);
  }

  $('rd-play').addEventListener('click', () => setPlaying(!st.playing));
  $('rd-again').addEventListener('click', start);
  $('rd-close').addEventListener('click', stop);
  addEventListener('keydown', (e) => {
    if (st.on && e.key === 'Escape') stop();
  });

  return {
    start,
    stop,
    // 毎フレームのはじめ: ピストンを進める角度を返す
    advance(dt) {
      if (!st.playing) return 0;
      const { a, end } = marks();
      const rate = st.s < a ? a / INTRO_SEC : sceneAt(st.s).rate;
      const d = Math.min(rate * dt, end - st.s);
      st.s += d;
      return d;
    },
    // 毎フレームの終わり: 視点を動かす
    update(dt) {
      const { end } = marks();
      $('rd-bar').style.width = `${(st.s / end) * 100}%`;
      aim(dt);
      tint();
      dress();
      if (st.s >= end - 1e-9) {
        st.done = true;
        leave();
        onArrive();
      }
      render();
    },
    // 視点を動かしている間だけ true（着いたあとは、ふつうに回して見られる）
    get riding() {
      return st.on && !st.done;
    },
    get state() {
      return st;
    },
    marks,
  };
}
