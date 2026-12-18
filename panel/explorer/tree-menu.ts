/**
 * The tree's right-click menu and its two small dialogs (a name box and a confirm box). Uses the
 * viewer's `.ctx-menu`, `.overlay` and `.dialog` styles so both halves of the panel look alike.
 */
import { icon, type IconName } from '../../shared/icons'

const style = document.createElement('style')
style.textContent = `
.tree-menu { min-width: 220px; }
.tree-menu button { display: flex; align-items: center; width: 100%; font: inherit; font-size: 13px; color: inherit; cursor: pointer; }
.tree-menu button .ico { flex: 0 0 auto; opacity: .85; }
.tree-menu button .kbd { margin-left: auto; padding-left: 16px; font-size: 11px; color: var(--orca-muted-foreground, #999); }
.tree-menu button:hover .kbd, .tree-menu button:focus-visible .kbd { color: inherit; opacity: .8; }
.tree-menu button.danger { color: #f87171; } html.light .tree-menu button.danger { color: #b91c1c; }
.tree-menu button.danger:hover, .tree-menu button.danger:focus-visible { background: #dc2626; color: #fff; }
.tree-menu .sep { height: 1px; margin: 4px 6px; background: var(--orca-border, #3a3a3a); }
.tree-menu .title { padding: 4px 10px 6px; font-size: 11px; color: var(--orca-muted-foreground, #aaa); max-width: 280px;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; border-bottom: 1px solid var(--orca-border, #3a3a3a); margin-bottom: 4px; }
.name-dialog { width: min(420px, calc(100vw - 32px)); }
.name-dialog input { width: 100%; box-sizing: border-box; height: 30px; padding: 0 8px; font: inherit; color: inherit;
  background: var(--orca-background, #1e1e1e); border: 1px solid var(--orca-input, #444); border-radius: 6px; }
.name-dialog input:focus-visible { outline: 2px solid var(--orca-ring, #007fd4); outline-offset: -1px; }
.name-dialog input[aria-invalid="true"] { border-color: var(--orca-destructive, #dc2626); }
.name-dialog .where { color: var(--orca-muted-foreground, #aaa); font-size: 12px; white-space: pre-line; overflow-wrap: anywhere; }
.name-dialog .problem { min-height: 16px; font-size: 12px; color: #f87171; } html.light .name-dialog .problem { color: #b91c1c; }
.name-dialog .danger-btn { background: #dc2626; color: #fff; border-color: transparent; font-weight: 600; }
.name-dialog .danger-btn:hover { filter: brightness(1.1); }
.name-dialog .mark { display: grid; place-items: center; width: 26px; height: 26px; border-radius: 7px; color: #fff; background: #3b82f6; }
.name-dialog .mark.danger { background: #dc2626; }
`
document.head.append(style)

export type MenuItem =
  | { label: string; icon: IconName; kbd?: string; danger?: boolean; run: () => void }
  | 'sep'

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

// ---------------------------------------------------------------------------------------------
// Menu
// ---------------------------------------------------------------------------------------------
const menu = h('div', { className: 'ctx-menu tree-menu', hidden: true, role: 'menu' })
document.body.append(menu)
let returnFocus: HTMLElement | null = null

/** Hides the context menu and returns focus to where it was opened. */
export function closeTreeMenu(): void {
  if (menu.hidden) return
  menu.hidden = true
  returnFocus?.focus()
  returnFocus = null
}

/** Opens the menu at a point (kept inside the window); the first item gets the focus. */
export function showTreeMenu(
  x: number,
  y: number,
  title: string,
  items: MenuItem[],
  from: HTMLElement | null,
  container = document.body
): void {
  if (menu.parentElement !== container) container.append(menu)
  returnFocus = from
  const nodes: Node[] = [h('div', { className: 'title', textContent: title, title })]
  for (const item of items) {
    if (item === 'sep') {
      nodes.push(h('div', { className: 'sep' }))
      continue
    }
    const btn = h(
      'button',
      { type: 'button', className: item.danger ? 'danger' : '', role: 'menuitem' },
      icon(item.icon, 14),
      h('span', { className: 'menu-label', textContent: item.label }),
      item.kbd ? h('span', { className: 'kbd', textContent: item.kbd }) : ''
    )
    btn.addEventListener('click', () => {
      menu.hidden = true
      returnFocus = null
      item.run()
    })
    nodes.push(btn)
  }
  menu.replaceChildren(...nodes)
  menu.hidden = false
  menu.scrollTop = 0
  const r = menu.getBoundingClientRect()
  menu.style.left = `${Math.max(4, Math.min(x, window.innerWidth - r.width - 4))}px`
  menu.style.top = `${Math.max(4, Math.min(y, window.innerHeight - r.height - 4))}px`
  menu.querySelector('button')?.focus({ preventScroll: true })
}

menu.addEventListener('keydown', (e) => {
  const buttons = Array.from(menu.querySelectorAll('button'))
  const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault()
    const next = (at + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length
    buttons[next]?.focus()
  } else if (e.key === 'Escape' || e.key === 'Tab') {
    e.preventDefault()
    e.stopPropagation()
    closeTreeMenu()
  }
})
document.addEventListener('mousedown', (e) => {
  if (!menu.hidden && !menu.contains(e.target as Node)) closeTreeMenu()
}, true)
window.addEventListener('blur', closeTreeMenu)
window.addEventListener('resize', closeTreeMenu)
document.addEventListener('scroll', (event) => {
  const target = event.target
  const container = menu.parentElement
  if (target instanceof Node && (menu.contains(target) || (container !== document.body && container?.contains(target)))) return
  closeTreeMenu()
}, true)

// ---------------------------------------------------------------------------------------------
// Dialogs
// ---------------------------------------------------------------------------------------------
type DialogSpec = {
  title: string
  mark: IconName
  danger?: boolean
  where?: string
  text?: string
  /** A name box; `select` picks the part to replace (the name without its extension). */
  input?: { value: string; select?: [number, number]; check: (value: string) => string | null }
  ok: string
  /** Runs on OK; a returned string is shown as the problem and keeps the dialog open. */
  run: (value: string) => Promise<string | null>
}

/** Shows a small dialog; resolves when it closes. */
export function openSmallDialog(spec: DialogSpec): Promise<void> {
  return new Promise((done) => {
    const input = spec.input ? h('input', { type: 'text', value: spec.input.value, spellcheck: false }) : null
    const problem = h('div', { className: 'problem', role: 'alert' })
    const okBtn = h('button', { type: 'button', className: spec.danger ? 'danger-btn' : 'primary', textContent: spec.ok })
    const cancelBtn = h('button', { type: 'button', textContent: 'Cancel' })
    const dialog = h(
      'div',
      { className: 'dialog name-dialog', role: 'dialog' },
      h('h2', {}, h('span', { className: `mark${spec.danger ? ' danger' : ''}` }, icon(spec.mark, 15)), spec.title),
      h(
        'div',
        { className: 'body' },
        spec.where ? h('div', { className: 'where', textContent: spec.where, title: spec.where }) : '',
        spec.text ? h('div', { textContent: spec.text }) : '',
        input ?? '',
        problem
      ),
      h('footer', {}, cancelBtn, okBtn)
    )
    dialog.setAttribute('aria-label', spec.title)
    dialog.setAttribute('aria-modal', 'true')
    const overlay = h('div', { className: 'overlay' }, dialog)
    document.body.append(overlay)
    /** Removes the dialog and runs the done callback. */
    const close = (): void => {
      overlay.remove()
      done()
    }
    /** Checks the input, shows any problem and disables OK while it is invalid. */
    const validate = (): boolean => {
      const message = input && spec.input ? spec.input.check(input.value) : null
      problem.textContent = message ?? ''
      input?.setAttribute('aria-invalid', String(Boolean(message)))
      okBtn.disabled = Boolean(message)
      return !message
    }
    let submitting = false
    /** Closes the dialog unless the action is already running. */
    const cancel = (): void => {
      if (!submitting) close()
    }
    /** Runs the action; the dialog closes on success, or shows the returned error and re-enables the controls. */
    const submit = async (): Promise<void> => {
      if (submitting || !validate()) return
      submitting = true
      okBtn.disabled = true
      cancelBtn.disabled = true
      if (input) input.disabled = true
      const message = await spec.run(input ? input.value.trim() : '')
      if (message === null) close()
      else {
        submitting = false
        problem.textContent = message
        okBtn.disabled = false
        cancelBtn.disabled = false
        if (input) {
          input.disabled = false
          input.focus()
        } else okBtn.focus()
      }
    }
    input?.addEventListener('input', validate)
    okBtn.addEventListener('click', () => void submit())
    cancelBtn.addEventListener('click', cancel)
    overlay.addEventListener('mousedown', (e) => {
      if (e.target === overlay) cancel()
    })
    dialog.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        cancel()
      } else if (e.key === 'Enter' && e.target !== cancelBtn && !okBtn.disabled) {
        e.preventDefault()
        void submit()
      }
    })
    if (input) {
      if (spec.input?.value) validate()
      input.focus()
      const [from, to] = spec.input?.select ?? [0, input.value.length]
      input.setSelectionRange(from, to)
    } else (spec.danger ? cancelBtn : okBtn).focus()
  })
}
