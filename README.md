# CodeWharf for VS Code

All your local projects in one VS Code tab: nested groups, favorites, the git status of every project, one-click pull, and one click opens a project.

![The CodeWharf tab: Favorites on top, then nested groups (Work › Platform) with a tile per project showing a coloured type icon, the last commit, ↓N new commits and a Pull button.](docs/panel-dark.png)

This is the VS Code version of [CodeWharf](https://github.com/JonasTebben/codewharf), a native macOS launcher. It uses the same `library.json` format, so you can move your library between the two.

## Install

Download `codewharf-0.2.0.vsix` from the [latest release](https://github.com/JonasTebben/codewharf-vscode/releases/latest), then in VS Code run **Extensions: Install from VSIX…** and pick the file (or `code --install-extension codewharf-0.2.0.vsix`).

## Getting started

1. Open a new window without a folder (or run **CodeWharf: Open Project Launcher**, or click **CodeWharf** in the status bar).
2. Click **New Group**, then **Add Projects** and pick one or more folders. Picking a folder that is not a git repo finds the repos inside it.
3. Click a project to open it. **Cmd+click** (macOS) or **Ctrl+click** opens it in a new window.

On macOS you can instead run **CodeWharf: Import Library from macOS App** to take over the groups and projects from the app.

## Features

### Projects at a glance
- **Favorites** on top, then your **groups, nested as deep as you like** (e.g. `Work/Client/Team`, `Private`). Collapsed groups show how many projects they contain.
- **Project tiles** with a coloured **type icon** (TypeScript, JavaScript, Java, Swift, Rust, Go, Elixir, Godot, C#, Python, PHP, Ruby, plain folder), the name, the **current branch** with a **●** for uncommitted changes, the **last commit** (relative time · short hash · message), **↑N** for local commits not pushed yet and **↓N** when the remote has new commits.

### Open
- **Search**: **CodeWharf: Open Project…** lists all projects in the Command Palette, favorites and recently opened first; type to filter by name, group or path. Bind it to a key in *Keyboard Shortcuts* to open projects without the tab.
- **One click opens the project**: in this window if it has no folder open, otherwise in a new window (`codewharf.openInNewWindow`).
- **Start page**: the tab opens by itself in new empty windows (no folder, no open files) (`codewharf.openOnStartup`).

### Git
- **Pull** per project. It turns blue when new commits are waiting. `--ff-only` by default, so it never creates merge commits; `--rebase` in the settings.
- **Fetch All** (button or command) fetches every project, 6 at a time, with progress, and updates ↓N. It never changes your files.
- Git never asks for passwords (`GIT_TERMINAL_PROMPT=0`); errors are shown as notifications.

### Organize
- **Groups**: new group and subgroup, rename, delete (folders on disk are never touched), collapse (saved).
- **Projects**: add several folders at once, with a **repo search up to 4 levels deep** for folders that are not repos (repos already added are left out); rename (empty = folder name), favorite, open in a terminal, reveal in Finder/Explorer, move earlier/later, move to another group, remove.
- **Hide** groups and projects you rarely need; **Hidden** in the toolbar shows them dimmed, so you can unhide them.
- **Sort** each group and Favorites by name, recently opened, recently updated (last commit), type, or your own order. Subgroups follow their parent's sort, using the newest project inside them.

The **⋯** button on a tile or a group header opens all its actions.

### Accessible and theme-aware
- Every action is a real button (Tab, Enter/Space); groups are headings for screen reader navigation; tiles announce favorite, hidden and ↓N.
- Uses your VS Code theme colours, including high-contrast themes; animations are off with *reduce motion*.
- Loads nothing from the network.

## Commands

| Command | What it does |
|---|---|
| **CodeWharf: Open Project Launcher** | Opens the CodeWharf tab (also the **CodeWharf** item in the status bar). |
| **CodeWharf: Open Project…** | Searchable list of all projects; Enter opens the selected one. |
| **CodeWharf: New Group…** | Asks for a name and adds a top-level group. |
| **CodeWharf: Add Projects…** | Picks folders and the group to add them to. |
| **CodeWharf: Fetch All Projects** | Runs `git fetch` in every project and updates ↓N. |
| **CodeWharf: Show/Hide Hidden Groups and Projects** | Toggles whether hidden items are shown (dimmed). |
| **CodeWharf: Import Library from macOS App** | macOS only: replaces the extension's library with the one from the CodeWharf app, after a confirmation. |

## Settings

| Setting | Default | |
|---|---|---|
| `codewharf.openOnStartup` | `whenNoFolderOpen` | `whenNoFolderOpen` (like a start page, skipped when a file is open), `always` or `never`. |
| `codewharf.openInNewWindow` | `auto` | `auto` (reuse an empty window), `always` or `never`. Cmd/Ctrl+click always opens a new window. |
| `codewharf.pullRebase` | `false` | Pull with `--rebase` instead of `--ff-only`. |
| `codewharf.tileSize` | `medium` | Size of the tiles and type icons: `tiny`, `small`, `medium` or `large`. |

## Data

The library lives in `library.json` in the extension's global storage folder, in the same JSON format as the macOS app (`~/Library/Application Support/CodeWharf/library.json`). Settings that only the app uses (theme, tile size, shortcuts, …) are kept unchanged when the extension saves. The import copies the app's file; the extension never writes to the app's file.

If `library.json` can't be read, it is renamed to `library.json.broken-<timestamp>` and CodeWharf starts empty, so the old file is never overwritten.

No telemetry. The only commands CodeWharf runs are `git log`, `git rev-list`, `git fetch` and `git pull` in the folders you add.

## Differences to the macOS app

Not included: drag & drop (use *Move Earlier/Later* and *Move to Group…*), custom icons, list view, themes, auto-update, per-project editor choice, creating subgroups from folder structure when adding, and reordering groups.

## Development

```sh
npm install
npm run compile   # TypeScript to out/
npm test          # node:test for the logic in src/library.ts, src/storage.ts, src/git.ts
npm run package         # build codewharf-<version>.vsix
npm run install-local   # build the .vsix and install it into VS Code (needs `code` in PATH)
npm run publish-marketplace   # test, then publish the version in package.json (needs `npx vsce login JonasTebben` once)
```

To try it without installing, run `code --extensionDevelopmentPath=.`.

## License

[MIT](LICENSE)
