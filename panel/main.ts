/**
 * Legacy Encoding Viewer as a sidebar panel: pick a legacy source file of the workspace focused in
 * Orca, the worker reads its raw bytes, and the shared viewer decodes and shows them. Read-only.
 * The panel follows Orca's focus: switching workspace in Orca reloads the list for that one only.
 */
import '../shared/protocol'
import { showFile, showMessage, viewerRoot } from '../editor/viewer'
import { detectBom, detectEncoding } from '../editor/encoding'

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
.files-head .ws { flex: 1; min-width: 0; display: flex; flex-direction: column; justify-content: center; }
.ws-name { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ws-path { font-size: 11px; color: var(--orca-muted-foreground, #aaa); overflow: hidden; text-overflow: ellipsis;
  white-space: nowrap; direction: rtl; text-align: left; }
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

const wsName = h('span', { className: 'ws-name' })
const wsPath = h('span', { className: 'ws-path' })
const wsLabel = h('div', { className: 'ws', title: 'Workspace focused in Orca' }, wsName, wsPath)
const refreshBtn = h('button', { type: 'button', title: 'Scan the workspace again', textContent: '↻' })
const filter = h('input', { type: 'search', placeholder: 'Filter files (name or folder)…', spellcheck: false })
const meta = h('div', { className: 'files-meta' })
const list = h('div', { className: 'list' })
const backBtn = h('button', { type: 'button', title: 'Back to the file list (Alt+←)', textContent: '← Files' })
const pathLabel = h('span', { className: 'path' })
const reloadBtn = h('button', { type: 'button', title: 'Read the file from disk again', textContent: '↻' })
const filesView = h(
  'div',
  { className: 'files' },
  h('div', { className: 'files-head' }, h('div', { className: 'row1' }, wsLabel, refreshBtn), filter, meta),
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
    message('No files in this workspace (hidden folders, node_modules and vendor are skipped).')
    return
  }
  if (matches.length === 0) {
    message('No file matches the filter.')
    return
  }
  const items = matches.slice(0, MAX_SHOWN).map((f) => {
    const slash = f.path.lastIndexOf('/')
    const item = h(
      'button',
      { type: 'button', className: 'item', title: `${f.path} · ${formatSize(f.size)}` },
      h('span', { className: 'name', textContent: f.path.slice(slash + 1) }),
      h('span', { className: 'dir', textContent: `${slash >= 0 ? f.path.slice(0, slash) : '.'} · ${formatSize(f.size)}` })
    )
    item.addEventListener('click', () => void openFile(f.path))
    return item
  })
  list.replaceChildren(...items)
}

function setWorkspace(name: string, path: string): void {
  wsName.textContent = name
  wsPath.textContent = path
  wsLabel.title = path ? `Workspace focused in Orca: ${path}` : 'Workspace focused in Orca'
}

/** Follows the workspace focused in Orca; an unchanged focus keeps the list and the open file. */
async function loadCurrent(force = false): Promise<void> {
  try {
    const current = await orca.plugin.request('lev.current', undefined)
    const nextId = current.root?.id ?? null
    if (!force && nextId === rootId && nextId !== null) return
    rootId = nextId
    openPath = null
    files = []
    filter.value = ''
    if (!viewerView.hidden) backToList()
    if (!current.root) {
      setWorkspace('No workspace', '')
      meta.textContent = ''
      message(current.reason === 'remote'
        ? 'The focused workspace runs over SSH; this viewer only reads local files.'
        : 'Focus a local workspace in Orca to browse its files.')
      return
    }
    setWorkspace(current.root.name, current.root.path)
    await loadFiles()
  } catch (err) {
    message(`Could not read the focused workspace: ${errorText(err)}`)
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

refreshBtn.addEventListener('click', () => void loadCurrent(true))
// Orca tells the panel when the focused workspace changes; reload only when it really moved.
orca.on('workspace.changed', () => void loadCurrent())
filter.addEventListener('input', renderList)
filter.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') (list.querySelector('.item') as HTMLButtonElement | null)?.click()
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

void loadCurrent(true)
