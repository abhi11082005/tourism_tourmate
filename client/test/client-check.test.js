import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const checker = fileURLToPath(new URL('../scripts/checkClient.mjs', import.meta.url));

function check(t, source) {
  const root = mkdtempSync(join(tmpdir(), 'tourmate-check-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'lib'));
  writeFileSync(join(root, 'lib', 'api.js'), 'export const api = {};');
  writeFileSync(join(root, 'Example.jsx'), source);
  return spawnSync(process.execPath, [checker, root], { encoding: 'utf8' });
}

test('offline checker accepts slash-prefixed JSX text after an interpolated value', (t) => {
  const r = check(t, `export default function Example({ count, price }) {
    const realRegex = /[a-z]+/i;
    return (<div>
      <span>{count}/2000</span>
      <p>{price > 0 && <> · {price}/seat</>}</p>
      <p>{realRegex.test('text') ? 'valid' : 'invalid'}</p>
    </div>);
  }`);
  assert.equal(r.status, 0, r.stderr);
});

test('offline checker still rejects a genuinely unbalanced JSX tag', (t) => {
  const r = check(t, 'export default function Example() { return (<div><span>oops</div>); }');
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /closed by|never closed/);
});
