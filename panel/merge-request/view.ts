/**
 * Merge request preview: compare the checked-out branch with any other branch and read the
 * changes file by file, like the Changes tab of a GitLab merge request. Local (uncommitted) work
 * can be included or left out, so the same view answers "what is on the server" and "what will I push".
 */
import '../../shared/protocol'
import { icon, type IconName } from '../../shared/icons'
import { openAsk, openAskPaths } from '../ask/ask-dialog'
import { showTreeMenu } from '../explorer/tree-menu'
import { renderGitFileTree } from '../explorer/git-file-tree'
import { parseDiff, type MrBranches, type MrCommit, type MrFile, type MrRange, type MrStatus, type MrSummary } from '../../shared/merge-request'

const style = document.createElement('style')
style.textContent = `
.mr { display: flex; flex-direction: column; min-height: 0; flex: 1; position: relative; }
.mr[hidden], .mr [hidden] { display: none !important; }
.mr * { box-sizing: border-box; }
.mr-head { display: flex; align-items: center; gap: 6px; padding: 6px 8px; border-bottom: 1px solid var(--orca-border, #333);
  background: var(--orca-card, #252526); flex: none; }
.mr-head .title { flex: 1; min-width: 0; font-weight: 600; font-size: 13px; display: flex; align-items: center; gap: 6px;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mr-controls { display: grid; gap: 8px; padding: 10px; border-bottom: 1px solid var(--orca-border, #333); flex: none; }
.mr-branches { display: flex; align-items: center; gap: 8px; min-width: 0; }
.mr-branches .arrow { flex: none; color: var(--orca-muted-foreground, #999); }
.mr-pill { display: inline-flex; align-items: center; gap: 6px; flex: 0 1 auto; min-width: 0; max-width: 46%; height: 30px; padding: 0 10px;
  border-radius: 8px; font: 12px var(--orca-font-mono, ui-monospace, Consolas, monospace);
  background: color-mix(in srgb, var(--orca-primary, #3b82f6) 16%, transparent); }
.mr-pill span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mr-pill .ico { flex: none; opacity: .8; }
.mr-combo { position: relative; flex: 1; min-width: 0; }
.mr-pick { display: flex; align-items: center; gap: 8px; width: 100%; height: 30px; padding: 0 10px; border-radius: 8px; cursor: pointer;
  border: 1px solid var(--orca-border, #444); background: color-mix(in srgb, var(--orca-foreground, #fff) 5%, transparent);
  color: var(--orca-foreground, #e6e6e6); font: 12px var(--orca-font-mono, ui-monospace, Consolas, monospace); text-align: left; }
.mr-pick:hover, .mr-pick[aria-expanded="true"] { border-color: var(--orca-primary, #3b82f6); }
.mr-pick .label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mr-pick .ico { flex: none; opacity: .7; }
.mr-pop { position: absolute; left: 0; right: 0; top: calc(100% + 4px); z-index: 20; display: flex; flex-direction: column;
  max-height: min(340px, 60vh); border-radius: 10px; overflow: hidden; border: 1px solid var(--orca-border, #444);
  background: var(--orca-popover, #25252b); color: var(--orca-popover-foreground, #e6e6e6); box-shadow: 0 12px 32px rgba(0, 0, 0, .45); }
.mr-pop input { flex: none; width: auto; margin: 8px; height: 28px; }
.mr-opts-list { overflow-y: auto; padding: 0 4px 6px; }
.mr-opt { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 26px; padding: 3px 8px; border: 0; border-radius: 6px; cursor: pointer;
  background: none; color: inherit; text-align: left; font: 12px var(--orca-font-mono, ui-monospace, Consolas, monospace); }
.mr-opt .t { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mr-opt .r { flex: none; font: 10px var(--orca-font-sans, system-ui); color: var(--orca-muted-foreground, #999); }
.mr-opt:hover, .mr-opt.active { background: color-mix(in srgb, var(--orca-primary, #3b82f6) 22%, transparent); }
.mr-opt.chosen .t { font-weight: 700; }
.mr-opt-none { padding: 10px 12px; font-size: 12px; color: var(--orca-muted-foreground, #999); }
.mr-check { display: inline-flex; align-items: center; gap: 8px; font-size: 12px; cursor: pointer; color: var(--orca-foreground, #ddd); user-select: none; }
.mr-check input { appearance: auto; -webkit-appearance: checkbox; width: 14px; height: 14px; min-width: 0; min-height: 0; margin: 0; padding: 0; flex: none;
  accent-color: var(--orca-primary, #3b82f6); }
.mr-controls > input[type="search"] { width: 100%; height: 30px; }
.mr-summary { display: flex; align-items: center; gap: 6px 12px; flex-wrap: wrap; flex: none; padding: 8px 12px; font-size: 12px;
  color: var(--orca-muted-foreground, #aaa); border-bottom: 1px solid var(--orca-border, #333); }
.mr-summary b { color: var(--orca-foreground, #e6e6e6); }
.mr-add { color: #73c991; } .mr-del { color: #e06c5f; }
.mr-summary .sep { opacity: .4; }
.mr-commitlink { display: inline-flex; align-items: center; gap: 4px; height: 22px; padding: 0 8px; border: 0; border-radius: 6px; cursor: pointer;
  font: inherit; color: var(--orca-foreground, #ddd); background: color-mix(in srgb, var(--orca-primary, #3b82f6) 16%, transparent); }
.mr-commitlink:hover { background: color-mix(in srgb, var(--orca-primary, #3b82f6) 28%, transparent); }
.mr-commitlink .ico { transition: transform .12s ease; }
.mr-commitlink[aria-expanded="true"] .ico { transform: rotate(180deg); }
.mr-commits { flex: none; max-height: min(260px, 40vh); overflow-y: auto; padding: 4px 4px 6px; border-bottom: 1px solid var(--orca-border, #333); }
.mr-commit { display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 4px 10px; width: 100%; padding: 5px 8px; border: 0; border-radius: 6px;
  background: none; color: var(--orca-foreground, #e6e6e6); text-align: left; cursor: pointer; font-size: 12px; }
.mr-commit:hover { background: color-mix(in srgb, var(--orca-foreground, #fff) 8%, transparent); }
.mr-commit.sel { background: color-mix(in srgb, var(--orca-primary, #3b82f6) 24%, transparent); }
.mr-commit:focus-visible { outline: 1px solid var(--orca-ring, #007fd4); outline-offset: -1px; }
.mr-commit .sha { font: 11px var(--orca-font-mono, ui-monospace, Consolas, monospace); color: var(--orca-primary, #7aa7ff); }
.mr-commit .subject { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mr-commit .when { font-size: 11px; color: var(--orca-muted-foreground, #999); white-space: nowrap; }
.mr-commit.all .subject { font-weight: 600; }
.mr-commit-hint { padding: 4px 8px 2px; font-size: 11px; color: var(--orca-muted-foreground, #999); }
.mr-list { flex: 1; min-height: 0; overflow: auto; padding: 4px 0 16px; }
.mr-list .git-folder > summary { margin: 0 4px; font-size: 13px; }
.mr-row { display: flex; align-items: center; gap: 8px; width: calc(100% - 8px); height: 28px; min-height: 28px; margin: 0 4px; padding: 0 8px;
  border: 0; border-radius: 6px; background: none; color: var(--orca-foreground, #e6e6e6); text-align: left; cursor: pointer; font-size: 13px; }
.mr-row:hover { background: color-mix(in srgb, var(--orca-foreground, #fff) 8%, transparent); }
.mr-row:focus-visible { outline: 1px solid var(--orca-ring, #007fd4); outline-offset: -1px; }
.mr-row .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mr-row .name b { font-weight: 500; }
.mr-row .nums { flex: none; font: 11px var(--orca-font-mono, ui-monospace, Consolas, monospace); white-space: nowrap; }
.mr-row .tag { flex: none; padding: 0 6px; border-radius: 999px; font-size: 10px; line-height: 15px; color: #e2c08d;
  background: color-mix(in srgb, #e2c08d 16%, transparent); }
.mr-badge { flex: none; width: 18px; height: 18px; display: grid; place-items: center; border-radius: 5px; font: 600 10px/1 var(--orca-font-mono, monospace); }
.mr-badge.A, .mr-badge.U { color: #73c991; background: color-mix(in srgb, #73c991 16%, transparent); }
.mr-badge.M, .mr-badge.R { color: #e2c08d; background: color-mix(in srgb, #e2c08d 16%, transparent); }
.mr-badge.D { color: #e06c5f; background: color-mix(in srgb, #e06c5f 16%, transparent); }
.mr-more { display: block; margin: 8px auto; height: 28px; padding: 0 14px; border-radius: 8px; cursor: pointer; font-size: 12px;
  border: 1px solid var(--orca-border, #444); background: none; color: var(--orca-foreground, #ddd); }
.mr-more:hover { border-color: var(--orca-primary, #3b82f6); }
.mr-note { padding: 14px 14px; font-size: 12px; color: var(--orca-muted-foreground, #999); }
.mr-diff { display: flex; flex-direction: column; flex: 1; min-height: 0; }
.mr-diff-head { display: flex; align-items: center; gap: 8px; flex: none; padding: 6px 8px; border-bottom: 1px solid var(--orca-border, #333);
  background: var(--orca-card, #252526); }
.mr-diff-head .file { flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; font-size: 12px; }
.mr-diff-head .file .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; direction: rtl; text-align: left; }
.mr-diff-head .file .name bdi { direction: ltr; unicode-bidi: plaintext; }
.mr-diff-head .count { flex: none; font-size: 11px; color: var(--orca-muted-foreground, #999); }
.mr-diff-body { flex: 1; min-height: 0; overflow: auto; }
.mr-hunk { position: sticky; left: 0; padding: 4px 12px; font: 11px var(--orca-font-mono, ui-monospace, Consolas, monospace);
  color: var(--orca-muted-foreground, #999); background: color-mix(in srgb, var(--orca-primary, #3b82f6) 12%, transparent); }
.mr-lines { min-width: max-content; font: 12px/1.55 var(--orca-font-mono, ui-monospace, Consolas, monospace); }
.mr-line { display: grid; grid-template-columns: 48px 48px 18px 1fr; white-space: pre; }
.mr-line .no { text-align: right; padding-right: 8px; user-select: none; color: var(--orca-muted-foreground, #777); }
.mr-line .sign { user-select: none; color: var(--orca-muted-foreground, #888); text-align: center; }
.mr-line.add { background: color-mix(in srgb, #2ea043 22%, transparent); }
.mr-line.add .sign { color: #73c991; }
.mr-line.del { background: color-mix(in srgb, #f85149 22%, transparent); }
.mr-line.del .sign { color: #e06c5f; }
.mr-line.meta { color: var(--orca-muted-foreground, #888); font-style: italic; }
html.light .mr-add { color: #2f7d32; } html.light .mr-del { color: #b42318; }
`
document.head.append(style)

/** Creates an element of the given tag, assigns the props and appends the children. */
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

/** A small icon-only button; the title doubles as its accessible label. */
const iconButton = (name: IconName, title: string): HTMLButtonElement => {
  const b = h('button', { type: 'button', className: 'icon-btn small', title })
  b.setAttribute('aria-label', title)
  b.append(icon(name, 15))
  return b
}

/** Readable message of anything that was thrown. */
const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))
const STATUS_LABEL: Record<MrStatus, string> = { A: 'Added', M: 'Modified', D: 'Deleted', R: 'Renamed', U: 'New, not tracked yet' }
/** Longest diff drawn per file; the rest stays in git. */
const MAX_LINES = 4000
/** The same limit when the whole file is shown. */
const MAX_FULL_LINES = 30000
/** File rows drawn at once; "Show more" adds the next page. */
const PAGE = 300

export interface MrView {
  element: HTMLElement
  open(): void
  close(): void
  refresh(): void
  stepBack(): boolean
  stepForward(): boolean
  readonly isOpen: boolean
}

export interface MrHost {
  rootId: () => string | null
  onBack: () => void
  /** Absolute path of a root-relative one. */
  absPath: (rel: string) => string
  /** Leaves the preview and opens the file in the viewer. */
  openFile: (rel: string) => void
  copy: (text: string, what: string) => void
}

/** Builds the merge request preview: target picker, commit list, file list and one-file diff view. */
export function createMrView(opts: MrHost): MrView {
  const back = h('button', { type: 'button', className: 'ghost-btn', title: 'Back to Git' }, icon('arrow-left', 15), 'Git')
  const refresh = iconButton('refresh-cw', 'Compare again')

  // Target branch: a themed, searchable list (the browser's own <select> cannot follow Orca's theme).
  const pillText = h('span')
  const pill = h('div', { className: 'mr-pill', title: 'The branch you have checked out' }, icon('git-branch', 13), pillText)
  const pickLabel = h('span', { className: 'label', textContent: 'Choose a branch…' })
  const pick = h('button', { type: 'button', className: 'mr-pick', title: 'Branch to merge into' }, pickLabel, icon('chevron-down', 14))
  pick.setAttribute('aria-haspopup', 'listbox')
  pick.setAttribute('aria-expanded', 'false')
  const search = h('input', { type: 'search', placeholder: 'Find a branch…', spellcheck: false })
  const optionList = h('div', { className: 'mr-opts-list', role: 'listbox' })
  const pop = h('div', { className: 'mr-pop', hidden: true }, search, optionList)
  const combo = h('div', { className: 'mr-combo' }, pick, pop)

  const local = h('input', { type: 'checkbox', checked: true })
  const filter = h('input', { type: 'search', placeholder: 'Filter changed files…', spellcheck: false })
  const summary = h('div', { className: 'mr-summary' })
  const commitBox = h('div', { className: 'mr-commits', hidden: true })
  const fileList = h('div', { className: 'mr-list' })

  // Diff of one file.
  const diffBack = h('button', { type: 'button', className: 'ghost-btn', title: 'Back to the changed files (Esc)' }, icon('arrow-left', 15), 'Changes')
  const prevBtn = iconButton('arrow-up', 'Previous file')
  const nextBtn = iconButton('arrow-down', 'Next file')
  const fullBtn = iconButton('unfold-vertical', 'Show the whole file')
  fullBtn.setAttribute('aria-pressed', 'false')
  let fullFile = false
  const diffFile = h('div', { className: 'file' })
  const diffCount = h('span', { className: 'count' })
  const diffBody = h('div', { className: 'mr-diff-body' })
  const diffView = h(
    'div',
    { className: 'mr-diff', hidden: true },
    h('div', { className: 'mr-diff-head' }, diffBack, diffFile, diffCount, fullBtn, prevBtn, nextBtn),
    diffBody
  )

  const listView = h(
    'div',
    { className: 'mr-diff' },
    h(
      'div',
      { className: 'mr-controls' },
      h('div', { className: 'mr-branches' }, pill, h('span', { className: 'arrow', textContent: '→' }), combo),
      h('label', { className: 'mr-check' }, local, 'Include local uncommitted changes'),
      filter
    ),
    summary,
    commitBox,
    fileList
  )
  const header = h(
    'div',
    { className: 'mr-head' },
    back,
    h('div', { className: 'title' }, icon('git-pull-request', 15), 'Merge request preview'),
    refresh
  )
  const element = h('div', { className: 'mr', hidden: true }, header, listView, diffView)

  let branches: MrBranches | null = null
  let result: MrSummary | null = null
  let shown: MrFile[] = []
  let rowsDrawn = PAGE
  const collapsedFolders = new Set<string>()
  let folderTreeRoot: string | null = null
  const renderedRows = new Map<number, HTMLElement>()
  let current: string | null = null
  let selected = -1
  const fileNavigation: Array<string | null> = [null]
  let fileNavigationIndex = 0
  function rememberFileView(next: string | null): void {
    if (fileNavigation[fileNavigationIndex] === next) return
    fileNavigation.splice(fileNavigationIndex + 1)
    fileNavigation.push(next)
    if (fileNavigation.length > 80) fileNavigation.shift()
    fileNavigationIndex = fileNavigation.length - 1
  }
  let chosen: { root: string; target: string; range: MrRange | null } | null = null
  // The branch's commits (newest first) and the run of them being looked at; null = all, combined.
  let commits: MrCommit[] = []
  let commitsFor: string | null = null
  let picked: { lo: number; hi: number } | null = null
  let anchor = 0
  let commitsOpen = false
  let run = 0
  let diffRun = 0
  let isOpen = false
  let activeOption = 0

  /** Replaces the file list with one status line; errors are announced as an alert. */
  const note = (text: string, error = false): void => {
    summary.replaceChildren()
    fileList.replaceChildren(h('div', { className: 'mr-note', textContent: text, role: error ? 'alert' : 'status' }))
  }

  // ---- target picker ----
  /** Branches that can be a target: every branch except the checked-out one. */
  const targets = (): Array<{ name: string; remote: boolean }> =>
    (branches?.branches ?? []).filter((b) => b.name !== branches?.current)

  /** Redraws the option list for the search text and keeps the active option inside it. */
  function drawOptions(): void {
    const terms = search.value.toLowerCase().split(/\s+/).filter(Boolean)
    const found = targets().filter((b) => terms.every((t) => b.name.toLowerCase().includes(t)))
    activeOption = Math.max(0, Math.min(activeOption, found.length - 1))
    if (found.length === 0) {
      optionList.replaceChildren(h('div', { className: 'mr-opt-none', textContent: 'No branch matches.' }))
      return
    }
    optionList.replaceChildren(
      ...found.slice(0, 400).map((b, i) => {
        const o = h(
          'button',
          { type: 'button', className: `mr-opt${i === activeOption ? ' active' : ''}${b.name === current ? ' chosen' : ''}` },
          h('span', { className: 't', textContent: b.name, title: b.name }),
          b.remote ? h('span', { className: 'r', textContent: 'remote' }) : ''
        )
        o.setAttribute('role', 'option')
        o.addEventListener('click', () => choose(b.name))
        o.addEventListener('mousemove', () => {
          if (activeOption === i) return
          optionList.querySelector('.active')?.classList.remove('active')
          activeOption = i
          o.classList.add('active')
        })
        return o
      })
    )
    optionList.querySelector('.active')?.scrollIntoView({ block: 'nearest' })
  }
  /** Opens the branch list with an empty search and the current target highlighted. */
  function openPop(): void {
    search.value = ''
    activeOption = Math.max(0, targets().findIndex((b) => b.name === current))
    pop.hidden = false
    pick.setAttribute('aria-expanded', 'true')
    drawOptions()
    search.focus()
  }
  /** Closes the branch list. */
  function closePop(): void {
    pop.hidden = true
    pick.setAttribute('aria-expanded', 'false')
  }
  /** Takes a branch as the target and compares again; the commit range is dropped because it belonged to the old target. */
  function choose(name: string): void {
    closePop()
    pick.focus()
    if (name === current) return
    current = name
    pickLabel.textContent = name
    picked = null
    void compare()
  }
  pick.addEventListener('click', () => (pop.hidden ? openPop() : closePop()))
  search.addEventListener('input', () => {
    activeOption = 0
    drawOptions()
  })
  search.addEventListener('keydown', (e) => {
    const terms = search.value.toLowerCase().split(/\s+/).filter(Boolean)
    const found = targets().filter((b) => terms.every((t) => b.name.toLowerCase().includes(t))).slice(0, 400)
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      activeOption = Math.max(0, Math.min(found.length - 1, activeOption + (e.key === 'ArrowDown' ? 1 : -1)))
      drawOptions()
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (found[activeOption]) choose(found[activeOption].name)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      closePop()
      pick.focus()
    }
  })
  document.addEventListener('pointerdown', (e) => {
    if (!pop.hidden && !combo.contains(e.target as Node)) closePop()
  })

  // ---- loading ----
  /** Reads the branches of the open folder and starts the first comparison. */
  async function loadBranches(): Promise<void> {
    const id = opts.rootId()
    if (!id) return note('Open a folder first.')
    note('Reading branches…')
    const mine = ++run
    try {
      const found = await orca.plugin.request('lev.mrBranches', { rootId: id }, { timeoutMs: 30_000 })
      if (mine !== run || !isOpen) return
      branches = found
      if (!found.repo) return note('This folder is not inside a git repository.')
      if (!found.current) return note('HEAD is detached: check out a branch to compare it.')
      pillText.textContent = found.current
      pill.title = found.current
      const others = targets()
      if (others.length === 0) return note('There is no other branch to compare with.')
      const keep = chosen?.root === id && others.some((b) => b.name === chosen?.target) ? chosen.target : found.suggested
      current = keep ?? others[0].name
      pickLabel.textContent = current
      await compare()
    } catch (err) {
      if (mine === run) note(`Could not read branches: ${errorText(err)}`, true)
    }
  }

  /** Compares the checked-out branch with the target. The run counter drops the answer of an older request so it cannot overwrite a newer one. */
  async function compare(): Promise<void> {
    const id = opts.rootId()
    if (!id || !branches?.repo || !current) return
    const range = pickedRange()
    chosen = { root: id, target: current, range }
    local.disabled = range !== null
    void loadCommits(id, current)
    const mine = ++run
    note('Comparing…')
    try {
      const found = await orca.plugin.request(
        'lev.mr',
        { rootId: id, target: current, includeLocal: local.checked, range },
        { timeoutMs: 60_000 }
      )
      if (mine !== run || !isOpen) return
      result = found
      rowsDrawn = PAGE
      render()
    } catch (err) {
      if (mine === run) note(`Could not compare: ${errorText(err)}`, true)
    }
  }

  // ---- commits: all of them combined (default), one, or a run of them ----
  /** The chosen commits as a from/to range, or null for all commits combined. */
  function pickedRange(): MrRange | null {
    if (!picked || commits.length === 0) return null
    const newest = commits[picked.lo]
    const oldest = commits[picked.hi]
    return newest && oldest ? { from: oldest.sha, to: newest.sha } : null
  }

  /** Short relative time for a commit date; empty when the date cannot be read. */
  const ago = (iso: string): string => {
    const t = Date.parse(iso)
    if (!Number.isFinite(t)) return ''
    const s = Math.max(0, (Date.now() - t) / 1000)
    if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`
    if (s < 86400) return `${Math.round(s / 3600)} h ago`
    if (s < 86400 * 45) return `${Math.round(s / 86400)} d ago`
    return new Date(t).toLocaleDateString()
  }

  /** The button above the file list that shows how many commits are compared and opens the commit list. */
  function commitLink(count: number, to: string): HTMLElement {
    const partial = picked !== null
    const label = partial
      ? `${count} of ${commits.length} commit${commits.length === 1 ? '' : 's'}`
      : `${count.toLocaleString()} commit${count === 1 ? '' : 's'} ahead of ${to}`
    const b = h('button', { type: 'button', className: 'mr-commitlink', title: 'Choose which commits to look at' }, label, icon('chevron-down', 13))
    b.setAttribute('aria-expanded', String(commitsOpen))
    b.addEventListener('click', () => {
      commitsOpen = !commitsOpen
      b.setAttribute('aria-expanded', String(commitsOpen))
      drawCommits()
    })
    return b
  }

  /** Reads the branch's commits once per target; a failure is silent and lets the next call retry. */
  async function loadCommits(id: string, to: string): Promise<void> {
    if (commitsFor === to) return
    commitsFor = to
    commits = []
    try {
      const found = await orca.plugin.request('lev.mrCommits', { rootId: id, target: to }, { timeoutMs: 30_000 })
      if (commitsFor !== to || !isOpen) return
      commits = found.commits
      drawCommits()
    } catch {
      if (commitsFor === to) commitsFor = null
    }
  }

  /** Sets the compared commit range (null = all commits) and compares again. */
  function selectCommits(next: { lo: number; hi: number } | null): void {
    picked = next
    if (!next) anchor = 0
    drawCommits()
    void compare()
  }

  /** Draws the commit list: the combined "All" row first, then one row per commit. */
  function drawCommits(): void {
    commitBox.hidden = !commitsOpen || commits.length === 0
    if (commitBox.hidden) return
    const all = h(
      'button',
      { type: 'button', className: `mr-commit all${picked === null ? ' sel' : ''}`, title: 'The changes of every commit together, as in the merge request' },
      icon('git-pull-request', 13),
      h('span', { className: 'subject', textContent: `All ${commits.length} commit${commits.length === 1 ? '' : 's'}, combined` }),
      h('span', { className: 'when', textContent: 'default' })
    )
    all.addEventListener('click', () => selectCommits(null))
    const rows = commits.map((c, i) => {
      const inRange = picked !== null && i >= picked.lo && i <= picked.hi
      const b = h(
        'button',
        { type: 'button', className: `mr-commit${inRange ? ' sel' : ''}`, title: `${c.short} · ${c.author} · ${c.subject}` },
        h('span', { className: 'sha', textContent: c.short }),
        h('span', { className: 'subject', textContent: c.merge ? `${c.subject}  (merge)` : c.subject, title: c.merge ? 'A merge commit: only its changes against its first parent are shown' : '' }),
        h('span', { className: 'when', textContent: `${c.author} · ${ago(c.date)}` })
      )
      b.addEventListener('click', (e) => {
        if (e.shiftKey && picked) selectCommits({ lo: Math.min(anchor, i), hi: Math.max(anchor, i) })
        else {
          anchor = i
          selectCommits({ lo: i, hi: i })
        }
      })
      return b
    })
    commitBox.replaceChildren(
      h('div', { className: 'mr-commit-hint', textContent: 'Click a commit to see only its changes · Shift+click another to see a run of commits' }),
      all,
      ...rows
    )
  }

  // ---- file list ----
  /** Draws the summary line and the filtered file rows, one page at a time. */
  function render(): void {
    if (!result) return
    const { files: all, target: to, commits: commitCount, unpushed } = result
    const terms = filter.value.toLowerCase().split(/\s+/).filter(Boolean)
    shown = all.filter((f) => terms.every((t) => f.path.toLowerCase().includes(t)))
      .map((file) => ({ file, segments: file.path.split('/') }))
      .sort((a, b) => {
        // Use the same folders-first order as the tree for Previous/Next and pagination.
        for (let i = 0; i < Math.min(a.segments.length, b.segments.length); i++) {
          const aIsFile = i === a.segments.length - 1
          const bIsFile = i === b.segments.length - 1
          if (aIsFile !== bIsFile) return aIsFile ? 1 : -1
          const order = a.segments[i].localeCompare(b.segments[i])
          if (order) return order
        }
        return 0
      }).map(({ file }) => file)
    const add = all.reduce((n, f) => n + (f.additions ?? 0), 0)
    const del = all.reduce((n, f) => n + (f.deletions ?? 0), 0)
    const localCount = all.filter((f) => f.local).length
    const bits: Array<HTMLElement | string> = [
      h('span', {}, h('b', { textContent: all.length.toLocaleString() }), ` file${all.length === 1 ? '' : 's'}`),
      h('span', { className: 'mr-add', textContent: `+${add.toLocaleString()}` }),
      h('span', { className: 'mr-del', textContent: `−${del.toLocaleString()}` }),
      h('span', { className: 'sep', textContent: '·' }),
      commitLink(commitCount, to),
      h('span', { className: 'sep', textContent: '·' }),
      unpushed === null
        ? h('span', { textContent: 'no upstream', title: 'This branch has not been pushed yet' })
        : h('span', { textContent: unpushed ? `${unpushed} not pushed` : 'all pushed' })
    ]
    if (localCount) bits.push(h('span', { className: 'sep', textContent: '·' }), h('span', { textContent: `${localCount} local`, title: 'Files with changes not committed yet' }))
    summary.replaceChildren(...bits)
    renderedRows.clear()
    if (all.length === 0) return void fileList.replaceChildren(h('div', { className: 'mr-note', textContent: `No changes against ${to}.` }))
    if (shown.length === 0) return void fileList.replaceChildren(h('div', { className: 'mr-note', textContent: 'No changed file matches the filter.' }))
    const rows = renderGitFileTree(shown.slice(0, rowsDrawn).map((f, i) => {
      const item = row(f, i)
      renderedRows.set(i, item)
      return { path: f.path, row: item }
    }), collapsedFolders, terms.length > 0)
    if (shown.length > rowsDrawn) {
      const more = h('button', { type: 'button', className: 'mr-more', textContent: `Show ${Math.min(PAGE, shown.length - rowsDrawn).toLocaleString()} more (${(shown.length - rowsDrawn).toLocaleString()} left)` })
      more.addEventListener('click', () => {
        rowsDrawn += PAGE
        const top = fileList.scrollTop
        render()
        fileList.scrollTop = top
      })
      rows.push(more)
    } else if (result.truncated) rows.push(h('div', { className: 'mr-note', textContent: 'Only the first 5,000 files are listed.' }))
    fileList.replaceChildren(...rows)
  }

  /** The +added / -deleted counts of a file, or "binary" when git has no counts. */
  function nums(f: MrFile): HTMLElement {
    const n = h('span', { className: 'nums' })
    if (f.additions !== null) n.append(h('span', { className: 'mr-add', textContent: `+${f.additions} ` }), h('span', { className: 'mr-del', textContent: `−${f.deletions}` }))
    else if (f.binary) n.textContent = 'binary'
    return n
  }

  /** A file's name with its folder part dimmed; the title shows the old path for renames. */
  function nameOf(f: MrFile, showFolder = true): HTMLElement {
    const cut = f.path.lastIndexOf('/')
    return h(
      'span',
      { className: 'name', title: f.oldPath ? `${f.oldPath} → ${f.path}` : f.path },
      h('bdi', {}, showFolder && cut >= 0 ? h('span', { className: 'dir', textContent: f.path.slice(0, cut + 1) }) : '', h('b', { textContent: f.path.slice(cut + 1) }))
    )
  }

  /** The one-letter status badge (added, modified, deleted, renamed, not tracked). */
  const badge = (f: MrFile): HTMLElement => h('span', { className: `mr-badge ${f.status}`, textContent: f.status, title: STATUS_LABEL[f.status] })

  /** One row of the file list: badge, name, "local" tag and change counts. */
  function row(f: MrFile, index: number): HTMLElement {
    const b = h(
      'button',
      { type: 'button', className: 'mr-row' },
      badge(f),
      nameOf(f, false),
      f.local ? h('span', { className: 'tag', textContent: 'local', title: 'Not committed yet' }) : '',
      nums(f)
    )
    b.addEventListener('click', () => void showDiff(index))
    b.addEventListener('contextmenu', (e) => {
      e.preventDefault()
      fileMenu(f, e.clientX, e.clientY, b)
    })
    return b
  }

  // ---- right-click: Ask AI about a file (list) or about the code under the pointer (diff) ----
  /** Opens the context menu of a file row with the Ask AI, open and copy actions. */
  function fileMenu(f: MrFile, x: number, y: number, from: HTMLElement): void {
    const abs = opts.absPath(f.path)
    showTreeMenu(
      x,
      y,
      f.path,
      [
        { label: 'Ask AI…', icon: 'sparkles', run: () => openAskPaths([{ kind: 'file', path: abs }], from) },
        ...(f.status === 'D' ? [] : [{ label: 'Open file', icon: 'file-text' as const, run: () => opts.openFile(f.path) }]),
        'sep',
        { label: 'Copy path', icon: 'copy', run: () => opts.copy(abs, 'path') },
        { label: 'Copy relative path', icon: 'link', run: () => opts.copy(f.path, 'relative path') }
      ],
      from
    )
  }

  /** The rows the user selected, or the one under the pointer. */
  function pointedRows(e: MouseEvent): { rows: HTMLElement[]; selected: string } | null {
    const sel = window.getSelection()
    const all = Array.from(diffBody.querySelectorAll<HTMLElement>('.mr-line'))
    if (sel && !sel.isCollapsed && diffBody.contains(sel.anchorNode) && sel.toString().trim()) {
      const rows = all.filter((r) => sel.containsNode(r, true))
      if (rows.length) return { rows, selected: sel.toString() }
    }
    const row = (e.target as HTMLElement).closest<HTMLElement>('.mr-line')
    return row ? { rows: [row], selected: '' } : null
  }

  diffBody.addEventListener('contextmenu', (e) => {
    const f = shown[selected]
    const picked = pointedRows(e)
    if (!f || !picked || !chosen) return
    e.preventDefault()
    const target = chosen.target
    const first = picked.rows[0]
    const last = picked.rows[picked.rows.length - 1]
    /** Line number a diff row stands for: the new side, else the old one. */
    const number = (r: HTMLElement): number => Number(r.dataset.new || r.dataset.old || 1)
    const start = Math.min(number(first), number(last)) - 1
    const end = Math.max(number(first), number(last)) - 1
    /** The +/- marker of a diff row; context rows get a space. */
    const sign = (r: HTMLElement): string => (r.dataset.kind === ' ' ? ' ' : r.dataset.kind ?? ' ')
    /** The code text of a diff row, without its line numbers. */
    const code = (r: HTMLElement): string => r.querySelector('.code')?.textContent ?? ''
    // A selection inside one line is sent as selected; whole lines keep their +/- so the agent sees what changed.
    const partial = picked.rows.length === 1 && picked.selected !== ''
    const body = partial ? picked.selected : picked.rows.map((r) => sign(r) + code(r)).join('\n')
    const text = partial
      ? body
      : `Changes of ${f.path} against ${target} (lines starting with + were added, - were removed):\n${body}`
    const lines = start === end ? `Line ${start + 1}` : `Lines ${start + 1}–${end + 1}`
    showTreeMenu(
      e.clientX,
      e.clientY,
      lines,
      [
        {
          label: 'Ask AI…',
          icon: 'sparkles',
          run: () =>
            openAsk(
              { startLine: start, endLine: end, text, selection: picked.selected !== '', fileName: f.path, encoding: `diff against ${target}`, language: partial ? 'plain' : 'diff' },
              opts.absPath(f.path)
            )
        },
        { label: 'Copy', icon: 'copy', run: () => opts.copy(partial ? picked.selected : picked.rows.map(code).join('\n'), 'code') }
      ],
      diffBody
    )
  })
  diffFile.addEventListener('contextmenu', (e) => {
    const f = shown[selected]
    if (!f) return
    e.preventDefault()
    fileMenu(f, e.clientX, e.clientY, diffBody)
  })

  // ---- one file's diff ----
  /** Opens the diff of file `index`, loading it from the worker; an older request is ignored when a newer one started. */
  async function showDiff(index: number, remember = true): Promise<void> {
    const f = shown[index]
    const id = opts.rootId()
    if (!f || !id || !chosen) return
    if (remember) rememberFileView(f.path)
    selected = index
    listView.hidden = true
    diffView.hidden = false
    diffFile.replaceChildren(badge(f), nameOf(f), f.local ? h('span', { className: 'tag', textContent: 'local' }) : '', nums(f))
    diffCount.textContent = `${index + 1} / ${shown.length}`
    prevBtn.disabled = index === 0
    nextBtn.disabled = index === shown.length - 1
    diffBody.replaceChildren(h('div', { className: 'mr-note', textContent: 'Loading…' }))
    const mine = ++diffRun
    try {
      const { diff, truncated } = await orca.plugin.request(
        'lev.mrDiff',
        { rootId: id, target: chosen.target, includeLocal: local.checked, path: f.path, oldPath: f.oldPath, status: f.status, full: fullFile, range: chosen.range },
        { timeoutMs: 60_000 }
      )
      if (mine !== diffRun || !isOpen) return
      diffBody.replaceChildren(...drawDiff(diff, truncated, f))
      diffBody.scrollTop = 0
      // With the whole file shown, start at the first change instead of the top of the file.
      if (fullFile) diffBody.querySelector<HTMLElement>('.mr-line.add, .mr-line.del')?.scrollIntoView({ block: 'center' })
    } catch (err) {
      if (mine === diffRun) diffBody.replaceChildren(h('div', { className: 'mr-note', textContent: `Could not read the diff: ${errorText(err)}`, role: 'alert' }))
    }
  }

  /** Leaves the diff and returns to the file list, scrolled to the file just read. */
  function closeDiff(remember = true): void {
    if (remember && !diffView.hidden) rememberFileView(null)
    diffRun++
    diffView.hidden = true
    listView.hidden = false
    // Keep the file just read in sight.
    if (selected >= rowsDrawn && selected < shown.length) {
      rowsDrawn = Math.ceil((selected + 1) / PAGE) * PAGE
      render()
    }
    const row = renderedRows.get(selected)
    if (!row?.isConnected) return
    for (let parent = row.parentElement; parent && parent !== fileList; parent = parent.parentElement) {
      if (parent instanceof HTMLDetailsElement) parent.open = true
    }
    row.scrollIntoView({ block: 'center' })
    row.focus({ preventScroll: true })
  }

  /** Builds the rows of a diff, capped at the line limit so a huge file cannot freeze the panel. */
  function drawDiff(diff: string, truncated: boolean, f: MrFile): HTMLElement[] {
    const parsed = parseDiff(diff)
    if (parsed.binary || f.binary) return [h('div', { className: 'mr-note', textContent: 'Binary file: no text diff.' })]
    if (parsed.hunks.length === 0) {
      return [h('div', { className: 'mr-note', textContent: f.status === 'R' ? 'Renamed without changes.' : 'No text changes (mode change or empty file).' })]
    }
    const out: HTMLElement[] = []
    let drawn = 0
    const limit = fullFile ? MAX_FULL_LINES : MAX_LINES
    for (const hunk of parsed.hunks) {
      out.push(h('div', { className: 'mr-hunk', textContent: hunk.header }))
      const rows = h('div', { className: 'mr-lines' })
      for (const line of hunk.lines) {
        if (drawn++ >= limit) break
        const cls = line.kind === '+' ? ' add' : line.kind === '-' ? ' del' : line.kind === '\\' ? ' meta' : ''
        const rowEl = h(
            'div',
            { className: `mr-line${cls}` },
            h('span', { className: 'no', textContent: line.oldNo === null ? '' : String(line.oldNo) }),
            h('span', { className: 'no', textContent: line.newNo === null ? '' : String(line.newNo) }),
            h('span', { className: 'sign', textContent: line.kind === '+' || line.kind === '-' ? line.kind : '' }),
            h('span', { className: 'code', textContent: line.text })
          )
        rowEl.dataset.kind = line.kind
        rowEl.dataset.old = line.oldNo === null ? '' : String(line.oldNo)
        rowEl.dataset.new = line.newNo === null ? '' : String(line.newNo)
        rows.append(rowEl)
      }
      out.push(rows)
      if (drawn >= limit) break
    }
    if (truncated || drawn >= limit) out.push(h('div', { className: 'mr-note', textContent: 'The diff is too long: the rest is not shown.' }))
    return out
  }

  back.addEventListener('click', () => opts.onBack())
  fullBtn.addEventListener('click', () => {
    fullFile = !fullFile
    fullBtn.replaceChildren(icon(fullFile ? 'fold-vertical' : 'unfold-vertical', 15))
    const label = fullFile ? 'Show only the changes' : 'Show the whole file'
    fullBtn.title = label
    fullBtn.setAttribute('aria-label', label)
    fullBtn.setAttribute('aria-pressed', String(fullFile))
    void showDiff(selected)
  })
  diffBack.addEventListener('click', () => closeDiff())
  prevBtn.addEventListener('click', () => void showDiff(selected - 1))
  nextBtn.addEventListener('click', () => void showDiff(selected + 1))
  refresh.addEventListener('click', () => {
    if (!diffView.hidden) closeDiff()
    void loadBranches()
  })
  local.addEventListener('change', () => {
    if (!diffView.hidden) closeDiff()
    void compare()
  })
  filter.addEventListener('input', () => {
    rowsDrawn = PAGE
    render()
  })
  element.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !pop.hidden) return
    if (!diffView.hidden) closeDiff()
    else if (document.activeElement !== filter || !filter.value) opts.onBack()
  })

  return {
    element,
    refresh: () => refresh.click(),
    stepBack() {
      if (!isOpen || fileNavigationIndex === 0) return false
      const target = fileNavigation[--fileNavigationIndex]
      if (target === null) closeDiff(false)
      else {
        const index = shown.findIndex((file) => file.path === target)
        if (index < 0) closeDiff(false)
        else void showDiff(index, false)
      }
      return true
    },
    stepForward() {
      if (!isOpen || fileNavigationIndex >= fileNavigation.length - 1) return false
      const target = fileNavigation[++fileNavigationIndex]
      if (target === null) closeDiff(false)
      else {
        const index = shown.findIndex((file) => file.path === target)
        if (index < 0) closeDiff(false)
        else void showDiff(index, false)
      }
      return true
    },
    get isOpen() {
      return !element.hidden
    },
    open() {
      if (isOpen && folderTreeRoot === opts.rootId()) {
        element.hidden = false
        return
      }
      isOpen = true
      const id = opts.rootId()
      if (folderTreeRoot !== id) collapsedFolders.clear()
      folderTreeRoot = id
      selected = -1
      fileNavigation.splice(0, fileNavigation.length, null)
      fileNavigationIndex = 0
      element.hidden = false
      diffView.hidden = true
      listView.hidden = false
      result = null
      picked = null
      commits = []
      commitsFor = null
      commitsOpen = false
      commitBox.hidden = true
      void loadBranches()
    },
    close() {
      isOpen = false
      run++
      diffRun++
      closePop()
      element.hidden = true
    }
  }
}
