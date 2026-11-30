import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../library';

const proj = (path: string, extra: Partial<L.Project> = {}): L.Project =>
  ({ id: path, path: `/work/${path}`, isFavorite: false, type: 'folder', ...extra });
const grp = (id: string, extra: Partial<L.ProjectGroup> = {}): L.ProjectGroup =>
  ({ id, name: id, collapsed: false, sort: 'Name', projects: [], ...extra });
const lib = (groups: L.ProjectGroup[], extra: Partial<L.Library> = {}): L.Library => ({ ...L.emptyLibrary(), groups, ...extra });
const ids = (xs: { id: string }[]) => xs.map(x => x.id);

test('detectType: specific markers win', () => {
  assert.equal(L.detectType(['package.json', 'tsconfig.json']), 'typescript');
  assert.equal(L.detectType(['package.json', 'pom.xml']), 'java');
  assert.equal(L.detectType(['App.xcodeproj']), 'swift');
  assert.equal(L.detectType(['api.csproj']), 'csharp');
  assert.equal(L.detectType(['package.json']), 'javascript');
  assert.equal(L.detectType(['README.md']), 'folder');
});

test('sorted: name is natural, type puts folders last, custom keeps order', () => {
  const ps = [proj('b10'), proj('B2', { type: 'rust' }), proj('a', { type: 'go' })];
  assert.deepEqual(ids(L.sorted(ps, 'Name')), ['a', 'B2', 'b10']);
  assert.deepEqual(ids(L.sorted(ps, 'Type')), ['a', 'B2', 'b10']);
  assert.deepEqual(ids(L.sorted(ps, 'Custom')), ['b10', 'B2', 'a']);
  const dated = [proj('x'), proj('y', { lastOpened: '2026-01-02T00:00:00Z' }), proj('z', { lastOpened: '2026-01-03T00:00:00Z' })];
  assert.deepEqual(ids(L.sorted(dated, 'Recently Opened')), ['z', 'y', 'x']);
});

test('reinsert: backward lands before, forward lands after the target', () => {
  assert.deepEqual(L.reinsert(['a', 'b', 'c'], 'c', 'a'), ['c', 'a', 'b']);
  assert.deepEqual(L.reinsert(['a', 'b', 'c'], 'a', 'c'), ['b', 'c', 'a']);
  assert.deepEqual(L.reinsert(['a', 'b', 'c'], 'a', undefined), ['b', 'c', 'a']);
});

test('children: subgroups follow the parent sort using the newest project inside', () => {
  const l = lib([
    grp('root', { sort: 'Recently Updated' }),
    grp('Alpha', { parentID: 'root', projects: [proj('old', { lastCommit: '2026-01-01T00:00:00Z' })] }),
    grp('Beta', { parentID: 'root' }),
    grp('deep', { parentID: 'Beta', projects: [proj('new', { lastCommit: '2026-06-01T00:00:00Z' })] }),
    grp('Gamma', { parentID: 'root' }),
  ]);
  assert.deepEqual(ids(L.children(l, 'root')), ['Beta', 'Alpha', 'Gamma']);
  l.groups[0].sort = 'Name';
  assert.deepEqual(ids(L.children(l, 'root')), ['Alpha', 'Beta', 'Gamma']);
  assert.deepEqual(L.subtree(l, 'root').sort(), ['Alpha', 'Beta', 'Gamma', 'deep', 'root']);
  assert.equal(L.groupPath(l, 'deep'), 'root/Beta/deep');
  L.removeGroup(l, 'Beta');
  assert.deepEqual(ids(l.groups), ['root', 'Alpha', 'Gamma']);
});

test('tree: hidden items only with showHidden', () => {
  const l = lib([grp('A', { projects: [proj('p'), proj('h', { hidden: true })] }), grp('B', { hidden: true })]);
  assert.deepEqual(L.tree(l).map(n => [n.group.id, ids(n.projects)]), [['A', ['p']]]);
  l.showHidden = true;
  assert.deepEqual(L.tree(l).map(n => [n.group.id, ids(n.projects)]), [['A', ['h', 'p']], ['B', []]]);
  assert.equal(L.hasHidden(l), true);
});

test('move: into another group at a position, destination becomes custom', () => {
  const l = lib([grp('A', { projects: [proj('a1'), proj('a2')] }), grp('B', { projects: [proj('b2'), proj('b1')] })]);
  L.move(l, 'a1', 'B', 'b2');
  assert.deepEqual(ids(l.groups[0].projects), ['a2']);
  assert.deepEqual(ids(l.groups[1].projects), ['b1', 'a1', 'b2']);
  assert.equal(l.groups[1].sort, 'Custom');
  L.move(l, 'b1', 'B', 'b2'); // forward: lands after the target
  assert.deepEqual(ids(l.groups[1].projects), ['a1', 'b2', 'b1']);
});

test('favorites: custom order, unknown ones last by name; moveFavorite marks favorite', () => {
  const l = lib([grp('A', { projects: [proj('c', { isFavorite: true }), proj('a', { isFavorite: true }), proj('b')] })],
    { favoritesSort: 'Custom', favoriteOrder: ['c'] });
  assert.deepEqual(ids(L.favorites(l)), ['c', 'a']);
  L.moveFavorite(l, 'b', 'c');
  assert.deepEqual(ids(L.favorites(l)), ['b', 'c', 'a']);
  assert.equal(L.findProject(l, 'b')?.isFavorite, true);
});

test('decodeLibrary: defaults for missing keys, unknown keys kept, bad shapes throw', () => {
  const l = L.decodeLibrary({ theme: 'Ocean', groups: [{ name: 'Work', projects: [{ path: '/work/api-service', iconFile: 'x.png' }] }] });
  assert.equal(l.favoritesSort, 'Name');
  assert.equal(l.theme, 'Ocean');
  assert.equal(l.autoUpdateMinutes, 15);
  const g = l.groups[0], p = g.projects[0];
  assert.equal(g.sort, 'Name');
  assert.equal(g.collapsed, false);
  assert.match(g.id, /^[0-9A-F-]{36}$/);
  assert.equal(p.type, 'folder');
  assert.equal(p.isFavorite, false);
  assert.equal(p.iconFile, 'x.png');
  assert.throws(() => L.decodeLibrary([]));
  assert.throws(() => L.decodeLibrary({ groups: 'nope' }));
  assert.throws(() => L.decodeLibrary({ groups: [{ projects: [{}] }] }));
});

test('isoNow: no fractional seconds (Swift .iso8601 rejects them)', () => {
  assert.match(L.isoNow(), /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
});
