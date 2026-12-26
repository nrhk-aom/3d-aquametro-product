import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { G } from './kinematics.js';
import { L } from './i18n.js';

// 初回の案内: はじめて開いた人に、流量計が何をする機械かを 5 枚で見せて、できることへつなぐ。
//
// - 最初のカード（intro）は、メニューを出したまま上に重ねる。無視してメニューや 3D を触ったら閉じる。
// - 見てまわる間は、ほかのメニューを隠して見る所を絞る。3D は回せる。
// - 閉じたら覚えておき、次からは出さない。「しくみ」の引き出しからもう一度見られる。

const KEY = 'aquametro-3d-tour';

const INTRO = {
  title: L('油を測る機械の中をのぞこう', 'See inside an oil flow meter'),
  text: L('船のエンジンなどに送る油を測る「流量計」です。', 'It measures the oil fed to engines, such as on ships.'),
};
// view: 後ろの 3D の見せ方（main.js の showStep）
const STEPS = [
  {
    view: 'overview',
    title: L('これが流量計です', 'This is the flow meter'),
    text: L('油が片側から入り、反対側へ抜ける間に、通った量を数えます。文字盤に合計が出ます。', 'Oil enters on one side and leaves on the other. The meter counts how much passes and shows the total on its dial.'),
  },
  {
    view: 'exploded',
    title: L('中には、部品が重なっています', 'Parts are stacked inside'),
    text: L('上が数字を出す部分、下が油を測る部分です。回転は磁石の力で上に伝わるので、油が上に漏れません。', 'The top shows the numbers and the bottom measures the oil. Magnets pass the turning up, so no oil leaks upward.'),
  },
  {
    view: 'top',
    title: L('油がピストンを押して回します', 'Oil pushes the piston round'),
    text: L('青は入ってくる油、橙は出ていく油。1 周で決まった量が通るので、回った数で量が分かります。', 'Blue oil is coming in, orange is going out. Each turn passes a fixed amount, so counting turns gives the volume.'),
  },
  {
    view: 'break',
    title: L('すり減ると、数え間違えます', 'Wear makes it count wrong'),
    text: L('赤い粒は、すり減ったピストンのすき間を抜けた油です。数えられないので、数字が少なくなります。', 'A worn piston leaves a gap. Oil (red dots) slips through without turning it, so the reading is too low.'),
  },
  {
    view: 'overview',
    title: L('自分の机にも置けます', 'Put it on your own desk'),
    text: matchMedia('(hover: hover) and (pointer: fine)').matches
      ? L('スマホのカメラを通して、実物と同じ大きさで見られます。右上の「AR」に、スマホで開く QR コードがあります。', 'See it life-size through your phone’s camera. The “AR” menu has a QR code to open it on your phone.')
      : L('カメラを通して、実物と同じ大きさで見られます。案内のあとで、上の「AR」から始められます。', 'See it life-size through your camera. After the tour, start it from “AR” above.'),
  },
];
const END = { view: 'overview', title: L('次は、何をしてみますか？', 'What would you like to try next?'), text: '' };

// 3D の中の名札。box: 部品を合わせた箱（分解した位置）、side: 文字を出す向き
const TAGS = {
  overview: () => [
    { text: L('入口', 'Inlet'), at: [-G.pipeEnd, G.pipeY + 15, 0] },
    { text: L('出口', 'Outlet'), at: [G.pipeEnd, G.pipeY + 15, 0] },
  ],
  exploded: (box) => [
    { text: L('数字を出す部分', 'Shows the numbers'), box: box('registerCase') },
    { text: L('磁石', 'Magnet'), box: box('followerMagnet') },
    { text: L('磁石', 'Magnet'), box: box('driveMagnet') },
    { text: L('油を測る部分', 'Measures the oil'), box: box('chamber') },
  ],
  top: () => [
    { text: L('入口', 'Inlet'), at: [-58, G.pipeY, 0] },
    { text: L('出口', 'Outlet'), at: [58, G.pipeY, 0] },
    // 回るピストンに付いていく
    { text: L('ピストン', 'Piston'), at: [0, G.H, G.rMid], onPiston: true },
  ],
};

const seen = () => {
  try {
    return !!localStorage.getItem(KEY);
  } catch {
    return false;
  }
};

/**
 * @param {object} o
 * @param {() => void} o.onStart 見てまわりはじめる前に、ほかの見方を片付ける
 * @param {THREE.Object3D} o.model 名札を付ける 3D
 * @param {(id: string) => object} o.getPart
 * @param {(id: string) => THREE.Box3} o.boxOf 分解した位置での、部品の箱
 * @param {(view: string) => void} o.showStep 後ろの 3D を、そのカードの見せ方にする
 * @param {Record<string, () => void>} o.go 最後のカードから始めるもの（ride / puzzle / repair / ar）
 */
export function createTour({ model, getPart, boxOf, onStart, showStep, go }) {
  const $ = (id) => document.getElementById(id);
  const root = $('tour');
  // i: 0 最初のカード / 1〜5 見てまわる / 6 最後のカード。null は出していない
  const LAST = STEPS.length + 1;
  let i = null;

  function paint() {
    const step = i > 0 && i < LAST;
    const card = i === 0 ? INTRO : i === LAST ? END : STEPS[i - 1];
    root.hidden = false;
    document.body.classList.toggle('touring', i > 0);
    document.body.classList.toggle('tour-intro', i === 0);
    document.body.classList.toggle('tour-ar', i === STEPS.length);
    $('tour-head').hidden = !step;
    $('tour-count').textContent = `${i} / ${STEPS.length}`;
    [...$('tour-bar').children].forEach((b, k) => b.classList.toggle('on', k < i));
    $('tour-title').textContent = card.title;
    $('tour-text').textContent = card.text;
    $('tour-text').hidden = !card.text;
    $('tour-intro').hidden = i !== 0;
    $('tour-nav').hidden = !step;
    $('tour-end').hidden = i !== LAST;
    root.scrollTop = 0;
  }
  let tags = [];
  function setTags(list = []) {
    for (const t of tags) t.removeFromParent();
    tags = list.map(({ text, at, box, onPiston }) => {
      const div = document.createElement('div');
      div.className = `tour-tag${box ? ' left' : ''}`;
      const span = document.createElement('span');
      span.textContent = text;
      div.append(span);
      const obj = new CSS2DObject(div);
      if (at) obj.position.set(...at);
      if (box) obj.position.set(box.min.x, (box.min.y + box.max.y) / 2, (box.min.z + box.max.z) / 2);
      (onPiston ? getPart('piston').pivot : model).add(obj);
      return obj;
    });
  }
  function show(k) {
    if (!i && k > 0) onStart();
    i = k;
    paint();
    const name = k > 0 && k < LAST ? STEPS[k - 1].view : 'overview';
    showStep(name);
    // 全体の名札は、油の通り道を説明する 1 枚目だけ
    setTags(k > 0 && k < LAST - 1 ? TAGS[name]?.(boxOf) : []);
  }
  function close() {
    if (i === null) return;
    i = null;
    root.hidden = true;
    setTags();
    document.body.classList.remove('touring', 'tour-intro', 'tour-ar');
    try {
      localStorage.setItem(KEY, '1');
    } catch {
      /* 覚えられなくても動く */
    }
  }

  $('tour-bar').append(...STEPS.map(() => document.createElement('i')));
  // 押したボタンが消えるときは、次に押すボタンへフォーカスを移す
  const focus = (id) => $(id).focus({ preventScroll: true });
  const start = () => {
    show(1);
    focus('tour-next');
  };
  $('tour-start').addEventListener('click', start);
  $('tour-next').addEventListener('click', () => {
    show(i + 1);
    if (i === LAST) focus('tour-ride');
  });
  $('tour-prev').addEventListener('click', () => {
    show(i - 1);
    if (i === 0) focus('tour-start');
  });
  for (const id of ['tour-close', 'tour-skip', 'tour-free']) $(id).addEventListener('click', close);
  for (const [name, run] of Object.entries(go))
    $(`tour-${name}`).addEventListener('click', () => {
      close();
      run();
    });
  $('btn-tour').addEventListener('click', start);
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close();
  });
  // 最初のカードを無視してメニューを触ったとき・案内の中で AR のタブを押したときは、閉じて続ける。
  // 言語の切り替えではページを読み直すので、覚えずにもう一度出す
  const outside = (e) => {
    if (i === null || root.contains(e.target) || e.target.closest?.('#lang-switch')) return;
    if (i === 0 || e.target.closest?.('#tabs')) close();
  };
  for (const type of ['click', 'input', 'change']) document.addEventListener(type, outside, true);

  return {
    // 見てまわっている間（最初のカードは含まない）
    get on() {
      return i > 0;
    },
    get open() {
      return i !== null;
    },
    start,
    close,
    // はじめて開いた人にだけ出す
    greet() {
      if (seen()) return;
      i = 0;
      paint();
    },
    // 3D を触ったとき
    touched() {
      if (i === 0) close();
    },
  };
}
