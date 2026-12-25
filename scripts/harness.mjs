import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';

const manifest = '.github/harness.json';
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });

// Ordinary product files, prose and baseline screenshots can change without replacing the locked harness.
// Screenshots follow the product's look; the build still compares every one of them.
function editable(path) {
  return /^(index\.html|compare\.html|README\.md|docs\/.+\.md|src\/.+\.(js|css)|tests\/baseline\/[^/]+\.png)$/.test(path);
}

function protectedFiles(entries) {
  const files = Object.create(null);
  for (const { path, mode, sha } of entries) {
    if (mode === '040000') continue;
    assert.equal(mode, '100644', 'Unsupported file mode: ' + JSON.stringify(path));
    if (!editable(path)) files[path] = sha;
  }
  return files;
}

function verifyTree(actual, expected) {
  const paths = new Set([...Object.keys(expected), ...Object.keys(actual)]);
  const changed = [...paths].filter(path => expected[path] !== actual[path]);
  assert.deepEqual(changed, [], 'Protected files changed: ' + JSON.stringify(changed));
}

function checkCheckout() {
  const entries = git('ls-files', '--stage', '-z').split('\0').filter(Boolean).map(line => {
    const [mode, sha] = line.split(' ');
    return { mode, sha, path: line.slice(line.indexOf('\t') + 1) };
  });
  const files = protectedFiles(entries);
  const expected = read(manifest);
  expected[manifest] = git('rev-parse', 'HEAD:' + manifest).trim();
  verifyTree(files, expected);
  const untracked = git('ls-files', '--others', '--exclude-standard', '-z').split('\0');
  assert.deepEqual(untracked.filter(path => path && !editable(path)), [], 'Untracked harness files');
  // Check unstaged changes as well as the index. CI starts from a clean checkout.
  git('diff', '--exit-code', '--quiet', '--', ...Object.keys(files));
}

function checkPullRequest() {
  // Only the base checkout is present. Never import or execute files from the PR.
  const { tree, truncated } = read(0);
  assert.equal(truncated, false, 'Incomplete GitHub tree');
  const expected = read(manifest);
  expected[manifest] = git('rev-parse', 'HEAD:' + manifest).trim();
  verifyTree(protectedFiles(tree), expected);
}

function checkResults() {
  const unit = read('.harness-results/unit.json');
  const { stats } = read('.harness-results/browser.json');
  assert.equal(unit.numPassedTests, 5, 'Expected five passing unit tests');
  assert.equal(unit.numTotalTests, unit.numPassedTests);
  assert.equal(stats.expected, 42, 'Expected 42 passing browser tests');
  assert.equal(stats.skipped + stats.unexpected + stats.flaky, 0);
  console.log('Harness verified: 5 unit + 42 browser tests');
}

switch (process.argv[2]) {
  case 'checkout': checkCheckout(); break;
  case 'pull-request': checkPullRequest(); break;
  case 'results': checkResults(); break;
  default: throw Error('Expected checkout, pull-request or results');
}
