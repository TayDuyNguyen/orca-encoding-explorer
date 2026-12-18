import '../../shared/protocol'
import { isStaged, isUnstaged, type SourceAction, type SourceDiff, type SourceStatus } from '../../shared/source-control'

const style = document.createElement('style')
style.textContent = `
.sc { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.sc [hidden] { display: none !important; }
.sc-head, .sc-actions, .sc-group-head, .sc-row { display: flex; align-items: center; gap: 6px; }
.sc-head, .sc-form { padding: 8px; border-bottom: 1px solid var(--orca-border, #333); }
.sc-head { background: var(--orca-card, #252526); }
.sc-head strong, .sc-path, .sc-group-head summary { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sc-form { display: grid; gap: 8px; }
.sc-actions { flex-wrap: wrap; }
.sc textarea { width: 100%; box-sizing: border-box; min-height: 60px; resize: vertical; }
.sc textarea, .sc input, .sc select { color: inherit; background: var(--orca-background, #202020); border: 1px solid var(--orca-border, #444); border-radius: 5px; padding: 5px; }
.sc button:disabled { opacity: .5; cursor: default; }
.sc-list { flex: 1; min-height: 0; overflow: auto; padding: 4px 8px 12px; }
.sc-list input { width: 100%; box-sizing: border-box; margin: 4px 0; }
.sc-group-head { justify-content: space-between; padding: 5px 0; font-size: 12px; font-weight: 600; }
.sc-group-head summary, summary.sc-group-head { display: list-item; cursor: pointer; }
.sc-bulk { position: relative; }
.sc-bulk summary { padding-right: 104px; }
.sc-bulk > button { position: absolute; top: 0; right: 0; }
.sc-repository { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sc-row { min-height: 27px; }
.sc-path { background: none; border: 0; color: inherit; cursor: pointer; text-align: left; padding: 4px; border-radius: 4px; }
.sc-path:hover { background: color-mix(in srgb, currentColor 10%, transparent); }
.sc-code, .sc-note { color: var(--orca-muted-foreground, #aaa); font-size: 11px; }
.sc-note { overflow-wrap: anywhere; white-space: pre-wrap; }
.sc [role="alert"] { color: var(--orca-destructive, #f66); }
.sc-diff { flex: 1; min-height: 0; overflow: auto; padding: 8px; }
.sc-diff pre { margin: 8px 0; font: 12px/1.5 var(--orca-font-mono, Consolas, monospace); }
.sc-diff .add { background: color-mix(in srgb, #2f9e44 18%, transparent); }
.sc-diff .del { background: color-mix(in srgb, #e03131 18%, transparent); }
`
document.head.append(style)

function button(label: string, run: () => void, title = label): HTMLButtonElement {
  const el = document.createElement('button')
  el.type = 'button'
  el.className = 'ghost-btn'
  el.textContent = label
  el.title = title
  el.setAttribute('aria-label', title)
  el.onclick = run
  return el
}

function div(className: string): HTMLDivElement {
  const el = document.createElement('div')
  el.className = className
  return el
}

export function createSourceView(onBack: () => void, onMr: () => void) {
  const element = div('sc')
  element.hidden = true
  const head = div('sc-head')
  const title = document.createElement('strong')
  const refresh = button('Refresh', () => void reload())
  head.append(button('← Files', onBack), title, refresh, button('MR preview', onMr))
  const form = div('sc-form')
  const message = document.createElement('textarea')
  message.placeholder = 'Commit message'
  message.setAttribute('aria-label', 'Commit message')
  const actions = div('sc-actions')
  const commit = button('Commit', () => void run({ kind: 'commit', message: message.value }, 'Commit created.'))
  const remote = document.createElement('select')
  remote.setAttribute('aria-label', 'Push remote')
  const destination = div('sc-note')
  const repository = div('sc-note sc-repository')
  const push = button('Push', () => {
    if (!status?.branch) return
    const ref = status.pushRef ?? `refs/heads/${status.branch}`
    void run({ kind: 'push', remote: remote.value, ref }, 'Push completed.')
  })
  const notice = div('sc-note')
  notice.setAttribute('role', 'status')
  actions.append(commit, remote, push)
  form.append(repository, message, actions, destination, notice)
  const list = div('sc-list')
  const filter = document.createElement('input')
  filter.type = 'search'
  filter.placeholder = 'Filter changed files'
  filter.setAttribute('aria-label', 'Filter changed files')
  const groups = div('sc-groups')
  list.append(filter, groups)
  const diff = div('sc-diff')
  diff.hidden = true
  element.append(head, form, list, diff)

  let rootId: string | null = null
  let status: SourceStatus | null = null
  let generation = 0
  let diffGeneration = 0
  let busy = false
  const drafts = new Map<string, string>()
  const expanded = new Map<string, boolean>()
  const errorText = (error: unknown) =>
    error && typeof error === 'object' && 'message' in error ? String(error.message) : String(error)

  function report(text: string, failed = false) {
    notice.textContent = text
    notice.setAttribute('role', failed ? 'alert' : 'status')
  }

  function updateButtons() {
    const state = status
    refresh.disabled = busy
    message.disabled = busy || !state
    remote.disabled = busy || Boolean(state?.pushRemote)
    commit.disabled = busy || !state || !state.changes.some(isStaged) || state.changes.some((change) => change.conflict) || !message.value.trim()
    push.disabled = busy || !state?.branch || state.unborn || !remote.value
    destination.textContent = !state ? '' : !state.branch ? 'Detached HEAD'
      : remote.value ? `${remote.value} / ${(state.pushRef ?? state.branch).replace(/^refs\/heads\//, '')}`
      : state.pushRemote ? `Upstream ${state.pushRemote} has no configured push remote.` : 'No Git remote configured.'
    push.textContent = state?.pushRemote ? 'Push' : 'Publish branch'
  }

  function group(key: string, label: string, count: number, rows: HTMLElement[], action?: HTMLButtonElement) {
    const el = document.createElement('details')
    el.open = expanded.get(key) ?? key !== 'commits'
    el.ontoggle = () => { if (el.isConnected) expanded.set(key, el.open) }
    const summary = document.createElement('summary')
    summary.className = 'sc-group-head'
    summary.textContent = `${label} (${count})`
    el.append(summary, ...rows)
    if (action) {
      action.disabled = busy || count === 0
      const heading = div('sc-bulk')
      heading.append(el, action)
      return heading
    }
    return el
  }

  function renderGroups() {
    if (!status) {
      groups.replaceChildren()
      return
    }
    const query = filter.value.trim().toLowerCase()
    const stages = (['unstaged', 'staged'] as const).map((side) => {
      const staged = side === 'staged'
      const changes = status!.changes.filter(staged ? isStaged : isUnstaged)
      const rows = changes.filter((c) => c.path.toLowerCase().includes(query) || c.oldPath?.toLowerCase().includes(query)).map((change) => {
        const row = div('sc-row')
        const label = change.oldPath ? `${change.oldPath} → ${change.path}` : change.path
        const file = button(label, () => void showDiff({ path: change.path, side }, label))
        file.className = 'sc-path'
        const code = document.createElement('span')
        code.className = 'sc-code'
        code.textContent = change.conflict ? 'Conflict' : staged ? change.index : change.worktree
        const action = button(staged ? '−' : '+', () => void run({ kind: staged ? 'unstage' : 'stage', path: change.path }),
          `${staged ? 'Unstage' : 'Stage'} ${change.path}`)
        action.disabled = busy
        row.append(file, code, action)
        return row
      })
      return group(side, staged ? 'Staged changes' : 'Changes', changes.length, rows,
        button(staged ? '− Unstage all' : '+ Stage all', () => void run({ kind: staged ? 'unstage' : 'stage' })))
    })
    const commits = status.commits.map(({ hash, subject }) => {
      const row = div('sc-row')
      const label = `${hash.slice(0, 8)}  ${subject || '(no subject)'}`
      const item = button(label, () => void showDiff({ commit: hash }, label))
      item.className = 'sc-path'
      row.append(item)
      return row
    })
    groups.replaceChildren(...stages, group('commits', status.upstream ? 'Outgoing commits' : 'Recent commits',
      status.upstream ? status.ahead : commits.length, commits))
  }

  function render() {
    title.textContent = status ? `${status.branch ?? 'Detached HEAD'}${status.upstream ? `  ↑${status.ahead} ↓${status.behind}` : ''}` : 'Source Control'
    title.title = status?.repository ?? ''
    repository.textContent = repository.title = status?.repository ?? ''
    const prior = remote.value
    remote.replaceChildren(...(status?.remotes ?? []).map((name) => new Option(name, name)))
    const choices = status?.remotes ?? []
    const preferred = status?.pushRemote ?? (choices.includes(prior) ? prior : choices.includes('origin') ? 'origin' : choices[0])
    remote.value = preferred ?? ''
    remote.hidden = Boolean(status?.pushRemote) || choices.length <= 1
    updateButtons()
    renderGroups()
  }

  function hideDiff() {
    diffGeneration++
    diff.hidden = true
    diff.replaceChildren()
    list.hidden = false
  }

  async function reload(preserveNotice = false) {
    if (!rootId || busy) return
    const id = rootId
    const request = ++generation
    busy = true
    if (!preserveNotice) report('Reading Git status…')
    updateButtons()
    renderGroups()
    try {
      const next = await orca.plugin.request('lev.sourceStatus', { rootId: id }, { timeoutMs: 50_000 })
      if (request !== generation) return
      status = next
      if (!preserveNotice) report('')
    } catch (error) {
      if (request !== generation) return
      status = null
      report(errorText(error), true)
    } finally {
      if (request === generation) {
        busy = false
        render()
      }
    }
  }

  async function run(action: SourceAction, success = '') {
    if (!rootId || !status || busy) return
    const id = rootId
    const request = ++generation
    busy = true
    report(action.kind === 'push' ? 'Pushing…' : action.kind === 'commit' ? 'Creating commit…' : 'Updating the index…')
    updateButtons()
    renderGroups()
    try {
      await orca.plugin.request('lev.sourceAction', { rootId: id, branch: status.branch, action }, { timeoutMs: 155_000 })
      if (action.kind === 'commit' && drafts.get(id) === action.message) drafts.delete(id)
      if (request !== generation) return
      if (action.kind === 'commit') message.value = ''
      report(success)
    } catch (error) {
      if (request !== generation) return
      report(errorText(error), true)
    }
    busy = false
    hideDiff()
    await reload(true)
  }

  async function showDiff(selection: SourceDiff, label: string) {
    if (!rootId) return
    const request = ++diffGeneration
    const content = document.createElement('pre')
    content.textContent = 'Loading diff…'
    const heading = div('sc-note')
    heading.textContent = label
    diff.replaceChildren(button('← Changes', hideDiff), heading, content)
    diff.hidden = false
    list.hidden = true
    try {
      const result = await orca.plugin.request('lev.sourceDiff', { rootId, selection }, { timeoutMs: 50_000 })
      if (request !== diffGeneration) return
      const lines = result.text.split('\n')
      const fragment = document.createDocumentFragment()
      for (const line of lines.slice(0, 7500)) {
        const span = document.createElement('span')
        span.className = line.startsWith('+') ? 'add' : line.startsWith('-') ? 'del' : ''
        span.textContent = line + '\n'
        fragment.append(span)
      }
      content.replaceChildren(result.text ? fragment : 'No textual diff.')
      if (result.truncated || lines.length > 7500) content.append('\nDiff truncated.')
    } catch (error) {
      if (request === diffGeneration) content.textContent = errorText(error)
    }
  }

  refresh.onclick = () => { hideDiff(); void reload() }
  remote.onchange = updateButtons
  filter.oninput = renderGroups
  message.oninput = () => {
    if (rootId) drafts.set(rootId, message.value)
    updateButtons()
  }
  message.onkeydown = (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !commit.disabled) {
      event.preventDefault()
      commit.click()
    }
  }

  return {
    element,
    get isOpen() { return !element.hidden },
    open(id: string) {
      rootId = id
      status = null
      message.value = drafts.get(id) ?? ''
      filter.value = ''
      hideDiff()
      element.hidden = false
      render()
      void reload()
    },
    close() {
      generation++
      rootId = null
      busy = false
      element.hidden = true
      hideDiff()
    }
  }
}
