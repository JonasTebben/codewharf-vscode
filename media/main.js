// @ts-check
// Renders the state the extension posts; every action is a <button> that posts a message back.
/* global acquireVsCodeApi */
// @ts-ignore provided by the webview host
const vscode = acquireVsCodeApi();
const root = /** @type {HTMLElement} */ (document.getElementById('root'));
const post = (/** @type {object} */ msg) => vscode.postMessage(msg);

/** Builds an element; attributes with value undefined/false are left out. */
function el(/** @type {string} */ tag, /** @type {Record<string, any>} */ attrs = {}, /** @type {any[]} */ ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (k === 'onclick') e.addEventListener('click', v);
    else if (k === 'text') e.textContent = v;
    else if (k === 'class') e.className = v;
    else e.setAttribute(k, v === true ? '' : String(v));
  }
  e.append(...kids.filter(k => k !== null && k !== undefined && k !== false));
  return e;
}

// 16px stroke icons (static markup, no user data).
const ICONS = {
  chevron: '<path d="M6 4l4 4-4 4"/>',
  plus: '<path d="M8 3v10M3 8h10"/>',
  more: '<circle cx="3.5" cy="8" r=".9"/><circle cx="8" cy="8" r=".9"/><circle cx="12.5" cy="8" r=".9"/>',
  folderPlus: '<path d="M1.5 4.5v8h13v-7H8L6.5 3.5h-5z"/><path d="M8 7.5v4M6 9.5h4"/>',
  fetch: '<path d="M13 8a5 5 0 1 1-1.5-3.6"/><path d="M13 2.5v3h-3"/>',
  eye: '<path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="2"/>',
  pull: '<path d="M8 2.5v8M4.5 7L8 10.5 11.5 7M3 13.5h10"/>',
  sort: '<path d="M4 3v10M2 11l2 2 2-2M9 4h5M9 8h4M9 12h3"/>',
  folder: '<path d="M1.5 4v9h13V5.5H8L6.5 4h-5z"/>',
  star: '<path d="M8 1.8l1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.6l-3.8 2 .7-4.3-3.1-3 4.3-.6z"/>',
};
function icon(/** @type {keyof typeof ICONS} */ name, cls = '') {
  const span = el('span', { class: `icon ${cls}`, 'aria-hidden': 'true' });
  span.innerHTML = `<svg viewBox="0 0 16 16" width="16" height="16">${ICONS[name]}</svg>`;
  return span;
}

/** Button with an icon; `label` is the accessible name and tooltip, `text` the optional visible text. */
const button = (/** @type {string} */ key, /** @type {string} */ label, /** @type {object} */ msg,
  /** @type {{icon?: keyof typeof ICONS, text?: string, class?: string, [k: string]: any}} */ o = {}) => {
  const { icon: ic, text, ...extra } = o;
  return el('button', { 'data-key': key, 'aria-label': label, title: label, onclick: () => post(msg), ...extra },
    ic ? icon(ic) : null, text ? el('span', { text }) : null);
};

const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
/** @type {[Intl.RelativeTimeFormatUnit, number][]} */
const UNITS = [['year', 31536000], ['month', 2592000], ['week', 604800], ['day', 86400], ['hour', 3600], ['minute', 60]];
function ago(/** @type {number} */ sec) {
  const d = sec - Date.now() / 1000;
  for (const [unit, s] of UNITS) if (Math.abs(d) >= s) return rtf.format(Math.round(d / s), unit);
  return rtf.format(Math.round(d), 'second');
}

function tile(/** @type {any} */ p, /** @type {string} */ section) {
  const k = `${section}:${p.id}`, g = p.git;
  const state = [p.favorite && 'favorite', p.hidden && 'hidden', g?.branch && `on ${g.branch}`, g?.dirty && 'uncommitted changes',
    g?.ahead && `${g.ahead} commits not pushed`, g?.behind && `${g.behind} commits behind`].filter(Boolean).join(', ');
  return el('li', { class: 'tile' + (p.hidden ? ' is-hidden' : '') },
    el('button', {
      class: 'open', 'data-key': `open:${k}`, title: `${p.path}\nCmd/Ctrl+click: open in a new window`,
      'aria-label': `Open ${p.name}${p.label ? `, ${p.label} project` : ''}${state ? `, ${state}` : ''}`,
      onclick: (/** @type {MouseEvent} */ e) => post({ type: 'open', id: p.id, newWindow: e.metaKey || e.ctrlKey }),
    },
    el('span', { class: `type t-${p.type}`, 'aria-hidden': 'true' },
      p.label ? el('span', { text: p.label }) : icon('folder'),
      p.favorite ? icon('star', 'star') : null),
    el('span', { class: 'name', text: p.name })),
    g ? el('div', { class: 'commit', title: `${g.hash} · ${g.subject}` },
      g.branch || g.dirty ? el('div', { class: 'branch' },
        g.dirty ? el('span', { class: 'dirty', title: 'Uncommitted changes', text: '●' }) : null,
        g.branch ? el('span', { class: 'branch-name', title: `Branch ${g.branch}`, text: g.branch }) : null) : null,
      el('div', { class: 'when' },
        el('span', { text: ago(g.date) }), el('span', { class: 'dot', text: '·' }), el('code', { text: g.hash }),
        g.ahead ? el('span', { class: 'ahead', title: `${g.ahead} local commit(s) not pushed yet`, text: `↑${g.ahead}` }) : null,
        g.behind ? el('span', { class: 'behind', title: `${g.behind} new commit(s) on the remote`, text: `↓${g.behind}` }) : null),
      el('div', { class: 'subject', text: g.subject }))
      : el('div', { class: 'commit muted', text: 'No git history' }),
    el('div', { class: 'actions' },
      g ? button(`pull:${k}`, `Pull ${p.name}`, { type: 'pull', id: p.id },
        { icon: 'pull', text: p.pulling ? 'Pulling…' : 'Pull', class: 'pill' + (g.behind ? ' primary' : ''), disabled: p.pulling }) : null),
    button(`more:${k}`, `More actions for ${p.name}`, { type: 'projectMenu', id: p.id, section }, { icon: 'more', class: 'ghost corner' }));
}

/** Heading with a collapse toggle (h2 for top level, deeper levels below; aria-level past h6). */
function heading(/** @type {number} */ level, /** @type {string} */ id, /** @type {string} */ name, /** @type {boolean} */ collapsed, /** @type {number} */ count, hidden = false) {
  return el(`h${Math.min(level, 6)}`, { class: 'title', 'aria-level': level > 6 ? level : undefined },
    el('button', { class: 'toggle', 'data-key': `toggle:${id}`, 'aria-expanded': String(!collapsed), onclick: () => post({ type: 'toggle', id }) },
      icon('chevron', collapsed ? 'chev' : 'chev expanded'),
      el('span', { text: name }),
      hidden ? el('span', { class: 'tag', text: 'hidden' }) : null,
      el('span', { class: 'count', 'aria-label': `${count} projects`, text: String(count) })));
}

const total = (/** @type {any} */ n) => n.projects.length + n.children.reduce((s, c) => s + total(c), 0);

const sortButton = (/** @type {string} */ id, /** @type {string} */ name, /** @type {string} */ sort) =>
  button(`sort:${id}`, `Sort ${name}, currently ${sort}`, { type: 'sort', id }, { icon: 'sort', text: sort, class: 'ghost sort' });

function group(/** @type {any} */ n) {
  return el('section', { class: `group depth-${Math.min(n.depth, 2)}` + (n.hidden ? ' is-hidden' : '') },
    el('div', { class: 'head' },
      heading(n.depth + 2, n.id, n.name, n.collapsed, total(n), n.hidden),
      el('div', { class: 'head-actions' },
        n.collapsed ? null : sortButton(n.id, n.name, n.sort),
        button(`add:${n.id}`, `Add projects to ${n.name}`, { type: 'addProjects', id: n.id }, { icon: 'plus', class: 'ghost' }),
        button(`gmore:${n.id}`, `More actions for group ${n.name}`, { type: 'groupMenu', id: n.id }, { icon: 'more', class: 'ghost' }))),
    n.collapsed ? null : el('div', { class: 'body' },
      n.projects.length ? el('ul', { class: 'tiles' }, ...n.projects.map((/** @type {any} */ p) => tile(p, 'group'))) : null,
      !n.projects.length && !n.children.length
        ? button(`empty:${n.id}`, `Add projects to ${n.name}`, { type: 'addProjects', id: n.id }, { icon: 'folderPlus', text: 'Add projects', class: 'dropzone' })
        : null,
      ...n.children.map(group)));
}

function render(/** @type {any} */ s) {
  document.body.dataset.size = s.tileSize;
  const focused = document.activeElement?.getAttribute('data-key');
  const fav = s.favorites;
  root.replaceChildren(...[
    el('header', { class: 'bar' },
      el('h1', { text: 'CodeWharf' }),
      el('div', { class: 'bar-actions', role: 'toolbar', 'aria-label': 'CodeWharf' },
        button('newGroup', 'New group', { type: 'newGroup' }, { icon: 'folderPlus', text: 'New Group', class: 'ghost' }),
        button('addProjects', 'Add projects', { type: 'addProjects' }, { icon: 'plus', text: 'Add Projects', class: 'ghost' }),
        s.hasHidden || s.showHidden
          ? button('toggleHidden', 'Show hidden groups and projects', { type: 'toggleHidden' },
            { icon: 'eye', text: 'Hidden', class: 'ghost', 'aria-pressed': String(s.showHidden) })
          : null,
        button('fetchAll', 'Fetch all projects (does not change your files)', { type: 'fetchAll' },
          { icon: 'fetch', text: s.fetching ? 'Fetching…' : 'Fetch All', class: 'pill primary' + (s.fetching ? ' busy' : ''), disabled: s.fetching }))),
    fav.projects.length ? el('section', { class: 'group favorites depth-0' },
      el('div', { class: 'head' },
        heading(2, 'favorites', 'Favorites', fav.collapsed, fav.projects.length),
        el('div', { class: 'head-actions' }, fav.collapsed ? null : sortButton('favorites', 'Favorites', fav.sort))),
      fav.collapsed ? null : el('ul', { class: 'tiles' }, ...fav.projects.map((/** @type {any} */ p) => tile(p, 'favorites')))) : null,
    ...s.groups.map(group),
    s.groups.length ? null : el('div', { class: 'welcome' },
      el('p', { text: 'No projects yet. Create a group, then add your project folders.' }),
      button('welcomeGroup', 'New group', { type: 'newGroup' }, { icon: 'folderPlus', text: 'New Group', class: 'pill primary' })),
  ].filter(Boolean));
  if (focused) /** @type {HTMLElement | null} */ (root.querySelector(`[data-key="${CSS.escape(focused)}"]`))?.focus();
}

window.addEventListener('message', e => { if (e.data?.type === 'state') render(e.data.state); });
post({ type: 'ready' });
