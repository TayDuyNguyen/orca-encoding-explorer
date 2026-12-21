import '../../shared/protocol'
import { parseConflicts, type ConflictHunk, type ConflictPart } from '../../shared/source-control'
import { openSmallDialog } from '../explorer/tree-menu'

const style = document.createElement('style')
style.textContent = `
.sc-cf { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.sc-cf [hidden] { display: none !important; }
.sc-cf-head { display: grid; gap: 6px; padding: 8px; border-bottom: 1px solid var(--orca-border, #333); background: var(--orca-card, #252526); }
.sc-cf-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.sc-cf-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
.sc-cf-count { font-size: 12px; color: var(--orca-muted-foreground, #aaa); }
.sc-cf-body { flex: 1; min-height: 0; overflow: auto; padding: 8px; }
.sc-cf pre { margin: 0; font: 12px/1.5 var(--orca-font-mono, Consolas, monospace); white-space: pre-wrap; overflow-wrap: anywhere; }
.sc-cf-ctx { color: var(--orca-muted-foreground, #999); padding: 2px 6px; }
.sc-cf-hunk { border: 1px solid var(--orca-border, #444); border-radius: 8px; margin: 10px 0; overflow: hidden; }
.sc-cf-bar { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; padding: 6px; background: var(--orca-card, #252526); border-bottom: 1px solid var(--orca-border, #444); }
.sc-cf-bar .spacer { flex: 1; }
.sc-cf-side { padding: 4px 6px; }
.sc-cf-side .tag { font-size: 11px; font-weight: 600; color: var(--orca-muted-foreground, #aaa); padding: 2px 0; }
.sc-cf-cur { background: color-mix(in srgb, #2f9e44 15%, transparent); }
.sc-cf-inc { background: color-mix(in srgb, #1971c2 16%, transparent); }
.sc-cf-base { background: color-mix(in srgb, #868e96 16%, transparent); }
.sc-cf-add { background: color-mix(in srgb, #2f9e44 20%, transparent); }
.sc-cf-del { background: color-mix(in srgb, #e03131 20%, transparent); }
.sc-cf-done { background: color-mix(in srgb, #2f9e44 10%, transparent); }
.sc-cf-resolved { display: flex; align-items: center; gap: 8px; padding: 6px; font-size: 12px; color: var(--orca-muted-foreground, #aaa); }
.sc-cf textarea { width: 100%; box-sizing: border-box; min-height: 90px; resize: vertical; color: inherit;
  background: var(--orca-background, #202020); border: 1px solid var(--orca-border, #444); border-radius: 5px; padding: 6px;
  font: 12px/1.5 var(--orca-font-mono, Consolas, monospace); }
.sc-cf-menu { position: relative; }
.sc-cf-menu .items { position: absolute; z-index: 5; top: 100%; right: 0; min-width: 190px; display: grid; gap: 2px; padding: 4px;
  background: var(--orca-card, #2a2a2e); border: 1px solid var(--orca-border, #444); border-radius: 8px; box-shadow: 0 8px 24px rgba(0,0,0,.4); }
.sc-cf-menu .items button { text-align: left; width: 100%; }
.sc-cf button { font: inherit; color: inherit; background: var(--orca-card, #252526); border: 1px solid var(--orca-border, #444);
  border-radius: 6px; padding: 3px 8px; cursor: pointer; }
.sc-cf button:hover { filter: brightness(1.2); }
.sc-cf button:disabled { opacity: .5; cursor: default; }
.sc-cf .primary { background: var(--orca-primary, #0e639c); border-color: transparent; color: #fff; }
.sc-cf .danger { color: var(--orca-destructive, #f66); }
.sc-cf [role="alert"] { color: var(--orca-destructive, #f66); }
`
document.head.append(style)

type Choice = 'current' | 'incoming' | 'both' | 'both-incoming' | 'base' | 'neither' | 'manual'

function btn(label: string, onClick: () => void, title = label, className = ''): HTMLButtonElement {
  const el = document.createElement('button')
  el.type = 'button'
  el.textContent = label
  el.title = title
  el.setAttribute('aria-label', title)
  el.className = className
  el.onclick = onClick
  return el
}

function box(className: string): HTMLDivElement {
  const el = document.createElement('div')
  el.className = className
  return el
}

function pre(lines: string[], className: string): HTMLPreElement {
  const el = document.createElement('pre')
  el.className = className
  el.textContent = lines.join('\n')
  return el
}

/** A minimal line diff (LCS) so "Compare" can show what actually differs between the two sides. */
function lineDiff(a: string[], b: string[]): Array<{ sign: ' ' | '-' | '+'; line: string }> {
  const n = a.length
  const m = b.length
  const lcs: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0))
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1])
    }
  }
  const out: Array<{ sign: ' ' | '-' | '+'; line: string }> = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (a[i] === b[j]) { out.push({ sign: ' ', line: a[i] }); i++; j++ }
    else if (lcs[i + 1][j] >= lcs[i][j + 1]) { out.push({ sign: '-', line: a[i] }); i++ }
    else { out.push({ sign: '+', line: b[j] }); j++ }
  }
  while (i < n) out.push({ sign: '-', line: a[i++] })
  while (j < m) out.push({ sign: '+', line: b[j++] })
  return out
}

export function createConflictEditor(opts: {
  onClose: () => void
  onResolved: () => void
  openExternal: (path: string) => void
}) {
  const element = box('sc-cf')
  element.hidden = true
  const head = box('sc-cf-head')
  const titleRow = box('sc-cf-row')
  const title = box('sc-cf-title')
  const count = box('sc-cf-count')
  const notice = box('sc-cf-count')
  notice.setAttribute('role', 'status')
  const back = btn('← Changes', () => opts.onClose())
  titleRow.append(back, title, count)
  const toolbar = box('sc-cf-row')
  head.append(titleRow, toolbar, notice)
  const body = box('sc-cf-body')
  element.append(head, body)

  let rootId: string | null = null
  let branch: string | null = null
  let path = ''
  let eol: '\n' | '\r\n' = '\n'
  let parts: ConflictPart[] = []
  let total = 0
  let busy = false
  let revision: string | null = null
  let generation = 0
  let activeHunk = -1
  const choices = new Map<number, { choice: Choice; manual?: string[] }>()
  const cards: HTMLElement[] = []
  const errorText = (e: unknown) => (e && typeof e === 'object' && 'message' in e ? String((e as { message: unknown }).message) : String(e))
  const report = (text: string, failed = false) => { notice.textContent = text; notice.setAttribute('role', failed ? 'alert' : 'status') }

  function hunkResult(idx: number, hunk: ConflictHunk): string[] | null {
    const chosen = choices.get(idx)
    if (!chosen) return null
    switch (chosen.choice) {
      case 'current': return hunk.current
      case 'incoming': return hunk.incoming
      case 'both': return [...hunk.current, ...hunk.incoming]
      case 'both-incoming': return [...hunk.incoming, ...hunk.current]
      case 'base': return hunk.base ?? []
      case 'neither': return []
      case 'manual': return chosen.manual ?? []
    }
  }

  function markerLines(hunk: ConflictHunk): string[] {
    return [
      `<<<<<<<${hunk.currentLabel ? ' ' + hunk.currentLabel : ''}`,
      ...hunk.current,
      ...(hunk.base ? ['|||||||', ...hunk.base] : []),
      '=======',
      ...hunk.incoming,
      `>>>>>>>${hunk.incomingLabel ? ' ' + hunk.incomingLabel : ''}`
    ]
  }

  /** Rebuilds the file from the choices; null when a hunk is still unresolved and `forStaging`. */
  function build(forStaging: boolean): string | null {
    const out: string[] = []
    let idx = -1
    for (const part of parts) {
      if (part.text) { out.push(...part.text); continue }
      idx++
      const res = hunkResult(idx, part.hunk)
      if (res === null) {
        if (forStaging) return null
        out.push(...markerLines(part.hunk))
      } else out.push(...res)
    }
    return out.join(eol)
  }

  const resolvedCount = () => [...Array(total).keys()].filter((i) => choices.has(i)).length

  function choose(idx: number, choice: Choice, manual?: string[]) {
    activeHunk = idx
    choices.set(idx, { choice, manual })
    renderCard(idx)
    updateHead()
  }

  function undo(idx: number) {
    activeHunk = idx
    choices.delete(idx)
    renderCard(idx)
    updateHead()
  }

  function updateHead() {
    const done = resolvedCount()
    count.textContent = `${done} / ${total} resolved`
    completeBtn.disabled = busy || revision === null || done !== total
    saveBtn.disabled = busy || revision === null
    prevBtn.disabled = nextBtn.disabled = busy || total < 2
    allCur.disabled = allInc.disabled = busy || total === 0
    abortBtn.disabled = openBtn.disabled = busy
  }

  function renderCard(idx: number) {
    const card = cards[idx]
    if (!card) return
    const hunk = (parts.filter((p) => p.hunk)[idx] as { hunk: ConflictHunk }).hunk
    const chosen = choices.get(idx)
    card.replaceChildren(hunkBar(idx, hunk))
    card.classList.toggle('sc-cf-done', Boolean(chosen))
    if (!chosen) {
      const cur = box('sc-cf-side sc-cf-cur')
      cur.append(tag(`Current — ${hunk.currentLabel || 'HEAD'}`), pre(hunk.current, ''))
      const inc = box('sc-cf-side sc-cf-inc')
      inc.append(tag(`Incoming — ${hunk.incomingLabel || 'merging in'}`), pre(hunk.incoming, ''))
      card.append(cur, inc)
    } else if (chosen.choice === 'manual') {
      const area = document.createElement('textarea')
      area.value = (chosen.manual ?? []).join('\n')
      area.setAttribute('aria-label', 'Edit the merged text')
      area.oninput = () => choices.set(idx, { choice: 'manual', manual: area.value.split('\n') })
      const wrap = box('sc-cf-side')
      wrap.append(tag('Editing manually'), area)
      const row = box('sc-cf-resolved')
      row.append(btn('Undo', () => undo(idx), 'Undo this resolution'))
      card.append(wrap, row)
    } else {
      const result = hunkResult(idx, hunk) ?? []
      card.append(box('sc-cf-side sc-cf-done'))
      const side = box('sc-cf-side')
      side.append(tag(`Kept: ${labelFor(chosen.choice)}`), result.length ? pre(result, '') : pre(['(empty)'], 'sc-cf-ctx'))
      const row = box('sc-cf-resolved')
      row.append(btn('Undo', () => undo(idx), 'Undo this resolution'))
      card.append(side, row)
    }
  }

  function labelFor(choice: Choice): string {
    return { current: 'Current', incoming: 'Incoming', both: 'Both (current first)', 'both-incoming': 'Both (incoming first)', base: 'Base', neither: 'Neither', manual: 'Manual edit' }[choice]
  }

  function tag(text: string): HTMLElement {
    const el = box('tag')
    el.textContent = text
    return el
  }

  function hunkBar(idx: number, hunk: ConflictHunk): HTMLElement {
    const bar = box('sc-cf-bar')
    bar.append(
      btn('Accept Current', () => choose(idx, 'current'), 'Keep the current change'),
      btn('Accept Incoming', () => choose(idx, 'incoming'), 'Keep the incoming change'),
      btn('Accept Both', () => choose(idx, 'both'), 'Keep both, current first'),
      btn('Compare', () => showCompare(idx, hunk), 'Compare the two sides')
    )
    const spacer = box('spacer')
    bar.append(spacer, moreMenu(idx, hunk))
    return bar
  }

  function moreMenu(idx: number, hunk: ConflictHunk): HTMLElement {
    const menu = box('sc-cf-menu')
    const items = box('items')
    items.hidden = true
    const add = (label: string, run: () => void) => items.append(btn(label, () => { items.hidden = true; run() }, label))
    add('Accept Both (incoming first)', () => choose(idx, 'both-incoming'))
    if (hunk.base) add('Accept Base (common ancestor)', () => choose(idx, 'base'))
    add('Accept Neither', () => choose(idx, 'neither'))
    add('Edit Manually', () => choose(idx, 'manual', hunkResult(idx, hunk) ?? [...hunk.current, ...hunk.incoming]))
    add('Undo Resolution', () => undo(idx))
    const toggle = btn('⋯', () => { items.hidden = !items.hidden }, 'More options')
    toggle.setAttribute('aria-haspopup', 'true')
    menu.append(toggle, items)
    document.addEventListener('mousedown', (e) => { if (!menu.contains(e.target as Node)) items.hidden = true }, { capture: true })
    return menu
  }

  function showCompare(idx: number, hunk: ConflictHunk) {
    const card = cards[idx]
    if (!card) return
    const diff = lineDiff(hunk.current, hunk.incoming)
    const frag = document.createDocumentFragment()
    for (const { sign, line } of diff) {
      const span = document.createElement('span')
      span.className = sign === '-' ? 'sc-cf-del' : sign === '+' ? 'sc-cf-add' : ''
      span.textContent = `${sign} ${line}\n`
      frag.append(span)
    }
    const view = document.createElement('pre')
    view.append(frag)
    const side = box('sc-cf-side')
    side.append(tag('Compare — “-” current, “+” incoming'), view)
    const row = box('sc-cf-resolved')
    row.append(btn('Close compare', () => renderCard(idx), 'Back to the choices'))
    card.replaceChildren(hunkBar(idx, hunk), side, row)
  }

  function renderAll() {
    cards.length = 0
    const frag = document.createDocumentFragment()
    let idx = -1
    for (const part of parts) {
      if (part.text) {
        if (part.text.some((l) => l.trim() !== '') || part.text.length > 1) frag.append(pre(part.text, 'sc-cf-ctx'))
        continue
      }
      idx++
      const card = box('sc-cf-hunk')
      card.dataset.hunk = String(idx)
      cards[idx] = card
      frag.append(card)
    }
    body.replaceChildren(frag)
    for (let i = 0; i < cards.length; i++) renderCard(i)
    updateHead()
  }

  function scrollTo(idx: number) {
    activeHunk = idx
    cards[idx]?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }

  function step(dir: 1 | -1) {
    if (!total) return
    const next = activeHunk < 0 ? (dir === 1 ? 0 : total - 1) : (activeHunk + dir + total) % total
    scrollTo(next)
  }

  async function save(stage: boolean) {
    if (!rootId || busy || revision === null) return
    const active = generation
    const content = build(stage)
    if (content === null) { report('Resolve every conflict block first.', true); return }
    busy = true
    updateHead()
    report(stage ? 'Saving and staging…' : 'Saving…')
    try {
      const result = await orca.plugin.request('lev.resolveConflict', { rootId, branch, path, content, stage, revision }, { timeoutMs: 60_000 })
      if (active !== generation) return
      revision = result.revision
      if (result.stageError) { report(`Saved to the file. Git could not stage it: ${result.stageError}`, true); return }
      report(result.staged ? 'Resolved and staged.' : 'Saved to the file.')
      if (result.staged) opts.onResolved()
    } catch (e) {
      if (active === generation) report(errorText(e), true)
    } finally {
      if (active === generation) {
        busy = false
        updateHead()
      }
    }
  }

  async function abort() {
    if (!rootId || busy) return
    const active = generation
    const id = rootId
    const checkedOut = branch
    await openSmallDialog({
      title: 'Abort the Git operation?',
      mark: 'git-branch',
      danger: true,
      text: 'Git will abort the current merge, rebase, cherry-pick, or revert. Your conflict resolutions may be lost.',
      ok: 'Abort operation',
      run: async () => {
        if (active !== generation || busy) return 'The conflict view changed. Reopen it before aborting.'
        busy = true
        updateHead()
        try {
          await orca.plugin.request('lev.sourceAction', { rootId: id, branch: checkedOut, action: { kind: 'abort' } }, { timeoutMs: 60_000 })
          if (active === generation) opts.onResolved()
          return null
        } catch (error) {
          return errorText(error)
        } finally {
          if (active === generation) {
            busy = false
            updateHead()
          }
        }
      }
    })
  }

  const prevBtn = btn('↑ Prev', () => step(-1), 'Previous conflict')
  const nextBtn = btn('↓ Next', () => step(1), 'Next conflict')
  const allCur = btn('All current', () => { for (let i = 0; i < total; i++) choose(i, 'current') }, 'Accept all current changes')
  const allInc = btn('All incoming', () => { for (let i = 0; i < total; i++) choose(i, 'incoming') }, 'Accept all incoming changes')
  const openBtn = btn('Open in Orca', () => opts.openExternal(path), 'Edit the file in Orca’s native editor')
  const abortBtn = btn('Abort', () => void abort(), 'Abort the current Git operation', 'danger')
  const saveBtn = btn('Save', () => void save(false), 'Save progress to the file without staging')
  const completeBtn = btn('Complete (save & stage)', () => void save(true), 'Save and mark the file resolved', 'primary')
  toolbar.append(prevBtn, nextBtn, allCur, allInc, openBtn, abortBtn, saveBtn, completeBtn)

  return {
    element,
    get isOpen() { return !element.hidden },
    async open(id: string, currentBranch: string | null, file: string) {
      const active = ++generation
      rootId = id
      branch = currentBranch
      path = file
      choices.clear()
      total = 0
      parts = []
      busy = true
      revision = null
      activeHunk = -1
      title.textContent = `Resolve: ${file}`
      title.title = file
      element.hidden = false
      body.replaceChildren(pre(['Loading conflict…'], 'sc-cf-ctx'))
      report('')
      updateHead()
      try {
        const result = await orca.plugin.request('lev.sourceConflict', { rootId: id, path: file }, { timeoutMs: 50_000 })
        if (active !== generation) return
        const { text } = result
        revision = result.revision
        const parsed = parseConflicts(text)
        parts = parsed.parts
        eol = parsed.eol
        total = parsed.count
        activeHunk = total ? 0 : -1
        renderAll()
      } catch (e) {
        if (active === generation) {
          report(errorText(e), true)
          body.replaceChildren()
        }
      } finally {
        if (active === generation) {
          busy = false
          updateHead()
        }
      }
    },
    close() {
      generation++
      busy = false
      revision = null
      rootId = null
      element.hidden = true
      body.replaceChildren()
    }
  }
}
