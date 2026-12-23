/**
 * Encoding Explorer as a sidebar panel: pick a file, the worker reads its raw bytes, and the
 * shared viewer decodes and shows them. The panel follows the workspace focused in Orca
 * until the user types a folder (or file) path; ⌂ goes back to following Orca. One history of
 * searches, folders and files is kept for the whole plugin.
 */
import '../shared/protocol'
import { captureViewerPosition, goToLine, onAsk, onDefine, restoreViewerPosition, setBlameProviders, setClipboardWriter, showBinary, showFile, showMessage, viewerRoot, type ViewerPosition } from '../viewer/file-viewer'
import { imageMime, looksBinary } from '../viewer/binary'
import { RecentStore, type Recent } from './explorer/recent'
import { icon, type IconName } from '../shared/icons'
import { fileImg, folderImg, isBinaryName, setIconLoader } from './explorer/file-kinds'
import { GIT_LABEL, GitDecor, type GitCode } from '../shared/git-status'
import { copyText, openAsk, openAskPaths } from './ask/ask-dialog'
import type { PathReference } from './ask/prompt'
import { openPromptLibrary } from './ask/prompt-library-view'
import { attachSuggest, type Suggestion } from './explorer/suggest'
import { ancestors, buildTree, visibleRows, type Folder, type Row } from './explorer/tree'
import { nameProblem, stemRange } from './explorer/names'
import { openSmallDialog, showTreeMenu, type MenuItem } from './explorer/tree-menu'
import { createMrView } from './merge-request/view'
import { createSourceView } from './source-control/view'
import { closeDefinitions, showDefinitions } from './definition/picker'
import type { DefinitionHit } from '../shared/protocol'
import { createWorkspaceSearch } from './workspace-search'
import { installSearchableSelects } from './searchable-select'


const style = document.createElement('style')
style.textContent = `
html, body { height: 100%; }
.pane { display: flex; flex-direction: column; height: 100vh; }
.pane [hidden] { display: none !important; }
.pane-body { display: flex; flex: 1; min-height: 0; }
.pane-body > * { min-width: 0; }
.lev-nav { display: flex; align-items: stretch; gap: 2px; padding: 0 6px;
  background: var(--orca-card, #252526); border-bottom: 1px solid var(--orca-border, #333); }
.lev-nav button { gap: 5px; min-width: 0; padding: 0 8px; height: 33px; border-radius: 0; }
.lev-nav button[aria-pressed="true"] { color: var(--orca-foreground, #e6e6e6);
  box-shadow: inset 0 -2px var(--orca-ring, currentColor); }
.lev-workspace { padding: 7px 8px 5px; display: grid; gap: 3px; background: var(--orca-background, #202020);
  border-bottom: 1px solid var(--orca-border, #333); }
.lev-workspace .row1 { display: flex; align-items: center; gap: 4px; }
.lev-workspace > .recent:not([hidden]) { width: 100%; }
.lev-home { flex: 0 0 auto; gap: 4px; }
.lev-home .ico { flex: none; }
.lev-quick { margin-left: auto; }
.lev-quick .ico { flex: none; }
.recent .label { display: flex; align-items: center; gap: 4px; white-space: nowrap; }
@media (max-width: 349px) {
  .lev-nav button { padding: 0 5px; }
  .lev-nav button:not(.lev-quick) .ico { display: none; }
  .lev-quick span { display: none; }
}
.pane-body.lev-reading.lev-sidebar-collapsed > :is(.files, .lev-search) { display: none; }
.pane-body.lev-reading:not(.lev-sidebar-collapsed) > :is(.files, .lev-search):not([hidden]) {
  flex: 0 0 min(42%, clamp(220px, 30%, 330px)); border-right: 1px solid var(--orca-border, #333);
}
.files { display: flex; flex-direction: column; min-height: 0; flex: 1; }
.files-head { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; padding: 10px 10px 8px; border-bottom: 1px solid var(--orca-border, #333);
  background: var(--orca-card, #252526); }
.path-input { font-family: var(--orca-font-mono, ui-monospace, Consolas, monospace); font-size: 12px; }
.path-input[aria-invalid="true"] { border-color: var(--orca-destructive, #c33) !important; }
.ws-source-row { display: flex; align-items: center; gap: 6px; min-width: 0; }
.ws-source-row .icon-btn { margin-left: auto; flex: none; }
.ws-source { display: flex; align-items: center; gap: 6px; min-height: 16px; font-size: 11px;
  color: var(--orca-muted-foreground, #aaa); overflow: hidden; white-space: nowrap; }
.ws-source .txt { overflow: hidden; text-overflow: ellipsis; }
.ws-source .ico { flex: 0 0 auto; opacity: .8; }
.ws-source.error { color: var(--orca-destructive, #f66); }
.files-meta { display: flex; align-items: center; gap: 6px; color: var(--orca-muted-foreground, #aaa); font-size: 11px; }
.files-meta:empty { display: none; }
.list { flex: 1; min-height: 0; overflow: auto; padding: 4px 0 12px; }

/* Explorer rows */
.trow { position: relative; display: flex; align-items: center; gap: 6px; width: calc(100% - 8px); height: 24px;
  margin: 0 4px; border: 0; border-radius: 5px; background: none; text-align: left; padding: 0 8px 0 6px;
  cursor: pointer; white-space: nowrap; font-size: 13px; color: var(--orca-foreground, #e6e6e6); user-select: none; }
.trow:hover { background: color-mix(in srgb, var(--orca-foreground, #fff) 7%, transparent); }
.list .drop-target .tname, .list .drop-target .tree-root-name {
  border-radius: 3px;
  background: color-mix(in srgb, var(--orca-primary, #3b82f6) 24%, transparent);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--orca-primary, #3b82f6) 24%, transparent);
}
.entry-drag-preview { position: fixed; top: 0; left: 0; z-index: 100; pointer-events: none;
  display: flex; align-items: center; gap: 6px; width: max-content; max-width: min(240px, 90vw); padding: 4px 9px;
  border: 1px solid var(--orca-border, #444); border-radius: 6px; background: var(--orca-popover, #252526);
  color: var(--orca-popover-foreground, #e6e6e6); font-size: 12px; user-select: none; }
.entry-drag-preview .ico { flex: none; color: var(--orca-primary, #85baff); }
.entry-drag-preview .drag-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.trow:focus-visible { outline: 1px solid var(--orca-ring, #007fd4); outline-offset: -1px; }
.trow.current { background: color-mix(in srgb, var(--orca-primary, #0e639c) 28%, transparent); }
.trow.trow-selected { background: color-mix(in srgb, var(--orca-primary, #0e639c) 28%, transparent);
  box-shadow: inset 2px 0 var(--orca-primary, #3b82f6); }
.selection-count { margin-left: auto; text-transform: none; white-space: nowrap; }
.section .selection-count:not([hidden]) + .end { margin-left: 0; }
.trow.current::before { content: ''; position: absolute; left: 0; top: 4px; bottom: 4px; width: 2px; border-radius: 2px;
  background: var(--orca-primary, #3b82f6); }
.trow .chev { flex: 0 0 14px; display: grid; place-items: center; color: var(--orca-muted-foreground, #999);
  transition: transform .12s ease; }
.trow[aria-expanded="true"] .chev { transform: rotate(90deg); }
.trow .kind { flex: 0 0 18px; }
.kind { display: inline-grid; place-items: center; width: 18px; height: 18px; overflow: visible; }
.trow .tname { overflow: hidden; text-overflow: ellipsis; }
.trow.dir .tname { font-weight: 500; }
.trow .tinfo { margin-left: auto; padding-left: 10px; font-size: 11px; font-variant-numeric: tabular-nums;
  color: var(--orca-muted-foreground, #888); opacity: 0; transition: opacity .1s; }
.trow:hover .tinfo, .trow:focus-visible .tinfo, .trow.current .tinfo, .trow.dir .tinfo { opacity: 1; }
.trow.binary .tname { opacity: .5; }
.trow .tag { flex: 0 0 auto; padding: 0 6px; border-radius: 999px; font-size: 10px; line-height: 15px;
  background: color-mix(in srgb, var(--orca-muted-foreground, #999) 16%, transparent); color: var(--orca-muted-foreground, #aaa); }
.trow.note { cursor: default; font-size: 11px; font-style: italic; color: var(--orca-muted-foreground, #999); }
.trow.note:hover { background: none; }
/* Indent guides: one faint line per level, like Orca's explorer. */
.guides { position: absolute; left: 0; top: 0; bottom: 0; pointer-events: none; }
.guides i { position: absolute; top: 0; bottom: 0; width: 1px; background: color-mix(in srgb, var(--orca-foreground, #fff) 9%, transparent); }

/* Git decorations, VS Code's colors: the name takes the color, a letter (file) or dot (folder) sits right */
.trow.git-M .tname { color: var(--orca-warning, #e2c08d); } .trow.git-A .tname, .trow.git-R .tname { color: var(--orca-success, #81b88b); }
.trow.git-U .tname { color: var(--orca-success, #73c991); } .trow.git-D .tname, .trow.git-C .tname { color: var(--orca-destructive, #e06c5f); }
.trow.git-I .tname { color: var(--orca-muted-foreground, #8c8c8c); opacity: .6; }
.trow .gbadge { flex: 0 0 14px; text-align: center; font: 600 11px/1 var(--orca-font-mono, ui-monospace, monospace); }
.trow.dir .gbadge { font-size: 16px; line-height: 10px; }
.trow.git-M .gbadge { color: var(--orca-warning, #e2c08d); } .trow.git-A .gbadge, .trow.git-R .gbadge, .trow.git-U .gbadge { color: var(--orca-success, #81b88b); }
.trow.git-D .gbadge, .trow.git-C .gbadge { color: var(--orca-destructive, #e06c5f); }
/* A faint wash on changed files, so they stand out in a long list */
.trow.file.git-M { background: color-mix(in srgb, var(--orca-warning, #e2c08d) 8%, transparent); }
.trow.file.git-U, .trow.file.git-A, .trow.file.git-R { background: color-mix(in srgb, var(--orca-success, #73c991) 8%, transparent); }
.trow.file.git-D, .trow.file.git-C { background: color-mix(in srgb, var(--orca-destructive, #e4676b) 9%, transparent); }
html.light .trow.git-M .tname, html.light .trow.git-M .gbadge { color: var(--orca-warning, #895503); }
html.light .trow.git-A .tname, html.light .trow.git-A .gbadge, html.light .trow.git-R .tname, html.light .trow.git-R .gbadge,
html.light .trow.git-U .tname, html.light .trow.git-U .gbadge { color: var(--orca-success, #2f7d32); }
.viewer-head button[aria-pressed="true"] .ico { color: var(--orca-warning, #e2c08d); fill: color-mix(in srgb, var(--orca-warning, #e2c08d) 30%, transparent); }
.clear-recent { display: inline-flex; align-items: center; gap: 4px; }
html.light .trow.git-D .tname, html.light .trow.git-D .gbadge, html.light .trow.git-C .tname, html.light .trow.git-C .gbadge { color: #b42318; }
.section .gitinfo { display: inline-flex; align-items: center; gap: 4px; margin-left: 6px; text-transform: none;
  letter-spacing: 0; font-weight: 500; color: var(--orca-muted-foreground, #999); }
.section .gitinfo .count { color: #e2c08d; }
html.light .section .gitinfo .count { color: #895503; }

/* A row just created or renamed from the menu: a short pulse so the eye finds it */
@keyframes lev-made { from { background: color-mix(in srgb, var(--orca-primary, #3b82f6) 45%, transparent); } to { background: transparent; } }
.trow.just-made { animation: lev-made 1.6s ease-out; }
.lev-toast { position: fixed; left: 50%; bottom: 18px; transform: translateX(-50%); z-index: 30; display: flex; align-items: center; gap: 6px;
  max-width: calc(100vw - 32px); padding: 6px 12px; border-radius: 8px; font-size: 12px; pointer-events: none;
  background: var(--orca-popover, #252526); color: var(--orca-popover-foreground, #e6e6e6);
  border: 1px solid var(--orca-border, #444); box-shadow: 0 8px 24px rgba(0, 0, 0, .35);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.lev-toast[hidden] { display: none; }
.lev-toast.error { border-color: color-mix(in srgb, #dc2626 60%, transparent); }
.lev-toast .ico { flex: 0 0 auto; }

/* Material Icon Theme icons are full-color images */
.micon { display: block; width: 16px; height: 16px; }

/* Section headers */
.section { display: flex; align-items: center; gap: 6px; padding: 10px 12px 4px; font-size: 11px; font-weight: 600;
  text-transform: uppercase; letter-spacing: .06em; color: var(--orca-muted-foreground, #999); }
.section .ico { opacity: .8; }
.section .end { margin-left: auto; display: flex; gap: 2px; }

/* Recent files */
.recent-files:not([hidden]) { flex: 0 0 auto; padding: 4px 0; border-bottom: 1px solid var(--orca-border, #333); }
.recent-files summary { padding: 0 12px; min-height: 30px; cursor: pointer; list-style: none; }
.recent-files summary::-webkit-details-marker { display: none; }
.recent-files summary:hover { background: color-mix(in srgb, var(--orca-foreground, #fff) 7%, transparent); }
.recent-files summary:focus-visible { outline: 1px solid var(--orca-ring, #007fd4); outline-offset: -1px; }
.recent-files .chevron { margin-left: auto; }
.recent-files[open] .chevron { transform: rotate(90deg); }
.recent-file-list { max-height: min(156px, 30vh); overflow-y: auto; }
.item { display: flex; align-items: center; gap: 6px; width: calc(100% - 8px); height: 26px; margin: 0 4px; border: 0;
  border-radius: 5px; background: none; text-align: left; padding: 0 8px; cursor: pointer; font-size: 13px;
  color: var(--orca-foreground, #e6e6e6); }
.item:hover { background: color-mix(in srgb, var(--orca-foreground, #fff) 7%, transparent); }
.item:focus-visible { outline: 1px solid var(--orca-ring, #007fd4); outline-offset: -1px; }
.item .name { flex: 0 1 auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.item .dir { flex: 1 1 0; min-width: 0; font-size: 11px; color: var(--orca-muted-foreground, #888); overflow: hidden;
  text-overflow: ellipsis; white-space: nowrap; direction: rtl; text-align: left; }
.item .other { color: var(--orca-primary, #4fc1ff); }

/* Chips */
.recent { display: flex; gap: 4px; align-items: center; min-width: 0; }
.recent[hidden] { display: none; }
.recent .label { display: inline-flex; flex: none; color: var(--orca-muted-foreground, #999); margin-right: 2px; }
.recent-track { display: flex; gap: 4px; min-width: 0; overflow-x: auto; scrollbar-width: thin; padding: 1px; }
.chip { display: inline-flex; align-items: center; flex: 0 0 auto; height: 22px; padding-right: 2px;
  max-width: 100%; border: 1px solid var(--orca-border, #444); border-radius: 999px;
  background: color-mix(in srgb, var(--orca-foreground, #fff) 4%, transparent); }
.chip button { height: 20px; border: 0; border-radius: 999px; background: none; color: inherit; }
.chip .pick { gap: 4px; min-width: 0; padding: 0 4px 0 8px; font-size: 12px; }
.chip .txt { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 220px; }
.chip .pick .ico { flex: none; color: var(--orca-muted-foreground, #999); }
.chip:hover, .chip:focus-within { border-color: var(--orca-primary, #3b82f6);
  background: color-mix(in srgb, var(--orca-primary, #3b82f6) 14%, transparent); }
.chip .x { flex: 0 0 18px; height: 18px; padding: 0; opacity: .65; }
.chip .x:hover, .chip .x:focus-visible { opacity: 1; background: color-mix(in srgb, var(--orca-foreground, #fff) 14%, transparent); }
.clear-recent { flex: none; height: 22px; padding: 0 6px; border: 0; background: none; font-size: 11px; cursor: pointer;
  color: var(--orca-muted-foreground, #999); }
.clear-recent:hover { color: var(--orca-foreground, #e6e6e6); text-decoration: underline; }

.msg { display: flex; align-items: center; gap: 8px; padding: 16px 14px; color: var(--orca-muted-foreground, #999); }

/* File view header */
.viewer { display: flex; flex-direction: column; min-height: 0; flex: 1; }
.viewer-head { display: flex; align-items: center; gap: 6px; padding: 6px 8px;
  border-bottom: 1px solid var(--orca-border, #333); background: var(--orca-card, #252526); }
.viewer-head .lev-sidebar-toggle { flex: none; }
.viewer-head .crumb { flex: 1; min-width: 0; display: flex; align-items: center; gap: 6px; }
.viewer-head .path { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  direction: rtl; text-align: left; color: var(--orca-muted-foreground, #aaa); font-size: 12px; }
.viewer-head .path b { color: var(--orca-foreground, #e6e6e6); font-weight: 600; }
.viewer-body { flex: 1; min-height: 0; }
`
document.head.append(style)

const h = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> & { className?: string } = {},
  ...children: Array<Node | string>
): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag)
  Object.assign(node, props)
  node.append(...children)
  return node
}

/** A square button with only an icon; the title says what it does. */
const iconButton = (name: IconName, title: string, className = ''): HTMLButtonElement => {
  const b = h('button', { type: 'button', className: `icon-btn${className ? ` ${className}` : ''}`, title })
  b.setAttribute('aria-label', title)
  b.append(icon(name, 15))
  return b
}
/** An input with an icon drawn inside it on the left. */
const withIcon = (name: IconName, input: HTMLInputElement): HTMLElement =>
  h('label', { className: 'field' }, icon(name, 14, 'lead'), input)

const pathInput = h('input', {
  type: 'text',
  className: 'path-input',
  placeholder: 'Folder or file path, then Enter…',
  ariaLabel: 'Folder or file path',
  title: 'Type or paste a local folder or file path (quotes and file:// links are fine) and press Enter',
  spellcheck: false
})
const browseBtn = iconButton('folder-search', 'Choose a folder… (opens the system folder dialog)')
const wsBtn = h('button', { type: 'button', className: 'ghost-btn lev-home', title: 'Follow the workspace focused in Orca' },
  icon('house', 15), 'Home')
const refreshBtn = iconButton('refresh-cw', 'Scan the folder again')
const source = h('div', { className: 'ws-source' })
const promptsBtn = h('button', { type: 'button', className: 'ghost-btn', title: 'Prompt library' },
  icon('clipboard-list', 14), 'Prompts')
promptsBtn.setAttribute('aria-haspopup', 'dialog')
promptsBtn.addEventListener('click', () => openPromptLibrary(promptsBtn, (name) => notify('Sent to Orca chat: ' + name)))
const folderBox = h('div', { className: 'recent', hidden: true })
const filter = h('input', { type: 'search', placeholder: 'Filter files by name or folder…', spellcheck: false })
const meta = h('div', { className: 'files-meta' })
const recentBox = h('div', { className: 'recent', hidden: true })
const recentFileList = h('div', { className: 'recent-file-list' })
const recentFilesSection = h(
  'details',
  { className: 'recent-files', hidden: true },
  h('summary', { className: 'section' }, icon('history', 13), 'Recent files', icon('chevron-right', 16, 'chevron')),
  recentFileList
)
const favoritesList = h('div', { className: 'recent-file-list' })
const favoritesSection = h('details', { className: 'recent-files', hidden: true, open: true },
  h('summary', { className: 'section' }, 'Favorites', icon('chevron-right', 16, 'chevron')), favoritesList)
const list = h('div', { className: 'list' })
const selectionCount = h('span', { className: 'selection-count', hidden: true, role: 'status' })
const selectedPaths = new Map<string, PathReference['kind']>()
let selectionAnchor: string | null = null
const backBtn = h('button', { type: 'button', className: 'ghost-btn', title: 'Back to the file list (Alt+← also undoes Ctrl+click jumps)' }, icon('arrow-left', 15), 'Files')
const sidebarToggle = iconButton('panel-left', 'Hide file sidebar', 'lev-sidebar-toggle')
const pathLabel = h('span', { className: 'path' })
const pathIcon = h('span', { className: 'kind' })
const editBtn = iconButton('pencil', 'Edit in Orca')
const reloadBtn = iconButton('refresh-cw', 'Read the file from disk again')
const favoriteBtn = h('button', { type: 'button', className: 'ghost-btn', title: 'Add to favorites' }, icon('star', 15))
favoriteBtn.setAttribute('aria-label', 'Favorite file')
favoriteBtn.onclick = () => { if (openPath) toggleFavorite(openPath) }
// Path box: folders and files of the folder being typed. A folder goes one level deeper, a file opens.
const pathSuggest = attachSuggest(
  pathInput,
  async (value) => {
    if (!value.trim()) {
      return recent.current.folders.map((p) => ({ label: p, icon: 'history' as const, value: p, detail: 'recent' }))
    }
    const { dir, entries } = await orca.plugin.request('lev.complete', { path: value })
    const sep = dir.includes('\\') || !dir.includes('/') ? '\\' : '/'
    return entries.map((e) => ({
      label: e.name,
      glyph: () => kindIcon(e.name, e.kind === 'dir'),
      value: e.kind === 'dir' ? `${dir}${e.name}${sep}` : `${dir}${e.name}`
    }))
  },
  (item: Suggestion) => {
    pathInput.value = item.value
    if (/[\\/]$/.test(item.value) && item.icon !== 'history') {
      pathInput.focus()
      pathSuggest.refresh()
    } else void openFolder(item.value)
  }
)

/** Folders of the scanned list whose path matches every word typed in the filter. */
function matchingFolders(value: string): Suggestion[] {
  const terms = value.toLowerCase().split(/\s+/).filter(Boolean)
  if (terms.length === 0) return []
  const counts = new Map<string, number>()
  for (const f of files) {
    const parts = f.path.split('/')
    for (let i = 1; i < parts.length; i++) {
      const dir = parts.slice(0, i).join('/')
      counts.set(dir, (counts.get(dir) ?? 0) + 1)
    }
  }
  const out: Array<{ dir: string; n: number }> = []
  for (const [dir, n] of counts) {
    const low = dir.toLowerCase()
    if (terms.every((t) => low.includes(t))) out.push({ dir, n })
  }
  out.sort((a, b) => a.dir.split('/').length - b.dir.split('/').length || a.dir.localeCompare(b.dir))
  return out.slice(0, 30).map(({ dir, n }) => ({
    label: dir.slice(dir.lastIndexOf('/') + 1),
    detail: `${dir} · ${n.toLocaleString()} files`,
    glyph: () => kindIcon(dir.slice(dir.lastIndexOf('/') + 1), true),
    value: `${dir}/`
  }))
}

// Filter: matching folders to narrow the list to one (files are listed below as before).
attachSuggest(filter, async (value) => matchingFolders(value), (item) => {
  filter.value = item.value
  renderList()
  filter.focus()
})

const filesView = h(
  'div',
  { className: 'files', id: 'lev-file-sidebar' },
  h(
    'div',
    { className: 'files-head' },
    withIcon('search', filter),
    recentBox,
    meta
  ),
  recentFilesSection,
  favoritesSection,
  list
)
const viewerView = h(
  'div',
  { className: 'viewer', hidden: true },
  h('div', { className: 'viewer-head' }, sidebarToggle, backBtn, h('div', { className: 'crumb' }, pathIcon, pathLabel), favoriteBtn, editBtn, reloadBtn),
  h('div', { className: 'viewer-body' }, viewerRoot)
)
const mrView = createMrView({
  rootId: () => rootId,
  onBack: () => closeMr(),
  absPath: (rel) => absPath(rel),
  openFile: (rel) => {
    // Opening a source file is one navigation step from MR Preview.
    replayingNavigation = true
    selectSection('files', false)
    replayingNavigation = false
    void openFile(rel)
  },
  copy: (text, what) => void copyLabelled(text, what)
})
const mrBtn = iconButton('git-pull-request', 'Merge request preview: compare this branch with another and read the changes', 'small')
mrBtn.addEventListener('click', () => selectSection('mr'))
const sourceView = createSourceView(
  () => selectSection('files'),
  () => selectSection('mr'),
  (tab) => rememberNavigation({ root: rootId, section: 'git', file: null, gitView: tab })
)
const sourceBtn = iconButton('git-branch', 'Source Control: stage, commit and push', 'small')
sourceBtn.addEventListener('click', () => selectSection('git'))

type Section = 'files' | 'search' | 'git' | 'mr'
let section: Section = 'files'
let gitSection: 'git' | 'mr' = 'git'
const tabFiles = new Map<Section, { path: string; position?: ViewerPosition }>()
let filesScroll = 0
type NavEntry = { root: string | null; section: Section; file: string | null; gitView?: 'changes' | 'branches' | 'history' | 'stash' }
const navigation: NavEntry[] = []
let navigationIndex = -1
let replayingNavigation = false
const currentNav = (): NavEntry => ({ root: rootId, section, file: viewerView.hidden ? null : openPath,
  gitView: section === 'git' ? sourceView.currentView : undefined })
function rememberNavigation(next: NavEntry): void {
  if (replayingNavigation) return
  const current = currentNav()
  if (!navigation.length || navigation[navigationIndex]?.root !== current.root) {
    navigation.length = 0
    navigation.push(current)
    navigationIndex = 0
  }
  const last = navigation[navigationIndex]
  if (last.section === next.section && last.file === next.file && last.root === next.root && last.gitView === next.gitView) return
  navigation.splice(navigationIndex + 1)
  navigation.push(next)
  if (navigation.length > 80) navigation.shift()
  navigationIndex = navigation.length - 1
}
async function navigateHistory(direction: -1 | 1): Promise<void> {
  const targetIndex = navigationIndex + direction
  const target = navigation[targetIndex]
  if (!target || target.root !== rootId) return
  navigationIndex = targetIndex
  replayingNavigation = true
  try {
    selectSection(target.section, false)
    if (target.section === 'git' && target.gitView && sourceView.currentView !== target.gitView) sourceView.showTab(target.gitView)
    if (target.file) await openFile(target.file)
    else if (target.section === 'files') renderList()
  } finally { replayingNavigation = false }
}
const workspaceSearch = createWorkspaceSearch({
  context: () => ({ rootId, files, scanning, truncated }),
  remember: (term) => {
    recent.addTerm(term)
    renderRecent()
  },
  open: async (path, line) => {
    if (await openFile(path) && line !== undefined) goToLine(line - 1)
  }
})
function navButton(name: string, glyph: IconName, target: Section): HTMLButtonElement {
  const button = h('button', { type: 'button', className: 'ghost-btn' }, icon(glyph, 14), name)
  button.setAttribute('aria-pressed', String(section === target))
  button.onclick = () => {
    const next = target === 'git' ? gitSection : target
    if (next !== section) selectSection(next, true, true)
  }
  return button
}
const filesNav = navButton('Files', 'folder-tree', 'files')
const searchNav = navButton('Search', 'search', 'search')
const gitNav = navButton('Git', 'git-branch', 'git')
const quickNav = h('button', { type: 'button', className: 'ghost-btn lev-quick', title: 'Quick Open (Ctrl/Cmd+P)' },
  icon('search', 14), h('span', {}, 'Quick Open'))
quickNav.setAttribute('aria-label', 'Quick Open')
quickNav.onclick = () => {
  selectSection('search')
  workspaceSearch.focus('files')
}
const workspaceToolbar = h('div', { className: 'lev-workspace' },
  h('div', { className: 'row1' }, withIcon('folder', pathInput), browseBtn, wsBtn, refreshBtn), source, folderBox)
const paneBody = h('div', { className: 'pane-body' }, filesView, workspaceSearch.element, viewerView, sourceView.element, mrView.element)
const wideViewer = matchMedia('(min-width: 700px)')
let sidebarPreference: boolean | null = null
workspaceSearch.element.id = 'lev-search-sidebar'

function syncReadingSidebar(): void {
  const hasSidebar = section === 'files' || section === 'search'
  sidebarToggle.hidden = !hasSidebar
  if (!hasSidebar) return
  const expanded = sidebarPreference ?? wideViewer.matches
  const title = `${expanded ? 'Hide' : 'Show'} ${section === 'files' ? 'file sidebar' : 'search results'}`
  paneBody.classList.toggle('lev-sidebar-collapsed', !expanded)
  sidebarToggle.title = title
  sidebarToggle.setAttribute('aria-label', title)
  sidebarToggle.setAttribute('aria-expanded', String(expanded))
  sidebarToggle.setAttribute('aria-controls', section === 'files' ? filesView.id : workspaceSearch.element.id)
}

sidebarToggle.onclick = () => {
  sidebarPreference = sidebarToggle.getAttribute('aria-expanded') !== 'true'
  syncReadingSidebar()
}
wideViewer.addEventListener('change', syncReadingSidebar)
document.body.append(h('div', { className: 'pane' },
  h('nav', { className: 'lev-nav', ariaLabel: 'Encoding Explorer' }, filesNav, searchNav, gitNav, promptsBtn, quickNav),
  workspaceToolbar, paneBody))
installSearchableSelects()

function selectSection(next: Section, focus = true, restoreFile = false): void {
  if ((next === 'git' || next === 'mr') && !rootId) {
    notify('Open a local folder or workspace first.', true)
    return
  }
  const previous = section
  if (next !== previous) {
    if (previous === 'files' && list.getClientRects().length) filesScroll = list.scrollTop
    if (!viewerView.hidden && openPath) {
      tabFiles.set(previous, { path: openPath, position: readingFile ? undefined : captureViewerPosition() })
    } else {
      tabFiles.delete(previous)
    }
  }
  const saved = restoreFile ? tabFiles.get(next) : undefined
  if (next !== previous || !viewerView.hidden) rememberNavigation({ root: rootId, section: next, file: saved?.path ?? null })
  if (next !== 'git') sourceView.element.hidden = true
  if (next !== 'mr') mrView.element.hidden = true
  section = next
  if (next === 'git' || next === 'mr') gitSection = next
  filesNav.setAttribute('aria-pressed', String(next === 'files'))
  searchNav.setAttribute('aria-pressed', String(next === 'search'))
  gitNav.setAttribute('aria-pressed', String(next === 'git' || next === 'mr'))
  filesView.hidden = next !== 'files'
  workspaceSearch.element.hidden = next !== 'search'
  hideViewer()
  if (next === 'files') {
    void loadGit()
    renderList()
    if (next !== previous) list.scrollTop = filesScroll
    if (focus && !saved) filter.focus({ preventScroll: true })
  } else if (next === 'search' && focus && !saved) {
    workspaceSearch.focus()
  } else if (next === 'git' && rootId && previous !== 'git') {
    sourceView.open(rootId)
  } else if (next === 'mr' && previous !== 'mr') {
    mrView.open()
  }
  if (saved?.path === openPath && pathLabel.title === saved.path && fileRevision !== null && saved.position) {
    viewerView.hidden = false
    paneBody.classList.add('lev-reading')
    syncReadingSidebar()
    restoreViewerPosition(saved.position)
    void checkForChanges()
  } else if (saved) {
    void openFile(saved.path, undefined, saved.position)
  }
}
/** Return from merge-request preview to its parent Git view. */
function closeMr(): void {
  selectSection('git', false)
}

let files: Array<{ path: string; size: number }> = []
let truncated = false
let openPath: string | null = null
let draggedEntry: { root: string; path: string } | null = null
let dropTarget: HTMLElement | null = null
let redrawAfterDrag = false
let fileRevision: string | null = null
let readId = 0
let readingFile = false
let rootId: string | null = null
let treeRevision: string | null = null
let scanId = 0
/** Absolute path of the folder being shown: the key recent files are remembered under. */
let rootPath = ''
/** True while the panel follows Orca's focused workspace; false after a folder was typed. */
let follow = true
let locationRequest = 0
let openingPath = false
let restoringLocation = true
// Recent searches and files live in the plugin's own local storage when it is granted.
const panelStorage = typeof orca.storage?.get === 'function'
  ? { get: (k: string) => orca.storage.get(k), set: (k: string, v: Recent) => orca.storage.set(k, v) }
  : null
const recent = new RecentStore(panelStorage)
const favorites = new RecentStore(panelStorage, 'favorites')
const ACTIVE_FOLDER_KEY = 'active-local-folder'
let pendingLocationSave = Promise.resolve()

function saveActiveFolder(path: string | null): void {
  if (!orca.storage?.set) return
  pendingLocationSave = pendingLocationSave.then(() => orca.storage.set(ACTIVE_FOLDER_KEY, path)).catch(() => {})
}

/** Human-readable file size (B, KB or MB). */
const formatSize = (n: number): string =>
  n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`

/** Message text of any thrown value, including plain objects with a `message` field. */
const errorText = (err: unknown): string =>
  err instanceof Error ? err.message : typeof err === 'object' && err && 'message' in err ? String(err.message) : String(err)

/** Replace the list with a single status line; a trailing ellipsis character shows the clock icon. */
function message(text: string): void {
  const busy = /…$/.test(text)
  list.replaceChildren(h('div', { className: 'msg' }, icon(busy ? 'clock' : 'info', 14), text))
}

/** Redraw the file list, or defer it until the current entry drag ends. */
function renderList(): void {
  if (draggedEntry) {
    redrawAfterDrag = true
    return
  }
  const terms = filter.value.toLowerCase().split(/\s+/).filter(Boolean)
  renderRecentFiles(terms.length === 0)
  renderFavorites(terms.length === 0)
  let rows: Row[]
  let more = 0
  if (terms.length === 0) {
    // No filter: the explorer tree, every file, each folder loaded when it is opened.
    const lazy = lazyRows()
    if (lazy === null) return // the root folder is still loading or failed (message shown)
    rows = lazy.rows
    more = lazy.more
    meta.textContent = scanning
      ? `Indexing for search… ${files.length.toLocaleString()} files`
      : `${files.length.toLocaleString()} files indexed for search` + (truncated ? ' (stopped at 200,000)' : '')
    if (rows.length === 0) {
      message('This folder is empty.')
      return
    }
  } else {
    const found = visibleRows(currentTree(), openDirs(), terms, MAX_ROWS)
    rows = found.rows
    more = found.more
    meta.textContent =
      `${found.matches.toLocaleString()} / ${files.length.toLocaleString()} files` +
      (scanning ? ' · still indexing…' : '') +
      (truncated ? ' (index stopped at 200,000)' : '') +
      ' · .git, node_modules and vendor are not searched'
    if (rows.length === 0) {
      message(scanning ? 'Indexing… no match yet.' : 'No file matches the filter.')
      return
    }
  }
  const items: HTMLElement[] = []
  const collapse = iconButton('list-collapse', 'Collapse all folders', 'small')
  collapse.addEventListener('click', () => {
    openDirs().clear()
    renderList()
  })
  items.push(
    h(
      'div',
      { className: 'section tree-head', title: rootPath },
      icon(terms.length ? 'search' : 'folder-tree', 13),
      h('span', { className: 'tree-root-name', textContent: terms.length ? 'Matches' : lastSegment(rootPath) || 'Files' }),
      gitInfo(),
      selectionCount,
      terms.length === 0 ? h('span', { className: 'end' }, git ? sourceBtn : '', git ? mrBtn : '', collapse) : ''
    )
  )
  for (const row of rows) items.push(treeRow(row))
  if (more > 0) items.push(h('div', { className: 'msg', textContent: `… ${more.toLocaleString()} more rows: close some folders or type in the filter.` }))
  const focusedPath = list.contains(document.activeElement)
    ? (document.activeElement as HTMLElement).dataset.path
    : undefined
  const scroll = list.scrollTop
  list.replaceChildren(...items)
  list.scrollTop = scroll
  if (focusedPath !== undefined) {
    list.querySelector<HTMLElement>(`.trow[data-path="${CSS.escape(focusedPath)}"]`)?.focus({ preventScroll: true })
  }
  if (revealMade && justMade) {
    const made = list.querySelector<HTMLElement>(`.trow[data-path="${CSS.escape(justMade)}"]`)
    if (made) {
      revealMade = false
      made.scrollIntoView({ block: 'nearest' })
      made.focus()
    }
  }
  if (revealPending && list.querySelector('.trow.current')) {
    revealPending = false
    list.querySelector('.trow.current')?.scrollIntoView({ block: 'center' })
  }
}

// ---------------------------------------------------------------------------------------------
// Git: color changed files and the folders holding them, like Orca's and VS Code's explorers
// ---------------------------------------------------------------------------------------------
let git: GitDecor | null = null
let gitBranch: string | null = null
let gitTruncated = false
let gitBusy = false
/** Re-read the status this often while the panel is visible (git status is cheap). */
const GIT_POLL_MS = 10_000

/** Fetch git status for the open folder; ignores the reply if the folder changed meanwhile. */
async function loadGit(): Promise<void> {
  if (!rootId || gitBusy) return
  const id = rootId
  gitBusy = true
  try {
    const status = await orca.plugin.request('lev.git', { rootId: id }, { timeoutMs: 30_000 })
    if (id !== rootId) return
    const next = status.repo ? new GitDecor(status.entries) : null
    const changed = JSON.stringify(status.entries) + status.branch !== gitKey
    gitKey = JSON.stringify(status.entries) + status.branch
    git = next
    gitBranch = status.branch
    gitTruncated = status.truncated
    if (changed && !filesView.hidden) renderList()
  } catch {
    // No git info is not an error for a file viewer: the tree simply stays uncolored.
  } finally {
    gitBusy = false
  }
}
let gitKey = ''

/** The branch and change-count badge, or '' while filtering or outside a repo. */
function gitInfo(): HTMLElement | string {
  if (!git || filter.value.trim()) return ''
  const n = git.changes
  return h(
    'span',
    { className: 'gitinfo', title: `Git branch ${gitBranch ?? '?'} · ${n} changed path${n === 1 ? '' : 's'}${gitTruncated ? ' (list cut at 20,000)' : ''}` },
    icon('git-branch', 12),
    gitBranch ?? '',
    n > 0 ? h('span', { className: 'count', textContent: `· ${n.toLocaleString()}${gitTruncated ? '+' : ''} changed` }) : ''
  )
}

setInterval(() => {
  if (document.visibilityState === 'visible' && !filesView.hidden) void loadGit()
}, GIT_POLL_MS)
window.addEventListener('focus', () => void loadGit())

const MAX_ROWS = 20000
let tree: { files: typeof files; root: Folder; counts: Map<string, number> } | null = null
let scanning = false
let revealPending = false
/** Open folders per root, kept while the panel lives, so coming back shows the same tree. */
const openByRoot = new Map<string, Set<string>>()
type DirListing = { entries: Array<{ name: string; kind: 'dir' | 'file'; size: number }>; truncated: boolean }
/** Folders already read for the tree, by relative path (`''` = root), for the current root. */
let dirs = new Map<string, DirListing | 'loading' | { error: string }>()

/** Root folder of the cached file tree. */
function currentTree(): Folder {
  return scannedTree().root
}

/** Build the folder tree and per-folder file counts, cached until the file list changes. */
function scannedTree(): { root: Folder; counts: Map<string, number> } {
  if (!tree || tree.files !== files) {
    const root = buildTree(files)
    const counts = new Map<string, number>()
    /** Record the file count of every folder, recursively. */
    const walk = (f: Folder): void => {
      counts.set(f.path, f.count)
      for (const d of f.dirs) walk(d)
    }
    walk(root)
    tree = { files, root, counts }
  }
  return tree
}

/** The set of expanded folders for the current root (kept per root, case-insensitive). */
function openDirs(): Set<string> {
  const key = rootPath.toLowerCase()
  let set = openByRoot.get(key)
  if (!set) {
    set = new Set()
    openByRoot.set(key, set)
  }
  return set
}

/** Reads one folder for the tree, then draws again; a newer root drops the answer. */
function loadDir(path: string): void {
  if (!rootId || dirs.has(path)) return
  const id = rootId
  const mine = dirs
  mine.set(path, 'loading')
  orca.plugin
    .request('lev.dir', { rootId: id, path })
    .then((listing) => mine.set(path, listing))
    .catch((err) => mine.set(path, { error: errorText(err) }))
    .finally(() => {
      if (mine === dirs && id === rootId && !filesView.hidden) renderList()
    })
}

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

/** Explorer rows of the folders that are open; null while the root itself is not read yet. */
function lazyRows(): { rows: Row[]; more: number } | null {
  const root = dirs.get('')
  if (root === undefined || root === 'loading') {
    loadDir('')
    message('Reading the folder…')
    return null
  }
  if ('error' in root) {
    message(`Could not read the folder: ${root.error}`)
    return null
  }
  const open = openDirs()
  const counts = scanning ? null : scannedTree().counts
  const rows: Row[] = []
  let more = 0
  /** Add a row, counting rows over MAX_ROWS as 'more' instead. */
  const push = (row: Row): void => {
    if (rows.length < MAX_ROWS) rows.push(row)
    else more++
  }
  /** Append rows for a listing, folders first, recursing into open folders. */
  const walk = (path: string, listing: DirListing, depth: number): void => {
    const sorted = [...listing.entries].sort(
      (a, b) => (a.kind === b.kind ? byName.compare(a.name, b.name) : a.kind === 'dir' ? -1 : 1)
    )
    for (const e of sorted) {
      const child = path ? `${path}/${e.name}` : e.name
      if (e.kind === 'file') {
        push({ kind: 'file', path: child, name: e.name, depth, size: e.size })
        continue
      }
      const isOpen = open.has(child)
      push({ kind: 'dir', path: child, name: e.name, depth, open: isOpen, count: counts?.get(child) ?? -1 })
      if (!isOpen) continue
      const sub = dirs.get(child)
      if (sub === undefined || sub === 'loading') {
        loadDir(child)
        push({ kind: 'note', path: `${child}/…`, name: 'Loading…', depth: depth + 1 })
      } else if ('error' in sub) {
        push({ kind: 'note', path: `${child}/!`, name: sub.error, depth: depth + 1 })
      } else {
        walk(child, sub, depth + 1)
        if (sub.truncated) push({ kind: 'note', path: `${child}/+`, name: 'Only the first 10,000 entries are shown.', depth: depth + 1 })
      }
    }
  }
  walk('', root, 0)
  if (root.truncated) push({ kind: 'note', path: '+', name: 'Only the first 10,000 entries are shown.', depth: 0 })
  return { rows, more }
}

/** The Material Icon Theme icon of a file or folder (folders have an open variant). */
function kindIcon(name: string, isDir = false, open = false): HTMLElement {
  const span = h('span', { className: 'kind' })
  const img = isDir ? folderImg(name, open) : fileImg(name)
  img.draggable = false
  span.append(img)
  return span
}

/** Faint vertical lines, one per indent level. */
function guides(depth: number): HTMLElement {
  const g = h('span', { className: 'guides' })
  for (let i = 0; i < depth; i++) {
    const line = h('i')
    line.style.left = `${13 + i * 14}px`
    g.append(line)
  }
  return g
}

/** Sync a row's selected class and aria-pressed with the selection. */
function markSelection(row: HTMLElement): void {
  const selected = selectedPaths.has(row.dataset.path ?? '')
  row.classList.toggle('trow-selected', selected)
  row.setAttribute('aria-pressed', String(selected))
}

/** Refresh the selection counter and the look of every row. */
function updateSelection(): void {
  selectionCount.hidden = selectedPaths.size === 0
  selectionCount.textContent = selectedPaths.size ? selectedPaths.size + ' selected' : ''
  list.querySelectorAll<HTMLElement>('button.trow').forEach(markSelection)
}

/** Add or remove a row's path in the selection, remembering whether it is a file or folder. */
function setPathSelected(row: HTMLElement, selected: boolean): void {
  const path = row.dataset.path ?? ''
  if (selected) selectedPaths.set(path, row.dataset.kind === 'dir' ? 'folder' : 'file')
  else selectedPaths.delete(path)
}

/** Select a row: plain, extended as a range from the anchor, or toggled additively. */
function selectRow(row: HTMLElement, extend: boolean, additive: boolean, from = row): void {
  const path = row.dataset.path ?? ''
  if (extend) {
    const rows = Array.from(list.querySelectorAll<HTMLElement>('button.trow'))
    const anchor = rows.findIndex((item) => item.dataset.path === selectionAnchor)
    const first = anchor === -1 ? rows.indexOf(from) : anchor
    const last = rows.indexOf(row)
    selectionAnchor = rows[first]?.dataset.path ?? path
    if (!additive) selectedPaths.clear()
    for (const item of rows.slice(Math.min(first, last), Math.max(first, last) + 1)) setPathSelected(item, true)
  } else {
    selectionAnchor = path
    setPathSelected(row, !selectedPaths.has(path))
  }
  updateSelection()
}

/** Empty the selection and the range anchor. */
function clearSelection(): void {
  selectedPaths.clear()
  selectionAnchor = null
  updateSelection()
}

/** One explorer row: a folder toggles open, a file opens in the viewer. */
function treeRow(row: Row): HTMLElement {
  if (row.kind === 'note') {
    const note = h('div', { className: 'trow note' }, guides(row.depth), row.name)
    note.style.paddingLeft = `${28 + row.depth * 14}px`
    return note
  }
  const isDir = row.kind === 'dir'
  const binary = !isDir && isBinaryName(row.name)
  const countText = isDir ? (row.count >= 0 ? row.count.toLocaleString() : '') : formatSize(row.size)
  const g = git?.of(row.path, isDir) ?? null
  const node = h(
    'button',
    {
      type: 'button',
      draggable: true,
      className: `trow ${isDir ? 'dir' : 'file'}${binary ? ' binary' : ''}${!isDir && row.path === openPath ? ' current' : ''}${g ? ` git-${g}` : ''}`,
      title:
        (isDir
          ? `${row.path}${row.count >= 0 ? ` · ${row.count.toLocaleString()} files` : ''}`
          : `${row.path} · ${formatSize(row.size)}${binary ? ' · binary file: opens as an image or hex dump' : ''}`) +
        (g ? ` · git: ${isDir && g !== 'I' && g !== 'U' ? `contains ${GIT_LABEL[g].toLowerCase()} files` : GIT_LABEL[g]}` : '')
    },
    guides(row.depth),
    isDir ? h('span', { className: 'chev' }, icon('chevron-right', 14)) : h('span', { className: 'chev' }),
    kindIcon(row.name, isDir, isDir && row.open),
    h('span', { className: 'tname', textContent: row.name }),
    binary ? h('span', { className: 'tag', textContent: 'binary' }) : '',
    h('span', { className: 'tinfo', textContent: countText }),
    g && g !== 'I' ? h('span', { className: 'gbadge', textContent: isDir ? '•' : g }) : ''
  )
  node.style.paddingLeft = `${6 + row.depth * 14}px`
  if (row.path === justMade) node.classList.add('just-made')
  node.addEventListener('contextmenu', (e) => {
    e.preventDefault()
    e.stopPropagation()
    node.focus()
    openRowMenu(row.path, isDir, e.clientX, e.clientY, node)
  })
  node.dataset.path = row.path
  node.dataset.kind = row.kind
  markSelection(node)
  if (isDir) node.setAttribute('aria-expanded', String(row.open))
  let chatDrag: { path: string; token: string; expires: number } | undefined
  let preparingChatDrag = false
  const prepareChatDrag = () => {
    if (!rootId || preparingChatDrag || !orca.host.has(CHAT_DRAG_METHOD)) return
    const path = absPath(row.path)
    if (chatDrag?.path === path && chatDrag.expires > Date.now()) return
    preparingChatDrag = true
    const expires = Date.now() + 20_000
    // Keep working on Orca releases whose generated SDK predates this method.
    const host = orca.host as unknown as {
      call(method: typeof CHAT_DRAG_METHOD, args: { path: string }): Promise<{ dragToken: string }>
    }
    void host.call(CHAT_DRAG_METHOD, { path }).then(({ dragToken }) => {
      if (node.isConnected && typeof dragToken === 'string') chatDrag = { path, token: dragToken, expires }
    }).catch(() => {}).finally(() => { preparingChatDrag = false })
  }
  node.addEventListener('pointerenter', prepareChatDrag)
  node.addEventListener('pointerdown', prepareChatDrag)
  node.addEventListener('dragstart', (e) => {
    if (!rootId || !e.dataTransfer) {
      e.preventDefault()
      return
    }
    draggedEntry = { root: rootId, path: row.path }
    e.dataTransfer.effectAllowed = 'copyMove'
    e.dataTransfer.setData(ENTRY_DRAG_TYPE, row.path)
    const path = absPath(row.path)
    e.dataTransfer.setData('text/plain', path)
    if (chatDrag?.path === path && chatDrag.expires > Date.now()) {
      e.dataTransfer.setData(CHAT_DRAG_TYPE, chatDrag.token)
      chatDrag = undefined
    }
    const selection = document.getSelection()
    if (selection?.anchorNode && selection.focusNode && list.contains(selection.anchorNode) && list.contains(selection.focusNode)) {
      selection.removeAllRanges()
    }
    const preview = h('div', { className: 'entry-drag-preview' },
      icon(isDir ? 'folder' : 'file', 15), h('span', { className: 'drag-name', textContent: row.name }))
    preview.setAttribute('aria-hidden', 'true')
    document.body.append(preview)
    e.dataTransfer.setDragImage(preview, 12, Math.round(preview.offsetHeight / 2))
    requestAnimationFrame(() => preview.remove())
  })
  node.addEventListener('dragend', () => finishEntryDrag())
  node.addEventListener('click', (event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey) {
      selectRow(node, event.shiftKey, event.ctrlKey || event.metaKey)
      return
    }
    if (selectedPaths.size) clearSelection()
    selectionAnchor = row.path
    if (isDir) toggleDir(row.path, !row.open)
    else {
      rememberTerm()
      void openFile(row.path)
    }
  })
  return node
}

const ENTRY_DRAG_TYPE = 'application/x-encoding-explorer-entry'
const CHAT_DRAG_TYPE = 'application/x-orca-plugin-chat-file'
const CHAT_DRAG_METHOD = 'workspace.prepareChatFileDrag'

/** Highlight the folder currently under the drag, clearing the previous one. */
function markDropTarget(target: HTMLElement | null): void {
  if (dropTarget === target) return
  dropTarget?.classList.remove('drop-target')
  dropTarget = target
  dropTarget?.classList.add('drop-target')
}

/** Reset drag state and run any list redraw that was postponed during the drag. */
function finishEntryDrag(): void {
  draggedEntry = null
  markDropTarget(null)
  if (redrawAfterDrag) {
    redrawAfterDrag = false
    renderList()
  }
}

/** The folder row under a drag event that may accept the dragged entry, or null (wrong root, filtering, same parent, or into itself). */
function dropFolder(e: DragEvent): { element: HTMLElement; path: string } | null {
  if (!draggedEntry || draggedEntry.root !== rootId || !e.dataTransfer?.types.includes(ENTRY_DRAG_TYPE)) return null
  const element = e.target instanceof Element ? e.target.closest<HTMLElement>('.trow.dir, .tree-head') : null
  if (!element || (element.classList.contains('tree-head') && filter.value.trim())) return null
  const path = element.dataset.path ?? ''
  if (path === parentOf(draggedEntry.path) || under(path, draggedEntry.path)) return null
  return { element, path }
}

list.addEventListener('dragover', (e) => {
  const folder = dropFolder(e)
  markDropTarget(folder?.element ?? null)
  if (!folder || !e.dataTransfer) return
  e.preventDefault()
  e.dataTransfer.dropEffect = 'move'
})

list.addEventListener('dragleave', (e) => {
  if (!(e.relatedTarget instanceof Node) || !dropTarget?.contains(e.relatedTarget)) markDropTarget(null)
})

list.addEventListener('drop', (e) => {
  const folder = dropFolder(e)
  const entry = draggedEntry
  if (!entry) return
  e.preventDefault()
  const internal = e.dataTransfer?.getData(ENTRY_DRAG_TYPE) === entry.path
  finishEntryDrag()
  if (folder && internal) {
    void moveEntry(entry.root, entry.path, folder.path).then((error) => {
      if (error) notify(error, true)
    })
  }
})

/** Expand or collapse a folder in the tree. */
function toggleDir(path: string, open: boolean): void {
  if (filter.value.trim()) return // a filter shows every matching folder open
  const set = openDirs()
  if (open) set.add(path)
  else set.delete(path)
  renderList()
  ;(list.querySelector(`.trow[data-path="${CSS.escape(path)}"]`) as HTMLElement | null)?.focus()
}

// Explorer keys on the tree: ↑/↓ move, → opens a folder, ← closes it or goes to its parent.
list.addEventListener('keydown', (e) => {
  const row = (e.target as HTMLElement).closest('.trow') as HTMLElement | null
  if (!row) return
  const rows = Array.from(list.querySelectorAll<HTMLElement>('button.trow'))
  const i = rows.indexOf(row)
  const path = row.dataset.path ?? ''
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault()
    const next = rows[Math.max(0, Math.min(rows.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]
    if (next && e.shiftKey) selectRow(next, true, e.ctrlKey || e.metaKey, row)
    next?.focus()
  } else if (e.code === 'Space' && (e.ctrlKey || e.metaKey || e.shiftKey)) {
    e.preventDefault()
    selectRow(row, e.shiftKey, e.ctrlKey || e.metaKey)
  } else if (e.key === 'Escape' && selectedPaths.size) {
    e.preventDefault()
    clearSelection()
  } else if (e.key === 'ArrowRight' && row.dataset.kind === 'dir') {
    e.preventDefault()
    if (row.getAttribute('aria-expanded') === 'true') rows[i + 1]?.focus()
    else toggleDir(path, true)
  } else if (e.key === 'F2') {
    e.preventDefault()
    renameEntry(path, row.dataset.kind === 'dir')
  } else if (e.key === 'Delete') {
    e.preventDefault()
    if (selectedPaths.size) deleteEntries(selectedPaths)
    else deleteEntry(path, row.dataset.kind === 'dir')
  } else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
    e.preventDefault()
    const r = row.getBoundingClientRect()
    openRowMenu(path, row.dataset.kind === 'dir', r.left + 32, r.bottom, row)
  } else if (e.key === 'ArrowLeft') {
    e.preventDefault()
    if (row.dataset.kind === 'dir' && row.getAttribute('aria-expanded') === 'true') toggleDir(path, false)
    else {
      const parent = path.slice(0, Math.max(0, path.lastIndexOf('/')))
      ;(list.querySelector(`.trow[data-path="${CSS.escape(parent)}"]`) as HTMLElement | null)?.focus()
    }
  }
})

// ---------------------------------------------------------------------------------------------
// Right-click menu on the tree: new, rename, duplicate, delete (Recycle Bin), copy paths, reveal
// ---------------------------------------------------------------------------------------------
type FsOp = 'newFile' | 'newFolder' | 'rename' | 'move' | 'duplicate' | 'delete' | 'reveal'
/** The row created or renamed last: it pulses once and is scrolled into view. */
let justMade: string | null = null
const IS_MAC = /mac/i.test(navigator.platform)
const REVEAL_LABEL = IS_MAC ? 'Reveal in Finder' : /win/i.test(navigator.platform) ? 'Reveal in File Explorer' : 'Open containing folder'

/** Parent folder of a root-relative path ('' for the root). */
const parentOf = (rel: string): string => (rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '')
/** Last segment of a root-relative path. */
const nameOfPath = (rel: string): string => rel.slice(rel.lastIndexOf('/') + 1)
/** True if `path` is `rel` itself or inside it. */
const under = (path: string, rel: string): boolean => path === rel || path.startsWith(`${rel}/`)
/** New path of `path` after `from` was moved or renamed to `to`. */
const moved = (path: string, from: string, to: string): string => (path === from ? to : `${to}${path.slice(from.length)}`)

/** The absolute path of a root-relative path, with the root's own separator. */
function absPath(rel: string): string {
  const sepChar = rootPath.includes('\\') || !rootPath.includes('/') ? '\\' : '/'
  const base = rootPath.replace(/[\\/]+$/, '')
  return rel ? `${base}${sepChar}${rel.split('/').join(sepChar)}` : rootPath
}

/** Names already in a folder (lower-case), from the tree's last read of it. */
function takenIn(dir: string): Set<string> {
  const listing = dirs.get(dir)
  return new Set(listing && typeof listing === 'object' && 'entries' in listing ? listing.entries.map((e) => e.name.toLowerCase()) : [])
}

const toast = h('div', { className: 'lev-toast', hidden: true, role: 'status' })
document.body.append(toast)
let toastTimer: ReturnType<typeof setTimeout> | undefined
/** Show a short toast; errors stay visible longer. */
function notify(text: string, error = false): void {
  toast.replaceChildren(icon(error ? 'triangle-alert' : 'check', 13), text)
  toast.classList.toggle('error', error)
  toast.hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => (toast.hidden = true), error ? 4000 : 1800)
}

/** Copy text to the clipboard and report the result in a toast. */
async function copyLabelled(text: string, what: string): Promise<void> {
  try {
    await copyText(text)
    notify(`Copied ${what}: ${text}`)
  } catch (err) {
    notify(`Could not copy: ${errorText(err)}`, true)
  }
}

/** Run a file operation in the host for the open folder; returns the resulting path, if any. */
async function runFs(op: FsOp, path: string, name?: string): Promise<string | null> {
  if (!rootId) throw new Error('No folder is open.')
  const { path: result } = await orca.plugin.request('lev.fs', { rootId, op, path, ...(name === undefined ? {} : { name }) })
  return result
}

/** Reads a folder again in place (the old listing stays on screen until the new one arrives). */
async function reloadDir(path: string, redraw = true): Promise<void> {
  if (!rootId) return
  const id = rootId
  const mine = dirs
  await orca.plugin
    .request('lev.dir', { rootId: id, path })
    .then((listing) => mine.set(path, listing))
    .catch(() => mine.delete(path))
    .finally(() => {
      if (redraw && mine === dirs && id === rootId && !filesView.hidden) renderList()
    })
}

/** Keeps the tree, the search index, open folders and the open file in step after a change. */
function afterChange(op: FsOp, from: string, to: string | null, refresh = true): void {
  const set = openDirs()
  if (op === 'delete' || op === 'rename' || op === 'move') {
    for (const [path, kind] of [...selectedPaths]) {
      if (!under(path, from)) continue
      selectedPaths.delete(path)
      if (to) selectedPaths.set(moved(path, from, to), kind)
    }
    if (selectionAnchor !== null && under(selectionAnchor, from)) selectionAnchor = to ? moved(selectionAnchor, from, to) : null
    updateSelection()
    for (const key of [...dirs.keys()]) if (key !== '' && under(key, from)) dirs.delete(key)
    for (const key of [...set]) {
      if (!under(key, from)) continue
      set.delete(key)
      if (to) set.add(moved(key, from, to))
    }
    if (op === 'delete') files = files.filter((f) => !under(f.path, from))
    else if (to) files = files.map((f) => (under(f.path, from) ? { ...f, path: moved(f.path, from, to) } : f))
    for (const store of [recent, favorites]) {
      store.updateFiles((file) => {
        if (!samePath(file.root, rootPath) || !under(file.path, from)) return file
        return to ? { ...file, path: moved(file.path, from, to) } : null
      })
    }
    for (const [tab, saved] of tabFiles) {
      if (!under(saved.path, from)) continue
      if (to) tabFiles.set(tab, { ...saved, path: moved(saved.path, from, to) })
      else tabFiles.delete(tab)
    }
    if (openPath && under(openPath, from)) openPath = to ? moved(openPath, from, to) : null
  } else if (to && op === 'newFile') files = [...files, { path: to, size: 0 }]
  else if (to && op === 'duplicate') {
    const copies = files.filter((f) => under(f.path, from)).map((f) => ({ ...f, path: moved(f.path, from, to) }))
    files = [...files, ...copies]
  }
  if (to) {
    // Show the new entry: open the folders above it.
    for (const dir of ancestors(to)) set.add(dir)
    justMade = to
    revealMade = true
    setTimeout(() => {
      if (justMade === to) justMade = null
    }, 1700)
  }
  if (refresh) refreshAfterChange(to ? [from, to] : [from])
}
let revealMade = false

/** Reload the parent folders of changed paths, then update git state and the list. */
function refreshAfterChange(paths: string[]): void {
  for (const dir of new Set(paths.map(parentOf))) reloadDir(dir)
  void loadGit()
  renderList()
}

/** Ask for a name and create a new file or folder inside `dir`. */
function createIn(dir: string, kind: 'newFile' | 'newFolder'): void {
  const taken = takenIn(dir)
  const what = kind === 'newFile' ? 'file' : 'folder'
  void openSmallDialog({
    title: `New ${what}`,
    mark: kind === 'newFile' ? 'file-plus' : 'folder-plus',
    where: `In ${dir ? absPath(dir) : `${absPath('')} (root)`}`,
    input: { value: '', check: (v) => (v.trim() ? nameProblem(v, taken) : 'Type a name.') },
    ok: `Create ${what}`,
    run: async (name) => {
      try {
        const made = await runFs(kind, dir, name)
        afterChange(kind, dir ? `${dir}/${name}` : name, made)
        notify(`Created ${made}`)
        return null
      } catch (err) {
        return errorText(err)
      }
    }
  })
}

/** Ask for a new name and rename a file or folder. */
function renameEntry(path: string, isDir: boolean): void {
  const name = nameOfPath(path)
  const taken = takenIn(parentOf(path))
  void openSmallDialog({
    title: `Rename ${isDir ? 'folder' : 'file'}`,
    mark: 'pencil',
    where: absPath(path),
    input: { value: name, select: stemRange(name, isDir), check: (v) => nameProblem(v, taken, name) },
    ok: 'Rename',
    run: async (next) => {
      if (next === name) return null
      try {
        const made = await runFs('rename', path, next)
        afterChange('rename', path, made)
        notify(`Renamed to ${next}`)
        return null
      } catch (err) {
        return errorText(err)
      }
    }
  })
}

/** Move an entry into a folder; returns an error message, or null on success. Fails if the open folder changed. */
async function moveEntry(id: string, path: string, destination: string): Promise<string | null> {
  if (id !== rootId) return 'The open folder changed.'
  try {
    const { path: target } = await orca.plugin.request('lev.fs', { rootId: id, op: 'move', path, destination })
    if (!target) return 'The item could not be moved.'
    if (id === rootId) {
      afterChange('move', path, target)
      notify(`Moved ${nameOfPath(target)} to ${destination || 'the root folder'}`)
    }
    return null
  } catch (err) {
    return errorText(err)
  }
}

/** Ask for a destination folder and move the entry there. */
function promptMoveEntry(path: string, isDir: boolean): void {
  if (!rootId) return
  const id = rootId
  void openSmallDialog({
    title: 'Move to Folder',
    mark: 'folder-open',
    where: absPath(path),
    text: 'Enter a folder path relative to the open folder. Use . for the root folder.',
    input: { value: parentOf(path) || '.', check: (value) => value.trim() ? null : 'Enter a destination folder.' },
    ok: isDir ? 'Move folder' : 'Move file',
    run: async (value) => {
      const destination = value.replace(/\\/g, '/')
      if (destination.startsWith('/')) return 'Enter a path relative to the open folder.'
      return moveEntry(id, path, destination === '.' ? '' : destination.replace(/\/+$/, ''))
    }
  })
}

/** Delete one entry after confirmation. */
function deleteEntry(path: string, isDir: boolean): void {
  deleteEntries(new Map([[path, isDir ? 'folder' : 'file']]))
}

/** Delete the selection after confirmation, skipping entries already covered by a selected folder. */
function deleteEntries(selection: ReadonlyMap<string, PathReference['kind']>): void {
  if (!rootId || !selection.size) return
  const id = rootId
  // A selected folder already includes the selected entries inside it.
  let pending = [...selection.keys()].filter((path) =>
    !ancestors(path).some((dir) => selection.get(dir) === 'folder')
  )
  const multiple = pending.length > 1
  const first = pending[0]
  const name = nameOfPath(first)
  const isDir = selection.get(first) === 'folder'
  const count = isDir && !multiple ? (scannedTree().counts.get(first) ?? 0) : 0
  const inside = isDir ? (count > 0 ? ` and the ${count.toLocaleString()} files in it` : ' and everything in it') : ''
  const listed = pending.slice(0, 5).join('\n')
  const remaining = pending.length > 5 ? `\n…and ${pending.length - 5} more` : ''
  void openSmallDialog({
    title: multiple ? `Delete ${pending.length} items?` : `Delete ${isDir ? 'folder' : 'file'}?`,
    mark: 'trash-2',
    danger: true,
    where: multiple ? listed + remaining : absPath(first),
    text: multiple
      ? 'These items, including everything inside selected folders, can be restored from the Recycle Bin.'
      : `"${name}"${inside} will be moved to the Recycle Bin. You can restore it from there.`,
    ok: 'Move to Recycle Bin',
    run: async () => {
      const movedPaths: string[] = []
      const failures = new Map<string, string>()
      for (const path of pending) {
        if (rootId !== id) {
          failures.set(path, 'The open folder changed.')
          continue
        }
        try {
          await orca.plugin.request('lev.fs', { rootId: id, op: 'delete', path })
          movedPaths.push(path)
          if (rootId === id) afterChange('delete', path, null, false)
        } catch (err) {
          failures.set(path, errorText(err))
        }
      }
      pending = [...failures.keys()]
      if (movedPaths.length) {
        if (rootId === id) refreshAfterChange(movedPaths)
        notify(`Moved ${multiple ? `${movedPaths.length} item(s)` : name} to the Recycle Bin`)
      }
      if (!failures.size) return null
      const [path, message] = failures.entries().next().value!
      return multiple
        ? `${failures.size} item(s) could not be moved. ${path}: ${message} Choose Move to Recycle Bin to retry the remaining items.`
        : message
    }
  })
}

/** Duplicate a file or folder and report the new name. */
async function duplicateEntry(path: string): Promise<void> {
  try {
    const made = await runFs('duplicate', path)
    afterChange('duplicate', path, made)
    notify(`Duplicated as ${made ? nameOfPath(made) : ''}`)
  } catch (err) {
    notify(errorText(err), true)
  }
}

/** Show the entry in the system file manager. */
async function reveal(path: string): Promise<void> {
  try {
    await runFs('reveal', path)
  } catch (err) {
    notify(errorText(err), true)
  }
}

/** Menu items to copy an entry's name or paths, or reveal it in the file manager. */
function copyItems(path: string): MenuItem[] {
  return [
    { label: 'Copy name', icon: 'text-select', run: () => void copyLabelled(path ? nameOfPath(path) : lastSegment(rootPath), 'name') },
    { label: 'Copy path', icon: 'copy', kbd: 'Shift+Alt+C', run: () => void copyLabelled(absPath(path), 'path') },
    { label: 'Copy relative path', icon: 'link', run: () => void copyLabelled(path || '.', 'relative path') },
    { label: REVEAL_LABEL, icon: 'folder-open', run: () => void reveal(path) }
  ]
}

/** Open the context menu for a tree row; acts on the whole selection if the row is selected. */
function openRowMenu(path: string, isDir: boolean, x: number, y: number, from: HTMLElement): void {
  const selected = selectedPaths.has(path)
  const entries: PathReference[] = selected
    ? [...selectedPaths].map(([rel, kind]) => ({ path: absPath(rel), kind }))
    : [{ path: absPath(path), kind: isDir ? 'folder' : 'file' }]
  const ask: MenuItem = {
    label: entries.length > 1 ? 'Ask AI… (' + entries.length + ' items)' : 'Ask AI…',
    icon: 'sparkles',
    run: () => openAskPaths(entries, from)
  }
  if (entries.length > 1) {
    showTreeMenu(x, y, entries.length + ' selected', [
      ask,
      { label: 'Deselect this item', icon: 'x', run: () => { selectRow(from, false, true); from.focus() } },
      { label: 'Clear selection', icon: 'x', run: () => { clearSelection(); from.focus() } },
      'sep',
      { label: 'Delete selected items…', icon: 'trash-2', kbd: 'Del', danger: true, run: () => deleteEntries(selectedPaths) }
    ], from)
    return
  }

  const dir = isDir ? path : parentOf(path)
  const items: MenuItem[] = []
  if (!isDir) items.push({ label: 'Open', icon: 'file-text', kbd: 'Enter', run: () => void openFile(path) }, 'sep')
  items.push(
    ask,
    {
      label: selected ? 'Deselect' : 'Add to selection',
      icon: selected ? 'x' : 'check',
      run: () => { selectRow(from, false, true); from.focus() }
    },
    'sep',
    { label: 'New file…', icon: 'file-plus', run: () => createIn(dir, 'newFile') },
    { label: 'New folder…', icon: 'folder-plus', run: () => createIn(dir, 'newFolder') },
    'sep',
    ...copyItems(path),
    'sep',
    { label: 'Rename…', icon: 'pencil', kbd: 'F2', run: () => renameEntry(path, isDir) }
  )
  items.push(
    { label: 'Move to Folder…', icon: 'folder-open', run: () => promptMoveEntry(path, isDir) },
    { label: 'Duplicate', icon: 'copy-plus', run: () => void duplicateEntry(path) },
    { label: 'Delete', icon: 'trash-2', kbd: 'Del', danger: true, run: () => deleteEntry(path, isDir) }
  )
  showTreeMenu(x, y, path, items, from)
}

/** Open the context menu for the root folder row. */
function openRootMenu(x: number, y: number): void {
  if (!rootId || filter.value.trim()) return
  showTreeMenu(x, y, rootPath, [
    { label: 'Ask AI…', icon: 'sparkles', run: () => openAskPaths([{ kind: 'folder', path: rootPath }], filter) },
    'sep',
    { label: 'New file…', icon: 'file-plus', run: () => createIn('', 'newFile') },
    { label: 'New folder…', icon: 'folder-plus', run: () => createIn('', 'newFolder') },
    'sep',
    ...copyItems(''),
    'sep',
    { label: 'Refresh', icon: 'refresh-cw', run: () => refreshBtn.click() },
    { label: 'Collapse all folders', icon: 'list-collapse', run: () => { openDirs().clear(); renderList() } }
  ], null)
}

list.addEventListener('contextmenu', (e) => {
  if ((e.target as HTMLElement).closest('.trow')) return
  e.preventDefault()
  openRootMenu(e.clientX, e.clientY)
})
list.addEventListener('keydown', (e) => {
  // Shift+Alt+C on a row copies its full path, as in VS Code.
  const row = (e.target as HTMLElement).closest('.trow') as HTMLElement | null
  if (row && e.shiftKey && e.altKey && e.key.toLowerCase() === 'c') {
    e.preventDefault()
    void copyLabelled(absPath(row.dataset.path ?? ''), 'path')
  }
})

/** Draw the list of recently opened files, hidden when there are none. */
function renderRecentFiles(show: boolean): void {
  if (!show || recent.current.files.length === 0) {
    recentFilesSection.hidden = true
    return
  }
  const sizes = new Map(files.map((file) => [file.path, file.size]))
  const items = recent.current.files.filter((file) => !samePath(file.root, rootPath) || sizes.has(file.path) || scanning)
  recentFilesSection.hidden = items.length === 0
  const scroll = recentFileList.scrollTop
  recentFileList.replaceChildren(...items.map(({ root, path }) =>
    samePath(root, rootPath) ? fileItem(path, sizes.get(path) ?? 0) : otherFileItem(root, path)
  ))
  recentFileList.scrollTop = scroll
}

function isFavorite(path: string): boolean {
  return favorites.current.files.some((file) => samePath(rootPath, file.root) && path === file.path)
}

function syncFavorite(): void {
  const saved = openPath !== null && isFavorite(openPath)
  favoriteBtn.replaceChildren(icon('star', 15))
  favoriteBtn.title = saved ? 'Remove from favorites' : 'Add to favorites'
  favoriteBtn.setAttribute('aria-pressed', String(saved))
}

function toggleFavorite(path: string): void {
  if (!rootPath) return
  const saved = favorites.current.files.find((file) => samePath(rootPath, file.root) && path === file.path)
  if (saved) favorites.removeFile(saved.root, saved.path)
  else favorites.addFile(rootPath, path)
  syncFavorite()
  renderFavorites(!filter.value.trim())
}

function renderFavorites(show: boolean): void {
  const items = favorites.current.files
  favoritesSection.hidden = !show || !items.length
  if (!favoritesSection.hidden) favoritesList.replaceChildren(...items.map(({ root, path }) =>
    samePath(root, rootPath) ? fileItem(path, 0) : otherFileItem(root, path)
  ))
}

/** A recent-file button for the current folder, showing its size in the tooltip. */
function fileItem(path: string, size: number): HTMLElement {
  const slash = path.lastIndexOf('/')
  const item = h(
    'button',
    { type: 'button', className: 'item', title: `${path}${size ? ` · ${formatSize(size)}` : ''}` },
    kindIcon(path.slice(slash + 1)),
    h('span', { className: 'name', textContent: path.slice(slash + 1) }),
    h('span', { className: 'dir', textContent: slash >= 0 ? path.slice(0, slash) : '' })
  )
  item.addEventListener('click', () => void openFile(path))
  return item
}

/** Compare two paths ignoring case and separator style. */
const samePath = (a: string, b: string): boolean => a.replace(/\\/g, '/').toLowerCase() === b.replace(/\\/g, '/').toLowerCase()
/** Last folder or file name of an absolute path, ignoring trailing separators. */
const lastSegment = (p: string): string => p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || p

/** A recent file from another folder: opening it switches to that folder first. */
function otherFileItem(root: string, path: string): HTMLElement {
  const slash = path.lastIndexOf('/')
  const item = h(
    'button',
    { type: 'button', className: 'item', title: `${root} › ${path}` },
    kindIcon(path.slice(slash + 1)),
    h('span', { className: 'name', textContent: path.slice(slash + 1) }),
    h(
      'span',
      { className: 'dir' },
      h('span', { className: 'other', textContent: lastSegment(root) }),
      ` › ${slash >= 0 ? path.slice(0, slash) : '.'}`
    )
  )
  item.addEventListener('click', () => void openFolder(root, path))
  return item
}

/** Saves the current filter text as a recent search. */
function rememberTerm(): void {
  if (filter.value.trim()) {
    recent.addTerm(filter.value)
    renderRecent()
  }
}

/** A history chip with pick and remove buttons; Delete removes it from the keyboard. */
function chip(text: string, title: string, onPick: () => void, onRemove: () => void, lead: IconName = 'history'): HTMLElement {
  const pick = h('button', { type: 'button', className: 'pick', title }, icon(lead, 12), h('span', { className: 'txt', textContent: text }))
  const remove = h('button', { type: 'button', className: 'x', title: 'Remove from history' }, icon('x', 12))
  remove.setAttribute('aria-label', `Remove ${text} from history`)
  pick.addEventListener('click', onPick)
  remove.addEventListener('click', onRemove)
  pick.addEventListener('keydown', (e) => {
    if (e.key === 'Delete') onRemove()
  })
  return h('span', { className: 'chip' }, pick, remove)
}

/** Container for history chips; the mouse wheel scrolls it sideways. */
function historyTrack(items: HTMLElement[]): HTMLElement {
  const track = h('div', { className: 'recent-track' }, ...items)
  track.addEventListener('wheel', (event) => {
    if (event.ctrlKey || event.deltaX || !event.deltaY) return
    const distance = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? track.clientWidth : 1)
    const previous = track.scrollLeft
    track.scrollLeft += distance
    if (track.scrollLeft !== previous) event.preventDefault()
  }, { passive: false })
  return track
}

/** Recent searches (under the filter) and folders (under the path box) as chips. */
function renderRecent(): void {
  const { terms, folders } = recent.current
  folderBox.hidden = folders.length === 0
  folderBox.replaceChildren(
    ...(folders.length === 0
      ? []
      : [
          h('span', { className: 'label', title: 'Recent folders' }, icon('folder-tree', 14), 'Folders'),
          historyTrack(folders.map((p) =>
            chip(
              lastSegment(p),
              `Open ${p}`,
              () => void openFolder(p),
              () => {
                recent.removeFolder(p)
                renderRecent()
              },
              'folder'
            )
          ))
        ])
  )
  recentBox.hidden = terms.length === 0
  if (terms.length === 0) {
    recentBox.replaceChildren()
    return
  }
  const clear = h('button', { type: 'button', className: 'clear-recent', title: 'Forget all recent searches, folders and files' }, icon('trash-2', 13), 'Clear')
  clear.addEventListener('click', () => {
    recent.clear()
    renderRecent()
    renderList()
  })
  recentBox.replaceChildren(
    h('span', { className: 'label', title: 'Recent searches' }, icon('clock', 14), 'Searches'),
    historyTrack(terms.map((t) =>
      chip(
        t,
        `Search "${t}" again`,
        () => {
          filter.value = t
          recent.addTerm(t)
          renderRecent()
          renderList()
          filter.focus()
        },
        () => {
          recent.removeTerm(t)
          renderRecent()
        }
      )
    )),
    clear
  )
}

/** One status line under the path box, with its icon. */
function setSourceText(text: string, name: IconName): void {
  source.replaceChildren(icon(name, 12), h('span', { className: 'txt', textContent: text }))
}

/** Show the current folder source label and path in the header, optionally as an error. */
function setSource(text: string, path: string, error = false): void {
  source.replaceChildren(icon(follow ? 'house' : 'folder-open', 12), h('span', { className: 'txt', textContent: text }))
  source.dataset.text = text
  source.classList.toggle('error', error)
  pathInput.value = path
  pathInput.removeAttribute('aria-invalid')
  wsBtn.setAttribute('aria-pressed', String(follow))
}

/** Switches to a new root: clears the list and returns to it from the viewer. */
function enterRoot(id: string | null, path: string): void {
  redrawAfterDrag = false
  finishEntryDrag()
  if (id !== rootId) clearSelection()
  rootId = id
  rootPath = path
  openPath = null
  fileRevision = treeRevision = null
  readId++
  scanId++
  readingFile = scanning = false
  files = []
  dirs = new Map()
  git = null
  gitKey = ''
  filter.value = ''
  jumpBack.length = 0
  syncBack()
  sourceView.close()
  mrView.close()
  workspaceSearch.reset()
  selectSection('files', false)
  tabFiles.clear()
  filesScroll = 0
  list.scrollTop = 0
  gitSection = 'git'
}

/** Follows the workspace focused in Orca; an unchanged focus keeps the list and the open file. */
async function loadCurrent(force = false): Promise<void> {
  if (!follow || (openingPath && !force)) return
  const previousSection = section
  const previousGitView = sourceView.currentView
  const request = ++locationRequest
  openingPath = false
  try {
    const current = await orca.plugin.request('lev.current', undefined)
    if (request !== locationRequest || !follow) return
    const nextId = current.root?.id ?? null
    if (!force && nextId === rootId && nextId !== null) return
    if (current.root && nextId === rootId && current.root.path === rootPath) {
      setSource(`Orca workspace · ${current.root.name}`, rootPath)
      return
    }
    enterRoot(nextId, current.root?.path ?? '')
    if (!current.root) {
      setSource('No workspace focused in Orca: type a folder path above.', '')
      meta.textContent = ''
      message(current.reason === 'remote'
        ? 'The focused workspace runs over SSH; this viewer only reads local files.'
        : 'Focus a local workspace in Orca to browse its files.')
      return
    }
    setSource(`Orca workspace · ${current.root.name}`, current.root.path)
    restoreSection(previousSection, previousGitView)
    await loadFiles()
  } catch (err) {
    if (request === locationRequest) message(`Could not read the focused workspace: ${errorText(err)}`)
  }
}

/** Opens a typed or remembered folder (or the folder of a file) and stops following Orca. */
async function openFolder(input: string, file: string | null = null, restore = false): Promise<void> {
  if (!input.trim()) return
  const previousSection = section
  const previousGitView = sourceView.currentView
  const request = ++locationRequest
  openingPath = true
  pathInput.value = input
  try {
    const opened = await orca.plugin.request('lev.open', restore ? { path: input, restore: true } : { path: input })
    if (request !== locationRequest) return
    follow = false
    saveActiveFolder(opened.root.path)
    const sameRoot = rootId === opened.root.id && files.length > 0
    if (!sameRoot) enterRoot(opened.root.id, opened.root.path)
    else selectSection('files', false)
    setSource(`Folder · ${opened.root.name}`, opened.root.path)
    recent.addFolder(opened.root.path)
    renderRecent()
    const target = file ?? opened.file
    if (!target) restoreSection(previousSection, previousGitView)
    if (!sameRoot) await loadFiles()
    if (request !== locationRequest) return
    if (target) await openFile(target)
  } catch (err) {
    if (request !== locationRequest) return
    pathInput.setAttribute('aria-invalid', 'true')
    setSourceText(errorText(err), 'triangle-alert')
    source.classList.add('error')
  } finally {
    if (request === locationRequest) openingPath = false
  }
}

function restoreSection(previous: Section, gitView: typeof sourceView.currentView): void {
  if (previous === 'files' || !rootId) return
  selectSection(previous, false)
  if (previous === 'git') sourceView.showTab(gitView)
}

/** Scan the open folder for files; a background scan keeps the current view. Returns false if there is no folder. */
async function loadFiles(background = false): Promise<boolean> {
  if (!rootId) return false
  const id = rootId
  const scan = ++scanId
  /** True while this scan is still the latest one for the same folder. */
  const current = () => id === rootId && scan === scanId
  scanning = true
  if (!background) {
    meta.textContent = ''
    // The tree draws from the folder itself right away; the search index fills in behind it.
    dirs = new Map()
    renderList()
  }
  void loadGit()
  try {
    // The list comes in pages (an answer is at most 1 MiB); the first call runs the scan.
    const all: typeof files = []
    let offset: number | null = 0
    let cut = false
    while (offset !== null) {
      const page: { files: typeof files; total: number; truncated: boolean; next: number | null } =
        await orca.plugin.request('lev.list', { rootId: id, offset })
      if (!current()) return false
      all.push(...page.files)
      cut = page.truncated
      offset = page.next
    }
    files = all
    truncated = cut
    if (background) {
      // Keep the rendered tree in place and refresh the root and expanded folders together.
      const expanded = ['', ...openDirs()].filter((path) => dirs.get(path) !== 'loading')
      // Read in sequence so one scan cannot flood the worker with folder requests.
      for (const dir of expanded) {
        if (!current()) return false
        await reloadDir(dir, false)
      }
    }
    return current()
  } catch {
    if (current() && !background) files = [] // the tree still works; only the search index is missing
    return false
  } finally {
    if (current()) {
      scanning = false
      if (!filesView.hidden) renderList()
      workspaceSearch.indexChanged()
    }
  }
}

const FILESYSTEM_POLL_MS = 1_500
let checkingChanges = false

/** Poll the host for changes to the folder and the open file while the panel is visible. */
async function checkForChanges(): Promise<void> {
  if (!rootId || checkingChanges || document.visibilityState !== 'visible') return
  const id = rootId
  const path = viewerView.hidden ? null : openPath
  const request = readId
  checkingChanges = true
  try {
    const changes = await orca.plugin.request('lev.changes', { rootId: id, path })
    if (id !== rootId) return
    if (path !== null && !viewerView.hidden && openPath === path && request === readId && !readingFile &&
        changes.file !== fileRevision) {
      if (changes.file === null) {
        fileRevision = null
        showMessage(`The file is no longer available at ${path}.`)
      } else {
        await openFile(path, changes.file)
      }
    }
    if (id === rootId && !scanning && changes.tree !== treeRevision && await loadFiles(true) && id === rootId) {
      treeRevision = changes.tree
    }
  } catch {
    // A root may disappear or change while a request is in flight. Retry on the next check.
  } finally {
    checkingChanges = false
  }
}

setInterval(() => void checkForChanges(), FILESYSTEM_POLL_MS)
document.addEventListener('visibilitychange', () => void checkForChanges())

/** Decode base64 into `target` at an offset and return the number of bytes written. */
function base64ToBytes(data: string, target: Uint8Array, at: number): number {
  const raw = atob(data)
  for (let i = 0; i < raw.length; i++) target[at + i] = raw.charCodeAt(i)
  return raw.length
}

/** Open a file in the viewer; stale replies are dropped if another file or folder was opened meanwhile. */
async function openFile(path: string, updatedRevision?: string, position?: ViewerPosition): Promise<boolean> {
  if (!rootId) return false
  if (updatedRevision === undefined && (viewerView.hidden || openPath !== path)) rememberNavigation({ root: rootId, section, file: path })
  const id = rootId
  const request = ++readId
  /** True while this read is still the latest one and the viewer is shown. */
  const active = () => id === rootId && request === readId && !viewerView.hidden
  readingFile = true
  openPath = path
  syncFavorite()
  if (updatedRevision === undefined) {
    fileRevision = null
    recent.addFile(rootPath, path)
    showMessage('Reading…')
    if (!filesView.hidden) renderRecentFiles(!filter.value.trim())
  }
  viewerView.hidden = false
  paneBody.classList.add('lev-reading')
  syncReadingSidebar()
  // Folder muted, file name bold; the label is right-to-left so a long path keeps the name visible.
  const cut = path.lastIndexOf('/')
  pathLabel.replaceChildren(cut >= 0 ? `${path.slice(0, cut + 1)}` : '', h('b', { textContent: path.slice(cut + 1) }))
  pathLabel.title = path
  pathIcon.replaceChildren(kindIcon(path.slice(cut + 1)))
  try {
    const first = await orca.plugin.request('lev.read', { rootId: id, path, offset: 0 })
    if (!active()) return false
    const bytes = new Uint8Array(first.size)
    let filled = base64ToBytes(first.data, bytes, 0)
    while (filled < first.size) {
      const chunk = await orca.plugin.request('lev.read', { rootId: id, path, offset: filled })
      if (!active()) return false
      // A save between chunks invalidates this read. The next poll retries the newest revision.
      if (chunk.revision !== first.revision) return false
      const n = base64ToBytes(chunk.data, bytes, filled)
      if (n === 0) break
      filled += n
    }
    fileRevision = first.revision
    const name = path.slice(path.lastIndexOf('/') + 1)
    const dot = name.lastIndexOf('.')
    const data = bytes.subarray(0, filled)
    // No text encoding: images are drawn, anything else opens as a hex dump.
    if (/\.(?:xlsx|xlsm)$/i.test(name) || looksBinary(data) || imageMime(data)) {
      showBinary(data, name, updatedRevision !== undefined)
      if (position) restoreViewerPosition(position)
      return false
    }
    // No suffix: pass the whole name so Dockerfile, Makefile and the like still get highlighted.
    showFile(data, dot > 0 ? name.slice(dot + 1) : name, name, updatedRevision !== undefined)
    if (position) restoreViewerPosition(position)
    return true
  } catch (err) {
    if (active()) {
      fileRevision = updatedRevision ?? null
      showMessage(`Could not read ${path}: ${errorText(err)}`)
    }
    return false
  } finally {
    if (request === readId) readingFile = false
  }
}

/** Close the viewer and return to the file list, dropping the jump history. */
function hideViewer(): void {
  jumpBack.length = 0
  syncBack()
  closeDefinitions()
  readId++
  readingFile = false
  viewerView.hidden = true
  paneBody.classList.remove('lev-reading')
}

function backToList(): void {
  if (!viewerView.hidden) rememberNavigation({ root: rootId, section, file: null })
  hideViewer()
  if (section === 'search') {
    workspaceSearch.focus()
    return
  }
  // Reveal the file that was open: its folders open, its row marked and scrolled into view.
  if (openPath) for (const dir of ancestors(openPath)) openDirs().add(dir)
  void loadGit()
  revealPending = openPath !== null
  renderList()
  filter.focus()
}

refreshBtn.addEventListener('click', () => {
  if (rootId) {
    void loadFiles(true)
    if (section === 'git') sourceView.refresh()
    if (section === 'mr') mrView.refresh()
  } else if (follow) void loadCurrent(true)
})
browseBtn.addEventListener('click', async () => {
  browseBtn.disabled = true
  setSourceText('Choose a folder in the dialog…', 'folder-search')
  source.classList.remove('error')
  try {
    // The dialog waits for the user, so the request may take minutes.
    const { path } = await orca.plugin.request('lev.pickFolder', { start: rootPath }, { timeoutMs: 11 * 60 * 1000 })
    if (path) await openFolder(path)
    else setSource(source.dataset.text ?? '', rootPath)
  } catch (err) {
    setSourceText(errorText(err), 'triangle-alert')
    source.classList.add('error')
  } finally {
    browseBtn.disabled = false
  }
})
wsBtn.addEventListener('click', () => {
  follow = true
  saveActiveFolder(null)
  void loadCurrent(true)
})
pathInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault()
    void openFolder(pathInput.value)
  } else if (e.key === 'Escape') {
    pathInput.value = rootPath
    pathInput.removeAttribute('aria-invalid')
  }
})
pathInput.addEventListener('input', () => pathInput.removeAttribute('aria-invalid'))
// Orca tells the panel when the focused workspace changes; reload only when it really moved.
orca.on('workspace.changed', () => { if (!restoringLocation) void loadCurrent() })
filter.addEventListener('input', renderList)
filter.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    rememberTerm()
    ;(list.querySelector('.trow.file') as HTMLButtonElement | null)?.click()
  }
})
backBtn.addEventListener('click', goBack)
editBtn.addEventListener('click', async () => {
  if (!rootId || !openPath) return
  editBtn.disabled = true
  try {
    await orca.plugin.request('lev.edit', { rootId, path: openPath })
  } catch (err) {
    notify(`Could not open in Orca: ${errorText(err)}`, true)
  } finally {
    editBtn.disabled = false
  }
})
reloadBtn.addEventListener('click', () => {
  if (openPath) void openFile(openPath)
})
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'p') {
    e.preventDefault()
    quickNav.click()
  }
  if (e.altKey && e.key === 'ArrowLeft' && !viewerView.hidden) {
    e.preventDefault()
    goBack()
  }
})
// Side buttons navigate panel locations, including files and top-level features.
document.addEventListener('mousedown', (e) => {
  if (e.button === 3 || e.button === 4) e.preventDefault()
})
document.addEventListener('mouseup', (e) => {
  if (e.button !== 3 && e.button !== 4) return
  e.preventDefault()
  if (section === 'mr' && (e.button === 3 ? mrView.stepBack() : mrView.stepForward())) return
  void navigateHistory(e.button === 3 ? -1 : 1)
})
document.addEventListener('auxclick', (e) => {
  if (e.button === 3 || e.button === 4) e.preventDefault()
})

// Ctrl/Cmd+click on a name in the viewer: go to where it is declared; several places open a list.
const jumpBack: Array<{ path: string; line: number }> = []
/** Open a file (if not already shown) and scroll to a position. */
async function showAt(path: string, index: number): Promise<void> {
  if ((path !== openPath || viewerView.hidden) && !await openFile(path)) return
  goToLine(index)
}
/** One step back through the Ctrl+click jumps; with none left, back to the file list. */
function goBack(): void {
  const previous = jumpBack.pop()
  syncBack()
  if (previous) void showAt(previous.path, previous.line)
  else backToList()
}
/** Update the back button label and tooltip from the jump history. */
function syncBack(): void {
  const n = jumpBack.length
  const last = jumpBack[n - 1]
  backBtn.replaceChildren(icon('arrow-left', 15), n ? `Back (${n})` : 'Files')
  backBtn.title = n && last ? `Back to ${last.path.slice(last.path.lastIndexOf('/') + 1)}:${last.line + 1} (Alt+←)` : 'Back to the file list (Alt+←)'
}
/** Jump to a definition hit, remembering the clicked line so Back can return to it. */
async function gotoHit(hit: DefinitionHit, from: number): Promise<void> {
  if (!rootId || !openPath) return
  // Come back to the line that was clicked, not to wherever the view happened to be scrolled.
  jumpBack.push({ path: openPath, line: from })
  if (jumpBack.length > 50) jumpBack.shift()
  syncBack()
  await showAt(hit.path, hit.line - 1)
}
onDefine(async ({ name, line, x, y }) => {
  if (!rootId || !openPath) return
  const id = rootId
  const from = openPath
  try {
    const { definitions, truncated } = await orca.plugin.request('lev.define', { rootId: id, name, path: from }, { timeoutMs: 60_000 })
    if (id !== rootId || from !== openPath) return
    // Clicking the declaration itself has nowhere to go.
    const others = definitions.filter((d) => !(d.path === from && d.line === line + 1))
    if (others.length === 0) notify(definitions.length ? `This is where ${name} is declared.` : `No declaration of "${name}" found.`)
    else if (others.length === 1) void gotoHit(others[0], line)
    else showDefinitions(name, others, truncated, x, y, (hit) => void gotoHit(hit, line))
  } catch (err) {
    notify(`Could not look up ${name}: ${errorText(err)}`, true)
  }
})

setClipboardWriter(copyText)
setIconLoader(async (names) => (await orca.plugin.request('lev.icons', { names })).svgs)

// Git blame in the viewer: the panel knows the open folder and file, so it supplies the data and
// the text behind the popup's "View commit" / "Line history" actions. Each closure reads the
// current root and file at call time, so switching files needs no re-wiring.
setBlameProviders({
  blame: async () => {
    if (!rootId || !openPath) throw new Error('No file is open.')
    return orca.plugin.request('lev.blame', { rootId, path: openPath }, { timeoutMs: 60_000 })
  },
  commit: async (hash) => {
    if (!rootId) throw new Error('No folder is open.')
    return (await orca.plugin.request('lev.sourceDiff', { rootId, selection: { commit: hash } }, { timeoutMs: 60_000 })).text
  },
  history: async (line) => {
    if (!rootId || !openPath) throw new Error('No file is open.')
    return (await orca.plugin.request('lev.lineHistory', { rootId, path: openPath, line }, { timeoutMs: 60_000 })).text
  }
})

// Right-click in the viewer -> "Ask AI…": the agent gets the file's full path with the code.
onAsk((code) => {
  if (!openPath) return
  const base = rootPath.replace(/[\\/]+$/, '')
  openAsk(code, base ? `${base}/${openPath}` : openPath)
})

void recent.load().then(() => {
  renderRecent()
  if (rootId && !filesView.hidden) renderList()
})
void favorites.load().then(() => {
  renderFavorites(!filter.value.trim())
  syncFavorite()
})
async function restoreActiveFolder(): Promise<void> {
  const request = locationRequest
  const saved = await orca.storage?.get(ACTIVE_FOLDER_KEY).catch(() => null)
  if (request !== locationRequest) return
  if (typeof saved === 'string' && saved.length > 0 && saved.length <= 4096) {
    await openFolder(saved, null, true)
    // A newer folder selection or Home click owns the panel now.
    if (locationRequest !== request + 1 || !follow) return
  }
  await loadCurrent(true)
}
void restoreActiveFolder().finally(() => { restoringLocation = false })
