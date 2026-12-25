// QR コードを作る（文字は UTF-8 のまま、誤り訂正 M、型番 1〜10 = 213 バイトまで）
// 使うのは AR の案内（パソコンの画面からスマホで開く）だけなので、必要な分だけを書いている。

const TOTAL = [26, 44, 70, 100, 134, 172, 196, 242, 292, 346]; // 全体の符号語
const ECC = [10, 16, 26, 18, 24, 16, 18, 22, 22, 26]; // 1 ブロックの誤り訂正の符号語
const BLOCKS = [1, 1, 1, 2, 2, 4, 4, 4, 5, 5];
const ALIGN = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

// GF(256)、原始多項式 0x11d
const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) {
  EXP[i] = EXP[i + 255] = x;
  LOG[x] = i;
  x = x & 128 ? (x << 1) ^ 0x11d : x << 1;
}
const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

function eccOf(data, n) {
  let gen = [1];
  for (let i = 0; i < n; i++) {
    const next = Array(gen.length + 1).fill(0);
    gen.forEach((g, k) => {
      next[k] ^= g;
      next[k + 1] ^= mul(g, EXP[i]);
    });
    gen = next;
  }
  const r = [...data, ...Array(n).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const f = r[i];
    if (f) gen.forEach((g, k) => (r[i + k] ^= mul(g, f)));
  }
  return r.slice(data.length);
}

// 型番・形式の情報に付ける BCH 符号
function bch(value, poly, bits) {
  let r = value << bits;
  for (let i = 31 - Math.clz32(r); i >= bits; i--) if ((r >> i) & 1) r ^= poly << (i - bits);
  return (value << bits) | r;
}

const MASKS = [
  (x, y) => (x + y) % 2 === 0,
  (x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

// 読み取りにくさ（同じ色の並び・2×2 のかたまり・白黒のかたより）。小さいマスクを選ぶ
function penalty(m) {
  const n = m.length;
  let p = 0;
  let dark = 0;
  for (let a = 0; a < n; a++)
    for (const at of [(b) => m[a][b], (b) => m[b][a]]) {
      let run = 1;
      for (let b = 1; b <= n; b++) {
        if (b < n && at(b) === at(b - 1)) run++;
        else {
          if (run >= 5) p += run - 2;
          run = 1;
        }
      }
    }
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      dark += m[y][x];
      if (x && y && m[y][x] === m[y - 1][x] && m[y][x] === m[y][x - 1] && m[y][x] === m[y - 1][x - 1]) p += 3;
    }
  return p + Math.floor(Math.abs((dark / (n * n)) * 20 - 10)) * 10;
}

/** 文字を QR コードの白黒（1 = 黒）の表にする。長すぎるときは null */
export function qrMatrix(text) {
  const bytes = [...new TextEncoder().encode(text)];
  const v = TOTAL.findIndex((t, i) => t - ECC[i] * BLOCKS[i] >= bytes.length + (i < 9 ? 2 : 3));
  if (v < 0) return null;
  const capacity = TOTAL[v] - ECC[v] * BLOCKS[v];

  // データ: 種類（4 bit）+ 長さ + 本文 + 埋め草
  const bits = [];
  const put = (value, n) => {
    for (let i = n - 1; i >= 0; i--) bits.push((value >> i) & 1);
  };
  put(4, 4);
  put(bytes.length, v < 9 ? 8 : 16);
  for (const b of bytes) put(b, 8);
  put(0, Math.min(4, capacity * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let pad = 0xec; data.length < capacity; pad ^= 0xec ^ 0x11) data.push(pad);

  // ブロックに分けて誤り訂正を付け、交互に並べる
  const short = Math.floor(capacity / BLOCKS[v]);
  const shorts = BLOCKS[v] - (capacity % BLOCKS[v]);
  const blocks = [];
  for (let i = 0, at = 0; i < BLOCKS[v]; i++) {
    const len = short + (i < shorts ? 0 : 1);
    blocks.push(data.slice(at, (at += len)));
  }
  const eccs = blocks.map((b) => eccOf(b, ECC[v]));
  const words = [];
  for (let i = 0; i <= short; i++) for (const b of blocks) if (i < b.length) words.push(b[i]);
  for (let i = 0; i < ECC[v]; i++) for (const e of eccs) words.push(e[i]);

  // 決まった模様
  const n = 21 + v * 4;
  const m = Array.from({ length: n }, () => Array(n).fill(null));
  const set = (x, y, on) => {
    if (x >= 0 && y >= 0 && x < n && y < n) m[y][x] = on ? 1 : 0;
  };
  for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]])
    for (let y = -4; y <= 4; y++)
      for (let x = -4; x <= 4; x++) {
        const d = Math.max(Math.abs(x), Math.abs(y));
        set(cx + x, cy + y, d !== 2 && d !== 4);
      }
  for (let i = 8; i < n - 8; i++) {
    set(i, 6, i % 2 === 0);
    set(6, i, i % 2 === 0);
  }
  const al = ALIGN[v];
  for (const cy of al)
    for (const cx of al) {
      if ((cx === 6 && cy === 6) || (cx === 6 && cy === n - 7) || (cx === n - 7 && cy === 6)) continue;
      for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) set(cx + x, cy + y, Math.max(Math.abs(x), Math.abs(y)) !== 1);
    }
  if (v >= 6) {
    const info = bch(v + 1, 0x1f25, 12);
    for (let i = 0; i < 18; i++) {
      const a = Math.floor(i / 3);
      const b = n - 11 + (i % 3);
      set(a, b, (info >> i) & 1);
      set(b, a, (info >> i) & 1);
    }
  }
  const format = (mask) => {
    const f = bch(mask, 0x537, 10) ^ 0x5412; // 誤り訂正 M は 00
    for (let i = 0; i < 15; i++) {
      const on = (f >> i) & 1;
      if (i < 6) set(8, i, on);
      else if (i < 8) set(8, i + 1, on);
      else if (i === 8) set(7, 8, on);
      else set(14 - i, 8, on);
      if (i < 8) set(n - 1 - i, 8, on);
      else set(8, n - 15 + i, on);
    }
    set(8, n - 8, 1);
  };
  format(0);

  // 残りのマスに、右下から 2 列ずつ折り返して入れる
  const free = [];
  for (let right = n - 1, up = true; right > 0; right -= 2, up = !up) {
    if (right === 6) right--;
    for (let k = 0; k < n; k++) for (const x of [right, right - 1]) {
      const y = up ? n - 1 - k : k;
      if (m[y][x] === null) free.push([x, y]);
    }
  }
  let best = null;
  for (let mask = 0; mask < 8; mask++) {
    format(mask);
    free.forEach(([x, y], i) => {
      const bit = ((words[i >> 3] ?? 0) >> (7 - (i & 7))) & 1;
      m[y][x] = bit ^ (MASKS[mask](x, y) ? 1 : 0);
    });
    const p = penalty(m);
    if (!best || p < best.p) best = { p, m: m.map((r) => [...r]) };
  }
  return best.m;
}

/** QR コードを SVG の文字列にする（まわりに 4 マスの余白） */
export function qrSvg(text) {
  const m = qrMatrix(text);
  if (!m) return '';
  const n = m.length + 8;
  let d = '';
  m.forEach((row, y) => row.forEach((on, x) => (d += on ? `M${x + 4} ${y + 4}h1v1h-1z` : '')));
  return `<svg viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges" aria-hidden="true"><path fill="#fff" d="M0 0h${n}v${n}H0z"/><path fill="#000" d="${d}"/></svg>`;
}
