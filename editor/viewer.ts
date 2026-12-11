/**
 * Encoding Explorer: the shared view (toolbar, virtualized lines, search, Convert dialog).
 * Used by the sidebar panel (panel/main.ts), which passes it raw bytes through `showFile`.
 *
 * Read-only by construction: it only renders bytes it is given and never writes them back, so the
 * original file keeps its bytes and encoding. The Convert dialog writes
 * a converted copy only through `orca.files.saveAs`, to a new file the person picks after a click.
 * Everything runs inside Orca's sandboxed frame, which has no network access.
 */
import {
  ENCODINGS,
  decode,
  detectEncoding,
  encodingLabel,
  hexOf,
  lineByteRanges,
  splitLines,
  type Detection,
  type EncodingId,
  type LineEnding
} from './encoding'
import {
  LANGUAGES,
  languageForFileType,
  lineStates,
  renderLine,
  tokenizeLine,
  type Language,
  type Mark
} from './highlight'
import { findMatches, type Match, type SearchOptions, parseLineTarget } from './search'
import { EOL_MODES, TARGETS, convertText, targetLabel, type ConvertResult, type EolMode, type TargetId } from './convert'

const LINE_HEIGHT = 20
const OVERSCAN = 30

// ---------------------------------------------------------------------------------------------
// Styles: colors come from Orca's --orca-* variables; syntax colors switch on html.light/.dark.
// ---------------------------------------------------------------------------------------------
const style = document.createElement('style')
style.textContent = `
:root { color-scheme: dark; }
html.light { color-scheme: light; }
html, body { margin: 0; height: 100%; }
body {
  background: var(--orca-background, #1e1e1e);
  color: var(--orca-foreground, #e6e6e6);
  font: 12px var(--orca-font-sans, system-ui, sans-serif);
  overflow: hidden;
}
.lev { display: flex; flex-direction: column; height: 100%; min-height: 0; }
.bar {
  display: flex; flex-wrap: wrap; align-items: center; gap: 8px;
  padding: 6px 10px; border-bottom: 1px solid var(--orca-border, #333);
  background: var(--orca-card, #252526);
}
.bar label { display: inline-flex; align-items: center; gap: 4px; color: var(--orca-muted-foreground, #aaa); }
select, input, button {
  font: inherit; color: var(--orca-foreground, #e6e6e6);
  background: var(--orca-background, #1e1e1e);
  border: 1px solid var(--orca-input, #444); border-radius: 4px; height: 24px;
}
select { padding: 0 4px; }
input { padding: 0 6px; width: 200px; }
button { padding: 0 7px; cursor: pointer; }
button[aria-pressed="true"] { background: var(--orca-accent, #094771); color: var(--orca-accent-foreground, #fff); }
select:focus-visible, input:focus-visible, button:focus-visible { outline: 2px solid var(--orca-ring, #007fd4); outline-offset: -1px; }
.ro {
  padding: 2px 8px; border-radius: 999px; font-weight: 600;
  background: var(--orca-muted, #333); color: var(--orca-muted-foreground, #ccc);
}
.search { display: inline-flex; align-items: center; gap: 4px; margin-left: auto; }
.goto { width: 110px; }
.goto[aria-invalid="true"] { border-color: var(--orca-destructive, #c33); }
.count { min-width: 64px; text-align: right; color: var(--orca-muted-foreground, #aaa); font-variant-numeric: tabular-nums; }
.notice {
  padding: 4px 10px; font-size: 12px;
  background: color-mix(in srgb, var(--orca-destructive, #c33) 18%, transparent);
  border-bottom: 1px solid var(--orca-border, #333);
}
.notice[hidden] { display: none; }
.view {
  flex: 1; overflow: auto; position: relative;
  font: 13px/${LINE_HEIGHT}px var(--orca-font-mono, ui-monospace, Consolas, monospace);
  scroll-padding-left: calc(var(--gutter) + 8px);
  tab-size: 4;
}
.inner { position: relative; }
.row { position: absolute; left: 0; right: 0; height: ${LINE_HEIGHT}px; display: flex; white-space: pre; }
.row.selected .code, .row.selected .ln { background: var(--orca-accent, #094771); }
.ln {
  position: sticky; left: 0; z-index: 1; flex: 0 0 var(--gutter); box-sizing: border-box;
  padding-right: 10px; text-align: right; cursor: pointer; user-select: none;
  color: var(--orca-muted-foreground, #858585); background: var(--orca-background, #1e1e1e);
  border-right: 1px solid var(--orca-border, #333);
}
.ln:hover { color: var(--orca-foreground, #e6e6e6); }
.code { padding-left: 10px; flex: 1; }
.status {
  display: flex; flex-wrap: wrap; gap: 4px 14px; padding: 4px 10px;
  border-top: 1px solid var(--orca-border, #333); background: var(--orca-card, #252526);
  color: var(--orca-muted-foreground, #aaa); font-variant-numeric: tabular-nums;
}
.status .hex { font-family: var(--orca-font-mono, ui-monospace, monospace); color: var(--orca-foreground, #e6e6e6); white-space: pre-wrap; word-break: break-all; flex-basis: 100%; }
.status .hex:empty { display: none; }
mark.hit { background: rgba(234, 179, 8, .35); color: inherit; border-radius: 2px; }
mark.hit.current { background: rgba(249, 115, 22, .75); outline: 1px solid rgba(249, 115, 22, 1); }
.t-kw { color: #569cd6; } .t-type { color: #4ec9b0; } .t-str { color: #ce9178; }
.t-com { color: #6a9955; font-style: italic; } .t-num { color: #b5cea8; }
.t-sec { color: #c586c0; font-weight: 600; } .t-key { color: #9cdcfe; } .t-op { color: #d4d4d4; }
html.light .t-kw { color: #0000c0; } html.light .t-type { color: #267f99; } html.light .t-str { color: #a31515; }
html.light .t-com { color: #008000; } html.light .t-num { color: #098658; }
html.light .t-sec { color: #af00db; } html.light .t-key { color: #001080; } html.light .t-op { color: #333; }
.empty { padding: 24px; color: var(--orca-muted-foreground, #aaa); }
.convert-btn { font-weight: 600; }
.ctx-menu {
  position: fixed; z-index: 20; min-width: 180px; padding: 4px; display: grid;
  background: var(--orca-popover, #252526); color: var(--orca-popover-foreground, #e6e6e6);
  border: 1px solid var(--orca-border, #444); border-radius: 6px; box-shadow: 0 8px 24px rgba(0, 0, 0, .4);
}
.ctx-menu[hidden] { display: none; }
.ctx-menu button { height: 26px; border: 0; border-radius: 4px; background: none; text-align: left; padding: 0 10px; }
.ctx-menu button:hover, .ctx-menu button:focus-visible { background: var(--orca-accent, #094771); color: var(--orca-accent-foreground, #fff); outline: none; }
.ctx-menu .hint { padding: 2px 10px 4px; font-size: 11px; color: var(--orca-muted-foreground, #aaa); }
.overlay {
  position: fixed; inset: 0; z-index: 10; display: flex; align-items: flex-start; justify-content: center;
  padding-top: 48px; background: rgba(0, 0, 0, .45);
}
.overlay[hidden] { display: none; }
.dialog {
  width: min(640px, calc(100vw - 32px)); max-height: calc(100vh - 80px); display: flex; flex-direction: column;
  background: var(--orca-popover, #252526); color: var(--orca-popover-foreground, #e6e6e6);
  border: 1px solid var(--orca-border, #444); border-radius: var(--orca-radius, 8px);
  box-shadow: 0 12px 40px rgba(0, 0, 0, .4);
}
.dialog h2 { margin: 0; padding: 12px 16px; font-size: 14px; border-bottom: 1px solid var(--orca-border, #444); }
.dialog .body { padding: 12px 16px; overflow: auto; display: grid; gap: 10px; }
.dialog .grid { display: grid; grid-template-columns: 120px 1fr; gap: 8px 12px; align-items: center; }
.dialog .grid > span { color: var(--orca-muted-foreground, #aaa); }
.dialog select { width: 100%; }
.dialog .summary { font-variant-numeric: tabular-nums; }
.dialog .ok { color: #22c55e; } html.light .dialog .ok { color: #15803d; }
.dialog .warn {
  padding: 6px 8px; border-radius: 4px;
  background: color-mix(in srgb, #eab308 16%, transparent); border: 1px solid color-mix(in srgb, #eab308 45%, transparent);
}
.dialog .error {
  padding: 6px 8px; border-radius: 4px;
  background: color-mix(in srgb, var(--orca-destructive, #c33) 18%, transparent);
  border: 1px solid color-mix(in srgb, var(--orca-destructive, #c33) 50%, transparent);
}
.dialog ul { margin: 4px 0 0; padding: 0; list-style: none; max-height: 140px; overflow: auto;
  font-family: var(--orca-font-mono, ui-monospace, monospace); }
.dialog li button { border: 0; background: none; height: auto; padding: 1px 0; text-align: left; width: 100%; }
.dialog li button:hover { text-decoration: underline; }
.dialog .note { color: var(--orca-muted-foreground, #aaa); font-size: 11px; }
.dialog footer { display: flex; justify-content: flex-end; align-items: center; gap: 8px; padding: 10px 16px;
  border-top: 1px solid var(--orca-border, #444); }
.dialog footer .result { margin-right: auto; color: var(--orca-muted-foreground, #aaa); }
.dialog footer button { height: 30px; padding: 0 14px; }
.primary { background: var(--orca-primary, #0e639c); color: var(--orca-primary-foreground, #fff); border-color: transparent; font-weight: 600; }
.primary:disabled { opacity: .5; cursor: not-allowed; }
`
document.head.append(style)

// ---------------------------------------------------------------------------------------------
// DOM
// ---------------------------------------------------------------------------------------------
const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> & { className?: string } = {},
  ...children: Array<Node | string>
): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag)
  Object.assign(node, props)
  node.append(...children)
  return node
}

const encSelect = el('select', { title: 'Display encoding (the file is never re-encoded)' })
const langSelect = el('select', { title: 'Syntax highlighting' })
const query = el('input', { type: 'search', placeholder: 'Search (Ctrl+F)', spellcheck: false })
const toggle = (label: string, title: string): HTMLButtonElement => {
  const b = el('button', { type: 'button', title, textContent: label })
  b.setAttribute('aria-pressed', 'false')
  b.addEventListener('click', () => {
    b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') === 'true' ? 'false' : 'true')
    runSearch()
  })
  return b
}
const lineInput = el('input', {
  type: 'text',
  className: 'goto',
  inputMode: 'numeric',
  placeholder: 'Line (Ctrl+G)',
  title: 'Go to line (Ctrl+G): 120, -1 = last line, +10 / -10 = relative to the selected line',
  spellcheck: false
})
const caseBtn = toggle('Aa', 'Match case')
const wordBtn = toggle('W', 'Whole word')
const regexBtn = toggle('.*', 'Regular expression')
const count = el('span', { className: 'count' })
const prevBtn = el('button', { type: 'button', title: 'Previous match (Shift+Enter)', textContent: '↑' })
const nextBtn = el('button', { type: 'button', title: 'Next match (Enter / F3)', textContent: '↓' })
const notice = el('div', { className: 'notice', hidden: true })
const inner = el('div', { className: 'inner' })
const view = el('div', { className: 'view', tabIndex: 0 }, inner)
const status = el('div', { className: 'status' })
const hex = el('div', { className: 'hex' })
const convertBtn = el('button', {
  type: 'button',
  className: 'convert-btn',
  title: 'Convert the whole file to another encoding and save it as a new file (Ctrl+Shift+E)',
  textContent: 'Convert…'
})

/** Fills a select with options grouped under <optgroup> labels (Unicode, Japanese, Chinese, ...). */
function fillGrouped(select: HTMLSelectElement, items: ReadonlyArray<{ id: string; label: string; group: string }>): void {
  const groups = new Map<string, HTMLOptGroupElement>()
  for (const item of items) {
    let group = groups.get(item.group)
    if (!group) {
      group = el('optgroup', { label: item.group })
      groups.set(item.group, group)
      select.append(group)
    }
    group.append(el('option', { value: item.id, textContent: item.label }))
  }
}

fillGrouped(encSelect, ENCODINGS)
encSelect.prepend(el('option', { value: 'auto', textContent: 'Auto' }))
// prepend() does not move the selection: without this the select stays on UTF-8, the first
// option it had, and every Shift-JIS file opens as mojibake.
encSelect.value = 'auto'
langSelect.append(el('option', { value: 'auto', textContent: 'Auto' }))
fillGrouped(langSelect, LANGUAGES)

/** The whole viewer; the host page places it. */
export const viewerRoot = el(
    'div',
    { className: 'lev' },
    el(
      'div',
      { className: 'bar' },
      el('span', { className: 'ro', title: 'This viewer never writes to the file', textContent: 'Read-only' }),
      el('label', {}, 'Encoding', encSelect),
      el('label', {}, 'Highlight', langSelect),
      convertBtn,
      el('div', { className: 'search' }, lineInput, query, caseBtn, wordBtn, regexBtn, count, prevBtn, nextBtn)
    ),
    notice,
    view,
    status
  )

// ---------------------------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------------------------
type ViewState = {
  bytes: Uint8Array
  fileType: string | undefined
  detection: Detection
  encoding: EncodingId
  language: Language
  text: string
  lines: string[]
  eol: LineEnding
  invalid: number
  states: Uint8Array
  matches: Match[]
  current: number
  selected: number | null
  byteRanges: Array<[number, number]> | null
}

let state: ViewState | null = null

const pressed = (b: HTMLButtonElement): boolean => b.getAttribute('aria-pressed') === 'true'
const searchOptions = (): SearchOptions => ({
  caseSensitive: pressed(caseBtn),
  wholeWord: pressed(wordBtn),
  regex: pressed(regexBtn)
})

/** Display columns of a line: tabs to the next stop of 4, CJK and full-width forms count 2. */
function columns(line: string): number {
  let cols = 0
  for (const ch of line) {
    const c = ch.codePointAt(0) ?? 0
    if (c === 9) cols += 4 - (cols % 4)
    else if (c >= 0x1100 && !(c >= 0xff61 && c <= 0xff9f)) cols += 2
    else cols += 1
  }
  return cols
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(2)} MB`
}

// ---------------------------------------------------------------------------------------------
// Load / decode
// ---------------------------------------------------------------------------------------------
function bytesOf(content: { kind: 'text'; text: string } | { kind: 'bytes'; bytes: ArrayBuffer }): Uint8Array {
  // The manifest asks for bytes; a text document can only come from an older host, so fall back.
  return content.kind === 'bytes' ? new Uint8Array(content.bytes) : new TextEncoder().encode(content.text)
}

function load(bytes: Uint8Array, fileType: string | undefined): void {
  const detection = detectEncoding(bytes)
  const encoding = encSelect.value === 'auto' ? detection.encoding : (encSelect.value as EncodingId)
  const language = langSelect.value === 'auto' ? languageForFileType(fileType) : (langSelect.value as Language)
  const previousSelected = state?.selected ?? null
  state = {
    bytes,
    fileType,
    detection,
    encoding,
    language,
    text: '',
    lines: [],
    eol: 'None',
    invalid: 0,
    states: new Uint8Array(0),
    matches: [],
    current: -1,
    selected: previousSelected,
    byteRanges: null
  }
  encSelect.options[0].textContent = `Auto (${encodingLabel(detection.encoding)})`
  langSelect.options[0].textContent = `Auto (${LANGUAGES.find((l) => l.id === languageForFileType(fileType))?.label})`
  redecode()
}

function redecode(): void {
  if (!state) return
  const decoded = decode(state.bytes, state.encoding)
  const { lines, eol } = splitLines(decoded.text)
  state.text = decoded.text
  state.lines = lines
  state.eol = eol
  state.invalid = decoded.invalid
  state.byteRanges = null
  if (state.selected !== null && state.selected >= lines.length) state.selected = null
  rehighlight()
  let maxCols = 0
  for (const line of lines) maxCols = Math.max(maxCols, columns(line))
  const digits = String(lines.length).length
  view.style.setProperty('--gutter', `${digits + 3}ch`)
  inner.style.height = `${lines.length * LINE_HEIGHT}px`
  inner.style.minWidth = `calc(${digits + 3}ch + ${maxCols}ch + 24px)`
  runSearch(false)
  updateNotice()
  updateStatus()
  if (!overlay.hidden) recompute()
}

function rehighlight(): void {
  if (!state) return
  state.states = lineStates(state.lines, state.language)
  render()
}

// ---------------------------------------------------------------------------------------------
// Render (virtualized: only the rows in view exist in the DOM)
// ---------------------------------------------------------------------------------------------
let frame = 0
const scheduleRender = (): void => {
  if (!frame) frame = requestAnimationFrame(() => ((frame = 0), render()))
}

/** Index of the first match on or after `line`. */
function firstMatchAtOrAfter(matches: readonly Match[], line: number): number {
  let lo = 0
  let hi = matches.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (matches[mid].line < line) lo = mid + 1
    else hi = mid
  }
  return lo
}

function render(): void {
  if (!state) return
  const { lines, matches, current, language, states, selected } = state
  if (lines.length === 1 && lines[0] === '') {
    inner.innerHTML = '<div class="empty">Empty file</div>'
    return
  }
  const first = Math.max(0, Math.floor(view.scrollTop / LINE_HEIGHT) - OVERSCAN)
  const last = Math.min(lines.length, Math.ceil((view.scrollTop + view.clientHeight) / LINE_HEIGHT) + OVERSCAN)
  let mi = firstMatchAtOrAfter(matches, first)
  let html = ''
  for (let i = first; i < last; i++) {
    const marks: Mark[] = []
    while (mi < matches.length && matches[mi].line === i) {
      marks.push({ start: matches[mi].start, end: matches[mi].end, current: mi === current })
      mi++
    }
    const tokens = tokenizeLine(lines[i], language, states[i])
    html +=
      `<div class="row${selected === i ? ' selected' : ''}" style="top:${i * LINE_HEIGHT}px" data-line="${i}">` +
      `<span class="ln">${i + 1}</span><span class="code">${renderLine(lines[i], tokens, marks)}</span></div>`
  }
  inner.innerHTML = html
}

view.addEventListener('scroll', scheduleRender, { passive: true })
new ResizeObserver(scheduleRender).observe(view)

// ---------------------------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------------------------
let searchTimer: ReturnType<typeof setTimeout> | undefined

function runSearch(reveal = true): void {
  if (!state) return
  const result = findMatches(state.lines, query.value, searchOptions())
  state.matches = result.matches
  state.current = -1
  if (result.error) {
    count.textContent = 'invalid regex'
    count.title = result.error
  } else {
    count.title = ''
    if (state.matches.length > 0) {
      // Start from the first match at or below the top of the view.
      const top = Math.floor(view.scrollTop / LINE_HEIGHT)
      const idx = firstMatchAtOrAfter(state.matches, top)
      state.current = idx < state.matches.length ? idx : 0
    }
    updateCount(result.truncated)
  }
  if (reveal && state.current >= 0) revealCurrent()
  else render()
}

function updateCount(truncated = false): void {
  if (!state) return
  const n = state.matches.length
  if (query.value === '') count.textContent = ''
  else if (n === 0) count.textContent = 'No results'
  else count.textContent = `${state.current + 1}/${n}${truncated ? '+' : ''}`
}

function step(delta: number): void {
  if (!state || state.matches.length === 0) return
  const n = state.matches.length
  state.current = (state.current + delta + n) % n
  updateCount()
  revealCurrent()
}

function revealCurrent(): void {
  if (!state || state.current < 0) return
  const m = state.matches[state.current]
  const top = m.line * LINE_HEIGHT
  if (top < view.scrollTop || top + LINE_HEIGHT > view.scrollTop + view.clientHeight) {
    view.scrollTop = Math.max(0, top - view.clientHeight / 3)
  }
  render()
  inner.querySelector('mark.current')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

query.addEventListener('input', () => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => runSearch(), 150)
})
query.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault()
    clearTimeout(searchTimer)
    if (state && state.matches.length === 0) runSearch()
    else step(e.shiftKey ? -1 : 1)
  } else if (e.key === 'Escape') {
    query.blur()
    view.focus()
  }
})
lineInput.addEventListener('input', () => lineInput.removeAttribute('aria-invalid'))
lineInput.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    e.preventDefault()
    e.stopPropagation()
    lineInput.removeAttribute('aria-invalid')
    view.focus()
  } else if (e.key === 'Enter') {
    e.preventDefault()
    if (!state) return
    const index = parseLineTarget(lineInput.value, state.lines.length, state.selected)
    if (index === null) {
      lineInput.setAttribute('aria-invalid', 'true')
      return
    }
    lineInput.removeAttribute('aria-invalid')
    jumpToLine(index)
    view.focus()
  }
})
prevBtn.addEventListener('click', () => step(-1))
nextBtn.addEventListener('click', () => step(1))

document.addEventListener('keydown', (e) => {
  const mod = e.ctrlKey || e.metaKey
  if (!overlay.hidden) {
    if (e.key === 'Escape') {
      e.preventDefault()
      closeDialog()
    }
    return
  }
  if (mod && e.shiftKey && e.key.toLowerCase() === 'e') {
    e.preventDefault()
    openDialog()
  } else if (mod && !e.shiftKey && e.key.toLowerCase() === 'g') {
    e.preventDefault()
    lineInput.focus()
    lineInput.select()
  } else if (mod && e.key.toLowerCase() === 'f') {
    e.preventDefault()
    query.focus()
    query.select()
  } else if (e.key === 'F3') {
    e.preventDefault()
    step(e.shiftKey ? -1 : 1)
  }
})

// ---------------------------------------------------------------------------------------------
// Raw bytes of a line: click its number
// ---------------------------------------------------------------------------------------------
inner.addEventListener('click', (e) => {
  const target = e.target as HTMLElement
  if (!state || !target.classList.contains('ln')) return
  const line = Number(target.parentElement?.dataset.line)
  state.selected = state.selected === line ? null : line
  render()
  updateStatus()
})

// ---------------------------------------------------------------------------------------------
// Right-click: ask an AI agent about the selected text, or the line under the pointer
// ---------------------------------------------------------------------------------------------
/** What the user pointed at: 0-based inclusive line range and its exact text. */
export type CodeContext = {
  startLine: number
  endLine: number
  text: string
  /** True when the text is a selection; false when it is the whole line under the pointer. */
  selection: boolean
  fileName: string | null
  encoding: string
  language: string
}

let askHandler: ((context: CodeContext) => void) | null = null
/** Writes text to the clipboard; the host page can replace it (sandboxed frames refuse the API). */
let copyText: (text: string) => Promise<void> = (text) => navigator.clipboard.writeText(text)
export function setClipboardWriter(writer: (text: string) => Promise<void>): void {
  copyText = writer
}
/** Lets the host page offer "Ask AI…" in the right-click menu; null removes the entry. */
export function onAsk(handler: ((context: CodeContext) => void) | null): void {
  askHandler = handler
}

/** Offset of a DOM boundary inside a row's code text (marks and tokens are only wrappers). */
function codeOffset(code: Element, node: Node, offset: number): number {
  const range = document.createRange()
  range.setStart(code, 0)
  range.setEnd(node, offset)
  return range.toString().length
}

function rowOf(node: Node | null): HTMLElement | null {
  const elNode = node instanceof Element ? node : node?.parentElement ?? null
  const row = elNode?.closest('.row') as HTMLElement | null
  return row && inner.contains(row) ? row : null
}

/** The current selection mapped back to the decoded lines, or null when nothing is selected here. */
function selectionContext(): { startLine: number; endLine: number; text: string } | null {
  const sel = window.getSelection()
  if (!state || !sel || sel.rangeCount === 0 || sel.isCollapsed) return null
  const range = sel.getRangeAt(0)
  const startRow = rowOf(range.startContainer)
  const endRow = rowOf(range.endContainer)
  if (!startRow || !endRow) return null
  const startCode = startRow.querySelector('.code')
  const endCode = endRow.querySelector('.code')
  const a = Number(startRow.dataset.line)
  const b = Number(endRow.dataset.line)
  const startCol = startCode?.contains(range.startContainer) ? codeOffset(startCode, range.startContainer, range.startOffset) : 0
  const endCol = endCode?.contains(range.endContainer)
    ? codeOffset(endCode, range.endContainer, range.endOffset)
    : state.lines[b].length
  const parts = state.lines.slice(a, b + 1)
  if (parts.length === 0) return null
  parts[parts.length - 1] = parts[parts.length - 1].slice(0, endCol)
  parts[0] = parts[0].slice(startCol)
  const text = parts.join('\n')
  return text.trim() ? { startLine: a, endLine: b, text } : null
}

const askItem = el('button', { type: 'button', textContent: 'Ask AI…' })
const copyItem = el('button', { type: 'button', textContent: 'Copy' })
const menuHint = el('div', { className: 'hint' })
const ctxMenu = el('div', { className: 'ctx-menu', hidden: true }, menuHint, askItem, copyItem)
ctxMenu.setAttribute('role', 'menu')
document.body.append(ctxMenu)
let pending: CodeContext | null = null

function closeMenu(): void {
  ctxMenu.hidden = true
}

view.addEventListener('contextmenu', (e) => {
  if (!state) return
  const picked = selectionContext()
  let context: { startLine: number; endLine: number; text: string } | null = picked
  if (!context) {
    const row = rowOf(e.target as Node)
    if (!row) return
    const line = Number(row.dataset.line)
    context = { startLine: line, endLine: line, text: state.lines[line] }
    state.selected = line
    render()
    updateStatus()
  }
  e.preventDefault()
  pending = {
    ...context,
    selection: picked !== null,
    fileName: currentName,
    encoding: encodingLabel(state.encoding),
    language: state.language
  }
  menuHint.textContent =
    context.startLine === context.endLine ? `Line ${context.startLine + 1}` : `Lines ${context.startLine + 1}–${context.endLine + 1}`
  askItem.hidden = askHandler === null
  ctxMenu.hidden = false
  // Keep the menu inside the window.
  const { innerWidth, innerHeight } = window
  const rect = ctxMenu.getBoundingClientRect()
  ctxMenu.style.left = `${Math.min(e.clientX, innerWidth - rect.width - 4)}px`
  ctxMenu.style.top = `${Math.min(e.clientY, innerHeight - rect.height - 4)}px`
  ;(askItem.hidden ? copyItem : askItem).focus()
})
askItem.addEventListener('click', () => {
  closeMenu()
  if (pending && askHandler) askHandler(pending)
})
copyItem.addEventListener('click', () => {
  closeMenu()
  if (pending) void copyText(pending.text).catch(() => undefined)
})
document.addEventListener('mousedown', (e) => {
  if (!ctxMenu.hidden && !ctxMenu.contains(e.target as Node)) closeMenu()
})
ctxMenu.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    e.preventDefault()
    closeMenu()
    view.focus()
  }
})
view.addEventListener('scroll', closeMenu, { passive: true })

// ---------------------------------------------------------------------------------------------
// Status + notices
// ---------------------------------------------------------------------------------------------
function updateNotice(): void {
  if (!state) return
  const { invalid, encoding, detection } = state
  const parts: string[] = []
  if (invalid > 0) {
    parts.push(`${invalid} character(s) cannot be decoded as ${encodingLabel(encoding)} and show as �. Try another encoding.`)
  }
  if (encSelect.value === 'auto' && detection.confidence === 'low') {
    parts.push('Encoding detection is uncertain for this file.')
  }
  notice.textContent = parts.join(' ')
  notice.hidden = parts.length === 0
}

function updateStatus(): void {
  if (!state) return
  const { detection, lines, eol, bytes, invalid, selected } = state
  const items = [
    `Detected: ${encodingLabel(detection.encoding)} (${detection.reason}, ${detection.confidence})`,
    detection.bom ? 'BOM' : '',
    detection.cp932Extensions > 0 ? `CP932-only chars: ${detection.cp932Extensions}` : '',
    `Shown as: ${encodingLabel(state.encoding)}`,
    `${lines.length.toLocaleString()} lines`,
    `EOL: ${eol}`,
    formatBytes(bytes.length),
    invalid > 0 ? `Invalid: ${invalid}` : ''
  ].filter(Boolean)
  status.replaceChildren(...items.map((t) => el('span', { textContent: t })), hex)
  if (selected !== null) {
    state.byteRanges ??= lineByteRanges(bytes, state.encoding)
    const range = state.byteRanges[selected]
    hex.textContent = range
      ? `Line ${selected + 1} · bytes ${range[0]}–${range[1]} (${range[1] - range[0]} B): ${hexOf(bytes, range[0], range[1])}`
      : ''
  } else {
    hex.textContent = ''
  }
}

encSelect.addEventListener('change', () => {
  if (!state) return
  state.encoding = encSelect.value === 'auto' ? state.detection.encoding : (encSelect.value as EncodingId)
  redecode()
})
langSelect.addEventListener('change', () => {
  if (!state) return
  state.language = langSelect.value === 'auto' ? languageForFileType(state.fileType) : (langSelect.value as Language)
  rehighlight()
})

// ---------------------------------------------------------------------------------------------
// Whole-file conversion. The open file is never written: the converted bytes go to a NEW file
// through Orca's save dialog (`orca.files.saveAs`, which only runs on a click).
// ---------------------------------------------------------------------------------------------
const targetSelect = el('select', { title: 'Encoding of the new file' })
fillGrouped(targetSelect, TARGETS)
const eolSelect = el('select', { title: 'Line endings of the new file' })
for (const m of EOL_MODES) eolSelect.append(el('option', { value: m.id, textContent: m.label }))
const fromLabel = el('strong')
const summary = el('div', { className: 'summary' })
const findings = el('div', { className: 'findings' })
const replaceBox = el('input', { type: 'checkbox' })
const replaceRow = el('label', {}, replaceBox, ' Write them as "?" and save anyway')
const saveBtn = el('button', { type: 'button', className: 'primary', textContent: 'Save as new file…' })
const closeBtn = el('button', { type: 'button', textContent: 'Close' })
const saveResult = el('span', { className: 'result' })
const dialog = el(
  'div',
  { className: 'dialog' },
  el('h2', { textContent: 'Convert whole file' }),
  el(
    'div',
    { className: 'body' },
    el(
      'div',
      { className: 'grid' },
      el('span', { textContent: 'From' }),
      fromLabel,
      el('span', { textContent: 'To' }),
      targetSelect,
      el('span', { textContent: 'Line endings' }),
      eolSelect
    ),
    summary,
    findings,
    el('p', {
      className: 'note',
      textContent:
        'The open file is never modified. "From" is the encoding the viewer shows now; change it in the ' +
        'Encoding menu if the text looks wrong before converting. The copy is saved where you choose.'
    })
  ),
  el('footer', {}, saveResult, closeBtn, saveBtn)
)
dialog.setAttribute('role', 'dialog')
dialog.setAttribute('aria-modal', 'true')
dialog.setAttribute('aria-label', 'Convert whole file')
const overlay = el('div', { className: 'overlay', hidden: true }, dialog)
document.body.append(overlay)

let lastResult: ConvertResult | null = null
let chosenTarget: TargetId | null = null

const block = (className: string, ...children: Array<Node | string>): HTMLDivElement =>
  el('div', { className }, ...children)

function jumpToLine(index: number): void {
  if (!state) return
  closeDialog()
  state.selected = index
  view.scrollTop = Math.max(0, index * LINE_HEIGHT - view.clientHeight / 3)
  render()
  updateStatus()
}

function recompute(): void {
  if (!state) return
  const target = targetSelect.value as TargetId
  const eol = eolSelect.value as EolMode
  const result = convertText(state.text, target, eol)
  lastResult = result
  saveResult.textContent = ''
  fromLabel.textContent = `${encodingLabel(state.encoding)}${encSelect.value === 'auto' ? ' (auto-detected)' : ''}`

  const identical =
    result.bytes.length === state.bytes.length && result.bytes.every((b, i) => b === state!.bytes[i])
  summary.replaceChildren(
    `${result.lines.toLocaleString()} lines · ${formatBytes(state.bytes.length)} → ${formatBytes(result.bytes.length)} · `,
    result.roundTrip
      ? el('span', { className: 'ok', textContent: 'Read-back check: OK' })
      : el('span', { textContent: 'Read-back check: differs (see below)' }),
    identical ? ' · same bytes as the original file' : ''
  )

  const items: HTMLElement[] = []
  if (state.invalid > 0) {
    items.push(
      block(
        'error',
        `${state.invalid} character(s) could not be decoded from the source and show as �. ` +
          'They would be written as � (or ?). Pick the right source Encoding first.'
      )
    )
  }
  if (result.unmappableTotal > 0) {
    const list = el('ul')
    for (const u of result.unmappable) {
      const code = `U+${u.codePoint.toString(16).toUpperCase().padStart(4, '0')}`
      const btn = el('button', {
        type: 'button',
        title: 'Show this line',
        textContent: `Line ${u.line}, col ${u.column}:  ${u.char}  ${code}`
      })
      btn.addEventListener('click', () => jumpToLine(u.line - 1))
      list.append(el('li', {}, btn))
    }
    const more = result.unmappableTotal > result.unmappable.length
      ? ` (first ${result.unmappable.length} listed)`
      : ''
    items.push(
      block(
        'warn',
        `${result.unmappableTotal} character(s) cannot be written in ${targetLabel(target)}${more}:`,
        list,
        replaceRow
      )
    )
  }
  const legacyIdeFile = state.language === 'basic' || state.language === 'ini'
  if (legacyIdeFile && target !== 'cp932' && target !== 'shift_jis') {
    items.push(
      block(
        'warn',
        'Legacy Windows IDEs usually read .frm / .bas / .cls / .vbp files as CP932 (Shift-JIS). A copy in ' +
          `${targetLabel(target)} may show garbled Japanese if it is opened there.`
      )
    )
  }
  findings.replaceChildren(...items)

  const canSave = Boolean(orca.files?.saveAs)
  saveBtn.disabled = !canSave || (result.unmappableTotal > 0 && !replaceBox.checked)
  saveBtn.title = canSave ? '' : 'Saving needs the Orca desktop app'
}

function openDialog(): void {
  if (!state) return
  if (chosenTarget === null) chosenTarget = 'utf-8' // UTF-8 is the default target
  targetSelect.value = chosenTarget
  replaceBox.checked = false
  overlay.hidden = false
  recompute()
  targetSelect.focus()
}

function closeDialog(): void {
  overlay.hidden = true
  view.focus()
}

targetSelect.addEventListener('change', () => {
  chosenTarget = targetSelect.value as TargetId
  replaceBox.checked = false
  recompute()
})
eolSelect.addEventListener('change', recompute)
replaceBox.addEventListener('change', recompute)
convertBtn.addEventListener('click', openDialog)
closeBtn.addEventListener('click', closeDialog)
overlay.addEventListener('click', (e) => {
  if (e.target === overlay) closeDialog()
})

saveBtn.addEventListener('click', async () => {
  const files = orca.files
  if (!state || !lastResult || !files) return
  const target = targetSelect.value as TargetId
  const ext = (state.fileType ?? '').replace(/^\./, '').toLowerCase() || 'txt'
  const bytes = lastResult.bytes
  saveBtn.disabled = true
  saveResult.textContent = 'Choose where to save…'
  try {
    const { status: outcome } = await files.saveAs({
      suggestedName: currentName
        ? `${currentName.replace(/\.[^.]+$/, '')}.${target}.${ext}`
        : `converted-${target}.${ext}`,
      mimeType: 'application/octet-stream',
      data: bytes
    })
    saveResult.textContent =
      outcome === 'saved' ? `Saved: ${targetLabel(target)}, ${formatBytes(bytes.length)}.` : 'Cancelled.'
  } catch (err) {
    saveResult.textContent = `Save failed: ${err instanceof Error ? err.message : String(err)}`
  } finally {
    saveBtn.disabled = false
  }
})

// ---------------------------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------------------------
let currentName: string | null = null

/** Shows a file's raw bytes. `name` (file name only) is used for the converted copy's name. */
export function showFile(bytes: Uint8Array, fileType: string | undefined, name?: string): void {
  const sameFile = name !== undefined && name === currentName
  currentName = name ?? null
  if (!sameFile) {
    if (state) state.selected = null
    view.scrollTop = 0
    view.scrollLeft = 0
  }
  load(bytes, fileType)
}

/** Replaces the lines with a one-line message (loading, errors). */
export function showMessage(text: string): void {
  state = null
  inner.style.height = ''
  inner.style.minWidth = ''
  inner.replaceChildren(el('div', { className: 'empty', textContent: text }))
  status.replaceChildren()
  notice.hidden = true
  count.textContent = ''
}
