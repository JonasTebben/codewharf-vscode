import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as git from '../git';
import { loadLibrary, saveLibrary } from '../storage';

const tmp = () => mkdtempSync(join(tmpdir(), 'codewharf-test-'));

test('loadLibrary: missing file gives an empty library', async () => {
  const l = await loadLibrary(join(tmp(), 'library.json'));
  assert.deepEqual(l.groups, []);
});

test('loadLibrary: unreadable file is renamed aside, never overwritten', async () => {
  const dir = tmp(), file = join(dir, 'library.json');
  writeFileSync(file, '{ not json');
  const l = await loadLibrary(file);
  assert.deepEqual(l.groups, []);
  const names = readdirSync(dir);
  assert.equal(names.length, 1);
  assert.match(names[0], /^library\.json\.broken-\d+$/);
  assert.equal(readFileSync(join(dir, names[0]), 'utf8'), '{ not json');
});

test('save and load round-trip keeps the macOS-only keys', async () => {
  const file = join(tmp(), 'nested', 'library.json');
  const l = await loadLibrary(file);
  l.theme = 'Forest';
  l.groups.push({ id: 'G', name: 'Work', collapsed: true, sort: 'Type', projects: [
    { id: 'P', path: '/work/api-service', isFavorite: true, type: 'go', lastOpened: '2026-01-01T10:00:00Z' }] });
  await saveLibrary(file, l);
  const back = await loadLibrary(file);
  assert.deepEqual(back, l);
  const raw = JSON.parse(readFileSync(file, 'utf8'));
  for (const k of ['favoritesSort', 'favoriteOrder', 'tileSize', 'shortcuts', 'editorBundleID']) assert.ok(k in raw, k);
});

test('parseLog', () => {
  assert.deepEqual(git.parseLog('1700000000\tabc1234\tFix: tabs\tin subject\n'),
    { date: 1700000000, hash: 'abc1234', subject: 'Fix: tabs\tin subject' });
  assert.deepEqual(git.parseLog('1700000000\tabc1234'), { date: 1700000000, hash: 'abc1234', subject: '' });
  assert.equal(git.parseLog(''), undefined);
  assert.equal(git.parseLog('fatal: not a git repository'), undefined);
});

test('subprojects: finds repos up to 4 levels, skips hidden, node_modules and repo insides', async () => {
  const root = tmp();
  const repo = (...p: string[]) => mkdirSync(join(root, ...p, '.git'), { recursive: true });
  repo('Work', 'Client', 'api-service');
  repo('Work', 'Client', 'api-service', 'nested'); // inside a repo: not listed
  writeFileSync(join(root, 'tool'), ''); mkdirSync(join(root, 'tool2')); writeFileSync(join(root, 'tool2', '.git'), 'gitdir: x'); // worktree
  repo('.hidden', 'x');
  repo('node_modules', 'pkg');
  repo('a', 'b', 'c', 'd', 'too-deep');
  repo('a', 'b', 'c', 'ok');
  const found = (await git.subprojects(root)).map(p => p.slice(root.length + 1));
  assert.deepEqual(found, [join('a', 'b', 'c', 'ok'), join('tool2'), join('Work', 'Client', 'api-service')]);
  assert.deepEqual(await git.subprojects(join(root, 'tool2')), []);
});

test('pool: respects the limit and runs everything', async () => {
  let active = 0, max = 0;
  const done: number[] = [];
  await git.pool([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 3, async n => {
    max = Math.max(max, ++active);
    await new Promise(r => setTimeout(r, 5));
    active--; done.push(n);
  });
  assert.equal(max, 3);
  assert.equal(done.length, 10);
});

test('parseStatus', () => {
  assert.deepEqual(git.parseStatus('# branch.oid abc\n# branch.head main\n# branch.upstream origin/main\n# branch.ab +2 -3\n'),
    { dirty: false, branch: 'main', ahead: 2, behind: 3 });
  assert.deepEqual(git.parseStatus('# branch.oid abc\n# branch.head feature/x\n1 .M N... 100644 100644 100644 a b src/x.ts\n'),
    { dirty: true, branch: 'feature/x' });
  assert.deepEqual(git.parseStatus('# branch.oid abc\n# branch.head (detached)\n? new.txt\n'), { dirty: true });
});
