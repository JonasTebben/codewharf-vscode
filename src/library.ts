// Data model and pure logic, ported from the macOS app's LauncherCore/Library.swift.
// No `vscode` import here, so it runs under node:test.
import { randomUUID } from 'node:crypto';
import { basename } from 'node:path';

export const SORT_MODES = ['Name', 'Recently Opened', 'Recently Updated', 'Type', 'Custom'] as const;
export type SortMode = (typeof SORT_MODES)[number];

export const PROJECT_TYPES = ['typescript', 'javascript', 'java', 'swift', 'rust', 'go', 'elixir', 'godot',
  'csharp', 'python', 'php', 'ruby', 'folder'] as const;
export type ProjectType = (typeof PROJECT_TYPES)[number];

export const TYPE_LABEL: Record<ProjectType, string> = {
  typescript: 'TS', javascript: 'JS', java: 'Java', swift: 'Swift', rust: 'RS', go: 'Go', elixir: 'Ex',
  godot: 'Godot', csharp: 'C#', python: 'Py', php: 'PHP', ruby: 'Rb', folder: '',
};

/** Dates are ISO-8601 strings without fractional seconds, as Swift's `.iso8601` strategy reads and writes them. */
export interface Project {
  id: string;
  path: string;
  customName?: string;
  isFavorite: boolean;
  lastOpened?: string;
  lastCommit?: string;
  hidden?: boolean;
  type: ProjectType;
  [macOSOnly: string]: unknown; // iconFile, autoUpdateOff: kept so the file stays interchangeable
}

export interface ProjectGroup {
  id: string;
  name: string;
  parentID?: string;
  collapsed: boolean;
  hidden?: boolean;
  sort: SortMode;
  projects: Project[];
}

export interface Library {
  groups: ProjectGroup[];
  favoritesSort: SortMode;
  favoriteOrder: string[];
  favoritesCollapsed: boolean;
  defaultSort: SortMode;
  groupsSort: SortMode;
  showHidden: boolean;
  [macOSOnly: string]: unknown; // theme, shortcuts, autoUpdate*, ...: written back unchanged
}

/** Every key the Swift `Library` writes, with its default, so a file saved here also loads in the app. */
const LIBRARY_DEFAULTS = {
  groups: [], favoritesSort: 'Name', favoriteOrder: [], favoritesCollapsed: false, listView: false, listColumns: 1,
  tileSize: 'Medium', theme: 'Glass', appearance: 'System', editorBundleID: 'com.microsoft.VSCode', pullRebase: false,
  refreshGitOnLaunch: true, defaultSort: 'Name', groupsSort: 'Name', showHidden: false, shortcuts: {},
  autoUpdateEnabled: true, autoUpdateMinutes: 15, autoUpdatePull: true,
};

export const emptyLibrary = (): Library => decodeLibrary({});
export const newID = (): string => randomUUID().toUpperCase(); // Foundation writes UUIDs upper-case
export const isoNow = (): string => new Date().toISOString().replace(/\.\d+Z$/, 'Z');

const sortOr = (v: unknown, d: SortMode): SortMode => (SORT_MODES as readonly unknown[]).includes(v) ? v as SortMode : d;
const obj = (v: unknown, what: string): Record<string, unknown> => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Error(`${what} is not an object`);
  return v as Record<string, unknown>;
};
const arr = (v: unknown, what: string): unknown[] => {
  if (v === undefined) return [];
  if (!Array.isArray(v)) throw new Error(`${what} is not an array`);
  return v;
};

/** Missing keys fall back to defaults like the Swift decoder; wrong shapes throw so the caller can move the file aside. */
export function decodeLibrary(raw: unknown): Library {
  const r = obj(raw, 'library');
  const groups = arr(r.groups, 'groups').map(gr => {
    const g = obj(gr, 'group');
    return {
      ...g,
      id: typeof g.id === 'string' ? g.id : newID(),
      name: typeof g.name === 'string' ? g.name : '',
      collapsed: g.collapsed === true,
      sort: sortOr(g.sort, 'Name'),
      projects: arr(g.projects, 'projects').map(pr => {
        const p = obj(pr, 'project');
        if (typeof p.path !== 'string') throw new Error('project without path');
        return {
          ...p,
          id: typeof p.id === 'string' ? p.id : newID(),
          path: p.path,
          isFavorite: p.isFavorite === true,
          type: (PROJECT_TYPES as readonly unknown[]).includes(p.type) ? p.type as ProjectType : 'folder',
        };
      }),
    } as ProjectGroup;
  });
  return {
    ...LIBRARY_DEFAULTS,
    ...r,
    groups,
    favoritesSort: sortOr(r.favoritesSort, 'Name'),
    favoriteOrder: arr(r.favoriteOrder, 'favoriteOrder').filter((x): x is string => typeof x === 'string'),
    favoritesCollapsed: r.favoritesCollapsed === true,
    defaultSort: sortOr(r.defaultSort, 'Name'),
    groupsSort: sortOr(r.groupsSort, 'Name'),
    showHidden: r.showHidden === true,
  };
}

/** Marker files in the folder's top level; order matters, more specific markers win. */
export function detectType(files: string[]): ProjectType {
  const has = (...names: string[]) => files.some(f => names.includes(f));
  const ext = (suffix: string) => files.some(f => f.endsWith(suffix));
  if (has('tsconfig.json')) return 'typescript';
  if (has('pom.xml', 'build.gradle', 'build.gradle.kts', 'settings.gradle')) return 'java';
  if (has('Package.swift') || ext('.xcodeproj')) return 'swift';
  if (has('Cargo.toml')) return 'rust';
  if (has('go.mod')) return 'go';
  if (has('mix.exs')) return 'elixir';
  if (has('project.godot')) return 'godot';
  if (ext('.csproj') || ext('.sln')) return 'csharp';
  if (has('pyproject.toml', 'requirements.txt', 'setup.py')) return 'python';
  if (has('composer.json')) return 'php';
  if (has('Gemfile')) return 'ruby';
  if (has('package.json')) return 'javascript';
  return 'folder';
}

export const projectName = (p: Project): string => p.customName || basename(p.path);

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }); // ~ localizedStandardCompare
const byName = (a: Project, b: Project) => collator.compare(projectName(a), projectName(b));
const byGroupName = (a: ProjectGroup, b: ProjectGroup) => collator.compare(a.name, b.name);
const time = (d?: string) => (d ? Date.parse(d) : NaN) || -Infinity;

/** `Custom` keeps the given order. */
export function sorted(projects: Project[], sort: SortMode): Project[] {
  const out = [...projects];
  switch (sort) {
    case 'Custom': return out;
    case 'Name': return out.sort(byName);
    case 'Recently Opened': return out.sort((a, b) => time(b.lastOpened) - time(a.lastOpened));
    case 'Recently Updated': return out.sort((a, b) => time(b.lastCommit) - time(a.lastCommit));
    // Grouped by type (alphabetical, plain folders last), by name within a type.
    case 'Type': return out.sort((a, b) => {
      const fa = a.type === 'folder' ? 1 : 0, fb = b.type === 'folder' ? 1 : 0;
      return fa - fb || (a.type < b.type ? -1 : a.type > b.type ? 1 : 0) || byName(a, b);
    });
  }
}

/** Moves `id` in front of `target` (or to the end). Moving forward lands after the target, so the last slot is reachable. */
export function reinsert(ids: string[], id: string, target?: string): string[] {
  const from = ids.indexOf(id), to = target === undefined ? -1 : ids.indexOf(target);
  const out = ids.filter(x => x !== id);
  let idx = target === undefined ? -1 : out.indexOf(target);
  if (idx < 0) idx = out.length;
  else if (from >= 0 && to >= 0 && from < to) idx += 1;
  out.splice(idx, 0, id);
  return out;
}

export const displayed = (g: ProjectGroup): Project[] => sorted(g.projects, g.sort);
export const allProjects = (lib: Library): Project[] => lib.groups.flatMap(g => g.projects);
export const findProject = (lib: Library, id: string) => allProjects(lib).find(p => p.id === id);
export const findGroup = (lib: Library, id: string) => lib.groups.find(g => g.id === id);
export const groupOf = (lib: Library, projectID: string) => lib.groups.find(g => g.projects.some(p => p.id === projectID));

export function favorites(lib: Library): Project[] {
  const favs = allProjects(lib).filter(p => p.isFavorite);
  if (lib.favoritesSort !== 'Custom') return sorted(favs, lib.favoritesSort);
  // Favorites missing from favoriteOrder go last, by name.
  const rank = new Map<string, number>();
  lib.favoriteOrder.forEach((id, i) => { if (!rank.has(id)) rank.set(id, i); });
  const r = (p: Project) => rank.get(p.id) ?? Infinity;
  return favs.sort(byName).sort((a, b) => r(a) === r(b) ? 0 : r(a) < r(b) ? -1 : 1);
}

/** Marks the project as favorite, puts it before `target` and switches Favorites to custom order. */
export function moveFavorite(lib: Library, id: string, target?: string): void {
  const p = findProject(lib, id);
  if (id === target || !p) return;
  lib.favoriteOrder = reinsert(favorites(lib).map(f => f.id), id, target);
  lib.favoritesSort = 'Custom';
  p.isFavorite = true;
}

/** Projects of a group and all its subgroups. */
function projectsUnder(lib: Library, id: string): Project[] {
  return [...(findGroup(lib, id)?.projects ?? []),
    ...lib.groups.filter(g => g.parentID === id).flatMap(g => projectsUnder(lib, g.id))];
}

/** Subgroups in the order the parent's sort gives (top level: `groupsSort`). Recently opened/updated use the
 *  newest project anywhere inside a group; `Custom` is the array order. */
export function children(lib: Library, parentID?: string): ProjectGroup[] {
  const c = lib.groups.filter(g => g.parentID === parentID);
  const mode = (parentID !== undefined && findGroup(lib, parentID)?.sort) || lib.groupsSort;
  const newest = (date: (p: Project) => string | undefined) => {
    const key = new Map(c.map(g => [g.id, Math.max(-Infinity, ...projectsUnder(lib, g.id).map(p => time(date(p))))]));
    return c.sort((a, b) => key.get(b.id)! - key.get(a.id)! || byGroupName(a, b));
  };
  switch (mode) {
    case 'Custom': return c;
    case 'Recently Opened': return newest(p => p.lastOpened);
    case 'Recently Updated': return newest(p => p.lastCommit);
    default: return c.sort(byGroupName);
  }
}

export const visible = (lib: Library, projects: Project[]) => lib.showHidden ? projects : projects.filter(p => !p.hidden);
export const visibleChildren = (lib: Library, parentID?: string) =>
  children(lib, parentID).filter(g => lib.showHidden || !g.hidden);
export const hasHidden = (lib: Library) => lib.groups.some(g => g.hidden || g.projects.some(p => p.hidden));

/** The group itself plus everything nested below it. */
export const subtree = (lib: Library, id: string): string[] =>
  [id, ...children(lib, id).flatMap(g => subtree(lib, g.id))];

/** "Work/Client/Team" */
export function groupPath(lib: Library, id: string): string {
  const g = findGroup(lib, id);
  if (!g) return '';
  return g.parentID ? `${groupPath(lib, g.parentID)}/${g.name}` : g.name;
}

/** Removes the group with all subgroups (folders on disk are untouched). */
export function removeGroup(lib: Library, id: string): void {
  const ids = new Set(subtree(lib, id));
  lib.groups = lib.groups.filter(g => !ids.has(g.id));
}

export function addGroup(lib: Library, name: string, parentID?: string): ProjectGroup {
  const g: ProjectGroup = { id: newID(), name, collapsed: false, sort: lib.defaultSort, projects: [] };
  if (parentID) g.parentID = parentID;
  lib.groups.push(g);
  return g;
}

export function removeProject(lib: Library, id: string): void {
  for (const g of lib.groups) g.projects = g.projects.filter(p => p.id !== id);
}

/** Moves a project (from any group) into `groupID`, before `target` or at the end.
 *  The destination switches to custom sorting, keeping the order the user currently sees. */
export function move(lib: Library, id: string, groupID: string, target?: string): void {
  const p = findProject(lib, id), g = findGroup(lib, groupID);
  if (id === target || !p || !g) return;
  const shown = displayed(g);
  const byID = new Map([...shown, p].map(x => [x.id, x]));
  const order = reinsert(shown.map(x => x.id), id, target);
  removeProject(lib, id);
  g.projects = order.map(x => byID.get(x)!);
  g.sort = 'Custom';
}

/** Tree of what the panel shows, in display order, hidden items filtered unless `showHidden`. */
export interface GroupNode { group: ProjectGroup; depth: number; projects: Project[]; children: GroupNode[] }
export function tree(lib: Library, parentID?: string, depth = 0): GroupNode[] {
  return visibleChildren(lib, parentID).map(group => ({
    group, depth, projects: visible(lib, displayed(group)), children: tree(lib, group.id, depth + 1),
  }));
}
