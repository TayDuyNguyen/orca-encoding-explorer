/**
 * Legacy Encoding Viewer as a sidebar panel: pick a file, the worker reads its raw bytes, and the
 * shared viewer decodes and shows them. Read-only. The panel follows the workspace focused in Orca
 * until the user types a folder (or file) path; ⌂ goes back to following Orca. One history of
 * searches, folders and files is kept for the whole plugin.
 */
import '../shared/protocol'
import { onAsk, showFile, showMessage, viewerRoot } from '../editor/viewer'
import { detectBom, detectEncoding } from '../editor/encoding'
import { RecentStore } from './recent'
import { openAsk } from './ask'

const MAX_SHOWN = 1500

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
const filesView = h(
  'div',
  { className: 'files' },
  h('div', { className: 'files-head' }, h('div', { className: 'row1' }, pathInput, wsBtn, refreshBtn), source, folderBox, filter, recentBox, meta),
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
  const matches = files.filter((f) => {
    const p = f.path.toLowerCase()
    return terms.every((t) => p.includes(t))
  })
  meta.textContent =
    `${matches.length.toLocaleString()} / ${files.length.toLocaleString()} files` +
    (truncated ? ' (scan stopped at 50,000)' : '') +
    (matches.length > MAX_SHOWN ? ` · showing first ${MAX_SHOWN.toLocaleString()}` : '')
  if (files.length === 0) {
    message('No files in this folder (hidden folders, node_modules and vendor are skipped).')
    return
  }
  if (matches.length === 0) {
    message('No file matches the filter.')
    return
  }
  const items: HTMLElement[] = []
  if (terms.length === 0) {
    // Empty filter: recently opened files first, for a one-click reopen.
    const sizes = new Map(files.map((f) => [f.path, f.size]))
    // Files from this folder only when they still exist; files from other folders always.
    const recentFiles = recent.current.files.filter((f) => !samePath(f.root, rootPath) || sizes.has(f.path))
    if (recentFiles.length > 0) {
      items.push(h('div', { className: 'section', textContent: 'Recent files' }))
      for (const f of recentFiles) {
        items.push(samePath(f.root, rootPath) ? fileItem(f.path, sizes.get(f.path) ?? 0, true) : otherFileItem(f.root, f.path))
      }
      items.push(h('div', { className: 'section', textContent: 'All files' }))
    }
  }
  for (const f of matches.slice(0, MAX_SHOWN)) items.push(fileItem(f.path, f.size, false))
  list.replaceChildren(...items)
}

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
  message('Scanning…')
  meta.textContent = ''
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
      if (offset !== null) message(`Scanning… ${all.length.toLocaleString()} / ${page.total.toLocaleString()}`)
    }
    files = all
    truncated = cut
    renderList()
  } catch (err) {
    if (id !== rootId) return
    files = []
    message(`Could not scan the workspace: ${errorText(err)}`)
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
      showMessage(`${name} looks like a binary file (${formatSize(data.length)}), so it is not shown as text.`)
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
  filter.focus()
}

refreshBtn.addEventListener('click', () => {
  if (follow) void loadCurrent(true)
  else void loadFiles()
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
    ;(list.querySelector('.item') as HTMLButtonElement | null)?.click()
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

// Right-click in the viewer -> "Ask AI…": the agent gets the file's full path with the code.
onAsk((code) => {
  if (!openPath) return
  const base = rootPath.replace(/[\\/]+$/, '')
  openAsk(code, base ? `${base}/${openPath}` : openPath)
})

void recent.load().then(renderRecent)
void loadCurrent(true)
