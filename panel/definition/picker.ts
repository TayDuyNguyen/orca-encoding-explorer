/**
 * The list shown when a name has several declarations: file, line and the declaring line.
 * Arrow keys and Enter pick, Esc or a click elsewhere closes it.
 */
import type { DefinitionHit } from '../../shared/protocol'

const style = document.createElement('style')
style.textContent = `
.def-pop { position: fixed; z-index: 40; display: flex; flex-direction: column; width: min(560px, calc(100vw - 16px)); max-height: min(360px, 70vh);
  border-radius: 10px; overflow: hidden; border: 1px solid var(--orca-border, #444); background: var(--orca-popover, #25252b);
  color: var(--orca-popover-foreground, #e6e6e6); box-shadow: 0 12px 32px rgba(0, 0, 0, .45); }
.def-pop[hidden] { display: none; }
.def-title { flex: none; padding: 9px 12px 7px; font-size: 11px; color: var(--orca-muted-foreground, #999); border-bottom: 1px solid var(--orca-border, #3a3a3f); }
.def-title b { color: var(--orca-foreground, #e6e6e6); font-family: var(--orca-font-mono, ui-monospace, Consolas, monospace); }
.def-list { overflow-y: auto; padding: 4px; }
.def-item { all: unset; box-sizing: border-box; display: block; width: 100%; padding: 6px 9px; border-radius: 6px; cursor: pointer; font-size: 12px; line-height: 1.45; }
.def-item:hover, .def-item.active { background: color-mix(in srgb, var(--orca-primary, #3b82f6) 22%, transparent); }
.def-item .where { display: flex; align-items: baseline; gap: 6px; min-width: 0; }
.def-item .base { flex: none; font-weight: 600; }
.def-item .line { flex: none; color: var(--orca-primary, #7aa7ff); font-variant-numeric: tabular-nums; }
.def-item .dir { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px; color: var(--orca-muted-foreground, #8a8a8a); }
.def-item .code { margin-top: 2px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: 11px/1.4 var(--orca-font-mono, ui-monospace, Consolas, monospace);
  color: var(--orca-muted-foreground, #a5a5a5); }
`
document.head.append(style)

const pop = document.createElement('div')
pop.className = 'def-pop'
pop.hidden = true
pop.tabIndex = -1
document.body.append(pop)

let items: HTMLButtonElement[] = []
let active = 0
let onPick: ((hit: DefinitionHit) => void) | null = null
let hits: DefinitionHit[] = []

/** Highlights item `i` (clamped to the list) and scrolls it into view. */
function mark(i: number): void {
  active = Math.max(0, Math.min(items.length - 1, i))
  items.forEach((b, n) => b.classList.toggle('active', n === active))
  items[active]?.scrollIntoView({ block: 'nearest' })
}

/** Hides the picker and forgets its items and callback. */
export function closeDefinitions(): void {
  pop.hidden = true
  onPick = null
  items = []
}

/** Shows the definitions found for `name` at x, y; `pick` is called with the chosen one. */
export function showDefinitions(name: string, found: DefinitionHit[], truncated: boolean, x: number, y: number, pick: (hit: DefinitionHit) => void): void {
  hits = found
  onPick = pick
  const title = document.createElement('div')
  title.className = 'def-title'
  const word = document.createElement('b')
  word.textContent = name
  title.append(`${found.length}${truncated ? '+' : ''} declarations of `, word)
  const list = document.createElement('div')
  list.className = 'def-list'
  items = found.map((hit, i) => {
    const cut = hit.path.lastIndexOf('/')
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'def-item'
    b.title = hit.path
    const where = document.createElement('div')
    where.className = 'where'
    const base = document.createElement('span')
    base.className = 'base'
    base.textContent = hit.path.slice(cut + 1)
    const line = document.createElement('span')
    line.className = 'line'
    line.textContent = `:${hit.line}`
    const dir = document.createElement('span')
    dir.className = 'dir'
    dir.textContent = cut >= 0 ? hit.path.slice(0, cut) : ''
    where.append(base, line, dir)
    const code = document.createElement('div')
    code.className = 'code'
    code.textContent = hit.text
    b.append(where, code)
    b.addEventListener('click', () => choose(i))
    b.addEventListener('mousemove', () => active !== i && mark(i))
    return b
  })
  list.append(...items)
  pop.replaceChildren(title, list)
  pop.hidden = false
  const rect = pop.getBoundingClientRect()
  pop.style.left = `${Math.max(8, Math.min(x, window.innerWidth - rect.width - 8))}px`
  pop.style.top = `${y + 14 + rect.height > window.innerHeight ? Math.max(8, y - rect.height - 8) : y + 14}px`
  mark(0)
  pop.focus()
}

/** Closes the picker and passes the chosen hit to the callback. */
function choose(i: number): void {
  const hit = hits[i]
  const cb = onPick
  closeDefinitions()
  if (hit && cb) cb(hit)
}

pop.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault()
    mark(active + (e.key === 'ArrowDown' ? 1 : -1))
  } else if (e.key === 'Enter') {
    e.preventDefault()
    choose(active)
  } else if (e.key === 'Escape') {
    e.preventDefault()
    e.stopPropagation()
    closeDefinitions()
  }
})
document.addEventListener('pointerdown', (e) => {
  if (!pop.hidden && !pop.contains(e.target as Node)) closeDefinitions()
})
window.addEventListener('blur', closeDefinitions)
