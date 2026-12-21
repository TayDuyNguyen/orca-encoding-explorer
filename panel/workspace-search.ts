import '../shared/protocol'
import { WORKSPACE_SEARCH_BATCH, WORKSPACE_SEARCH_RESULTS, workspacePathFilter, type WorkspaceMatch, type WorkspaceSearchQuery } from '../shared/workspace-search'
import { ENCODINGS, encodingLabel, type EncodingId } from '../viewer/encoding/encoding'
import { buildPattern } from '../viewer/search'

const style = document.createElement('style')
style.textContent = `
.lev-search { display: flex; flex: 1; min-height: 0; flex-direction: column; }
.lev-search-form { display: grid; gap: 7px; padding: 9px; border-bottom: 1px solid var(--orca-border, #333); }
.lev-search-row { display: flex; align-items: center; flex-wrap: wrap; gap: 5px; }
.lev-search-query { flex: 1 1 125px; }
.lev-search-form > input, .lev-search-form input.lev-search-query { width: 100%; min-width: 0; }
.lev-search-form select { max-width: 100%; }
.lev-search-form summary { cursor: pointer; color: var(--orca-muted-foreground, #aaa); }
.lev-search-filters { display: grid; gap: 5px; margin-top: 7px; }
.lev-search-filters input { width: 100%; }
.lev-search-status { padding: 6px 9px; font-size: 11px; color: var(--orca-muted-foreground, #aaa); }
.lev-search-results { flex: 1; min-height: 0; overflow: auto; padding: 0 4px 8px; }
.lev-search-hit { display: grid; justify-items: start; gap: 2px; width: 100%; height: auto; min-height: 32px;
  padding: 5px 7px; border: 0; background: none; text-align: left; }
.lev-search-hit span { max-width: 100%; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.lev-search-hit span + span { font-size: 11px; color: var(--orca-muted-foreground, #aaa); }
.lev-search-hit .lev-search-snippet { font-family: var(--orca-font-mono, Consolas, monospace); }
.lev-search [aria-pressed="true"] { background: var(--orca-accent, #36363a); color: var(--orca-accent-foreground, inherit); }
`
document.head.append(style)

type Mode = 'content' | 'files'
type Context = { rootId: string | null; files: readonly { path: string }[]; scanning: boolean; truncated: boolean }
type Options = {
  context(): Context
  remember(term: string): void
  open(path: string, line?: number): Promise<void>
}

function node<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag)
  if (className) element.className = className
  if (text) element.textContent = text
  return element
}

export function createWorkspaceSearch(options: Options) {
  const element = node('section', 'lev-search')
  element.hidden = true
  element.setAttribute('aria-label', 'Workspace search')
  const controls = node('form', 'lev-search-form')
  const modes = node('div', 'lev-search-row')
  const content = node('button', 'ghost-btn', 'Content')
  const names = node('button', 'ghost-btn', 'File names')
  content.type = names.type = 'button'
  modes.append(content, names)
  const row = node('div', 'lev-search-row')
  const query = node('input', 'lev-search-query')
  query.type = 'search'
  query.maxLength = 256
  query.spellcheck = false
  const submit = node('button', '', 'Search')
  const stop = node('button', 'ghost-btn', 'Stop')
  stop.type = 'button'
  stop.hidden = true
  row.append(query, submit, stop)

  const contentOptions = node('div', 'lev-search-row')
  const flags = { caseSensitive: false, wholeWord: false, regex: false }
  for (const [key, label, title] of [
    ['caseSensitive', 'Aa', 'Match case'], ['wholeWord', 'W', 'Whole word'], ['regex', '.*', 'Regular expression']
  ] as const) {
    const button = node('button', 'ghost-btn', label)
    button.type = 'button'
    button.title = title
    button.setAttribute('aria-label', title)
    button.setAttribute('aria-pressed', 'false')
    button.onclick = () => {
      flags[key] = !flags[key]
      button.setAttribute('aria-pressed', String(flags[key]))
      clearResults()
    }
    contentOptions.append(button)
  }
  const encoding = node('select')
  encoding.setAttribute('aria-label', 'Detected encoding')
  encoding.append(new Option('Any encoding', ''), ...ENCODINGS.map((item) => new Option(item.label, item.id)))
  encoding.onchange = clearResults
  const filters = node('details')
  const filterFields = node('div', 'lev-search-filters')
  const include = node('input')
  const exclude = node('input')
  for (const [input, label] of [[include, 'Include files'], [exclude, 'Exclude files']] as const) {
    input.setAttribute('aria-label', label)
    input.placeholder = label + ' (e.g. *.bas, src/)'
    input.maxLength = 300
    input.oninput = () => mode === 'files' ? renderNames() : clearResults()
    filterFields.append(input)
  }
  filters.append(node('summary', '', 'File filters'), filterFields)
  controls.append(modes, row, contentOptions, encoding, filters)
  const status = node('div', 'lev-search-status')
  status.setAttribute('role', 'status')
  const results = node('div', 'lev-search-results')
  element.append(controls, status, results)
  let mode: Mode = 'content'
  let generation = 0
  let working = false

  function cancel() {
    generation++
    if (working) status.textContent = 'Search stopped.'
    working = false
    stop.hidden = true
    submit.disabled = false
  }

  function clearResults() {
    cancel()
    results.replaceChildren()
    status.textContent = element.hidden ? '' : !options.context().rootId ? 'Open a folder or workspace to search.' :
      mode === 'content' ? 'Search decoded text or choose an encoding to find files.' : 'Type part of a file name or path.'
  }

  function useMode(next: Mode) {
    if (mode !== next) {
      mode = next
      query.value = ''
    }
    content.setAttribute('aria-pressed', String(mode === 'content'))
    names.setAttribute('aria-pressed', String(mode === 'files'))
    contentOptions.hidden = encoding.hidden = mode === 'files'
    query.placeholder = mode === 'files' ? 'Enter a file name or path…' : 'Search in workspace…'
    query.setAttribute('aria-label', mode === 'files' ? 'Find file' : 'Search in workspace')
    clearResults()
  }

  function resultButton(path: string, match?: WorkspaceMatch) {
    const button = node('button', 'ghost-btn lev-search-hit')
    button.type = 'button'
    button.title = path
    const position = match?.line === undefined ? '' : ':' + match.line + ':' + match.column
    button.append(node('span', '', path + position))
    if (match) {
      button.append(node('span', '', encodingLabel(match.encoding)))
      if (match.text !== undefined) button.append(node('span', 'lev-search-snippet', match.text))
    }
    button.onclick = () => void options.open(path, match?.line)
    return button
  }

  function candidates() {
    const accept = workspacePathFilter(include.value)
    const reject = workspacePathFilter(exclude.value)
    return options.context().files.filter(({ path }) => (!include.value || accept(path)) && !reject(path))
  }

  function renderNames() {
    const term = query.value.trim()
    const { rootId, scanning, truncated } = options.context()
    if (!rootId || !term) {
      clearResults()
      return
    }
    const words = term.toLowerCase().replaceAll('\\', '/').split(/\s+/)
    const found = candidates().filter(({ path }) => words.every((word) => path.toLowerCase().includes(word)))
    results.replaceChildren(...found.slice(0, WORKSPACE_SEARCH_RESULTS).map(({ path }) => resultButton(path)))
    status.textContent = found.length + ' file' + (found.length === 1 ? '' : 's') +
      (found.length > WORKSPACE_SEARCH_RESULTS ? ' · showing the first ' + WORKSPACE_SEARCH_RESULTS : '') +
      (scanning ? ' · indexing…' : truncated ? ' · index is limited' : '')
  }

  async function search() {
    const { rootId, scanning, truncated } = options.context()
    const term = query.value.trim()
    if (!rootId || (!term && !encoding.value)) return
    if (scanning && !options.context().files.length) {
      status.textContent = 'The folder is still indexing. Try Search again once the index is ready.'
      return
    }
    const input: WorkspaceSearchQuery = { query: term, encoding: encoding.value as EncodingId | '', ...flags }
    if (term) {
      try { buildPattern(term, input) } catch (error) {
        status.textContent = error instanceof Error ? error.message : String(error)
        return
      }
    }
    cancel()
    const request = ++generation
    const paths = candidates().map(({ path }) => path)
    options.remember(term)
    working = true
    stop.hidden = false
    submit.disabled = true
    results.replaceChildren()
    status.textContent = 'Searching files…'
    let total = 0
    let skipped = 0
    let limited = false
    try {
      for (let offset = 0; offset < paths.length && total < WORKSPACE_SEARCH_RESULTS; offset += WORKSPACE_SEARCH_BATCH) {
        const pagePaths = paths.slice(offset, offset + WORKSPACE_SEARCH_BATCH)
        const page = await orca.plugin.request('lev.searchFiles', {
          rootId, options: input, paths: pagePaths, limit: WORKSPACE_SEARCH_RESULTS - total
        }, { timeoutMs: 30_000 })
        if (request !== generation) return
        skipped += page.skipped
        total += page.hits.length
        limited ||= page.truncated || (total === WORKSPACE_SEARCH_RESULTS && offset + pagePaths.length < paths.length)
        results.append(...page.hits.map((match) => resultButton(match.path, match)))
        status.textContent = 'Searched ' + (offset + pagePaths.length) + ' / ' + paths.length + ' files · ' + total + ' results'
      }
      status.textContent = total + ' result' + (total === 1 ? '' : 's') +
        (limited ? ' · result limit reached' : '') +
        (skipped ? ' · ' + skipped + ' binary, oversized (>2 MiB), or unreadable files skipped' : '') +
        (scanning || truncated ? ' · partial file index' : '')
    } catch (error) {
      if (request === generation) status.textContent = error instanceof Error ? error.message : String(error)
    } finally {
      if (request === generation) {
        working = false
        stop.hidden = true
        submit.disabled = false
      }
    }
  }

  content.onclick = () => { useMode('content'); query.focus() }
  names.onclick = () => { useMode('files'); query.focus() }
  query.oninput = () => mode === 'files' ? renderNames() : clearResults()
  stop.onclick = cancel
  controls.onsubmit = (event) => {
    event.preventDefault()
    if (mode === 'content') void search()
    else {
      options.remember(query.value)
      results.querySelector('button')?.click()
    }
  }
  useMode('content')
  return {
    element,
    cancel,
    focus(next?: Mode) {
      if (next) useMode(next)
      else if (!status.textContent) clearResults()
      query.focus()
      if (next) query.select()
    },
    reset: clearResults,
    indexChanged() {
      if (!element.hidden && mode === 'files') renderNames()
    }
  }
}
