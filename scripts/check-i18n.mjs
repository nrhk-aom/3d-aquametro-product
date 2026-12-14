// 日本語・英語の切り替えが正しく書けているかを確かめる（npm run check:i18n）
//
// 1. JS（src/**/*.js）: 日本語の文字列は L('日本語', 'English') の 1 つ目に書く。
//    L() は 2 つとも空でなく、英語の側に日本語が混ざっていないこと。
//    画面に出す英字だけの文字列（textContent などへの直書き）も L() を通す。
// 2. 辞書（src/i18n/*-en.js）: 英語が空でなく、日本語が混ざっていないこと。キーは空白をまとめた形。
// 3. HTML（*.html）: 英語のページを jsdom で作って localizePage(辞書) を実際に動かし、
//    辞書にない文字と、置き換え後に残った日本語がないこと。
//
// わざと日本語のまま・英語のままにする行には、その行か 1 つ上の行に `i18n-ignore` とコメントを書く。
// 失敗があれば終了コード 1。

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, basename } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as acorn from 'acorn';
import * as walk from 'acorn-walk';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const JP = /[　-〿぀-ヿ㐀-鿿＀-￯]/;
const norm = (s) => s.replace(/\s+/g, ' ').trim();
const errors = [];
const warnings = [];
const rel = (f) => relative(ROOT, f);
const err = (file, line, msg) => errors.push(`${rel(file)}:${line}  ${msg}`);
const warn = (file, line, msg) => warnings.push(`${rel(file)}:${line}  ${msg}`);
const short = (s) => (s.length > 40 ? s.slice(0, 40) + '…' : s);

function listFiles(dir, pred) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...listFiles(p, pred));
    else if (pred(p)) out.push(p);
  }
  return out;
}

const isDict = (f) => /[\\/]src[\\/]i18n[\\/][^\\/]+-en\.js$/.test(f);
const jsFiles = listFiles(join(ROOT, 'src'), (f) => f.endsWith('.js') && !isDict(f));
const dictFiles = listFiles(join(ROOT, 'src', 'i18n'), isDict);
const htmlFiles = readdirSync(ROOT)
  .filter((f) => f.endsWith('.html'))
  .map((f) => join(ROOT, f));

// ---------- 1. JS ----------

// 画面に出る文字を入れるところ（ここに英字だけの直書きがあれば L() 漏れ）
const TEXT_PROPS = new Set(['textContent', 'innerText', 'innerHTML', 'title', 'placeholder', 'alt', 'ariaLabel']);
const TEXT_ATTRS = new Set(['aria-label', 'title', 'alt', 'placeholder']);
// 英字だけでも訳さなくてよい語（単位など）。大文字と数字だけの語（型番・略号）も訳さない
const UNITS = new Set(['mm', 'cm', 'm', 'kg', 'g', 'L', 'h', 's', 'ms', 'min', 'cSt', 'Hz', 'kHz', 'mA', 'V', 'bar', 'rev', 'x']);
const needsWords = (t) =>
  (t.replace(/<[^>]*>/g, ' ').match(/[A-Za-z]+/g) ?? []).some((w) => !UNITS.has(w) && !/^[A-Z0-9]+$/.test(w));

const textOf = (n) =>
  n.type === 'Literal' && typeof n.value === 'string'
    ? n.value
    : n.type === 'TemplateLiteral'
      ? n.quasis.map((q) => q.value.cooked ?? q.value.raw).join('')
      : null;
const isL = (n) => n?.type === 'CallExpression' && n.callee.type === 'Identifier' && n.callee.name === 'L';

// L() の引数の中の「直接の」文字（入れ子の L() の中は除く）
function literalTexts(node) {
  const out = [];
  walk.recursive(node, null, {
    CallExpression(n, st, c) {
      if (isL(n)) return;
      walk.base.CallExpression(n, st, c);
    },
    Literal(n) {
      if (typeof n.value === 'string') out.push(n.value);
    },
    TemplateLiteral(n, st, c) {
      out.push(textOf(n));
      for (const e of n.expressions) c(e, st);
    },
  });
  return out;
}

for (const file of jsFiles) {
  const src = readFileSync(file, 'utf8');
  const lines = src.split('\n');
  const ignored = (line) => /i18n-ignore/.test(lines[line - 1] ?? '') || /i18n-ignore/.test(lines[line - 2] ?? '');
  let ast;
  try {
    ast = acorn.parse(src, { ecmaVersion: 'latest', sourceType: 'module', locations: true });
  } catch (e) {
    err(file, e.loc?.line ?? 0, `JS を読めません: ${e.message}`);
    continue;
  }

  walk.fullAncestor(ast, (node, _st, ancestors) => {
    const line = node.loc.start.line;

    if (isL(node)) {
      const [ja, en, ...rest] = node.arguments;
      if (!ja || !en || rest.length) err(file, line, 'L() は L(日本語, 英語) の 2 つで書く');
      if (ja && literalTexts(ja).join('').trim() === '' && ja.type !== 'Identifier' && !ja.expressions?.length)
        err(file, line, 'L() の日本語が空');
      if (en) {
        const t = literalTexts(en).join('');
        if (JP.test(t) && !ignored(line)) err(file, line, `L() の英語に日本語が混ざっている: "${short(t)}"`);
        if (t.trim() === '' && (en.type === 'Literal' || (en.type === 'TemplateLiteral' && !en.expressions.length)))
          err(file, line, 'L() の英語が空');
      }
      return;
    }

    const text = textOf(node);
    if (text == null) return;
    // テンプレートの中の部分（quasi）は TemplateLiteral でまとめて見る
    const parent = ancestors[ancestors.length - 2];
    if (parent?.type === 'TemplateLiteral' && node.type !== 'TemplateLiteral') return;
    if (parent?.type === 'ImportDeclaration' || parent?.type === 'ExportNamedDeclaration' || parent?.type === 'ExportAllDeclaration') return;

    // この文字が、どこかの L() の 1 つ目（日本語の側）の中にあるか
    const inJaArg = ancestors.some((a, i) => isL(a) && ancestors[i + 1] === a.arguments[0]);
    const inEnArg = ancestors.some((a, i) => isL(a) && ancestors[i + 1] === a.arguments[1]);
    if (inJaArg || inEnArg || ignored(line)) return;

    if (JP.test(text)) {
      err(file, line, `日本語の文字列が L() を通っていない（英語のとき訳されない）: "${short(norm(text))}"`);
      return;
    }

    // 英字の直書きを画面の文字に入れている
    if (!needsWords(text)) return;
    const isTextSink =
      (parent?.type === 'AssignmentExpression' &&
        parent.right === node &&
        parent.left.type === 'MemberExpression' &&
        TEXT_PROPS.has(parent.left.property.name)) ||
      (parent?.type === 'CallExpression' &&
        parent.callee.type === 'MemberExpression' &&
        parent.callee.property.name === 'setAttribute' &&
        parent.arguments[1] === node &&
        TEXT_ATTRS.has(textOf(parent.arguments[0]) ?? ''));
    if (isTextSink) err(file, line, `画面に出す英語が L() を通っていない（日本語のとき英語のまま）: "${short(text)}"`);
  });
}

// ---------- 2. 辞書 ----------

const dicts = {};
for (const file of dictFiles) {
  const dict = (await import(pathToFileURL(file).href)).default;
  dicts[file] = dict;
  const src = readFileSync(file, 'utf8').split('\n');
  const lineOf = (k) => {
    const i = src.findIndex((l) => l.includes(k.slice(0, 20)));
    return i + 1;
  };
  for (const [k, v] of Object.entries(dict)) {
    if (norm(k) !== k) err(file, lineOf(k), `キーの空白がまとまっていない（引けない）: "${short(k)}"`);
    if (!JP.test(k)) warn(file, lineOf(k), `キーに日本語がない（置き換えの対象にならない）: "${short(k)}"`);
    if (typeof v !== 'string' || v.trim() === '') err(file, lineOf(k), `英語が空: "${short(k)}"`);
    else if (JP.test(v.replace(/<[^>]*>/g, ''))) err(file, lineOf(k), `英語に日本語が混ざっている: "${short(k)}" → "${short(v)}"`);
  }
}

// ---------- 3. HTML ----------

let JSDOM;
try {
  ({ JSDOM } = await import('jsdom'));
} catch {
  errors.push('jsdom がありません。npm ci（または npm install）を実行してください。');
}

const define = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });

if (JSDOM) {
  for (const file of htmlFiles) {
    const name = basename(file, '.html');
    const dictFile = join(ROOT, 'src', 'i18n', `${name}-en.js`);
    const dict = dicts[dictFile];
    if (!dict) {
      err(file, 1, `英語の辞書 src/i18n/${name}-en.js がない`);
      continue;
    }
    const html = readFileSync(file, 'utf8');
    const dom = new JSDOM(html, { url: `http://localhost/${name}.html?lang=en` });
    const w = dom.window;
    for (const k of ['window', 'document', 'location', 'localStorage', 'navigator', 'URL', 'URLSearchParams']) define(k, w[k]);

    // i18n.js は読み込んだときに言語を決めるので、ページごとに読み直す
    const i18n = await import(pathToFileURL(join(ROOT, 'src', 'i18n.js')).href + `?page=${name}`);
    if (i18n.lang !== 'en') {
      err(file, 1, 'jsdom で英語に切り替わらない（src/i18n.js の言語の決め方を確認）');
      continue;
    }
    const used = new Set();
    const tracked = new Proxy(dict, {
      has: (t, k) => {
        if (k in t) used.add(k);
        return k in t;
      },
    });
    const cw = console.warn;
    console.warn = () => {}; // 足りない文字は下でまとめて出す
    try {
      i18n.localizePage(tracked);
    } finally {
      console.warn = cw;
    }
    const htmlLines = html.split('\n');
    const htmlLine = (t) => {
      const head = t.replace(/^\w+="/, '').slice(0, 12);
      const i = htmlLines.findIndex((l) => norm(l).includes(head));
      return i + 1 || 1;
    };

    const missing = w.__i18nMissing ?? [];
    for (const m of missing) err(file, htmlLine(m), `英語の辞書 ${rel(dictFile)} にない: "${short(m)}"`);

    // 置き換えたあとに日本語が残っていないか（言語の切り替えボタンは除く）
    const left = new Set();
    if (JP.test(w.document.title)) left.add(w.document.title);
    const tw = w.document.createTreeWalker(w.document.body, w.NodeFilter.SHOW_ELEMENT | w.NodeFilter.SHOW_TEXT);
    for (let n = tw.currentNode; n; n = tw.nextNode()) {
      if (n.nodeType === 1) {
        if (n.closest('#lang-switch, script, style, noscript')) continue;
        for (const a of ['aria-label', 'title', 'alt', 'placeholder']) {
          const v = n.getAttribute(a);
          if (v && JP.test(v)) left.add(`${a}="${norm(v)}"`);
        }
      } else if (JP.test(n.nodeValue) && !n.parentElement?.closest('#lang-switch, script, style, noscript')) {
        left.add(norm(n.nodeValue));
      }
    }
    for (const t of left) if (!missing.some((m) => m.includes(t) || t.includes(m))) err(file, htmlLine(t), `英語のページに日本語が残る: "${short(t)}"`);

    for (const k of Object.keys(dict)) if (!used.has(k)) warn(dictFile, 0, `使われていない訳（HTML から消えた？）: "${short(k)}"`);
    dom.window.close();
  }
}

// ---------- 結果 ----------

for (const w of warnings) console.warn(`注意  ${w}`);
if (errors.length) {
  console.error(`\n日英切り替えのチェック: ${errors.length} 件の問題があります。\n`);
  for (const e of errors) console.error(`  ✗ ${e}`);
  console.error('\nルールは CLAUDE.md の「日本語と英語の切り替え」を参照してください。');
  process.exit(1);
}
console.log(`日英切り替えのチェック: OK（JS ${jsFiles.length} 件・辞書 ${dictFiles.length} 件・HTML ${htmlFiles.length} 件）`);
