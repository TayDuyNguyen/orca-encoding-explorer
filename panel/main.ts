/**
 * Encoding Explorer as a sidebar panel: pick a file, the worker reads its raw bytes, and the
 * shared viewer decodes and shows them. Read-only. The panel follows the workspace focused in Orca
 * until the user types a folder (or file) path; ⌂ goes back to following Orca. One history of
 * searches, folders and files is kept for the whole plugin.
 */
import '../shared/protocol'
import { onAsk, setClipboardWriter, showFile, showMessage, viewerRoot } from '../editor/viewer'
import { detectBom, detectEncoding } from '../editor/encoding'
import { RecentStore } from './recent'
import { copyText, openAsk } from './ask'
import { attachSuggest, type Suggestion } from './suggest'
import { ancestors, buildTree, visibleRows, type Folder, type Row } from './tree'


const style = document.createElement('style')
style.textContent = `
html, body { height: 100%; }
.pane { display: flex; flex-direction: column; height: 100vh; }
.pane > [hidden] { display: none !important; }
.files { display: flex; flex-direction: column; min-height: 0; flex: 1; }
.files-head { display: grid; gap: 6px; padding: 8px 10px; border-bottom: 1px solid var(--orca-border, #333);
  background: var(--orca-card, #252526); }
.files-head .row1 { display: flex; gap: 6px; }
.files-head .path-input { flex: 1; min-width: 0; font-family: var(--orca-font-mono, ui-monospace, Consolas, monospace); }
.files-head .path-input[aria-invalid="true"] { border-color: var(--orca-destructive, #c33); }
.ws-source { font-size: 11px; color: var(--orca-muted-foreground, #aaa); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ws-source.error { color: var(--orca-destructive, #f66); }
.trow { display: flex; align-items: center; gap: 4px; width: 100%; height: 22px; border: 0; border-radius: 0;
  background: none; text-align: left; padding: 0 8px 0 6px; cursor: pointer; white-space: nowrap; font-size: 13px; }
.trow:hover { background: color-mix(in srgb, var(--orca-accent, #094771) 45%, transparent); }
.trow:focus-visible, .trow.current { background: var(--orca-accent, #094771); color: var(--orca-accent-foreground, #fff); outline: none; }
.trow .chev { flex: 0 0 12px; text-align: center; font-size: 10px; color: var(--orca-muted-foreground, #aaa); }
.trow .icon { flex: 0 0 18px; text-align: center; font-size: 12px; }
.trow .tname { overflow: hidden; text-overflow: ellipsis; }
.trow .tinfo { margin-left: auto; padding-left: 8px; font-size: 11px; color: var(--orca-muted-foreground, #aaa); }
.trow:focus-visible .tinfo, .trow.current .tinfo, .trow:focus-visible .chev, .trow.current .chev { color: inherit; opacity: .8; }
.tree-head { display: flex; align-items: center; }
.trow.binary .tname { opacity: .55; }
.trow .tag { flex: 0 0 auto; padding: 0 5px; border-radius: 3px; font-size: 10px; line-height: 14px;
  border: 1px solid var(--orca-border, #555); color: var(--orca-muted-foreground, #aaa); }
.trow.note { cursor: default; font-size: 11px; color: var(--orca-muted-foreground, #aaa); }
.trow.note:hover { background: none; }
.collapse-all { margin-left: auto; height: 18px; padding: 0 4px; border: 0; background: none; cursor: pointer;
  color: var(--orca-muted-foreground, #aaa); }
.item .other { color: var(--orca-primary, #4fc1ff); }
.files-head input { width: auto; flex: 1; min-width: 0; }
.files-meta { color: var(--orca-muted-foreground, #aaa); font-size: 11px; }
.list { flex: 1; overflow: auto; padding: 4px 0; }
.item { display: block; width: 100%; height: auto; border: 0; border-radius: 0; background: none;
  text-align: left; padding: 4px 10px; cursor: pointer; }
.item:hover, .item:focus-visible { background: var(--orca-accent, #094771); color: var(--orca-accent-foreground, #fff); outline: none; }
.item .name { display: block; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.item .dir { display: block; font-size: 11px; color: var(--orca-muted-foreground, #aaa); overflow: hidden;
  text-overflow: ellipsis; white-space: nowrap; }
.item:hover .dir { color: inherit; opacity: .8; }
.recent { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; }
.recent[hidden] { display: none; }
.recent .label { font-size: 11px; color: var(--orca-muted-foreground, #aaa); margin-right: 2px; }
.chip { display: inline-flex; align-items: center; max-width: 100%; height: 22px; padding: 0 2px 0 8px; gap: 2px;
  border: 1px solid var(--orca-border, #444); border-radius: 11px; background: none; font-size: 12px; cursor: pointer; }
.chip > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.chip:hover, .chip:focus-visible { background: var(--orca-accent, #094771); color: var(--orca-accent-foreground, #fff); outline: none; }
.chip .x { width: 18px; height: 18px; padding: 0; border: 0; border-radius: 9px; background: none; color: inherit; opacity: .7; }
.chip .x:hover { opacity: 1; background: rgba(127, 127, 127, .3); }
.clear-recent { height: 22px; padding: 0 6px; border: 0; background: none; font-size: 11px; cursor: pointer;
  color: var(--orca-muted-foreground, #aaa); text-decoration: underline; }
.section { padding: 6px 10px 2px; font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: .04em;
  color: var(--orca-muted-foreground, #aaa); }
.msg { padding: 16px 10px; color: var(--orca-muted-foreground, #aaa); }
.viewer { display: flex; flex-direction: column; min-height: 0; flex: 1; }
.viewer-head { display: flex; align-items: center; gap: 8px; padding: 6px 10px;
  border-bottom: 1px solid var(--orca-border, #333); background: var(--orca-card, #252526); }
.viewer-head .path { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  direction: rtl; text-align: left; color: var(--orca-muted-foreground, #aaa); }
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

const pathInput = h('input', {
  type: 'text',
  className: 'path-input',
  placeholder: 'Folder or file path, then Enter…',
  title: 'Type or paste a local folder or file path (quotes and file:// links are fine) and press Enter',
  spellcheck: false
})
const browseBtn = h('button', { type: 'button', title: 'Choose a folder… (opens the system folder dialog)', textContent: '📂' })
const wsBtn = h('button', { type: 'button', title: 'Follow the workspace focused in Orca', textContent: '⌂' })
const refreshBtn = h('button', { type: 'button', title: 'Scan the folder again', textContent: '↻' })
const source = h('div', { className: 'ws-source' })
const folderBox = h('div', { className: 'recent', hidden: true })
const filter = h('input', { type: 'search', placeholder: 'Filter files (name or folder)…', spellcheck: false })
const meta = h('div', { className: 'files-meta' })
const recentBox = h('div', { className: 'recent', hidden: true })
const list = h('div', { className: 'list' })
const backBtn = h('button', { type: 'button', title: 'Back to the file list (Alt+←)', textContent: '← Files' })
const pathLabel = h('span', { className: 'path' })
const reloadBtn = h('button', { type: 'button', title: 'Read the file from disk again', textContent: '↻' })
// Path box: folders and files of the folder being typed. A folder goes one level deeper, a file opens.
const pathSuggest = attachSuggest(
  pathInput,
  async (value) => {
    if (!value.trim()) {
      return recent.current.folders.map((p) => ({ label: p, icon: '🕘', value: p, detail: 'recent' }))
    }
    const { dir, entries } = await orca.plugin.request('lev.complete', { path: value })
    const sep = dir.includes('\\') || !dir.includes('/') ? '\\' : '/'
    return entries.map((e) => ({
      label: e.name,
      icon: e.kind === 'dir' ? '📁' : '📄',
      value: e.kind === 'dir' ? `${dir}${e.name}${sep}` : `${dir}${e.name}`
    }))
  },
  (item: Suggestion) => {
    pathInput.value = item.value
    if (/[\\/]$/.test(item.value) && item.icon !== '🕘') {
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
    icon: '📁',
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
  { className: 'files' },
  h('div', { className: 'files-head' }, h('div', { className: 'row1' }, pathInput, browseBtn, wsBtn, refreshBtn), source, folderBox, filter, recentBox, meta),
  list
)
const viewerView = h(
  'div',
  { className: 'viewer', hidden: true },
  h('div', { className: 'viewer-head' }, backBtn, pathLabel, reloadBtn),
  h('div', { className: 'viewer-body' }, viewerRoot)
)
document.body.append(h('div', { className: 'pane' }, filesView, viewerView))

let files: Array<{ path: string; size: number }> = []
let truncated = false
let openPath: string | null = null
let rootId: string | null = null
/** Absolute path of the folder being shown: the key recent files are remembered under. */
let rootPath = ''
/** True while the panel follows Orca's focused workspace; false after a folder was typed. */
let follow = true
// Recent searches and files live in the plugin's own local storage when it is granted.
const recent = new RecentStore(
  typeof orca.storage?.get === 'function'
    ? { get: (k) => orca.storage.get(k), set: (k, v) => orca.storage.set(k, v) }
    : null
)

const formatSize = (n: number): string =>
  n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`

const errorText = (err: unknown): string =>
  err instanceof Error ? err.message : typeof err === 'object' && err && 'message' in err ? String(err.message) : String(err)

function message(text: string): void {
  list.replaceChildren(h('div', { className: 'msg', textContent: text }))
}

function renderList(): void {
  const terms = filter.value.toLowerCase().split(/\s+/).filter(Boolean)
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
  if (terms.length === 0) {
    // Empty filter: recently opened files first, for a one-click reopen.
    const sizes = new Map(files.map((f) => [f.path, f.size]))
    const recentFiles = recent.current.files.filter((f) => !samePath(f.root, rootPath) || sizes.has(f.path) || scanning)
    if (recentFiles.length > 0) {
      items.push(h('div', { className: 'section', textContent: 'Recent files' }))
      for (const f of recentFiles) {
        items.push(samePath(f.root, rootPath) ? fileItem(f.path, sizes.get(f.path) ?? 0, true) : otherFileItem(f.root, f.path))
      }
    }
  }
  const collapse = h('button', { type: 'button', className: 'collapse-all', title: 'Collapse all folders', textContent: '⊟' })
  collapse.addEventListener('click', () => {
    openDirs().clear()
    renderList()
  })
  items.push(
    h(
      'div',
      { className: 'section tree-head', title: rootPath },
      h('span', { textContent: lastSegment(rootPath) || 'Files' }),
      terms.length === 0 ? collapse : ''
    )
  )
  for (const row of rows) items.push(treeRow(row))
  if (more > 0) items.push(h('div', { className: 'msg', textContent: `… ${more.toLocaleString()} more rows: close some folders or type in the filter.` }))
  const scroll = list.scrollTop
  list.replaceChildren(...items)
  list.scrollTop = scroll
  if (revealPending && list.querySelector('.trow.current')) {
    revealPending = false
    list.querySelector('.trow.current')?.scrollIntoView({ block: 'center' })
  }
}

const MAX_ROWS = 20000
let tree: { files: typeof files; root: Folder; counts: Map<string, number> } | null = null
let scanning = false
let revealPending = false
/** Open folders per root, kept while the panel lives, so coming back shows the same tree. */
const openByRoot = new Map<string, Set<string>>()
type DirListing = { entries: Array<{ name: string; kind: 'dir' | 'file'; size: number }>; truncated: boolean }
/** Folders already read for the tree, by relative path (`''` = root), for the current root. */
let dirs = new Map<string, DirListing | 'loading' | { error: string }>()

function currentTree(): Folder {
  return scannedTree().root
}

function scannedTree(): { root: Folder; counts: Map<string, number> } {
  if (!tree || tree.files !== files) {
    const root = buildTree(files)
    const counts = new Map<string, number>()
    const walk = (f: Folder): void => {
      counts.set(f.path, f.count)
      for (const d of f.dirs) walk(d)
    }
    walk(root)
    tree = { files, root, counts }
  }
  return tree
}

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
  const push = (row: Row): void => {
    if (rows.length < MAX_ROWS) rows.push(row)
    else more++
  }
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

/** Extensions with no text in them: listed, but they cannot be shown as text or converted. */
const BINARY_EXTS = new Set(
  (
    'png jpg jpeg gif bmp ico webp tif tiff psd ai heic avif svgz ' +
    'exe dll ocx sys so dylib bin obj o a lib pdb class jar war ear pyc pyo wasm ' +
    'zip 7z rar gz tgz bz2 xz zst cab iso dmg msi ' +
    'pdf doc docx xls xlsx ppt pptx odt ods odp mdb accdb sqlite db frx ctx dsx log1 ' +
    'mp3 wav ogg flac m4a mp4 mov avi mkv webm wmv ttf otf woff woff2 eot'
  ).split(' ')
)
const isBinaryName = (name: string): boolean => {
  const dot = name.lastIndexOf('.')
  return dot > 0 && BINARY_EXTS.has(name.slice(dot + 1).toLowerCase())
}

/** One explorer row: a folder toggles open, a file opens in the viewer. */
function treeRow(row: Row): HTMLElement {
  if (row.kind === 'note') {
    const note = h('div', { className: 'trow note', textContent: row.name })
    note.style.paddingLeft = `${26 + row.depth * 14}px`
    return note
  }
  const isDir = row.kind === 'dir'
  const binary = !isDir && isBinaryName(row.name)
  const countText = isDir ? (row.count >= 0 ? row.count.toLocaleString() : '') : formatSize(row.size)
  const node = h(
    'button',
    {
      type: 'button',
      className: `trow ${isDir ? 'dir' : 'file'}${binary ? ' binary' : ''}${!isDir && row.path === openPath ? ' current' : ''}`,
      title: isDir
        ? `${row.path}${row.count >= 0 ? ` · ${row.count.toLocaleString()} files` : ''}`
        : `${row.path} · ${formatSize(row.size)}${binary ? ' · binary file: cannot be shown as text or converted' : ''}`
    },
    h('span', { className: 'chev', textContent: isDir ? (row.open ? '▾' : '▸') : '' }),
    h('span', { className: 'icon', textContent: isDir ? (row.open ? '📂' : '📁') : fileIcon(row.name) }),
    h('span', { className: 'tname', textContent: row.name }),
    binary ? h('span', { className: 'tag', textContent: 'binary' }) : '',
    h('span', { className: 'tinfo', textContent: countText })
  )
  node.style.paddingLeft = `${6 + row.depth * 14}px`
  node.dataset.path = row.path
  node.dataset.kind = row.kind
  if (isDir) node.setAttribute('aria-expanded', String(row.open))
  node.addEventListener('click', () => {
    if (isDir) toggleDir(row.path, !row.open)
    else {
      rememberTerm()
      void openFile(row.path)
    }
  })
  return node
}

function toggleDir(path: string, open: boolean): void {
  if (filter.value.trim()) return // a filter shows every matching folder open
  const set = openDirs()
  if (open) set.add(path)
  else set.delete(path)
  renderList()
  ;(list.querySelector(`.trow[data-path="${CSS.escape(path)}"]`) as HTMLElement | null)?.focus()
}

/** A small marker per file kind, as the explorer shows. */
function fileIcon(name: string): string {
  const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase()
  if (['frm', 'bas', 'cls', 'ctl', 'vbp'].includes(ext)) return '🅥'
  if (['md', 'txt', 'log'].includes(ext)) return '📝'
  if (['csv', 'tsv', 'xls', 'xlsx'].includes(ext)) return '📊'
  if (['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'bmp', 'ico'].includes(ext)) return '🖼'
  if (['sql', 'db'].includes(ext)) return '🗄'
  if (['json', 'yaml', 'yml', 'xml', 'ini', 'toml', 'env'].includes(ext)) return '⚙'
  return '📄'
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
    rows[Math.max(0, Math.min(rows.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus()
  } else if (e.key === 'ArrowRight' && row.dataset.kind === 'dir') {
    e.preventDefault()
    if (row.getAttribute('aria-expanded') === 'true') rows[i + 1]?.focus()
    else toggleDir(path, true)
  } else if (e.key === 'ArrowLeft') {
    e.preventDefault()
    if (row.dataset.kind === 'dir' && row.getAttribute('aria-expanded') === 'true') toggleDir(path, false)
    else {
      const parent = path.slice(0, Math.max(0, path.lastIndexOf('/')))
      ;(list.querySelector(`.trow[data-path="${CSS.escape(parent)}"]`) as HTMLElement | null)?.focus()
    }
  }
})

function fileItem(path: string, size: number, fromRecent: boolean): HTMLElement {
  const slash = path.lastIndexOf('/')
  const item = h(
    'button',
    { type: 'button', className: 'item', title: `${path} · ${formatSize(size)}` },
    h('span', { className: 'name', textContent: path.slice(slash + 1) }),
    h('span', { className: 'dir', textContent: `${slash >= 0 ? path.slice(0, slash) : '.'} · ${formatSize(size)}` })
  )
  item.addEventListener('click', () => {
    if (!fromRecent) rememberTerm()
    void openFile(path)
  })
  return item
}

const samePath = (a: string, b: string): boolean => a.replace(/\\/g, '/').toLowerCase() === b.replace(/\\/g, '/').toLowerCase()
const lastSegment = (p: string): string => p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || p

/** A recent file from another folder: opening it switches to that folder first. */
function otherFileItem(root: string, path: string): HTMLElement {
  const slash = path.lastIndexOf('/')
  const item = h(
    'button',
    { type: 'button', className: 'item', title: `${root} › ${path}` },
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

function chip(text: string, title: string, onPick: () => void, onRemove: () => void): HTMLElement {
  const remove = h('button', { type: 'button', className: 'x', title: 'Remove from history', textContent: '×' })
  const node = h('span', { className: 'chip', title, tabIndex: 0 }, h('span', { textContent: text }), remove)
  node.setAttribute('role', 'button')
  node.addEventListener('click', (e) => {
    if (e.target === remove) {
      e.stopPropagation()
      onRemove()
    } else onPick()
  })
  node.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      onPick()
    } else if (e.key === 'Delete') onRemove()
  })
  return node
}

/** Recent searches (under the filter) and folders (under the path box) as chips. */
function renderRecent(): void {
  const { terms, folders } = recent.current
  folderBox.hidden = folders.length === 0
  folderBox.replaceChildren(
    ...(folders.length === 0
      ? []
      : [
          h('span', { className: 'label', textContent: 'Folders:' }),
          ...folders.map((p) =>
            chip(
              lastSegment(p),
              `Open ${p}`,
              () => void openFolder(p),
              () => {
                recent.removeFolder(p)
                renderRecent()
              }
            )
          )
        ])
  )
  recentBox.hidden = terms.length === 0
  if (terms.length === 0) {
    recentBox.replaceChildren()
    return
  }
  const clear = h('button', { type: 'button', className: 'clear-recent', title: 'Forget all recent searches, folders and files', textContent: 'Clear' })
  clear.addEventListener('click', () => {
    recent.clear()
    renderRecent()
    renderList()
  })
  recentBox.replaceChildren(
    h('span', { className: 'label', textContent: 'Recent:' }),
    ...terms.map((t) =>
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
    ),
    clear
  )
}

function setSource(text: string, path: string, error = false): void {
  source.textContent = text
  source.dataset.text = text
  source.classList.toggle('error', error)
  pathInput.value = path
  pathInput.removeAttribute('aria-invalid')
  wsBtn.disabled = follow
}

/** Switches to a new root: clears the list and returns to it from the viewer. */
function enterRoot(id: string | null, path: string): void {
  rootId = id
  rootPath = path
  openPath = null
  files = []
  dirs = new Map()
  filter.value = ''
  if (!viewerView.hidden) backToList()
}

/** Follows the workspace focused in Orca; an unchanged focus keeps the list and the open file. */
async function loadCurrent(force = false): Promise<void> {
  if (!follow) return
  try {
    const current = await orca.plugin.request('lev.current', undefined)
    const nextId = current.root?.id ?? null
    if (!force && nextId === rootId && nextId !== null) return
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
    await loadFiles()
  } catch (err) {
    message(`Could not read the focused workspace: ${errorText(err)}`)
  }
}

/** Opens a typed or remembered folder (or the folder of a file) and stops following Orca. */
async function openFolder(input: string, file: string | null = null): Promise<void> {
  if (!input.trim()) return
  pathInput.value = input
  try {
    const opened = await orca.plugin.request('lev.open', { path: input })
    follow = false
    const sameRoot = rootId === opened.root.id && files.length > 0
    if (!sameRoot) enterRoot(opened.root.id, opened.root.path)
    setSource(`Folder · ${opened.root.name}`, opened.root.path)
    recent.addFolder(opened.root.path)
    renderRecent()
    if (!sameRoot) await loadFiles()
    const target = file ?? opened.file
    if (target) await openFile(target)
    else if (sameRoot) backToList()
  } catch (err) {
    pathInput.setAttribute('aria-invalid', 'true')
    source.textContent = errorText(err)
    source.classList.add('error')
  }
}

async function loadFiles(): Promise<void> {
  if (!rootId) return
  const id = rootId
  meta.textContent = ''
  // The tree draws from the folder itself right away; the search index fills in behind it.
  dirs = new Map()
  scanning = true
  renderList()
  try {
    // The list comes in pages (an answer is at most 1 MiB); the first call runs the scan.
    const all: typeof files = []
    let offset: number | null = 0
    let cut = false
    while (offset !== null) {
      const page: { files: typeof files; total: number; truncated: boolean; next: number | null } =
        await orca.plugin.request('lev.list', { rootId: id, offset })
      if (id !== rootId) return // the focus moved while scanning
      all.push(...page.files)
      cut = page.truncated
      offset = page.next
    }
    files = all
    truncated = cut
  } catch {
    if (id !== rootId) return
    files = [] // the tree still works; only the search index is missing
  } finally {
    if (id === rootId) {
      scanning = false
      if (!filesView.hidden) renderList()
    }
  }
}

/** NUL bytes in the first 8 KiB mean binary, unless the text is UTF-16 (BOM or zero pattern). */
function looksBinary(bytes: Uint8Array): boolean {
  const head = bytes.subarray(0, 8192)
  if (!head.includes(0)) return false
  if (detectBom(head)) return false
  return !/^utf-(16|32)/.test(detectEncoding(head).encoding)
}

function base64ToBytes(data: string, target: Uint8Array, at: number): number {
  const raw = atob(data)
  for (let i = 0; i < raw.length; i++) target[at + i] = raw.charCodeAt(i)
  return raw.length
}

async function openFile(path: string): Promise<void> {
  if (!rootId) return
  const id = rootId
  openPath = path
  recent.addFile(rootPath, path)
  filesView.hidden = true
  viewerView.hidden = false
  pathLabel.textContent = path
  pathLabel.title = path
  showMessage('Reading…')
  try {
    let first = await orca.plugin.request('lev.read', { rootId: id, path, offset: 0 })
    const bytes = new Uint8Array(first.size)
    let filled = base64ToBytes(first.data, bytes, 0)
    while (filled < first.size) {
      if (openPath !== path) return // another file was opened meanwhile
      const chunk = await orca.plugin.request('lev.read', { rootId: id, path, offset: filled })
      const n = base64ToBytes(chunk.data, bytes, filled)
      if (n === 0) break
      filled += n
      first = chunk
    }
    if (openPath !== path) return
    const name = path.slice(path.lastIndexOf('/') + 1)
    const dot = name.lastIndexOf('.')
    const data = bytes.subarray(0, filled)
    if (looksBinary(data)) {
      showMessage(`Cannot be converted: ${name} is a binary file (${formatSize(data.length)}). It has no text encoding, so it is not shown as text and cannot be converted.`)
      return
    }
    // No suffix: pass the whole name so Dockerfile, Makefile and the like still get highlighted.
    showFile(data, dot > 0 ? name.slice(dot + 1) : name, name)
  } catch (err) {
    if (openPath === path) showMessage(`Could not read ${path}: ${errorText(err)}`)
  }
}

function backToList(): void {
  viewerView.hidden = true
  filesView.hidden = false
  // Reveal the file that was open: its folders open, its row marked and scrolled into view.
  if (openPath) for (const dir of ancestors(openPath)) openDirs().add(dir)
  revealPending = openPath !== null
  renderList()
  filter.focus()
}

refreshBtn.addEventListener('click', () => {
  if (follow) void loadCurrent(true)
  else void loadFiles()
})
browseBtn.addEventListener('click', async () => {
  browseBtn.disabled = true
  source.textContent = 'Choose a folder in the dialog…'
  source.classList.remove('error')
  try {
    // The dialog waits for the user, so the request may take minutes.
    const { path } = await orca.plugin.request('lev.pickFolder', { start: rootPath }, { timeoutMs: 11 * 60 * 1000 })
    if (path) await openFolder(path)
    else setSource(source.dataset.text ?? '', rootPath)
  } catch (err) {
    source.textContent = errorText(err)
    source.classList.add('error')
  } finally {
    browseBtn.disabled = false
  }
})
wsBtn.addEventListener('click', () => {
  follow = true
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
orca.on('workspace.changed', () => void loadCurrent())
filter.addEventListener('input', renderList)
filter.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    rememberTerm()
    ;(list.querySelector('.trow.file') as HTMLButtonElement | null)?.click()
  }
})
backBtn.addEventListener('click', backToList)
reloadBtn.addEventListener('click', () => {
  if (openPath) void openFile(openPath)
})
document.addEventListener('keydown', (e) => {
  if (e.altKey && e.key === 'ArrowLeft' && !viewerView.hidden) {
    e.preventDefault()
    backToList()
  }
})

setClipboardWriter(copyText)

// Right-click in the viewer -> "Ask AI…": the agent gets the file's full path with the code.
onAsk((code) => {
  if (!openPath) return
  const base = rootPath.replace(/[\\/]+$/, '')
  openAsk(code, base ? `${base}/${openPath}` : openPath)
})

void recent.load().then(renderRecent)
void loadCurrent(true)
