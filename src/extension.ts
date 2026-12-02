import * as vscode from 'vscode';
import { existsSync, promises as fs } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import * as L from './library';
import * as git from './git';
import { loadLibrary, readLibrary, saveLibrary } from './storage';

type Status = git.GitInfo & git.BranchInfo;

let file: string;
let lib: L.Library;
let panel: vscode.WebviewPanel | undefined;
let extensionUri: vscode.Uri;
const status = new Map<string, Status>();
const pulling = new Set<string>();
let fetching = false;
const cfg = () => vscode.workspace.getConfiguration('codewharf');

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  extensionUri = context.extensionUri;
  file = vscode.Uri.joinPath(context.globalStorageUri, 'library.json').fsPath;
  lib = await loadLibrary(file);
  const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 0);
  item.text = '$(rocket) CodeWharf';
  item.tooltip = 'Open CodeWharf';
  item.command = 'codewharf.open';
  item.show();
  context.subscriptions.push(item,
    vscode.commands.registerCommand('codewharf.open', openPanel),
    vscode.commands.registerCommand('codewharf.openProject', () => guard(quickOpen)),
    vscode.commands.registerCommand('codewharf.fetchAll', () => guard(fetchAll)),
    vscode.commands.registerCommand('codewharf.importFromMac', () => guard(importFromMac)),
    vscode.commands.registerCommand('codewharf.newGroup', () => guard(newGroup)),
    vscode.commands.registerCommand('codewharf.addProjects', () => guard(() => addProjects(undefined))),
    vscode.commands.registerCommand('codewharf.toggleHidden', () => guard(() => mutate(l => { l.showHidden = !l.showHidden; }))),
    vscode.workspace.onDidChangeConfiguration(e => { if (e.affectsConfiguration('codewharf.tileSize')) render(); }));
  const mode = cfg().get<string>('openOnStartup', 'whenNoFolderOpen');
  const emptyWindow = !vscode.workspace.workspaceFolders?.length && !vscode.window.tabGroups.all.some(g => g.tabs.length);
  if (mode === 'always' || (mode === 'whenNoFolderOpen' && emptyWindow)) openPanel();
}

export function deactivate(): void {}

async function guard(fn: () => Promise<unknown>): Promise<void> {
  try { await fn(); } catch (e) { void vscode.window.showErrorMessage(`CodeWharf: ${e instanceof Error ? e.message : e}`); }
}

// Every change re-reads the file first, so two VS Code windows don't overwrite each other's edits.
let queue: Promise<unknown> = Promise.resolve();
function mutate(fn: (l: L.Library) => L.Library | void): Promise<void> {
  const job = queue.then(async () => {
    const fresh = await loadLibrary(file);
    lib = fn(fresh) ?? fresh;
    await saveLibrary(file, lib);
    render();
  });
  queue = job.catch(() => undefined);
  return job;
}

// ---- Panel ----

function openPanel(): void {
  if (panel) return panel.reveal();
  const media = vscode.Uri.joinPath(extensionUri, 'media');
  panel = vscode.window.createWebviewPanel('codewharf', 'CodeWharf', vscode.ViewColumn.Active,
    { enableScripts: true, localResourceRoots: [media] });
  panel.iconPath = vscode.Uri.joinPath(extensionUri, 'icon.png');
  const w = panel.webview, nonce = L.newID().replace(/-/g, '');
  w.html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${w.cspSource}; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${w.asWebviewUri(vscode.Uri.joinPath(media, 'main.css'))}">
<title>CodeWharf</title></head>
<body><main id="root"></main>
<script nonce="${nonce}" src="${w.asWebviewUri(vscode.Uri.joinPath(media, 'main.js'))}"></script></body></html>`;
  let gitLoaded = false;
  w.onDidReceiveMessage(m => guard(async () => {
    if (m?.type === 'ready') {
      lib = await loadLibrary(file);
      render();
      if (!gitLoaded) { gitLoaded = true; await refreshGit(L.allProjects(lib)); }
    } else await onMessage(m);
  }));
  panel.onDidDispose(() => { panel = undefined; });
}

function render(): void {
  if (!panel) return;
  const proj = (p: L.Project) => ({
    id: p.id, name: L.projectName(p), path: p.path, type: p.type, label: L.TYPE_LABEL[p.type], favorite: p.isFavorite,
    hidden: !!p.hidden, git: status.get(p.id), pulling: pulling.has(p.id),
  });
  const node = (n: L.GroupNode): unknown => ({
    id: n.group.id, name: n.group.name, depth: n.depth, sort: n.group.sort, collapsed: n.group.collapsed,
    hidden: !!n.group.hidden, projects: n.projects.map(proj), children: n.children.map(node),
  });
  void panel.webview.postMessage({
    type: 'state',
    state: {
      tileSize: cfg().get<string>('tileSize', 'medium'), showHidden: lib.showHidden, hasHidden: L.hasHidden(lib), fetching,
      favorites: { sort: lib.favoritesSort, collapsed: lib.favoritesCollapsed, projects: L.visible(lib, L.favorites(lib)).map(proj) },
      groups: L.tree(lib).map(node),
    },
  });
}

type Msg = { type: string; id?: string; section?: string; newWindow?: boolean };

async function onMessage(m: Msg): Promise<void> {
  const id = m.id ?? '';
  switch (m.type) {
    case 'open': return openProject(id, !!m.newWindow);
    case 'pull': return pullProject(id);
    case 'projectMenu': return projectMenu(id, m.section === 'favorites');
    case 'groupMenu': return groupMenu(id);
    case 'addProjects': return addProjects(m.id);
    case 'newGroup': await newGroup(); return;
    case 'fetchAll': return fetchAll();
    case 'toggleHidden': return mutate(l => { l.showHidden = !l.showHidden; });
    case 'toggle': return mutate(l => {
      if (id === 'favorites') l.favoritesCollapsed = !l.favoritesCollapsed;
      else { const g = L.findGroup(l, id); if (g) g.collapsed = !g.collapsed; }
    });
    case 'sort': {
      const current = id === 'favorites' ? lib.favoritesSort : L.findGroup(lib, id)?.sort;
      const pick = await vscode.window.showQuickPick(
        L.SORT_MODES.map(s => ({ label: s, description: s === current ? 'current' : undefined })),
        { title: 'Sort by', placeHolder: 'Subgroups follow the same order, using the newest project inside' });
      if (!pick) return;
      const sort = pick.label as L.SortMode;
      return mutate(l => {
        if (id === 'favorites') l.favoritesSort = sort;
        else { const g = L.findGroup(l, id); if (g) g.sort = sort; }
      });
    }
  }
}

// ---- Projects ----

async function openProject(id: string, newWindow: boolean): Promise<void> {
  const p = L.findProject(lib, id);
  if (!p) return;
  if (!existsSync(p.path)) throw new Error(`Folder not found: ${p.path}`);
  const mode = cfg().get<string>('openInNewWindow', 'auto');
  const hasFolder = !!vscode.workspace.workspaceFolders?.length || !!vscode.workspace.workspaceFile;
  const forceNewWindow = newWindow || mode === 'always' || (mode === 'auto' && hasFolder);
  await mutate(l => { const q = L.findProject(l, id); if (q) q.lastOpened = L.isoNow(); });
  await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(p.path), { forceNewWindow });
}

async function pullProject(id: string): Promise<void> {
  const p = L.findProject(lib, id);
  if (!p || pulling.has(id)) return;
  pulling.add(id);
  render();
  try {
      await git.pull(p.path, cfg().get<boolean>('pullRebase', false));
    } catch (e) {
      void vscode.window.showErrorMessage(`Pull failed for ${L.projectName(p)}: ${e instanceof Error ? e.message : e}`);
    } finally {
      pulling.delete(id);
      await refreshGit([p]);
    }
  }
  
  async function projectMenu(id: string, inFavorites: boolean): Promise<void> {
    const p = L.findProject(lib, id), g = L.groupOf(lib, id);
    if (!p || !g) return;
    const list = (inFavorites ? L.visible(lib, L.favorites(lib)) : L.visible(lib, L.displayed(g))).map(x => x.id);
    const i = list.indexOf(id);
    const items: { label: string; run: () => Promise<void> }[] = [
      { label: 'Open in New Window', run: () => openProject(id, true) },
      { label: p.isFavorite ? 'Remove from Favorites' : 'Add to Favorites',
        run: () => mutate(l => { const q = L.findProject(l, id); if (q) q.isFavorite = !q.isFavorite; }) },
      { label: 'Rename…', run: async () => {
        const name = await vscode.window.showInputBox({ title: 'Rename project', value: p.customName ?? '',
          prompt: 'Leave empty to use the folder name', placeHolder: basename(p.path) });
        if (name === undefined) return;
        return mutate(l => { const q = L.findProject(l, id); if (q) { if (name.trim()) q.customName = name.trim(); else delete q.customName; } });
      } },
    ];
    // Earlier lands before the previous tile; later lands after the next one (reinsert moves forward past its target).
    const moveTo = (target: string) => mutate(l => {
      if (inFavorites) L.moveFavorite(l, id, target);
      else { const lg = L.groupOf(l, id); if (lg) L.move(l, id, lg.id, target); }
    });
    if (i > 0) items.push({ label: 'Move Earlier', run: () => moveTo(list[i - 1]) });
    if (i >= 0 && i < list.length - 1) items.push({ label: 'Move Later', run: () => moveTo(list[i + 1]) });
    items.push(
      { label: 'Move to Group…', run: async () => {
        const target = await pickGroup('Move to group', g.id);
        if (target) return mutate(l => L.move(l, id, target));
      } },
      { label: p.hidden ? 'Unhide' : 'Hide',
        run: () => mutate(l => { const q = L.findProject(l, id); if (q) { if (q.hidden) delete q.hidden; else q.hidden = true; } }) });
    items.push(
      { label: 'Open in Terminal', run: async () => {
        if (!existsSync(p.path)) throw new Error(`Folder not found: ${p.path}`);
        vscode.window.createTerminal({ cwd: p.path, name: L.projectName(p) }).show();
      } },
      { label: process.platform === 'darwin' ? 'Reveal in Finder' : 'Reveal in File Explorer',
        run: async () => { await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(p.path)); } });
    if (status.has(id)) items.push({ label: 'Pull', run: () => pullProject(id) });
    items.push({ label: 'Remove from CodeWharf', run: () => mutate(l => L.removeProject(l, id)) });
    const pick = await vscode.window.showQuickPick(items, { title: L.projectName(p), placeHolder: p.path });
    await pick?.run();
  }
  
  /** Searchable list of all projects: favorites first, then most recently opened. */
  async function quickOpen(): Promise<void> {
    lib = await loadLibrary(file);
    const t = (s?: string) => (s ? Date.parse(s) || 0 : 0);
    const items = L.allProjects(lib)
      .sort((a, b) => Number(b.isFavorite) - Number(a.isFavorite) || t(b.lastOpened) - t(a.lastOpened))
      .map(p => {
        const g = L.groupOf(lib, p.id), st = status.get(p.id);
        return { id: p.id, label: `${p.isFavorite ? '$(star-full) ' : ''}${L.projectName(p)}`,
          description: [g && L.groupPath(lib, g.id), st?.branch && `$(git-branch) ${st.branch}`].filter(Boolean).join('  '),
          detail: p.path };
      });
    if (items.length === 0) { void vscode.window.showInformationMessage('No projects yet. Add some in the CodeWharf tab.'); return; }
    const pick = await vscode.window.showQuickPick(items,
      { title: 'Open Project', placeHolder: 'Search by name, group or path', matchOnDescription: true, matchOnDetail: true });
    if (pick) await openProject(pick.id, false);
  }

  /** Asks for a group; `exclude` is left out of the list. */
  async function pickGroup(title: string, exclude?: string): Promise<string | undefined> {
    const items = lib.groups.filter(g => g.id !== exclude)
      .map(g => ({ label: L.groupPath(lib, g.id), id: g.id }))
      .sort((a, b) => a.label.localeCompare(b.label));
    if (items.length === 0) { void vscode.window.showInformationMessage('Create a group first.'); return; }
    return (await vscode.window.showQuickPick(items, { title }))?.id;
  }
  
  async function addProjects(groupID?: string): Promise<void> {
    if (!groupID) {
      groupID = lib.groups.length === 0 ? await newGroup()
        : lib.groups.length === 1 ? lib.groups[0].id : await pickGroup('Add projects to group');
      if (!groupID) return;
    }
    const uris = await vscode.window.showOpenDialog({ canSelectFolders: true, canSelectFiles: false, canSelectMany: true,
      openLabel: 'Add', title: `Add projects to ${L.groupPath(lib, groupID)}` });
    if (!uris?.length) return;
    const known = new Set(L.allProjects(lib).map(p => p.path));
    const direct: string[] = [], found: string[] = [];
    for (const u of uris) {
      const subs = git.isRepo(u.fsPath) ? [] : await git.subprojects(u.fsPath);
      if (subs.length === 0) direct.push(u.fsPath);
      else found.push(...subs.filter(s => !known.has(s)));
    }
    let paths = direct.filter(p => !known.has(p));
    if (found.length) {
      const picks = await vscode.window.showQuickPick(found.map(s => ({ label: basename(s), description: s, picked: true })),
        { canPickMany: true, title: 'Git repositories found', placeHolder: 'Choose which repositories to add' });
      if (!picks) return;
      paths.push(...picks.map(x => x.description));
    }
    paths = [...new Set(paths)];
    if (paths.length === 0) {
      if (found.length === 0) void vscode.window.showInformationMessage('Those projects are already in CodeWharf.');
      return;
    }
    const projects: L.Project[] = await Promise.all(paths.map(async path => ({
      id: L.newID(), path, isFavorite: false, type: L.detectType(await fs.readdir(path).catch(() => [])),
    })));
    const gid = groupID;
    await mutate(l => {
      const g = L.findGroup(l, gid);
      const have = new Set(L.allProjects(l).map(p => p.path));
      g?.projects.push(...projects.filter(p => !have.has(p.path)));
    });
    await refreshGit(projects);
  }
  
  // ---- Groups ----
  
  async function newGroup(parentID?: string): Promise<string | undefined> {
    const name = (await vscode.window.showInputBox({ title: parentID ? 'New subgroup' : 'New group',
      prompt: parentID ? `Inside ${L.groupPath(lib, parentID)}` : undefined, placeHolder: 'e.g. Work' }))?.trim();
    if (!name) return;
    let id: string | undefined;
    await mutate(l => { id = L.addGroup(l, name, parentID && L.findGroup(l, parentID) ? parentID : undefined).id; });
    return id;
  }
  
  async function groupMenu(id: string): Promise<void> {
    const g = L.findGroup(lib, id);
    if (!g) return;
    const items: { label: string; run: () => Promise<unknown> }[] = [
      { label: 'Add Projects…', run: () => addProjects(id) },
      { label: 'New Subgroup…', run: () => newGroup(id) },
      { label: 'Rename…', run: async () => {
        const name = (await vscode.window.showInputBox({ title: 'Rename group', value: g.name }))?.trim();
        if (name) return mutate(l => { const q = L.findGroup(l, id); if (q) q.name = name; });
      } },
      { label: g.hidden ? 'Unhide' : 'Hide',
        run: () => mutate(l => { const q = L.findGroup(l, id); if (q) { if (q.hidden) delete q.hidden; else q.hidden = true; } }) },
      { label: 'Delete…', run: async () => {
        const subs = L.subtree(lib, id).length - 1;
        const ok = await vscode.window.showWarningMessage(`Delete group "${g.name}"${subs ? ` and its ${subs} subgroup(s)` : ''}?`,
          { modal: true, detail: 'Its projects are removed from CodeWharf. Folders on disk are not touched.' }, 'Delete');
        if (ok === 'Delete') return mutate(l => L.removeGroup(l, id));
      } },
    ];
    const pick = await vscode.window.showQuickPick(items, { title: L.groupPath(lib, id) });
    await pick?.run();
  }
  
  // ---- Git ----
  
  const iso = (sec: number) => new Date(sec * 1000).toISOString().replace(/\.\d+Z$/, 'Z');
  
  /** Reads last commit and ↓N (no network) and caches the commit date for "Recently Updated". */
  async function refreshGit(projects: L.Project[]): Promise<void> {
    const dates = new Map<string, string>();
    await git.pool(projects, 6, async p => {
      const info = await git.lastCommit(p.path);
      if (!info) { status.delete(p.id); return; }
      status.set(p.id, { ...info, ...(await git.branchStatus(p.path) ?? { dirty: false }) });
      if (p.lastCommit !== iso(info.date)) dates.set(p.id, iso(info.date));
    });
    if (dates.size === 0) return render();
    await mutate(l => { for (const p of L.allProjects(l)) if (dates.has(p.id)) p.lastCommit = dates.get(p.id); });
  }
  
  async function fetchAll(): Promise<void> {
    const repos = L.allProjects(lib).filter(p => git.isRepo(p.path));
    const failed: string[] = [];
    if (fetching) return;
    fetching = true;
    render();
    try {
    await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'CodeWharf: Fetching' },
      async progress => {
        let done = 0;
        await git.pool(repos, 6, async p => {
          try { await git.fetch(p.path); } catch (e) { failed.push(`${L.projectName(p)}: ${e instanceof Error ? e.message : e}`); }
          progress.report({ increment: 100 / repos.length, message: `${++done}/${repos.length}` });
        });
      });
  } finally { fetching = false; }
  await refreshGit(L.allProjects(lib));
  if (failed.length) void vscode.window.showErrorMessage(`Fetch failed for ${failed.length} project(s). ${failed.join(' | ')}`);
}

// ---- Import ----

async function importFromMac(): Promise<void> {
  const src = join(homedir(), 'Library', 'Application Support', 'CodeWharf', 'library.json');
  if (process.platform !== 'darwin' || !existsSync(src)) {
    void vscode.window.showInformationMessage('No CodeWharf macOS library found.');
    return;
  }
  const ok = await vscode.window.showWarningMessage('Import the library from the CodeWharf macOS app?',
    { modal: true, detail: 'This replaces all groups and projects in the extension. The app\'s file is not changed.' }, 'Import');
  if (ok !== 'Import') return;
  const imported = await readLibrary(src); // throws on an unreadable file; the app's file is never renamed
  status.clear();
  await mutate(() => imported);
  await refreshGit(L.allProjects(lib));
  void vscode.window.showInformationMessage(`Imported ${L.allProjects(lib).length} projects in ${lib.groups.length} groups.`);
}
