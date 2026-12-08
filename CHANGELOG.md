# Changelog

## 0.3.1

- **Pull** no longer fails when a branch has no upstream or its upstream branch was deleted on the remote (merged pull request); there is simply nothing to pull.
- **Pull** with `codewharf.pullRebase` stashes uncommitted changes and reapplies them afterwards instead of refusing to start. If they do not reapply cleanly, CodeWharf says so and they stay in the stash.

## 0.3.0

- New command **CodeWharf: Open Project…**: search all projects by name, group or path and open one without the tab. Favorites and recently opened come first; bind it to a key for quick access.
- Tiles show the current branch, a ● for uncommitted changes and ↑N for local commits that are not pushed yet.
- Project menu: **Open in Terminal** and **Reveal in Finder/Explorer**.
- The start page no longer opens in windows that already have files open.
- Fetch never opens Git Credential Manager sign-in dialogs; it fails with a message instead.

## 0.2.0

- New setting `codewharf.tileSize` (`tiny`, `small`, `medium`, `large`) to make tiles and type icons smaller or larger.
- The commit line on a tile wraps instead of overflowing on narrow tiles.

## 0.1.0

First version.

- CodeWharf tab with Favorites and nested groups; tiles with coloured type icons, last commit and ↓N new commits on the remote.
- One click opens a project (Cmd/Ctrl+click in a new window); opens by itself in new empty windows like a start page.
- Pull per project and Fetch All with progress.
- Groups: new, subgroup, rename, delete, collapse, hide. Projects: add (with repo search), rename, favorite, move, hide, remove.
- Sorting per group and for Favorites: Name, Recently Opened, Recently Updated, Type, Custom.
- Commands for opening, new group, add projects, fetch all, show hidden and importing the macOS app's library.
- `library.json` in the same format as the CodeWharf macOS app.
- Keyboard and screen reader friendly; follows the VS Code theme, including high contrast and reduced motion.
