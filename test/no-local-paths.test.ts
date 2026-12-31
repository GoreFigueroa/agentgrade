import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

// Built from parts so this file doesn't match itself.
const LOCAL = new RegExp(['/' + 'Users/', '/' + 'home/[a-z]', '/' + 'private/tmp', 'claude' + '-[0-9]'].join('|'));

test('no tracked file holds a local machine path', () => {
  const root = new URL('..', import.meta.url);
  const files = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
  const hits = files.filter((f) => { try { return LOCAL.test(readFileSync(new URL(f, root), 'latin1')); } catch { return false; } });
  assert.deepEqual(hits, []);
});
