// Git commands, ported from the macOS app's LauncherCore/Git.swift. No `vscode` import.
import { execFile } from 'node:child_process';
import { existsSync, promises as fs } from 'node:fs';
import { join } from 'node:path';

export interface GitInfo { date: number; hash: string; subject: string } // date: seconds since 1970

/** Parses `git log -1 --format=%ct%x09%h%x09%s`. */
export function parseLog(output: string): GitInfo | undefined {
  const t = output.trim(), i = t.indexOf('\t');
  if (i < 0) return undefined;
  const date = Number(t.slice(0, i));
  if (!t.slice(0, i) || !Number.isFinite(date)) return undefined;
  const rest = t.slice(i + 1), j = rest.indexOf('\t');
  return j < 0 ? { date, hash: rest, subject: '' } : { date, hash: rest.slice(0, j), subject: rest.slice(j + 1) };
}

/** Resolves with exit status and combined output; never prompts for credentials. */
export function run(args: string[], cwd: string): Promise<{ status: number; output: string }> {
  return new Promise(resolve => {
    execFile('git', ['-C', cwd, ...args],
      // GCM_INTERACTIVE: Git Credential Manager opens GUI sign-in dialogs otherwise
      // LANGUAGE: pull() matches an English message, and the PATH git may be localized
      { env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', LANGUAGE: 'en' }, timeout: 120_000, maxBuffer: 4 << 20 },
      (err, stdout, stderr) => resolve({
        status: err ? (typeof err.code === 'number' ? err.code : 1) : 0,
        output: (stdout + stderr).trim() || (err?.message ?? ''),
      }));
  });
}

/** undefined when the folder is not a git repo or has no commits. */
export async function lastCommit(path: string): Promise<GitInfo | undefined> {
  const r = await run(['log', '-1', '--format=%ct%x09%h%x09%s'], path);
  return r.status === 0 ? parseLog(r.output) : undefined;
}

export interface BranchInfo { branch?: string; ahead?: number; behind?: number; dirty: boolean }

/** Parses `git status --porcelain=v2 --branch`. branch is undefined when detached; ahead/behind without an upstream. */
export function parseStatus(output: string): BranchInfo {
  const out: BranchInfo = { dirty: false };
  for (const line of output.split('\n')) {
    if (line.startsWith('# branch.head ')) { const b = line.slice(14).trim(); if (b !== '(detached)') out.branch = b; }
    else if (line.startsWith('# branch.ab ')) {
      const m = /^\+(\d+) -(\d+)$/.exec(line.slice(12).trim());
      if (m) { out.ahead = Number(m[1]); out.behind = Number(m[2]); }
    } else if (line.trim() && !line.startsWith('#')) out.dirty = true;
  }
  return out;
}

/** Branch, ↑/↓ against the upstream (no network) and uncommitted changes; undefined when git fails. */
export async function branchStatus(path: string): Promise<BranchInfo | undefined> {
  // --no-optional-locks: don't take index.lock while an open editor runs git in the same repo
  const r = await run(['--no-optional-locks', 'status', '--porcelain=v2', '--branch'], path);
  return r.status === 0 ? parseStatus(r.output) : undefined;
}

async function mustSucceed(args: string[], path: string): Promise<void> {
  const r = await run(args, path);
  if (r.status !== 0) throw new Error(r.output || `git ${args[0]} failed`);
}

/** Fast-forward only by default, so a one-click pull never creates merge commits. Throws git's message. */
export async function pull(path: string, rebase: boolean): Promise<void> {
  // No upstream: nothing to pull, and git would fail with "no tracking information".
  if ((await run(['rev-parse', '--abbrev-ref', '@{u}'], path)).status !== 0) return;
  // Autostash: a rebase refuses to start with uncommitted changes, even ones the pull does not touch.
  const r = await run(['pull', ...(rebase ? ['--rebase', '--autostash'] : ['--ff-only'])], path);
  // Git exits 0 when the stashed changes do not reapply; they stay in the stash, so say so.
  // Unmerged files instead of git's message: the wording differs between git versions.
  if (rebase && r.status === 0 && (await run(['ls-files', '--unmerged'], path)).output) throw new Error(r.output);
  // Upstream branch deleted on the remote (merged PR): nothing to pull either.
  // shortcut: matches git's English message (run() forces LANGUAGE=en), switch to ls-remote if that stops working.
  if (r.status !== 0 && !r.output.includes('no such ref was fetched')) throw new Error(r.output || 'git pull failed');
}
export const fetch = (path: string) => mustSucceed(['fetch', '--quiet'], path);

/** `.git` is a folder in normal clones and a file in worktrees and submodules. */
export const isRepo = (path: string) => existsSync(join(path, '.git'));

/** Git repos below a folder that is not a repo itself, up to `maxDepth` levels, not descending into repos,
 *  hidden folders or node_modules. Empty when `path` is a repo. */
export async function subprojects(path: string, maxDepth = 4): Promise<string[]> {
  if (isRepo(path) || maxDepth <= 0) return [];
  let entries;
  try { entries = await fs.readdir(path, { withFileTypes: true }); } catch { return []; }
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  const dirs = entries.filter(e => e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules')
    .map(e => e.name).sort(collator.compare).map(n => join(path, n));
  const out: string[] = [];
  for (const d of dirs) out.push(...(isRepo(d) ? [d] : await subprojects(d, maxDepth - 1)));
  return out;
}

/** Runs `fn` over `items` with at most `limit` in flight. */
export async function pool<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async () => { while (next < items.length) await fn(items[next++]); };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}
