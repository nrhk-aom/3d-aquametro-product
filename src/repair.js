import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { drawThumbs, shuffle } from './cards.js';
import { disassemblyOrder } from './steps.js';
import { L, locale } from './i18n.js';

// 修理モード: 具合の悪い流量計を 3 台、「調べる → 開けて直す → 確かめる」の順に直す。
// 壊れ方は「壊してみる」（breaker.js）と同じ 3 つ。直し方はこの 3D モデルの形から考えたもので、
// メーカーの整備手順ではない。量は目安（すり減りで 8 % 少なく、詰まりで流れが 45 % になる）。

const FULL = 100; // 試しに流す量 (mL)

// 悪い部品の選択肢
const PARTS = {
  wear: { part: 'piston', name: L('ピストン', 'Piston'), job: L('油に押されて回る', 'Turned by the oil') },
  clog: { part: 'strainer', name: L('入口の網', 'Inlet filter'), job: L('ごみを止める', 'Stops the dirt') },
  magnet: { part: 'followerMagnet', name: L('上の磁石', 'Upper magnet'), job: L('回転を表示部へ伝える', 'Passes the turning to the register') },
};

// どこまで外すかの選択肢
const DEPTHS = {
  inlet: { name: L('入口から', 'From the inlet'), job: L('上は開けない', 'Top stays closed') },
  register: { name: L('表示部だけ', 'Register only'), job: L('油の外側', 'Outside the oil') },
  lid: { name: L('上ぶたまで', 'Down to the top cover'), job: L('本体が開く', 'Opens the housing') },
  cover: { name: L('計量室ふたまで', 'Down to the chamber cover'), job: L('計量室が開く', 'Opens the chamber') },
};

// ask: 届いたときの症状、not: ほかの部品を選んだ人へ、found: 悪い所が分かったとき、
// where: 外し方の問題、deep: ほかの外し方を選んだ人へ、fix: 直し方、tag: 直す部品の名札、go: 直すボタン、fixed: 直ったあと
const CASES = {
  wear: {
    actual: 100,
    read: 92,
    ask: L('「流した量より、読みが少なく出る」という流量計です。100 mL 流して試しました。', 'The report says: “It reads less than what flows.” We passed 100 mL to test it.'),
    not: {
      clog: L('網が詰まると、流れる量そのものが減ります。読みは合うので、この症状とは違います。', 'A blocked filter cuts the flow itself, but the reading stays right. That does not match.'),
      magnet: L('磁石が外れると、読みはまったく増えません。少なく出るだけなら、磁石はつながっています。', 'If the magnets slipped, the reading would not move at all. It only reads low, so they still hold.'),
    },
    found: L('すり減ったピストンのすき間を、油がすり抜けています。ピストンを押さずに通るので、その分を数えられません。', 'Oil slips through the gap around the worn piston. It passes without pushing the piston, so it is not counted.'),
    where: L('ピストンに届くには、どこまで外す？', 'How far do you open it to reach the piston?'),
    depth: 'cover',
    others: ['register', 'lid'],
    deep: {
      register: L('見えるのは、上ぶたと上の磁石です。ピストンは、まだふた 2 枚の下にあります。', 'You only see the top cover and the upper magnet. The piston is still under two covers.'),
      lid: L('本体は開きますが、ピストンは計量室ふたの下にあります。もう 1 枚外します。', 'The housing is open, but the piston is under the chamber cover. One more to go.'),
    },
    fix: L('ピストンは計量室の中なので、ふたを 2 枚とも外します。すり減ったピストンを、新しいものに替えます。', 'The piston sits inside the chamber, so both covers come off. Swap the worn piston for a new one.'),
    tag: L('新しいピストン', 'New piston'),
    go: L('替えて、組み直す', 'Swap it and close up'),
    fixed: L('すき間がなくなり、油がすべてピストンを押して通ります。', 'The gap is gone, so all the oil pushes the piston as it passes.'),
  },
  clog: {
    actual: 45,
    read: 45,
    ask: L('「油の出が悪くなった」という流量計です。いつもなら 100 mL 流れる時間だけ、試しました。', 'The report says: “Less oil comes out.” We tested it for as long as 100 mL normally takes.'),
    not: {
      wear: L('ピストンがすり減ると、読みだけが少なくなります。ここでは、実際の量と読みがそろっています。', 'A worn piston makes only the reading low. Here the reading matches what flowed.'),
      magnet: L('磁石が外れると、読みは増えません。ここでは、流れた分をきちんと数えています。', 'If the magnets slipped, the reading would not move. Here it counts everything that flows.'),
    },
    found: L('ごみが網にたまって、油の通り道をふさいでいます。流れた分は、正しく数えています。', 'Dirt has built up in the filter and blocks the way. What does flow is counted correctly.'),
    where: L('入口の網に届くには、どこから外す？', 'Where do you go in to reach the inlet filter?'),
    depth: 'inlet',
    others: ['lid', 'cover'],
    deep: {
      lid: L('上から開けても、網は見えません。網は、入口の管の中にあります。', 'You cannot see the filter from the top. It sits inside the inlet pipe.'),
      cover: L('計量室まで開けても、網には届きません。網は、入口の管の中にあります。', 'Even with the chamber open you cannot reach the filter. It sits inside the inlet pipe.'),
    },
    fix: L('網は入口の管の中なので、上は開けずに引き抜けます。たまったごみを、きれいに落とします。', 'The filter sits in the inlet pipe, so it pulls straight out with the top closed. Clean the dirt off.'),
    tag: L('きれいにした網', 'Cleaned filter'),
    go: L('掃除して、戻す', 'Clean it and put it back'),
    fixed: L('油の通り道が開き、いつもの量が流れるようになりました。', 'The way is clear, and the normal amount flows again.'),
  },
  magnet: {
    actual: 100,
    read: 0,
    ask: L('「油は流れているのに、数えた量が増えない」という流量計です。100 mL 流して試しました。', 'The report says: “Oil flows, but the count does not go up.” We passed 100 mL to test it.'),
    not: {
      wear: L('すり減っても、油の大部分はピストンを回すので、読みは増えます。まったく増えないのは、ほかの所です。', 'Even when worn, most of the oil still turns the piston, so the count goes up. Not moving at all points elsewhere.'),
      clog: L('網が詰まっても、流れた分は数えます。ここでは 100 mL 流れたのに、まったく数えていません。', 'Even with a blocked filter, what flows is counted. Here 100 mL passed and nothing was counted.'),
    },
    found: L('下の磁石は回っているのに、上の磁石がついて来ません。ピストンの回転が、表示部へ伝わっていません。', 'The lower magnet turns, but the upper one does not follow. The turning never reaches the register.'),
    where: L('上の磁石に届くには、どこまで外す？', 'How far do you open it to reach the upper magnet?'),
    depth: 'register',
    others: ['inlet', 'lid'],
    deep: {
      inlet: L('入口から届くのは、網だけです。上の磁石は、表示部の下にあります。', 'From the inlet you only reach the filter. The upper magnet is under the register.'),
      lid: L('開けすぎです。上の磁石は上ぶたの外側にあるので、油の入った本体は開けずに済みます。', 'That is too far. The upper magnet is outside the top cover, so the oil-filled housing can stay closed.'),
    },
    fix: L('上の磁石は上ぶたの外側なので、油の入った本体は開けません。磁石を付け直します。', 'The upper magnet is outside the top cover, so the oil-filled housing stays closed. Refit the magnet.'),
    tag: L('付け直す磁石', 'Magnet to refit'),
    go: L('付け直して、組み直す', 'Refit it and close up'),
    fixed: L('上の磁石が下の磁石について回り、回転が表示部へ伝わります。', 'The upper magnet follows the lower one, and the turning reaches the register again.'),
  },
};

const TIME = 1.5; // 開ける・閉じる動き (秒)
const RUN = 2.5; // 直したあと、読みが増えていく時間 (秒)
const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : 1 - (1 - t) ** 3);
const ml = (v) => `${v.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} mL`;
const box = (a, b) => new THREE.Box3(new THREE.Vector3(...a), new THREE.Vector3(...b));
// 直す部品が見える範囲と向き
const CLOSE = {
  wear: [box([-60, -20, -50], [60, 80, 50]), [60, 200, 220]],
  clog: [box([-150, -30, -50], [60, 62, 50]), [-60, 110, 240]],
  magnet: [box([-60, -10, -50], [60, 88, 50]), [60, 150, 230]],
};

export function createRepair({ model, state, fluid, breaker, getParts, getById, setMode, setPlaying, frameView, showOutside, showInside, onStart }) {
  const $ = (id) => document.getElementById(id);
  const root = $('repair');
  // phase: ask 悪い部品を選ぶ / found 分かった / where 外し方を選ぶ / fix 直す / run 流して確かめる / done 直った
  const st = { on: false, order: [], i: 0, phase: 'ask', first: 0, missed: false, off: new Set(), t: 1, dir: 0, run: 0, playing: true };
  let thumbs = new Map();
  let tag = null;

  const kind = () => st.order[st.i];
  const target = () => getById()[PARTS[kind()].part];
  const last = () => st.i === st.order.length - 1;

  function say(cls, title, text) {
    $('rp-say').className = cls;
    $('rp-title').textContent = title;
    $('rp-text').textContent = text;
  }
  function bars(actual, read, low) {
    $('rp-actual').textContent = ml(actual);
    $('rp-read').textContent = ml(read);
    $('rp-actual-bar').style.width = `${(actual / FULL) * 100}%`;
    $('rp-read-bar').style.width = `${(read / FULL) * 100}%`;
    $('rp-read-row').classList.toggle('low', low);
  }
  function paint() {
    const { phase } = st;
    const choose = phase === 'ask' || phase === 'where';
    const stage = { ask: 0, found: 0, where: 1, fix: 1, run: 2, done: 3 }[phase];
    $('rp-count').textContent = L(`${st.i + 1} 台目 / ${st.order.length} 台`, `Meter ${st.i + 1} of ${st.order.length}`);
    [...$('rp-steps').children].forEach((li, i) => {
      li.className = i < stage ? 'done' : i === stage ? 'now' : '';
      if (i === stage) li.setAttribute('aria-current', 'step');
      else li.removeAttribute('aria-current');
    });
    $('rp-bars').hidden = phase === 'where' || phase === 'fix';
    $('rp-cards').hidden = $('rp-help').hidden = !choose;
    $('rp-hint').hidden = phase !== 'ask';
    $('rp-go').hidden = choose || phase === 'run';
    $('rp-again').hidden = !(phase === 'done' && last());
    $('rp-before').hidden = phase !== 'done';
    $('rp-note').hidden = !(phase === 'fix' || (phase === 'ask' && st.i === 0));
  }

  function cards(list, choose) {
    $('rp-cards').replaceChildren(
      ...shuffle(list).map(({ id, name, job }) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.dataset.pick = id;
        const img = document.createElement('img');
        img.src = thumbs.get(id);
        img.alt = '';
        const n = document.createElement('span');
        n.textContent = name;
        const j = document.createElement('small');
        j.textContent = job;
        b.append(img, n, j);
        b.addEventListener('click', () => choose(id, b));
        return b;
      }),
    );
  }
  // 間違い: 選んだカードに印を付けて、理由を見せる
  function miss(button, title, text) {
    st.missed = true;
    for (const b of $('rp-cards').children) b.classList.toggle('miss', b === button);
    button.disabled = true;
    say('miss', title, text);
  }
  function correct() {
    if (!st.missed) st.first++;
    st.missed = false;
  }

  // 直す部品の名札
  function label(text) {
    if (!tag) {
      const div = document.createElement('div');
      div.className = 'callout right done';
      div.append(document.createElement('span'));
      tag = new CSS2DObject(div);
      model.add(tag);
    }
    tag.visible = !!text;
    if (text) tag.element.firstChild.textContent = text;
  }
  const size = new THREE.Box3();
  function moveTag() {
    size.setFromObject(target().root);
    tag.position.set(size.max.x - (size.max.x - size.min.x) * 0.2, size.max.y, (size.min.z + size.max.z) / 2);
  }

  // ---------------------------------------------------------------- 流れ
  function ask() {
    const c = CASES[kind()];
    st.phase = 'ask';
    st.missed = false;
    rest();
    showOutside();
    $('rp-hint').disabled = false;
    say('', L('悪い部品はどれ？', 'Which part is at fault?'), c.ask);
    bars(c.actual, c.read, c.read < c.actual);
    cards(
      Object.entries(PARTS).map(([id, p]) => ({ id, ...p })),
      (id, b) => (id === kind() ? found(L(`正解！ ${PARTS[id].name}`, `Correct! ${PARTS[id].name}`)) : miss(b, L(`${PARTS[id].name}ではなさそう`, `${PARTS[id].name}: not the cause`), c.not[id])),
    );
    paint();
  }
  // 外から見た、止まった流量計にする
  function rest() {
    label(null);
    target().setHighlight(false);
    st.off.clear();
    st.dir = 0;
    st.t = 1;
    setPlaying(false);
    state.step = 0;
    fluid.group.visible = false;
  }
  // 中で何が起きているかを見せる
  function look() {
    if (breaker.on) return;
    fluid.group.visible = true;
    setPlaying(true);
    breaker.demo(kind());
  }
  function found(title) {
    correct();
    st.phase = 'found';
    say('right', title, CASES[kind()].found);
    $('rp-next').textContent = L('開けて直す', 'Open and fix it');
    paint();
    look();
    $('rp-next').focus({ preventScroll: true });
  }
  function where() {
    const c = CASES[kind()];
    st.phase = 'where';
    rest();
    showOutside();
    say('', c.where, L('外す部品がいちばん少なくて済むものを選びます。', 'Pick the one that takes the fewest parts off.'));
    cards(
      [c.depth, ...c.others].map((id) => ({ id, ...DEPTHS[id] })),
      (id, b) => (id === c.depth ? open(L(`正解！ ${DEPTHS[id].name}`, `Correct! ${DEPTHS[id].name}`)) : miss(b, L(`「${DEPTHS[id].name}」は違う`, `${DEPTHS[id].name}: not this one`), c.deep[id])),
    );
    paint();
    $('rp-cards').firstChild.focus({ preventScroll: true });
  }
  function open(title) {
    correct();
    const c = CASES[kind()];
    const p = target();
    st.phase = 'fix';
    // 網は横へ抜くだけ。ほかは、上に載っている部品を先に外す
    if (c.depth !== 'inlet') {
      const order = disassemblyOrder(getParts());
      for (const q of order.slice(0, order.indexOf(p))) st.off.add(q);
    }
    st.dir = 1;
    st.t = 0;
    p.setHighlight(true);
    say('right', title, c.fix);
    $('rp-next').textContent = c.go;
    paint();
    label(c.tag);
    moveTag();
    frameView(...CLOSE[kind()], { pad: 1.02 });
    $('rp-next').focus({ preventScroll: true });
  }
  function close() {
    st.phase = 'run';
    st.dir = -1;
    st.t = 0;
    st.run = 0;
    label(null);
    target().setHighlight(false);
    for (const q of st.off) setMode(q, 'solid');
    say('', L('もう一度、油を流して確かめます', 'Passing oil again to check'), L('同じ時間だけ流して、実際の量と読みを比べます。', 'We run it for the same time and compare the reading with what flowed.'));
    bars(0, 0, false);
    paint();
  }
  function closed() {
    st.off.clear();
    fluid.group.visible = true;
    setPlaying(true);
    showInside();
  }
  function done() {
    const c = CASES[kind()];
    st.phase = 'done';
    const n = st.order.length * 2;
    if (last())
      say(
        'right',
        L('3 台とも直りました！', 'All 3 meters are fixed!'),
        L(
          `見分け方: 読みだけ少ない → ピストン。流れが減る → 入口の網。読みが動かない → 磁石。${n} 問のうち ${st.first} 問を、1 回で正解しました。`,
          `How to tell: only the reading is low → piston. Less flow → inlet filter. Reading stands still → magnet. You got ${st.first} of ${n} right first time.`,
        ),
      );
    else say('right', L('直りました！', 'Fixed!'), c.fixed);
    $('rp-before').textContent = L(`直す前は、実際に流した量 ${ml(c.actual)}、読み ${ml(c.read)} でした。`, `Before the repair: ${ml(c.actual)} passed, ${ml(c.read)} on the meter.`);
    const left = st.order.length - 1 - st.i;
    $('rp-next').textContent = last() ? L('終わる', 'Finish') : L(`次の流量計へ（あと ${left} 台）`, `Next meter (${left} to go)`);
    paint();
    $('rp-next').focus({ preventScroll: true });
  }

  // 外し方の絵。外す部品を除いた姿で描く
  function drawAll() {
    const byId = getById();
    const all = getParts().filter((p) => p.id !== 'couplings');
    const order = disassemblyOrder(all);
    const without = (n) => all.filter((p) => !order.slice(0, n).includes(p));
    const after = (id) => order.indexOf(byId[id]) + 1;
    return drawThumbs([
      ...Object.entries(PARTS).map(([id, p]) => ({ id, parts: [byId[p.part]] })),
      { id: 'inlet', parts: all, shift: new Map([[byId.strainer, new THREE.Vector3(-45, 0, 0)]]) },
      { id: 'register', parts: without(after('followerMagnet') - 1) },
      { id: 'lid', parts: without(after('topLid')) },
      { id: 'cover', parts: without(after('cover')) },
    ]);
  }

  function start() {
    if (!st.on) st.playing = state.playing;
    onStart();
    st.on = true;
    st.order = shuffle(Object.keys(CASES));
    st.i = st.first = 0;
    document.body.classList.add('puzzling');
    root.hidden = false;
    showOutside();
    thumbs = drawAll();
    ask();
  }
  function stop() {
    if (!st.on) return;
    rest();
    st.on = false;
    fluid.group.visible = true;
    setPlaying(st.playing);
    document.body.classList.remove('puzzling');
    root.hidden = true;
    showOutside();
  }

  $('rp-next').addEventListener('click', () => {
    if (st.phase === 'found') where();
    else if (st.phase === 'fix') close();
    else if (st.phase === 'done') {
      if (last()) return stop();
      st.i++;
      ask();
      $('rp-cards').firstChild.focus({ preventScroll: true });
    }
  });
  $('rp-hint').addEventListener('click', () => {
    $('rp-hint').disabled = true;
    look();
  });
  $('rp-answer').addEventListener('click', () => {
    st.missed = true;
    if (st.phase === 'ask') found(L(`答えは ${PARTS[kind()].name}`, `Answer: ${PARTS[kind()].name}`));
    else open(L(`答えは ${DEPTHS[CASES[kind()].depth].name}`, `Answer: ${DEPTHS[CASES[kind()].depth].name}`));
  });
  $('rp-again').addEventListener('click', start);
  $('rp-close').addEventListener('click', stop);
  addEventListener('keydown', (e) => {
    if (st.on && e.key === 'Escape') stop();
  });

  // 持ち上げる量 (mm) を、分解の向きの割合にする
  const share = (p, mm) => Math.min(1, mm / p.explode.length());

  return {
    get on() {
      return st.on;
    },
    state: st,
    start,
    stop,
    update(dt) {
      if (!st.on) return;
      if (st.t < 1) {
        st.t = Math.min(1, st.t + dt / TIME);
        if (st.t === 1 && st.dir > 0) for (const q of st.off) setMode(q, 'hidden');
        if (st.t === 1 && st.dir < 0) closed();
      } else if (st.phase === 'run') {
        st.run = Math.min(1, st.run + dt / RUN);
        bars(FULL * st.run, FULL * st.run, false);
        if (st.run === 1) done();
      }
      if (st.phase === 'fix') moveTag();
    },
    // 開ける: 上の部品が先に浮いて消え、直す部品が続く。閉じる: その逆
    lift(p) {
      if (!st.on || !st.dir) return 0;
      const k = st.dir > 0 ? st.t : 1 - st.t;
      if (st.off.has(p)) return share(p, 110) * ease(k * 1.6);
      if (p === target()) return share(p, kind() === 'clog' ? 62 : 36) * ease((k - 0.4) / 0.6);
      return 0;
    },
  };
}
