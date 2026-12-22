import '../../shared/protocol'
import { canDiscard, isStaged, numberDiffLines, splitDiffFiles, type GitStash, type SourceAction, type SourceCommit, type SourceDiff, type SourceStatus } from '../../shared/source-control'
import type { MrBranches } from '../../shared/merge-request'
import { createConflictEditor } from './conflict'
import { graphRows, type GraphRow } from './graph'
import { openSmallDialog } from '../explorer/tree-menu'
import { icon, type IconName } from '../../shared/icons'
import { renderGitFileTree } from '../explorer/git-file-tree'

const style = document.createElement('style')
style.textContent = `
.sc { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.sc [hidden] { display: none !important; }
.sc-head, .sc-actions, .sc-group-head, .sc-row { display: flex; align-items: center; gap: 6px; }
.sc-head, .sc-form { padding: 8px; border-bottom: 1px solid var(--orca-border, #333); }
.sc-head { background: var(--orca-card, #252526); }
.sc-tabs { display: flex; flex-wrap: wrap; gap: 3px; padding: 4px 8px; border-bottom: 1px solid var(--orca-border, #333); }
.sc-tabs [aria-pressed="true"] { background: var(--orca-accent, #36363a); color: var(--orca-accent-foreground, inherit); }
.sc-tabs button { display: inline-flex; align-items: center; gap: 5px; }
.sc-tabs button .ico { flex: none; color: var(--orca-muted-foreground, #999); }
.sc-tabs button[aria-pressed="true"] .ico { color: var(--orca-primary, #85baff); }
.sc-tabs .lev-combo:has(.sc-history-files) { margin-left: auto; max-width: min(52%, 420px); }
.sc-tabs .lev-combo:has(.sc-history-files) .lev-combo-button { width: 100%; min-width: 150px; }
.sc-body { display: flex; flex: 1; min-height: 0; }
.sc-body > * { min-width: 0; }
.sc-status { padding: 5px 9px; }
.sc-status:empty { display: none; }
.sc-ref-row { display: flex; gap: 4px; align-items: center; min-width: 0; }
.sc-ref-row .sc-path { flex: 1; }
.sc-path { justify-content: flex-start; }
.sc-branch-row { min-height: 36px; padding: 2px 4px; border-radius: 6px; }
.sc-branch-row:hover { background: color-mix(in srgb, var(--orca-foreground, #fff) 6%, transparent); }
.sc-branch-row.current { background: color-mix(in srgb, var(--orca-primary, #6295d6) 13%, transparent); box-shadow: inset 2px 0 var(--orca-primary, #6295d6); }
.sc-branch-row .sc-path { display: flex; align-items: center; gap: 8px; min-width: 0; }
.sc-branch-row .sc-path .ico { flex: none; color: var(--orca-muted-foreground, #999); }
.sc-branch-row.current .sc-path .ico { color: var(--orca-primary, #6295d6); }
.sc-branch-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: 12px var(--orca-font-mono, Consolas, monospace); }
.sc-branch-name .scope { color: var(--orca-muted-foreground, #999); }
.sc-branch-name strong { color: var(--orca-foreground, #eee); font-weight: 600; }
.sc-branch-row.current .sc-branch-name strong { color: var(--orca-primary, #85baff); }
.sc-branch-current { flex: none; padding: 2px 6px; border-radius: 999px; font-size: 10px;
  background: color-mix(in srgb, var(--orca-primary, #6295d6) 19%, transparent); color: var(--orca-foreground, #eee); }
.sc-branch-copy { flex: none; width: 28px; padding: 0 !important; }
.sc-branch-group { margin: 10px 3px 4px; padding: 4px 2px; border-bottom: 1px solid var(--orca-border, #444); }
.sc-branch-group .ico { color: var(--orca-primary, #85baff); }
.sc-branch-group .count { margin-left: auto; color: var(--orca-muted-foreground, #999); }
.sc-commit-row { display: grid; width: 100%; gap: 2px; }
.sc-commit-row > span { overflow: hidden; text-overflow: ellipsis; }
.sc-history-row { width: 100%; }
.sc-graph { flex: none; overflow: visible; }
.sc-graph path { fill: none; stroke-width: 2; }
.sc-graph circle { stroke: var(--orca-background, #202020); stroke-width: 2; }
.sc-ref-chip { display: inline-block; margin: 1px 4px 1px 0; padding: 1px 5px; border: 1px solid var(--orca-border, #444); border-radius: 8px; font-size: 11px; color: var(--orca-foreground, inherit); }
.sc-stash-section .acts { display: flex; flex-wrap: wrap; gap: 4px; }
.sc-body.sc-reading > .sc-list { flex: 0 0 var(--sc-list-width, 50%); }
.sc-body.sc-reading.sc-list-collapsed > .sc-list { display: none; }
.sc-sash { flex: 0 0 6px; cursor: col-resize; background: var(--orca-border, #333); }
.sc-sash:hover, .sc-sash:focus-visible { background: var(--orca-primary, #6295d6); outline: none; }
.sc-head strong, .sc-path, .sc-group-head summary { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sc-form { display: grid; gap: 8px; }
.sc-actions { flex-wrap: wrap; }
.sc button.sc-action { display: inline-flex; align-items: center; justify-content: center; gap: 5px; }
.sc button.sc-action .ico { flex: none; }
.sc .sc-action-danger .ico, .sc .sc-code.danger { color: var(--orca-destructive, #e76b6b); }
.sc .sc-action-positive .ico, .sc .sc-code.added { color: var(--orca-success, #51b579); }
.sc .sc-code.deleted { color: var(--orca-destructive, #e76b6b); }
.sc .sc-code.modified { color: var(--orca-warning, #d6a85c); }
.sc .sc-action-info .ico { color: var(--orca-primary, #85baff); }
.sc .sc-group-head .ico { flex: none; color: var(--orca-muted-foreground, #999); }
.sc .sc-group-head.sc-conflict .ico { color: var(--orca-destructive, #e76b6b); }
.sc-remote-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.sc-amend { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--orca-muted-foreground, #aaa); }
.sc-amend input { width: auto; }
.sc textarea { width: 100%; box-sizing: border-box; min-height: 60px; resize: vertical; }
.sc textarea, .sc input, .sc select { color: inherit; background: var(--orca-background, #202020); border: 1px solid var(--orca-border, #444); border-radius: 5px; padding: 5px; }
.sc button:disabled { opacity: .5; cursor: default; }
.sc-primary { background: var(--orca-primary, #0e639c); border-color: transparent; color: #fff; }
.sc-list { flex: 1; min-height: 0; overflow: auto; padding: 4px 8px 12px; }
.sc-filter { position: relative; }
.sc-filter input { width: 100%; box-sizing: border-box; margin: 4px 0; padding-right: 26px; }
.sc-filter > button { position: absolute; top: 4px; right: 2px; bottom: 4px; }
.sc-group-head { justify-content: space-between; padding: 5px 0; font-size: 12px; font-weight: 600; }
.sc-change-heading { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 2px 8px; }
.sc-change-heading .sc-group-toggle { display: flex; align-items: center; justify-content: flex-start; gap: 6px; text-align: left; }
.sc-group-toggle { white-space: nowrap; font-weight: 600; }
.sc-bulk-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 4px; margin-left: auto; }
.sc-group-toggle .sc-chevron { transition: transform .12s ease; }
.sc-group-toggle[aria-expanded="true"] .sc-chevron { transform: rotate(90deg); }
.sc-row .sc-file { display: flex; align-items: center; gap: 6px; padding-left: 23px; }
.sc-file .ico { flex: none; color: var(--orca-muted-foreground, #999); }
.sc-repository { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sc-row { min-height: 27px; }
.sc-row .sc-stash { flex: 1; min-width: 0; display: grid; }
.sc-row .sc-stash b { font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sc-path { background: none; border: 0; color: inherit; cursor: pointer; text-align: left; padding: 4px; border-radius: 4px; }
.sc-path:hover { background: color-mix(in srgb, currentColor 10%, transparent); }
.sc-code, .sc-note { color: var(--orca-muted-foreground, #aaa); font-size: 11px; }
.sc-code.danger { color: var(--orca-destructive, #f66); }
.sc-note { overflow-wrap: anywhere; white-space: pre-wrap; }
.sc [role="alert"] { color: var(--orca-destructive, #f66); }
.sc-diff { flex: 1; min-height: 0; overflow: auto; padding: 8px; }
.sc-diff-toolbar { position: sticky; top: 0; left: 0; z-index: 1; display: flex; align-items: center;
  gap: 5px; padding: 2px 0 4px; background: var(--orca-background, #202020); }
.sc-diff-file { margin: 14px 0 5px; padding: 6px 8px; max-width: min(900px, calc(100vw - 40px)); font-weight: 600; color: #75b6ff;
  background: color-mix(in srgb, #75b6ff 10%, transparent); border-left: 2px solid #75b6ff;
  overflow-wrap: anywhere; scroll-margin-top: 8px; }
html.light .sc-diff-file { color: #1369b3; background: color-mix(in srgb, #1369b3 9%, transparent); border-left-color: #1369b3; }
.sc-diff pre { margin: 8px 0; font: 12px/1.5 var(--orca-font-mono, Consolas, monospace); }
.sc-diff-lines { margin-top: 8px; width: max-content; min-width: 100%; font: 12px/1.5 var(--orca-font-mono, Consolas, monospace); }
.sc-diff-line { display: flex; white-space: pre; min-height: 18px; }
.sc-diff-no { flex: 0 0 4ch; padding: 0 5px; text-align: right; user-select: none; color: var(--orca-muted-foreground, #888); border-right: 1px solid var(--orca-border, #444); }
.sc-diff-code { padding: 0 6px; }
.sc-diff .add { background: color-mix(in srgb, #2f9e44 18%, transparent); }
.sc-diff .del { background: color-mix(in srgb, #e03131 18%, transparent); }
.sc-stash-dialog label { display: flex; align-items: center; gap: 6px; font-size: 13px; }
.sc-stash-dialog label input { width: auto; }
.sc-stash-dialog .sc-stash-opts { display: grid; gap: 6px; margin-top: 8px; }
.sc-menu-head { display: flex; align-items: center; gap: 6px; margin-bottom: 4px; }
.sc-menu-head strong { flex: 1; font-size: 12px; min-width: 0; }
.sc-menu-empty { color: var(--orca-muted-foreground, #aaa); font-size: 12px; padding: 10px 4px; }
.sc-stash-item { display: grid; gap: 4px; padding: 7px 4px; border-top: 1px solid var(--orca-border, #3a3a3a); }
.sc-stash-item .msg { min-width: 0; }
.sc-stash-item .msg b { font-weight: 500; display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sc-stash-item .acts { display: flex; gap: 4px; flex-wrap: wrap; }
.sc-stash-files { max-height: 160px; overflow: auto; display: grid; gap: 2px; margin-top: 6px; padding: 4px;
  border: 1px solid var(--orca-border, #444); border-radius: 6px; }
.sc-stash-files label { display: flex; align-items: center; gap: 6px; font-size: 12px; min-width: 0;
  font-family: var(--orca-font-mono, Consolas, monospace); }
.sc-stash-files label span, .sc-stash-files label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sc-stash-search { width: 100%; box-sizing: border-box; margin: 2px 0 6px; }
.sc-ctx { display: contents; }
.sc-ctx-items { flex: 1 0 100%; display: grid; gap: 2px; padding: 4px;
  background: var(--orca-card, #2a2a2e); border: 1px solid var(--orca-border, #444); border-radius: 6px; }
.sc-ctx-items button { text-align: left; width: 100%; }
`
document.head.append(style)

function button(label: string, run: () => void, title = label, className = 'ghost-btn'): HTMLButtonElement {
  const el = document.createElement('button')
  el.type = 'button'
  el.className = className
  el.textContent = label
  el.title = title
  el.setAttribute('aria-label', title)
  el.onclick = run
  decorateAction(el, label)
  return el
}

/** Give Git actions a consistent icon and semantic colour without colouring the whole panel. */
function decorateAction(el: HTMLButtonElement, label: string): void {
  const actions: Record<string, [IconName, 'positive' | 'danger' | 'info' | 'neutral']> = {
    'Fetch': ['arrow-down', 'info'], 'Pull': ['arrow-down', 'info'], 'Push': ['arrow-up', 'info'],
    'Publish branch': ['arrow-up', 'info'], 'Commit': ['check', 'positive'],
    'Commit & Push': ['send', 'positive'], 'Create stash': ['clipboard-list', 'positive'],
    '+ Create…': ['clipboard-list', 'positive'], 'Apply': ['corner-down-left', 'positive'],
    'Apply latest': ['corner-down-left', 'positive'], 'Apply with index': ['corner-down-left', 'positive'],
    'Pop': ['arrow-down', 'info'], 'Pop latest': ['arrow-down', 'info'],
    'Pop with index': ['arrow-down', 'info'], 'Diff': ['file-code', 'info'],
    'Resolve': ['pencil', 'info'], 'Ours': ['arrow-left', 'info'], 'Theirs': ['arrow-right', 'info'],
    'Clear all': ['trash-2', 'danger'], 'Drop': ['trash-2', 'danger'],
    'Copy': ['copy', 'neutral'], 'Copy reference': ['copy', 'neutral'],
    'Create branch…': ['git-branch', 'positive'], 'Rename…': ['pencil', 'neutral'],
    'Export as patch': ['file-plus', 'info'], 'Refresh': ['refresh-cw', 'neutral'],
    'MR Preview': ['git-pull-request', 'info'], 'Files': ['arrow-left', 'neutral'],
    'All branches': ['git-branch', 'neutral'], 'Current branch': ['git-branch', 'info'],
    'Source': ['file-code', 'info'], 'Panel': ['file-text', 'neutral'],
    'More actions': ['ellipsis', 'neutral'], '⋯': ['ellipsis', 'neutral'],
    '✎ Edit file': ['pencil', 'info']
  }
  const action = actions[label] ?? (label.startsWith('← ') ? ['arrow-left', 'neutral'] as const
    : label.includes('Discard') ? ['refresh-ccw', 'danger'] as const
    : label.includes('Unstage') ? ['x', 'danger'] as const
      : label.includes('Stage') ? ['file-plus', 'positive'] as const : undefined)
  if (!action) return
  if (label.startsWith('← ')) el.textContent = label.slice(2)
  if (label === '⋯') el.textContent = ''
  el.classList.add('sc-action', `sc-action-${action[1]}`)
  el.prepend(icon(action[0], 14))
}

function div(className: string): HTMLDivElement {
  const el = document.createElement('div')
  el.className = className
  return el
}

function renderPatchLines(patch: string, truncated: boolean, hideFileMetadata = false): DocumentFragment {
  const fragment = document.createDocumentFragment()
  const lines = numberDiffLines(patch).filter((line) => !hideFileMetadata || !/^(?:diff --git |index |--- |\+\+\+ )/.test(line.text))
  for (const line of lines.slice(0, 7500)) {
    const row = div('sc-diff-line' + (line.kind === 'add' ? ' add' : line.kind === 'del' ? ' del' : ''))
    for (const number of [line.oldNo, line.newNo]) {
      const gutter = document.createElement('span')
      gutter.className = 'sc-diff-no'
      gutter.textContent = number === null ? '' : String(number)
      row.append(gutter)
    }
    const code = document.createElement('span')
    code.className = 'sc-diff-code'
    code.textContent = line.text
    row.append(code)
    fragment.append(row)
  }
  if (truncated || lines.length > 7500) fragment.append('Diff truncated.')
  return fragment
}

/** A small confirm-or-cancel overlay; resolves true when the user confirms. */
function confirmDialog(title: string, text: string, ok: string): Promise<boolean> {
  return new Promise((done) => {
    const okBtn = button(ok, () => finish(true), ok, 'danger-btn')
    const cancelBtn = button('Cancel', () => finish(false))
    const dialog = div('dialog name-dialog')
    dialog.setAttribute('role', 'dialog')
    dialog.setAttribute('aria-modal', 'true')
    dialog.setAttribute('aria-label', title)
    const heading = document.createElement('h2')
    heading.textContent = title
    const body = div('body')
    const message = document.createElement('div')
    message.style.whiteSpace = 'pre-wrap'
    message.textContent = text
    body.append(message)
    const footer = document.createElement('footer')
    footer.append(cancelBtn, okBtn)
    dialog.append(heading, body, footer)
    const overlay = div('overlay')
    overlay.append(dialog)
    document.body.append(overlay)
    function finish(result: boolean) {
      overlay.remove()
      done(result)
    }
    overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) finish(false) })
    dialog.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); finish(false) }
    })
    cancelBtn.focus()
  })
}

type StashChoice = {
  message: string
  includeUntracked: boolean
  includeIgnored: boolean
  keepStaged: boolean
  stagedOnly: boolean
  /** Undefined = all changes; a list = only these files. */
  paths?: string[]
}

/** The "Create stash" popup: message, scope options and an optional file selection. */
function stashDialog(files: string[], hasStaged: boolean): Promise<StashChoice | null> {
  return new Promise((done) => {
    const message = document.createElement('input')
    message.type = 'text'
    message.placeholder = 'Stash message (optional)'
    message.setAttribute('aria-label', 'Stash message')

    const checkbox = (labelText: string, checked = false) => {
      const input = document.createElement('input')
      input.type = 'checkbox'
      input.checked = checked
      const label = document.createElement('label')
      label.append(input, document.createTextNode(labelText))
      return { input, label }
    }
    const untracked = checkbox('Include untracked files', true)
    const ignored = checkbox('Include ignored files')
    const keep = checkbox('Keep staged changes')
    const stagedOnly = checkbox('Only staged changes')
    const opts = div('sc-stash-opts')
    opts.append(untracked.label, ignored.label, keep.label, stagedOnly.label)

    // The file picker: all selected means "all changes"; unchecking some stashes only the rest.
    const fileBox = div('sc-stash-files')
    const fileInputs = files.map((path) => {
      const input = document.createElement('input')
      input.type = 'checkbox'
      input.checked = true
      input.value = path
      const label = document.createElement('label')
      label.append(input, document.createTextNode(path))
      label.title = path
      fileBox.append(label)
      return input
    })
    const filesTitle = div('sc-code')
    filesTitle.textContent = `Files (${files.length})`

    const syncDisabled = () => {
      const only = stagedOnly.input.checked
      for (const c of [untracked.input, ignored.input, keep.input]) c.disabled = only
      for (const f of fileInputs) f.disabled = only
      fileBox.style.opacity = only ? '.5' : '1'
      createBtn.disabled = !only && !fileInputs.some((file) => file.checked)
    }
    stagedOnly.input.disabled = !hasStaged
    stagedOnly.input.onchange = syncDisabled

    const createBtn = button('Create stash', () => {
      const chosen = fileInputs.filter((f) => f.checked).map((f) => f.value)
      finish({
        message: message.value.trim(),
        includeUntracked: untracked.input.checked,
        includeIgnored: ignored.input.checked,
        keepStaged: keep.input.checked,
        stagedOnly: stagedOnly.input.checked,
        paths: !stagedOnly.input.checked && chosen.length < files.length ? chosen : undefined
      })
    }, 'Create stash', 'sc-primary')
    for (const file of fileInputs) file.onchange = syncDisabled
    syncDisabled()
    const cancelBtn = button('Cancel', () => finish(null))
    const dialog = div('dialog name-dialog sc-stash-dialog')
    dialog.setAttribute('role', 'dialog')
    dialog.setAttribute('aria-modal', 'true')
    dialog.setAttribute('aria-label', 'Create stash')
    const heading = document.createElement('h2')
    heading.textContent = 'Create stash'
    const body = div('body')
    body.append(message, opts, filesTitle, fileBox)
    const footer = document.createElement('footer')
    footer.append(cancelBtn, createBtn)
    dialog.append(heading, body, footer)
    const overlay = div('overlay')
    overlay.append(dialog)
    document.body.append(overlay)
    function finish(result: StashChoice | null) {
      overlay.remove()
      done(result)
    }
    overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) finish(null) })
    dialog.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); finish(null) }
      else if (e.key === 'Enter' && e.target === message) { e.preventDefault(); createBtn.click() }
    })
    message.focus()
  })
}

export function createSourceView(onBack: () => void, onMr: () => void, onNavigate?: (view: 'changes' | 'branches' | 'history' | 'stash') => void) {
  const element = div('sc')
  element.hidden = true
  const head = div('sc-head')
  const title = document.createElement('strong')
  const refresh = button('Refresh', () => void reload())
  const back = button('Files', onBack)
  const mr = button('MR Preview', onMr)
  head.append(back, title, refresh, mr)
  type View = 'changes' | 'branches' | 'history' | 'stash'
  const tabs = div('sc-tabs')
  tabs.setAttribute('role', 'group')
  tabs.setAttribute('aria-label', 'Git views')
  const tabButtons = new Map<View, HTMLButtonElement>()
  for (const [view, label] of [['changes', 'Changes'], ['branches', 'Branches'], ['history', 'History'], ['stash', 'Stash']] as const) {
    const item = button(label, () => showView(view))
    item.prepend(icon(view === 'changes' ? 'file' : view === 'branches' ? 'git-branch' : view === 'history' ? 'history' : 'clipboard-list', 14))
    tabButtons.set(view, item)
    tabs.append(item)
  }
  const historyFiles = document.createElement('select')
  historyFiles.className = 'sc-history-files'
  historyFiles.setAttribute('aria-label', 'Jump to changed file')
  historyFiles.hidden = true
  tabs.append(historyFiles)
  const form = div('sc-form')
  const repository = div('sc-note sc-repository')

  // Remote actions: fetch, pull, push.
  const remoteRow = div('sc-remote-row')
  const remote = document.createElement('select')
  remote.setAttribute('aria-label', 'Push remote')
  const fetch = button('Fetch', () => void run({ kind: 'fetch', remote: remote.value }, 'Fetch completed.'))
  const pull = button('Pull', () => void run({ kind: 'pull' }, 'Pull completed.'))
  const push = button('Push', () => {
    if (!status?.branch) return
    const ref = status.pushRef ?? `refs/heads/${status.branch}`
    void run({ kind: 'push', remote: remote.value, ref }, 'Push completed.')
  })
  remoteRow.append(fetch, pull, remote, push)

  const message = document.createElement('textarea')
  message.placeholder = 'Commit message'
  message.setAttribute('aria-label', 'Commit message')

  const amend = document.createElement('input')
  amend.type = 'checkbox'
  const amendLabel = document.createElement('label')
  amendLabel.className = 'sc-amend'
  amendLabel.append(amend, document.createTextNode('Amend last commit'))

  const actions = div('sc-actions')
  const commit = button('Commit', () => void run({ kind: 'commit', message: message.value, amend: amend.checked }, 'Commit created.'), 'Commit', 'sc-primary')
  const commitPush = button('Commit & Push', () => void commitAndPush())
  actions.append(commit, commitPush)

  const destination = div('sc-note')
  const notice = div('sc-note sc-status')
  notice.setAttribute('role', 'status')
  form.append(repository, remoteRow, message, amendLabel, actions, destination)

  const list = div('sc-list')
  list.id = 'sc-changes-sidebar'
  const filterBox = div('sc-filter')
  const filter = document.createElement('input')
  filter.type = 'search'
  filter.placeholder = 'Filter changed files'
  filter.setAttribute('aria-label', 'Filter changed files')
  const clearFilter = button('×', () => { filter.value = ''; renderGroups() }, 'Clear filter')
  filterBox.append(filter, clearFilter)
  const groups = div('sc-groups')
  list.append(filterBox, groups)
  const diff = div('sc-diff')
  diff.hidden = true
  const stashPanel = div('sc-list sc-stash-section')
  stashPanel.id = 'sc-stash-sidebar'
  const refsPanel = div('sc-list')
  refsPanel.id = 'sc-refs-sidebar'
  const refFilter = document.createElement('input')
  refFilter.type = 'search'
  refFilter.className = 'sc-stash-search'
  const refRows = div('sc-ref-rows')
  const refScope = div('sc-actions')
  refFilter.oninput = renderRefs
  refsPanel.append(refScope, refFilter, refRows)
  const body = div('sc-body')
  const wideDiff = matchMedia('(min-width: 700px)')
  let diffSidebarPreference: boolean | null = null
  const diffSidebarToggle = button('', () => {
    diffSidebarPreference = diffSidebarToggle.getAttribute('aria-expanded') !== 'true'
    syncDiffSidebar()
  })
  diffSidebarToggle.classList.add('sc-action')
  diffSidebarToggle.append(icon('panel-left', 15))
  const sash = div('sc-sash')
  sash.hidden = true
  sash.tabIndex = 0
  sash.setAttribute('role', 'separator')
  sash.setAttribute('aria-label', 'Resize Git list and diff')
  sash.setAttribute('aria-orientation', 'vertical')
  let splitPercent = 50
  const setSplit = (value: number) => {
    splitPercent = Math.max(25, Math.min(75, value))
    body.style.setProperty('--sc-list-width', `${splitPercent}%`)
    sash.setAttribute('aria-valuenow', String(Math.round(splitPercent)))
  }
  setSplit(splitPercent)
  sash.addEventListener('pointerdown', (event) => {
    sash.setPointerCapture(event.pointerId)
    const move = (e: PointerEvent) => setSplit((e.clientX - body.getBoundingClientRect().left) / body.clientWidth * 100)
    const stop = () => { sash.removeEventListener('pointermove', move); sash.removeEventListener('pointerup', stop); sash.removeEventListener('pointercancel', stop) }
    sash.addEventListener('pointermove', move)
    sash.addEventListener('pointerup', stop)
    sash.addEventListener('pointercancel', stop)
  })
  sash.addEventListener('dblclick', () => setSplit(50))
  sash.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault()
      setSplit(splitPercent + (event.key === 'ArrowRight' ? 5 : -5))
    }
  })
  body.append(list, stashPanel, refsPanel, sash, diff)
  const conflict = createConflictEditor({
    onClose: () => closeConflict(),
    onResolved: () => { closeConflict(); void reload(true) },
    openExternal: (p) => void openEditor(p)
  })
  element.append(head, tabs, form, notice, body, conflict.element)

  /** Shows the in-panel conflict editor for one file, hiding the lists behind it. */
  function openConflict(path: string) {
    if (!rootId || !status) return
    hideDiff()
    void conflict.open(rootId, status.branch, path)
    updateView()
  }

  /** Returns from the conflict editor to the normal lists. */
  function closeConflict() {
    conflict.close()
    updateView()
  }

  let rootId: string | null = null
  let status: SourceStatus | null = null
  let generation = 0
  let diffGeneration = 0
  let diffObserver: IntersectionObserver | null = null
  let busy = false
  let view: View = 'changes'
  let stashQuery = ''
  let historyRef: string | undefined
  let refsGeneration = 0
  let refsBusy = false
  let refsError = ''
  let branches: MrBranches | null = null
  let commits: { commits: SourceCommit[]; truncated: boolean } | null = null
  const drafts = new Map<string, string>()
  const expanded = new Map<string, boolean>()
  const collapsedFolders = new Set<string>()
  let folderTreeRoot: string | null = null
  const errorText = (error: unknown) =>
    error && typeof error === 'object' && 'message' in error ? String(error.message) : String(error)

  function syncDiffSidebar() {
    const expanded = diffSidebarPreference ?? wideDiff.matches
    const sidebar = view === 'stash' ? stashPanel : view === 'changes' ? list : refsPanel
    const label = view === 'history' ? 'commit list' : view === 'branches' ? 'branch list' : view === 'stash' ? 'stash list' : 'changed files'
    const title = `${expanded ? 'Hide' : 'Show'} ${label}`
    diffSidebarToggle.title = title
    diffSidebarToggle.setAttribute('aria-label', title)
    diffSidebarToggle.setAttribute('aria-expanded', String(expanded))
    diffSidebarToggle.setAttribute('aria-controls', sidebar.id)
    body.classList.toggle('sc-list-collapsed', !expanded)
    sash.hidden = diff.hidden || !expanded
  }
  wideDiff.addEventListener('change', syncDiffSidebar)

  function updateView() {
    const resolving = !conflict.element.hidden
    head.hidden = tabs.hidden = body.hidden = resolving
    form.hidden = resolving || view !== 'changes'
    list.hidden = view !== 'changes'
    stashPanel.hidden = view !== 'stash'
    refsPanel.hidden = view !== 'branches' && view !== 'history'
    historyFiles.hidden = view !== 'history' || diff.hidden || historyFiles.options.length === 0
    body.classList.toggle('sc-reading', !diff.hidden)
    syncDiffSidebar()
    for (const [key, item] of tabButtons) item.setAttribute('aria-pressed', String(view === key))
  }

  function showView(next: View, ref?: string) {
    if (next === view && (next !== 'history' || ref === historyRef)) {
      hideDiff()
      return
    }
    if (next !== view) onNavigate?.(next)
    view = next
    historyRef = ref
    closeConflict()
    hideDiff()
    if (next === 'stash') renderStashPanel()
    if (next === 'branches' || next === 'history') {
      refFilter.value = ''
      void loadRefs(next)
    } else {
      refsGeneration++
      refsBusy = false
    }
  }

  async function loadRefs(target: 'branches' | 'history') {
    if (!rootId) return
    const request = ++refsGeneration
    refsError = ''
    refsBusy = true
    renderRefs()
    try {
      if (target === 'branches') {
        const result = await orca.plugin.request('lev.mrBranches', { rootId })
        if (request === refsGeneration) branches = result
      } else {
        const result = await orca.plugin.request('lev.sourceHistory', { rootId, ...(historyRef === undefined ? {} : { ref: historyRef }) })
        if (request === refsGeneration) commits = result
      }
    } catch (error) {
      if (request === refsGeneration) refsError = errorText(error)
    } finally {
      if (request === refsGeneration) {
        refsBusy = false
        renderRefs()
      }
    }
  }

  function renderRefs() {
    refScope.replaceChildren()
    if (view === 'history') {
      const all = button('All branches', () => showView('history'))
      all.setAttribute('aria-pressed', String(!historyRef))
      refScope.append(all)
      if (status?.branch) {
        const currentRef = `refs/heads/${status.branch}`
        const current = button('Current branch', () => showView('history', currentRef), status.branch)
        current.setAttribute('aria-pressed', String(historyRef === currentRef))
        refScope.append(current)
      }
      if (historyRef && historyRef !== `refs/heads/${status?.branch}`) refScope.append(document.createTextNode(historyRef.replace(/^refs\/(heads|remotes)\//, '')))
    }
    refFilter.placeholder = view === 'branches' ? 'Filter branches' : 'Search hash, message, or author'
    refFilter.setAttribute('aria-label', refFilter.placeholder)
    refRows.replaceChildren()
    const note = div('sc-note')
    if (refsBusy || refsError) {
      note.textContent = refsError || 'Loading Git data…'
      refRows.append(note)
      return
    }
    const query = refFilter.value.trim().toLowerCase()
    if (view === 'branches') {
      const all = branches?.branches ?? []
      if (all.length) {
        const hint = div('sc-note')
        hint.textContent = 'Choose a branch to view its commit history.'
        refRows.append(hint)
      }
      for (const remote of [false, true]) {
        const group = all.filter((branch) => branch.remote === remote && branch.name.toLowerCase().includes(query))
        if (!group.length) continue
        const heading = div('sc-group-head sc-branch-group')
        heading.append(icon('git-branch', 14), remote ? 'Remote branches' : 'Local branches')
        const count = document.createElement('span')
        count.className = 'count'
        count.textContent = String(group.length)
        heading.append(count)
        refRows.append(heading)
        for (const branch of group) {
          const row = div('sc-ref-row sc-branch-row')
          const current = !remote && branch.name === branches?.current
          row.classList.toggle('current', current)
          const label = button('',
            () => showView('history', (remote ? 'refs/remotes/' : 'refs/heads/') + branch.name),
            `View commit history of ${branch.name}`, 'sc-path')
          const name = document.createElement('span')
          name.className = 'sc-branch-name'
          const slash = branch.name.lastIndexOf('/')
          if (slash >= 0) {
            const scope = document.createElement('span')
            scope.className = 'scope'
            scope.textContent = branch.name.slice(0, slash + 1)
            name.append(scope)
          }
          const leaf = document.createElement('strong')
          leaf.textContent = branch.name.slice(slash + 1)
          name.append(leaf)
          label.append(icon('git-branch', 15), name)
          if (current) {
            const badge = document.createElement('span')
            badge.className = 'sc-branch-current'
            badge.textContent = 'Current'
            row.append(label, badge)
          } else row.append(label)
          const copy = button('', () => copyValue(branch.name, 'Branch name'), `Copy ${branch.name}`, 'ghost-btn sc-branch-copy')
          copy.append(icon('copy', 14))
          row.append(copy)
          refRows.append(row)
        }
      }
      if (!all.length || !refRows.querySelector('.sc-branch-row')) {
        refRows.replaceChildren()
        note.textContent = query ? 'No matching branches.' : 'No local or remote branches.'
        refRows.append(note)
      }
      return
    }
    const history = commits?.commits ?? []
    const graph = graphRows(history)
    for (const [index, commit] of history.entries()) {
      if (![commit.hash, commit.subject, commit.author, commit.refs].some((field) => field.toLowerCase().includes(query))) continue
      const row = div('sc-ref-row sc-history-row')
      row.append(graphIcon(graph[index]))
      const item = button('', () => void showDiff({ commit: commit.hash }, commit.subject), commit.subject, 'sc-path sc-commit-row')
      const subject = document.createElement('span')
      for (const ref of commit.refs.split(', ').map((value) => value.trim()).filter(Boolean)) {
        const chip = document.createElement('span')
        chip.className = 'sc-ref-chip'
        chip.textContent = ref.replace(/^HEAD -> /, '● ')
        subject.append(chip)
      }
      subject.append(document.createTextNode(commit.subject || '(no subject)'))
      const details = document.createElement('span')
      details.className = 'sc-code'
      details.textContent = [commit.hash.slice(0, 8), commit.author, commit.date.slice(0, 10), commit.refs].filter(Boolean).join(' · ')
      item.append(subject, details)
      row.append(item, button('Copy', () => copyValue(commit.hash, 'Commit hash'), 'Copy commit hash'))
      refRows.append(row)
    }
    note.textContent = !refRows.childElementCount ? 'No matching commits.' : ''
    if (commits?.truncated) note.textContent += (note.textContent ? ' ' : '') + 'Showing up to 200 recent commits.'
    if (note.textContent) refRows.append(note)
  }

  function graphIcon(row: GraphRow): SVGSVGElement {
    const width = Math.max(24, (row.width + 1) * 14)
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.setAttribute('class', 'sc-graph')
    svg.setAttribute('width', String(width))
    svg.setAttribute('height', '38')
    svg.setAttribute('viewBox', `0 0 ${width} 38`)
    svg.setAttribute('aria-hidden', 'true')
    const palette = ['#6295d6', '#b982c9', '#db9a63', '#68a995', '#ba8a6c', '#8f9bd0']
    for (const line of row.lines) {
      const path = document.createElementNS(svg.namespaceURI, 'path')
      const y0 = line.half === 'top' ? 0 : 19
      const y1 = line.half === 'top' ? 19 : 38
      path.setAttribute('d', `M ${12 + line.from * 14} ${y0} L ${12 + line.to * 14} ${y1}`)
      path.setAttribute('stroke', palette[line.color % palette.length])
      svg.append(path)
    }
    const dot = document.createElementNS(svg.namespaceURI, 'circle')
    dot.setAttribute('cx', String(12 + row.lane * 14))
    dot.setAttribute('cy', '19')
    dot.setAttribute('r', '5')
    dot.setAttribute('fill', palette[row.color % palette.length])
    svg.append(dot)
    return svg
  }

  function copyValue(text: string, label: string) {
    void orca.plugin.request('lev.copy', { text }).then(() => report(label + ' copied.'))
      .catch((error) => report(errorText(error), true))
  }

  function report(text: string, failed = false) {
    notice.textContent = text
    notice.setAttribute('role', failed ? 'alert' : 'status')
  }

  const hasConflict = () => Boolean(status?.changes.some((change) => change.conflict))
  const canCommit = () => Boolean(status) && !busy && Boolean(message.value.trim()) && !hasConflict() &&
    (amend.checked ? !status!.unborn : status!.changes.some(isStaged))
  const canPush = () => Boolean(status?.branch) && !status!.unborn && Boolean(remote.value)

  function updateButtons() {
    const state = status
    refresh.disabled = busy
    message.disabled = busy || !state
    amend.disabled = busy || !state || state.unborn
    remote.disabled = busy || Boolean(state?.pushRemote)
    fetch.disabled = busy || !state || !remote.value
    pull.disabled = busy || !state?.upstream
    commit.disabled = !canCommit()
    commitPush.disabled = !canCommit() || !canPush()
    push.disabled = busy || !canPush()
    if (view === 'stash') renderStashPanel()
    destination.textContent = !state ? '' : !state.branch ? 'Detached HEAD'
      : remote.value ? `${remote.value} / ${(state.pushRef ?? state.branch).replace(/^refs\/heads\//, '')}`
      : state.pushRemote ? `Upstream ${state.pushRemote} has no configured push remote.` : 'No Git remote configured.'
    push.replaceChildren(state?.pushRemote ? 'Push' : 'Publish branch')
    push.prepend(icon('arrow-up', 14))
  }

  function group(key: string, label: string, count: number, rows: HTMLElement[], actions: HTMLButtonElement[] = [], danger = false) {
    const section = div('sc-change-group')
    const heading = div('sc-change-heading')
    const content = div('sc-group-content')
    content.id = `sc-group-${key}`
    content.append(...rows)
    const toggle = button(`${label} (${count})`, () => setOpen(content.hidden === true), undefined,
      'ghost-btn sc-group-head sc-group-toggle' + (danger ? ' sc-conflict' : ''))
    toggle.setAttribute('aria-controls', content.id)
    toggle.prepend(icon('chevron-right', 12, 'sc-chevron'),
      icon(danger ? 'triangle-alert' : key === 'staged' ? 'check' : key === 'commits' || key === 'incoming' ? 'history' : 'file-code', 13))
    function setOpen(open: boolean) {
      content.hidden = !open
      toggle.setAttribute('aria-expanded', String(open))
      expanded.set(key, open)
    }
    setOpen(expanded.get(key) ?? (key !== 'commits' && key !== 'incoming'))
    heading.append(toggle)
    if (actions.length) {
      const bar = div('sc-bulk-actions')
      bar.append(...actions)
      heading.append(bar)
    }
    section.append(heading, content)
    return section
  }

  function styleFileButton(file: HTMLButtonElement, path: string, oldPath: string | null): void {
    file.className = 'sc-path sc-file'
    const name = document.createElement('span')
    name.className = 'sc-file-name'
    name.textContent = path.slice(path.lastIndexOf('/') + 1)
    if (oldPath) file.title += ` (renamed from ${oldPath})`
    file.replaceChildren(icon('file-code', 14), name)
  }

  function fileRow(path: string, oldPath: string | null, side: 'staged' | 'unstaged', code: string, extra: HTMLElement[], danger = false): HTMLElement {
    const row = div('sc-row')
    const label = oldPath ? `${oldPath} → ${path}` : path
    const showFileDiff = () => void showDiff({ path, side }, label)
    const deleted = code === 'D'
    const openNativeDiff = () => void orca.plugin.request('lev.editDiff', { rootId: rootId!, path, side })
      .then(() => { hideDiff(); report('Opened in Orca’s diff editor.') })
      .catch((error) => { report(errorText(error), true); showFileDiff() })
    const file = button(label, openNativeDiff, `Open ${side} diff for ${path} in Orca`)
    styleFileButton(file, path, oldPath)
    const codeEl = document.createElement('span')
    codeEl.className = 'sc-code' + (danger ? ' danger' : code === 'A' || code === '?' ? ' added' : code === 'D' ? ' deleted' : ' modified')
    codeEl.textContent = code
    row.append(file, codeEl,
      ...(deleted ? [] : [iconAction('Source', () => { hideDiff(); void openEditor(path) }, `Open ${path} in Orca’s Source editor`)]),
      iconAction('Panel', showFileDiff, `View ${side} diff in this panel for ${path}`), ...extra)
    return row
  }

  function commitRows(key: string, label: string, commits: Array<{ hash: string; subject: string }>, count: number): HTMLElement {
    const rows = commits.map(({ hash, subject }) => {
      const row = div('sc-row')
      const text = `${hash.slice(0, 8)}  ${subject || '(no subject)'}`
      const item = button(text, () => void showDiff({ commit: hash }, text))
      item.className = 'sc-path'
      row.append(item)
      return row
    })
    return group(key, label, count, rows)
  }

  function renderGroups() {
    if (!status) {
      groups.replaceChildren()
      return
    }
    const query = filter.value.trim().toLowerCase()
    const match = (p: string, o: string | null) => p.toLowerCase().includes(query) || Boolean(o?.toLowerCase().includes(query))
    const sections: HTMLElement[] = []

    const conflicts = status.changes.filter((c) => c.conflict && match(c.path, c.oldPath))
    if (status.changes.some((c) => c.conflict)) {
      const rows = conflicts.map((change) => {
        const row = div('sc-row')
        const file = button(change.path, () => void openEditor(change.path), `Open ${change.path} in Orca’s editor`)
        styleFileButton(file, change.path, change.oldPath)
        const code = document.createElement('span')
        code.className = 'sc-code danger'
        code.textContent = 'Conflict'
        row.append(file, code,
          button('Resolve', () => openConflict(change.path), `Choose changes in ${change.path}`),
          button('Ours', () => void run({ kind: 'resolve', path: change.path, side: 'ours' }, 'Kept your version.'), `Keep your whole version of ${change.path}`),
          button('Theirs', () => void run({ kind: 'resolve', path: change.path, side: 'theirs' }, 'Kept their version.'), `Keep their whole version of ${change.path}`))
        return { path: change.path, row }
      })
      sections.push(group('conflicts', 'Merge conflicts', status.changes.filter((c) => c.conflict).length,
        renderGitFileTree(rows, collapsedFolders, Boolean(query), 'conflicts:'), [], true))
    }

    const unstaged = status.changes.filter(canDiscard)
    const unstagedRows = unstaged.filter((c) => match(c.path, c.oldPath)).map((change) =>
      ({ path: change.path, row: fileRow(change.path, change.oldPath, 'unstaged', change.worktree, [
        iconAction('⟲', () => void discard(change.path), `Discard changes in ${change.path}`),
        iconAction('+', () => void run({ kind: 'stage', path: change.path }), `Stage ${change.path}`)
      ]) }))
    const discardAll = bulk('Discard all', () => void discardAllChanges(), 'Discard all unstaged changes', busy || unstaged.length === 0)
    const stageAll = bulk('Stage all', () => void run({ kind: 'stage' }), 'Stage all changes', busy || unstaged.length === 0)
    sections.push(group('unstaged', 'Changes', unstaged.length, renderGitFileTree(unstagedRows, collapsedFolders, Boolean(query), 'unstaged:'), [discardAll, stageAll]))

    const staged = status.changes.filter(isStaged)
    const stagedRows = staged.filter((c) => match(c.path, c.oldPath)).map((change) =>
      ({ path: change.path, row: fileRow(change.path, change.oldPath, 'staged', change.index, [
        iconAction('−', () => void run({ kind: 'unstage', path: change.path }), `Unstage ${change.path}`)
      ]) }))
    const unstageAll = bulk('Unstage all', () => void run({ kind: 'unstage' }), 'Unstage all changes', busy || staged.length === 0)
    sections.push(group('staged', 'Staged changes', staged.length, renderGitFileTree(stagedRows, collapsedFolders, Boolean(query), 'staged:'), [unstageAll]))

    sections.push(commitRows('commits', status.upstream ? 'Outgoing commits' : 'Recent commits',
      status.commits, status.upstream ? status.ahead : status.commits.length))
    if (status.upstream) sections.push(commitRows('incoming', 'Incoming commits', status.incoming, status.behind))

    groups.replaceChildren(...sections)
  }

  /** A group's corner button with an explicit disabled state. */
  function bulk(label: string, onClick: () => void, title: string, disabled: boolean): HTMLButtonElement {
    const action = button(label, onClick, title)
    action.disabled = disabled
    return action
  }

  function iconAction(label: string, onClick: () => void, title: string): HTMLButtonElement {
    const action = button('', onClick, title)
    const glyphs: Record<string, IconName> = { Source: 'file-code', Panel: 'file-text', '⟲': 'refresh-ccw', '−': 'x', '+': 'file-plus' }
    action.classList.add('sc-action')
    if (label === '⟲' || label === '−') action.classList.add('sc-action-danger')
    if (label === '+') action.classList.add('sc-action-positive')
    action.append(icon(glyphs[label], 14))
    action.disabled = busy
    return action
  }

  function render() {
    title.textContent = status ? `${status.branch ?? 'Detached HEAD'}${status.upstream ? `  ↑${status.ahead} ↓${status.behind}` : ''}` : 'Source Control'
    title.title = status?.upstream ? `${status.ahead} ahead, ${status.behind} behind ${status.upstream}` : status?.repository ?? ''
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
    diffObserver?.disconnect()
    diffObserver = null
    diff.hidden = true
    diff.replaceChildren()
    updateView()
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

  async function run(action: SourceAction, success = '', expectedRoot = rootId, expectedBranch = status?.branch): Promise<boolean> {
    if (!rootId || !status || busy || rootId !== expectedRoot || status.branch !== expectedBranch) return false
    const id = rootId
    const request = ++generation
    busy = true
    report(busyMessage(action))
    updateButtons()
    renderGroups()
    let ok = false
    try {
      await orca.plugin.request('lev.sourceAction', { rootId: id, branch: status.branch, action }, { timeoutMs: 155_000 })
      ok = true
      if (action.kind === 'commit' && drafts.get(id) === action.message) drafts.delete(id)
      if (request !== generation) return true
      if (action.kind === 'commit') { message.value = ''; amend.checked = false }
      report(success)
    } catch (error) {
      if (request !== generation) return false
      report(errorText(error), true)
    }
    busy = false
    hideDiff()
    await reload(true)
    return ok
  }

  function busyMessage(action: SourceAction): string {
    switch (action.kind) {
      case 'push': return 'Pushing…'
      case 'fetch': return 'Fetching…'
      case 'pull': return 'Pulling…'
      case 'commit': return action.amend ? 'Amending the commit…' : 'Creating commit…'
      case 'discard':
      case 'discardAll': return 'Discarding changes…'
      case 'resolve': return 'Resolving the conflict…'
      case 'stash': return 'Stashing changes…'
      case 'stashApply': return action.pop ? 'Popping the stash…' : 'Applying the stash…'
      case 'stashDrop': return 'Dropping the stash…'
      case 'stashClear': return 'Clearing stashes…'
      case 'stashBranch': return 'Creating a branch from the stash…'
      default: return 'Updating the index…'
    }
  }

  // ---- Stash drop-down -------------------------------------------------------------------------
  function renderStashPanel() {
    const stashes = status?.stashes ?? []
    const header = div('sc-menu-head')
    const heading = document.createElement('strong')
    heading.textContent = `Stashes (${stashes.length})`
    const create = button('+ Create…', () => void createStash(), 'Create a stash', 'sc-primary')
    create.disabled = busy || !status || status.unborn || !status.changes.length
    header.append(heading, create)

    // Toolbar: refresh, apply/pop the latest, clear all.
    const toolbar = div('acts')
    const refreshStash = button('Refresh', () => void reload(), 'Refresh the stash list')
    const applyLatest = button('Apply latest', () => { if (stashes[0]) applyStash(stashes[0], false) }, 'Apply the latest stash')
    const popLatest = button('Pop latest', () => { if (stashes[0]) applyStash(stashes[0], true) }, 'Apply and drop the latest stash')
    const clear = button('Clear all', () => void clearStashes(), 'Delete every stash')
    for (const b of [applyLatest, popLatest, clear]) b.disabled = busy || !stashes.length
    refreshStash.disabled = busy
    toolbar.append(refreshStash, applyLatest, popLatest, clear)

    // Search box.
    const search = document.createElement('input')
    search.type = 'search'
    search.className = 'sc-stash-search'
    search.placeholder = 'Search stashes'
    search.setAttribute('aria-label', 'Search stashes')
    search.value = stashQuery
    const listBox = div('sc-stash-list')
    const renderRows = () => {
      const query = stashQuery.trim().toLowerCase()
      const shown = stashes.filter((s) => !query || s.message.toLowerCase().includes(query) || (s.branch ?? '').toLowerCase().includes(query))
      if (!shown.length) {
        const empty = div('sc-menu-empty')
        empty.textContent = !status ? 'Open a repository first.' : stashes.length ? 'No stash matches the search.' : 'No stashes yet. Create one from your changes.'
        listBox.replaceChildren(empty)
        return
      }
      listBox.replaceChildren(...shown.map(stashItem))
    }
    search.oninput = () => { stashQuery = search.value; renderRows() }

    const focused = stashPanel.contains(document.activeElement) && document.activeElement?.classList.contains('sc-stash-search')
    const scroll = stashPanel.scrollTop
    stashPanel.replaceChildren(header, toolbar, search, listBox)
    renderRows()
    stashPanel.scrollTop = scroll
    if (focused) search.focus({ preventScroll: true })
  }

  function applyStash(stash: GitStash, pop: boolean, withIndex = false) {
    void run({ kind: 'stashApply', index: stash.index, hash: stash.hash, pop, withIndex },
      (pop ? 'Stash popped' : 'Stash applied') + (withIndex ? ' with index.' : '.'))
  }

  function stashItem(stash: GitStash): HTMLElement {
    const item = div('sc-stash-item')
    const msg = div('msg')
    const name = document.createElement('b')
    name.textContent = stash.message
    name.title = stash.message
    const meta = document.createElement('span')
    meta.className = 'sc-code'
    meta.textContent = `stash@{${stash.index}}${stash.branch ? ` · ${stash.branch}` : ''}${stash.date ? ` · ${stash.date}` : ''}`
    msg.append(name, meta)
    const acts = div('acts')
    const act = (label: string, onClick: () => void, title: string) => {
      const b = button(label, onClick, title)
      b.disabled = busy
      return b
    }
    acts.append(
      act('Apply', () => applyStash(stash, false), `Apply stash@{${stash.index}}`),
      act('Pop', () => applyStash(stash, true), `Apply and drop stash@{${stash.index}}`),
      act('Diff', () => void showDiff({ stash: stash.index, hash: stash.hash }, `stash@{${stash.index}} — ${stash.message}`), `View stash@{${stash.index}}`),
      stashContextMenu(stash)
    )
    item.append(msg, acts)
    return item
  }

  function stashContextMenu(stash: GitStash): HTMLElement {
    const wrap = div('sc-ctx')
    const items = div('sc-ctx-items')
    items.hidden = true
    const add = (label: string, run: () => void, title = label) => items.append(button(label, () => { items.hidden = true; run() }, title))
    add('Apply with index', () => applyStash(stash, false, true))
    add('Pop with index', () => applyStash(stash, true, true))
    add('Create branch…', () => void branchFromStash(stash))
    add('Copy reference', () => copyStashRef(stash.index))
    add('Rename…', () => void renameStash(stash))
    add('Export as patch', () => void exportStash(stash))
    add('Drop', () => void dropStash(stash), `Drop stash@{${stash.index}}`)
    const toggle = button('⋯', () => {
      const show = items.hidden
      stashPanel.querySelectorAll<HTMLElement>('.sc-ctx-items').forEach((el) => (el.hidden = true))
      items.hidden = !show
    }, 'More actions')
    toggle.disabled = busy
    toggle.setAttribute('aria-haspopup', 'true')
    wrap.append(toggle, items)
    return wrap
  }

  function copyStashRef(index: number) {
    void orca.plugin.request('lev.copy', { text: `stash@{${index}}` })
      .then(() => report(`Copied stash@{${index}} to the clipboard.`))
      .catch((error) => report(errorText(error), true))
  }

  async function renameStash(stash: GitStash) {
    if (!rootId || !status || busy) return
    const id = rootId
    const branch = status.branch
    await openSmallDialog({
      title: 'Rename stash',
      mark: 'pencil',
      where: `stash@{${stash.index}}`,
      input: { value: stash.message, check: (value) => (value.trim() ? null : 'Enter a stash message.') },
      ok: 'Rename',
      run: async (name) => {
        const ok = await run({ kind: 'stashRename', index: stash.index, hash: stash.hash, message: name }, 'Stash renamed.', id, branch)
        return ok ? null : notice.textContent || 'Repository changed. Reopen the stash.'
      }
    })
  }

  async function exportStash(stash: GitStash) {
    if (!rootId || busy) return
    const id = rootId
    try {
      const { path } = await orca.plugin.request('lev.exportStash', { rootId: id, index: stash.index, hash: stash.hash }, { timeoutMs: 60_000 })
      if (id !== rootId) return
      report(`Patch saved: ${path}`)
      await reload(true)
    } catch (error) {
      if (id === rootId) report(errorText(error), true)
    }
  }

  async function clearStashes() {
    if (!status || busy) return
    const id = rootId
    const { branch, stashes } = status
    const ok = await confirmDialog('Clear all stashes?', `All ${stashes.length} stashes will be deleted. This cannot be undone.`, 'Clear all')
    if (ok) await run({ kind: 'stashClear', hashes: stashes.map((stash) => stash.hash) }, 'All stashes cleared.', id, branch)
  }

  async function branchFromStash(stash: GitStash) {
    if (!rootId || !status || busy) return
    const id = rootId
    const branch = status.branch
    await openSmallDialog({
      title: 'Create branch from stash',
      mark: 'git-branch',
      where: stash.message,
      input: {
        value: '',
        check: (value) => {
          const v = value.trim()
          if (!v) return 'Enter a branch name.'
          if (v.startsWith('-')) return 'A name cannot start with “-”.'
          if (/[\s~^:?*[\\]/.test(v)) return 'A name cannot contain spaces or ~ ^ : ? * [ \\.'
          return null
        }
      },
      ok: 'Create branch',
      run: async (name) => {
        const ok = await run({ kind: 'stashBranch', index: stash.index, hash: stash.hash, name },
          `Branch “${name}” created from the stash.`, id, branch)
        return ok ? null : notice.textContent || 'Repository changed. Reopen the stash.'
      }
    })
  }

  async function commitAndPush() {
    if (!canCommit() || !canPush()) return
    const id = rootId
    const branch = status!.branch
    const ref = status!.pushRef ?? `refs/heads/${branch}`
    const remoteName = remote.value
    const committed = await run({ kind: 'commit', message: message.value, amend: amend.checked }, 'Commit created.', id, branch)
    if (committed) {
      await run({ kind: 'push', remote: remoteName, ref }, 'Commit pushed.', id, branch)
    }
  }

  async function discard(path: string) {
    if (!status || busy) return
    const id = rootId
    const { branch } = status
    const untracked = status.changes.some((c) => c.path === path && c.worktree === '?')
    const ok = await confirmDialog(
      'Discard changes?',
      untracked ? `"${path}" is not tracked. Discarding deletes the file. This cannot be undone.`
        : `Unstaged changes in "${path}" will be lost. This cannot be undone.`,
      untracked ? 'Delete file' : 'Discard'
    )
    if (ok) await run({ kind: 'discard', path }, 'Changes discarded.', id, branch)
  }

  async function discardAllChanges() {
    if (!status || busy) return
    const id = rootId
    const { branch } = status
    const changes = status.changes.filter(canDiscard).map(({ path, oldPath, index, worktree }) => ({ path, oldPath, index, worktree }))
    if (!changes.length) return
    const untracked = changes.filter((change) => change.worktree === '?')
    const trackedCount = changes.length - untracked.length
    const summary = []
    if (trackedCount) summary.push(`Restore unstaged changes in ${trackedCount} tracked file${trackedCount === 1 ? '' : 's'}.`)
    if (untracked.length) {
      summary.push(`Permanently delete ${untracked.length} untracked file${untracked.length === 1 ? '' : 's'}:`)
      summary.push(...untracked.slice(0, 5).map(({ path }) => `• ${path}`))
      if (untracked.length > 5) summary.push(`… and ${untracked.length - 5} more.`)
    }
    summary.push('Staged changes and merge conflicts are kept. This cannot be undone.')
    const ok = await confirmDialog('Discard all unstaged changes?', summary.join('\n'), 'Discard all')
    if (ok) await run({ kind: 'discardAll', changes }, 'Unstaged changes discarded.', id, branch)
  }

  async function dropStash(stash: GitStash) {
    if (!status || busy) return
    const id = rootId
    const { branch } = status
    const ok = await confirmDialog('Drop stash?', `"${stash.message}" (stash@{${stash.index}}) will be deleted. This cannot be undone.`, 'Drop stash')
    if (ok) await run({ kind: 'stashDrop', index: stash.index, hash: stash.hash }, 'Stash dropped.', id, branch)
  }

  async function createStash() {
    if (!status || busy) return
    const id = rootId
    const { branch } = status
    const files = status.changes.map((c) => c.path)
    const choice = await stashDialog(files, status.changes.some(isStaged))
    if (choice) {
      await run({
        kind: 'stash',
        message: choice.message,
        includeUntracked: choice.includeUntracked,
        includeIgnored: choice.includeIgnored,
        keepStaged: choice.keepStaged,
        stagedOnly: choice.stagedOnly,
        ...(choice.paths === undefined ? {} : { paths: choice.paths })
      }, 'Changes stashed.', id, branch)
    }
  }

  /** Opens a file in Orca's native editor, so the user can edit it or merge a conflict by hand. */
  async function openEditor(path: string) {
    if (!rootId) return
    try {
      await orca.plugin.request('lev.edit', { rootId, path, repositoryRelative: true })
      report('Opened in Orca’s editor.')
    } catch (error) {
      report(errorText(error), true)
    }
  }

  async function showDiff(selection: SourceDiff, label: string) {
    if (!rootId) return
    diffObserver?.disconnect()
    diffObserver = null
    const id = rootId
    const request = ++diffGeneration
    const content = div('sc-diff-lines')
    content.textContent = 'Loading diff…'
    const heading = div('sc-note')
    heading.textContent = label
    const toolbar = div('sc-diff-toolbar')
    toolbar.append(diffSidebarToggle, button('← ' + (view === 'stash' ? 'Stash' : view === 'history' ? 'History' : 'Changes'), hideDiff))
    if ('path' in selection && !('commit' in selection)) {
      const path = selection.path
      toolbar.append(button('✎ Edit file', () => void openEditor(path), `Open ${path} in Orca’s editor`))
    }
    historyFiles.replaceChildren()
    diff.replaceChildren(toolbar, heading, content)
    diff.hidden = false
    updateView()
    try {
      if ('commit' in selection && view === 'history') {
        const commitHash = selection.commit
        const { files } = await orca.plugin.request('lev.sourceCommitFiles', { rootId, commit: commitHash }, { timeoutMs: 50_000 })
        if (request !== diffGeneration) return
        heading.textContent = `${label} · ${files.length} changed ${files.length === 1 ? 'file' : 'files'}`
        const sections = files.map((path) => {
          const section = div('sc-diff-section')
          const name = div('sc-diff-file')
          name.textContent = path
          const body = div('sc-diff-lines')
          body.textContent = 'Scroll here to load this file…'
          section.append(name, body)
          return { path, section, name, body, loading: false }
        })
        historyFiles.replaceChildren(...files.map((path, index) => new Option(`${index + 1}/${files.length}  ${path}`, String(index))))
        content.className = 'sc-diff-all-files'
        content.replaceChildren(...(sections.length ? sections.map((item) => item.section) : ['This commit has no file changes compared with its first parent.']))
        updateView()
        const load = async (index: number) => {
          const item = sections[index]
          if (!item || item.loading) return
          item.loading = true
          item.body.textContent = 'Loading file diff…'
          try {
            const patch = await orca.plugin.request('lev.sourceDiff', { rootId: id, selection: { commit: commitHash, path: item.path } }, { timeoutMs: 50_000 })
            if (request === diffGeneration) item.body.replaceChildren(renderPatchLines(patch.text, patch.truncated, true))
          } catch (error) {
            if (request === diffGeneration) item.body.textContent = errorText(error)
          }
        }
        historyFiles.onchange = () => {
          const index = Number(historyFiles.value)
          sections[index]?.name.scrollIntoView({ block: 'start' })
          void load(index)
        }
        const observer = new IntersectionObserver((entries) => {
          for (const entry of entries) if (entry.isIntersecting) {
            const index = sections.findIndex((item) => item.section === entry.target)
            if (index >= 0) { observer.unobserve(entry.target); void load(index) }
          }
        }, { root: diff, rootMargin: '120px' })
        diffObserver = observer
        sections.forEach((item) => observer.observe(item.section))
        void load(0)
        return
      }
      const result = await orca.plugin.request('lev.sourceDiff', { rootId, selection }, { timeoutMs: 50_000 })
      if (request !== diffGeneration) return
      const files = splitDiffFiles(result.text)
      let rendered = 0
      const renderPatch = (patch: string, hideFileMetadata = false) => {
        const lines = numberDiffLines(patch).filter((line) => !hideFileMetadata || !/^(?:diff --git |index |--- |\+\+\+ )/.test(line.text))
        const fragment = document.createDocumentFragment()
        for (const line of lines.slice(0, Math.max(0, 7500 - rendered))) {
          const row = div('sc-diff-line' + (line.kind === 'add' ? ' add' : line.kind === 'del' ? ' del' : ''))
          for (const number of [line.oldNo, line.newNo]) {
            const gutter = document.createElement('span')
            gutter.className = 'sc-diff-no'
            gutter.textContent = number === null ? '' : String(number)
            row.append(gutter)
          }
          const code = document.createElement('span')
          code.className = 'sc-diff-code'
          code.textContent = line.text
          row.append(code)
          fragment.append(row)
          rendered++
        }
        return fragment
      }
      if (files.length > 0) {
        const sections: HTMLElement[] = []
        for (const [index, file] of files.entries()) {
          const section = div('sc-diff-section')
          const fileName = div('sc-diff-file')
          fileName.textContent = file.path
          section.append(fileName, renderPatch(file.patch, true))
          sections.push(section)
          historyFiles.append(new Option(`${index + 1}/${files.length}  ${file.path}`, String(index)))
        }
        historyFiles.onchange = () => sections[Number(historyFiles.value)]?.querySelector('.sc-diff-file')?.scrollIntoView({ block: 'start' })
        content.replaceChildren(...sections)
        updateView()
      } else {
        content.replaceChildren(result.text ? renderPatch(result.text) : 'No textual diff.')
      }
      if (result.truncated || rendered >= 7500) content.append('Diff truncated.')
    } catch (error) {
      if (request === diffGeneration) content.textContent = errorText(error)
    }
  }

  function refreshView() {
    if (!conflict.element.hidden) return
    hideDiff()
    if (view === 'history' || view === 'branches') void loadRefs(view)
    void reload()
  }
  refresh.onclick = refreshView
  remote.onchange = updateButtons
  filter.oninput = renderGroups
  amend.onchange = () => {
    if (amend.checked && !message.value.trim() && status?.commits[0]) message.value = status.commits[0].subject
    if (rootId) drafts.set(rootId, message.value)
    updateButtons()
  }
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
    refresh: refreshView,
    get currentView() { return view },
    showTab: (tab: View) => showView(tab),
    get isOpen() { return !element.hidden },
    open(id: string) {
      if (rootId === id) {
        element.hidden = false
        return
      }
      if (folderTreeRoot !== id) collapsedFolders.clear()
      folderTreeRoot = id
      rootId = id
      status = null
      view = 'changes'
      historyRef = undefined
      message.value = drafts.get(id) ?? ''
      amend.checked = false
      filter.value = ''
      stashQuery = ''
      closeConflict()
      hideDiff()
      element.hidden = false
      render()
      void reload()
    },
    close() {
      generation++
      refsGeneration++
      rootId = null
      busy = false
      element.hidden = true
      closeConflict()
      hideDiff()
    }
  }
}
