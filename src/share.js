// 今の見え方を URL に入れて、別の端末で同じ見え方を開く（AR の QR コード）。
// 入力欄は、はじめの値から変えたものだけを入れる。

const read = (el) => (el.type === 'checkbox' ? (el.checked ? '1' : '0') : el.value);
const initial = (el) => {
  if (el.type === 'checkbox') return el.defaultChecked ? '1' : '0';
  if (el.tagName === 'SELECT') return ([...el.options].find((o) => o.defaultSelected) ?? el.options[0]).value;
  return el.defaultValue;
};

export function saveInputs(params, ids) {
  for (const id of ids) {
    const el = document.getElementById(id);
    if (read(el) !== initial(el)) params.set(id, read(el));
  }
}

export function loadInputs(params, ids) {
  for (const id of ids) {
    if (!params.has(id)) continue;
    const el = document.getElementById(id);
    if (el.type === 'checkbox') el.checked = params.get(id) === '1';
    else el.value = params.get(id);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }
}

// 部品ごとの 表示・透かす・隠す。はじめの状態と違うものだけを「番号 + 頭文字」でつなぐ（例: 0g12h）
const LETTER = { solid: 's', ghost: 'g', hidden: 'h' };
export const saveModes = (parts, base) => parts.map((p, i) => (p.mode === base(p) ? '' : i + LETTER[p.mode])).join('');
export function loadModes(text, parts, setMode) {
  for (const [, i, c] of (text ?? '').matchAll(/(\d+)([sgh])/g)) {
    const mode = Object.keys(LETTER).find((k) => LETTER[k] === c);
    if (parts[i]) setMode(parts[i], mode);
  }
}
