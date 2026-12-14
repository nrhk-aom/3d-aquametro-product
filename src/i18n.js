// 表示の言語（日本語 / 英語）
//
// 決め方: URL の ?lang=ja|en → 前に選んだ言語（localStorage）→ ブラウザの言語（ja なら日本語、それ以外は英語）
// 切り替えると選んだ言語を覚えて、?lang= を付けてページを読み直す（機種などの #… はそのまま）。
//
// - JS の文字列は L('日本語', 'English') で書く。
// - HTML の文字は日本語で書いておき、英語のときは localizePage(辞書) が置き換える。
//   辞書のキーは要素の文字（空白をまとめたもの）。<b> などをまたぐ文は要素ごと、それ以外は文字ごとに引く。

const KEY = 'aquametro-3d-lang';
const LANGS = ['ja', 'en'];

function detect() {
  const q = new URLSearchParams(location.search).get('lang');
  if (LANGS.includes(q)) {
    try {
      localStorage.setItem(KEY, q);
    } catch {
      /* 覚えられなくても動く */
    }
    return q;
  }
  try {
    const s = localStorage.getItem(KEY);
    if (LANGS.includes(s)) return s;
  } catch {
    /* 同上 */
  }
  const nav = (navigator.languages?.[0] || navigator.language || '').toLowerCase();
  return nav.startsWith('ja') ? 'ja' : 'en';
}

export const lang = detect();
export const isEn = lang === 'en';
export const L = (ja, en) => (isEn ? en : ja);
export const locale = isEn ? 'en-US' : 'ja-JP';

export function setLang(l) {
  try {
    localStorage.setItem(KEY, l);
  } catch {
    /* 同上 */
  }
  const url = new URL(location.href);
  url.searchParams.set('lang', l);
  location.href = url.toString();
}

const JP = /[　-〿぀-ヿ㐀-鿿＀-￯]/;
const norm = (s) => s.replace(/\s+/g, ' ').trim();
const ATTRS = ['aria-label', 'title', 'alt', 'placeholder'];

/** 英語のときに、ページの日本語の文字を辞書で置き換える。足りない文字はコンソールに出す */
export function localizePage(dict) {
  document.documentElement.lang = lang;
  addSwitcher();
  if (!isEn) return;
  const missing = new Set();
  const look = (s) => {
    const k = norm(s);
    if (!JP.test(k)) return null;
    if (k in dict) return dict[k];
    missing.add(k);
    return null;
  };
  if (look(document.title) != null) document.title = dict[norm(document.title)];
  const meta = document.querySelector('meta[name="description"]');
  if (meta && look(meta.content) != null) meta.content = dict[norm(meta.content)];

  const walk = (el) => {
    if (el.id === 'lang-switch') return;
    for (const a of ATTRS) {
      const v = el.getAttribute(a);
      if (v && look(v) != null) el.setAttribute(a, dict[norm(v)]);
    }
    // 文脈で訳が変わるところは、HTML に data-en で英語を書いておく
    if (el.dataset.en != null) {
      el.innerHTML = el.dataset.en;
      return;
    }
    // 日本語の文が子要素（<b> など）をまたいでいるときは、要素ごと置き換える
    const spans = [...el.children].some((c) => JP.test(c.textContent));
    const textJP = [...el.childNodes].some((n) => n.nodeType === 3 && JP.test(n.nodeValue));
    if (spans && textJP && !el.querySelector('input, select, textarea, canvas')) {
      const k = norm(el.textContent);
      if (k in dict) el.innerHTML = dict[k];
      else missing.add(k);
      return;
    }
    for (const n of [...el.childNodes]) {
      if (n.nodeType === 3) {
        const v = look(n.nodeValue);
        if (v != null) {
          const [, pre, , post] = n.nodeValue.match(/^(\s*)([\s\S]*?)(\s*)$/);
          n.nodeValue = pre + v + post;
        }
      } else if (n.nodeType === 1) walk(n);
    }
  };
  walk(document.body);
  window.__i18nMissing = [...missing];
  if (missing.size) console.warn('[i18n] missing English text:', [...missing]);
}

function addSwitcher() {
  const box = document.createElement('div');
  box.id = 'lang-switch';
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', 'Language / 言語'); // i18n-ignore: 両方の言語で書く
  for (const [l, t] of [
    ['ja', '日本語'], // i18n-ignore: 言語の名前はその言語で書く
    ['en', 'English'],
  ]) {
    const b = document.createElement('button');
    b.type = 'button';
    b.lang = l;
    b.textContent = t;
    b.classList.toggle('on', l === lang);
    b.setAttribute('aria-pressed', String(l === lang));
    b.addEventListener('click', () => l !== lang && setLang(l));
    box.appendChild(b);
  }
  (document.getElementById('title') ?? document.body).appendChild(box);
}
