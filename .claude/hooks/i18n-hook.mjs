// Claude Code のフック: 日本語・英語の切り替えの確認（.claude/settings.json から呼ぶ）
//
//   node .claude/hooks/i18n-hook.mjs post  … ファイルを編集したあと（PostToolUse）
//   node .claude/hooks/i18n-hook.mjs stop  … 作業を終える前（Stop）
//
// post: 画面に関わるファイル（src/ と *.html）を編集したら npm run check:i18n を流し、
//       問題があれば Claude に伝える（編集は止めない）。
// stop: main から変わった画面のファイルがあれば、チェックが通るまで終わらせない。
//       通っていても、変更の内容ごとに 1 回、両方の言語で画面を見て確かめたかを聞く。

import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const mode = process.argv[2];
const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const input = (() => {
  try {
    return JSON.parse(readFileSync(0, 'utf8') || '{}');
  } catch {
    return {};
  }
})();

const isUI = (f) => /^src\//.test(f) || (/\.html$/.test(f) && !f.includes('/'));

function runCheck() {
  if (!existsSync(join(root, 'node_modules', 'jsdom'))) {
    return { ok: false, out: 'node_modules がないため日英切り替えのチェックを流せません。npm ci を実行してから、もう一度確かめてください。' };
  }
  const r = spawnSync(process.execPath, [join(root, 'scripts', 'check-i18n.mjs')], { cwd: root, encoding: 'utf8' });
  return { ok: r.status === 0, out: `${r.stdout}${r.stderr}`.trim() };
}

const git = (...args) => {
  try {
    return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
};

if (mode === 'post') {
  const file = input.tool_input?.file_path;
  if (!file) process.exit(0);
  const f = relative(root, file).replace(/\\/g, '/');
  if (!isUI(f)) process.exit(0);
  const r = runCheck();
  if (r.ok) process.exit(0);
  // 終了コード 2: stderr が Claude に届く
  process.stderr.write(
    `${r.out}\n\n画面の文字を変えたら、日本語と英語の両方を用意してください（L('日本語', 'English') か src/i18n/*-en.js）。途中の編集で、あとで直す予定ならそのまま続けてかまいません。`,
  );
  process.exit(2);
}

if (mode === 'stop') {
  const base = git('merge-base', 'HEAD', 'origin/main') || 'HEAD';
  const changed = [
    ...git('diff', '--name-only', base).split('\n'),
    ...git('ls-files', '--others', '--exclude-standard').split('\n'),
  ].filter((f) => f && isUI(f));
  if (!changed.length) process.exit(0);

  const block = (reason) => {
    process.stdout.write(JSON.stringify({ decision: 'block', reason }));
    process.exit(0);
  };

  const r = runCheck();
  if (!r.ok) {
    // 一度止めても直らないときは、同じ理由で何度も止めない
    if (input.stop_hook_active) {
      process.stdout.write(JSON.stringify({ systemMessage: '日英切り替えのチェックがまだ通っていません（npm run check:i18n）。' }));
      process.exit(0);
    }
    block(`日英切り替えのチェックが通っていません。直してから終えてください。\n\n${r.out}`);
  }

  // 変更の内容ごとに 1 回だけ、画面での確認を促す
  const diff = git('diff', base, '--', ...changed) + changed.join('\n');
  const hash = createHash('sha1').update(diff).digest('hex');
  const gitDir = git('rev-parse', '--absolute-git-dir');
  const mark = gitDir && join(gitDir, 'claude-i18n-reviewed');
  const prev = mark && existsSync(mark) ? readFileSync(mark, 'utf8').trim() : '';
  if (input.stop_hook_active || prev === hash) process.exit(0);
  if (mark) writeFileSync(mark, hash);
  block(
    [
      `日英切り替えのチェックは OK です。画面のファイルが変わっているので（${changed.slice(0, 5).join(', ')}${changed.length > 5 ? ' ほか' : ''}）、終える前に CLAUDE.md の「日本語と英語の切り替え」の手順で確かめてください。`,
      '- 変えた画面を ?lang=ja と ?lang=en の両方で開き、文字が切り替わり、はみ出しや崩れがないこと',
      '- 英語のときコンソールに [i18n] missing English text が出ないこと',
      '- 操作して出る文字（説明のパネル、機種の切り替え、ボタンの表示の変化など）も両方の言語で見ること',
      'もう確かめてあれば、結果を一言添えてそのまま終えてかまいません。',
    ].join('\n'),
  );
}
