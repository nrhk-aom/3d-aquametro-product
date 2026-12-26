import { L } from './i18n.js';
import { qrSvg } from './qr.js';

// AR の案内（2 つのページで共通）。「今見えている物を、そのまま机に出す」ことを、置く前に伝える
//   今の見え方の名前 ・ 置いたあとに動くか ・ ひとこと ・ 置くボタン（ar.js の #ar-btns）
//   パソコンでは、同じ見え方をスマホで開く QR コード
/**
 * @param {object} o
 * @param {HTMLElement} o.root 中身を入れる所
 * @param {object} o.ar setupAR() が返すもの
 * @param {() => { name: string, moves: boolean, note: string, inside?: boolean }} o.describe 今の見え方。inside: 中を透かす案内を出す
 * @param {(drop?: boolean) => string} o.link 今の見え方をスマホで開く URL。drop: 長すぎるとき、部品ごとの指定を省く
 * @param {() => void} o.onInside 中を透かす
 */
export function createARCard({ root, ar, describe, link, onInside }) {
  root.innerHTML = `
    <p class="ar-now"><b></b><span></span></p>
    <p class="ar-note"></p>
    <button type="button" class="ar-inside">${L('中の動きを見るなら「透かす」に切り替える →', 'To see inside, switch to “See-through” →')}</button>
    <div id="ar-qr" hidden>
      <div id="ar-qr-code"></div>
      <p>${L('スマホのカメラで読み取るとページが開きます。「見えているまま机に置く」を押すと始まります。見方を変えると、QR コードも変わります。', 'Scan with your phone’s camera to open the page, then tap “Place it as shown”. The QR code changes with the view.')}</p>
    </div>`;
  const $ = (s) => root.querySelector(s);
  root.append(document.getElementById('ar-btns'));
  $('.ar-inside').addEventListener('click', onInside);

  const pc = !ar.quickLook && matchMedia('(hover: hover) and (pointer: fine)').matches;
  $('#ar-qr').hidden = !pc;
  if (pc) ar.onSupport((ok) => ($('#ar-qr').hidden = ok));

  let last = '';
  let lastUrl = '';
  function update() {
    const d = describe();
    const key = JSON.stringify(d);
    if (key !== last) {
      last = key;
      $('.ar-now b').textContent = d.name;
      const chip = $('.ar-now span');
      chip.textContent = d.moves ? L('動きます', 'Moves') : L('止まった形', 'Still');
      chip.classList.toggle('moves', d.moves);
      $('.ar-note').textContent = d.note;
      $('.ar-note').hidden = !d.note;
      $('.ar-inside').hidden = !d.inside;
    }
    if ($('#ar-qr').hidden) return;
    const url = link();
    if (url === lastUrl) return;
    lastUrl = url;
    let svg;
    try {
      svg = qrSvg(url);
    } catch {
      svg = qrSvg(link(true));
    }
    $('#ar-qr-code').innerHTML = svg;
  }
  return { update };
}
