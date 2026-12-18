/**
 * A suggestion list under a text box: names come from `fetch` as the user types; ↑/↓ move,
 * Enter or Tab picks the highlighted one, Esc closes, a click picks. Enter with nothing
 * highlighted is left to the box's own handler (open the typed path, open the first file).
 */

import { icon as iconSvg, type IconName } from '../../shared/icons'

export type Suggestion = {
  label: string
  detail?: string
  icon?: IconName
  /** A ready-made icon (such as a Seti file icon), used instead of `icon`. */
  glyph?: () => Element
  tone?: string
  value: string
}

const style = document.createElement('style')
style.textContent = `
.suggest { position: fixed; z-index: 30; max-height: 280px; overflow: auto; padding: 4px 0;
  background: var(--orca-popover, #252526); color: var(--orca-popover-foreground, #e6e6e6);
  border: 1px solid var(--orca-border, #444); border-radius: 6px; box-shadow: 0 8px 24px rgba(0, 0, 0, .4); }
.suggest[hidden] { display: none; }
.suggest .opt { display: flex; gap: 6px; align-items: baseline; padding: 3px 10px; cursor: pointer; white-space: nowrap; }
.suggest .opt { align-items: center; height: 26px; border-radius: 5px; margin: 0 4px; }
.suggest .opt .icon { flex: 0 0 auto; display: grid; place-items: center; width: 18px; }
.suggest .opt .label { overflow: hidden; text-overflow: ellipsis; }
.suggest .opt .detail { margin-left: auto; padding-left: 8px; font-size: 11px; color: var(--orca-muted-foreground, #aaa);
  overflow: hidden; text-overflow: ellipsis; direction: rtl; }
.suggest .opt.active { background: var(--orca-accent, #094771); color: var(--orca-accent-foreground, #fff); }
.suggest .opt.active .detail { color: inherit; opacity: .8; }
`
document.head.append(style)

/** Attaches a suggestion dropdown to the input; `fetch` supplies items and `pick` receives the chosen one. */
export function attachSuggest(
  input: HTMLInputElement,
  fetch: (value: string) => Promise<Suggestion[]>,
  pick: (item: Suggestion) => void
): { refresh(): void; close(): void } {
  const box = document.createElement('div')
  box.className = 'suggest'
  box.hidden = true
  box.setAttribute('role', 'listbox')
  document.body.append(box)
  let items: Suggestion[] = []
  let active = -1
  let seq = 0
  let timer: ReturnType<typeof setTimeout> | undefined

  /** Hides the dropdown and clears the active item. */
  const close = (): void => {
    box.hidden = true
    active = -1
  }

  /** Positions the dropdown under the input. */
  const place = (): void => {
    const r = input.getBoundingClientRect()
    box.style.left = `${r.left}px`
    box.style.top = `${r.bottom + 2}px`
    box.style.width = `${Math.max(r.width, 240)}px`
  }

  /** Redraws the dropdown items and marks the active one. */
  const paint = (): void => {
    box.replaceChildren(
      ...items.map((item, i) => {
        const opt = document.createElement('div')
        opt.className = `opt${i === active ? ' active' : ''}`
        opt.setAttribute('role', 'option')
        opt.title = item.value
        const icon = document.createElement('span')
        icon.className = `icon${item.tone ? ` ${item.tone}` : ''}`
        if (item.glyph) icon.append(item.glyph())
        else if (item.icon) icon.append(iconSvg(item.icon, 15))
        const label = document.createElement('span')
        label.className = 'label'
        label.textContent = item.label
        opt.append(icon, label)
        if (item.detail) {
          const detail = document.createElement('span')
          detail.className = 'detail'
          detail.textContent = item.detail
          opt.append(detail)
        }
        // mousedown, not click: the box must not lose focus first.
        opt.addEventListener('mousedown', (e) => {
          e.preventDefault()
          choose(i)
        })
        return opt
      })
    )
    box.querySelector('.opt.active')?.scrollIntoView({ block: 'nearest' })
  }

  /** Closes the dropdown and passes item `i` to `pick`. */
  const choose = (i: number): void => {
    const item = items[i]
    if (!item) return
    close()
    pick(item)
  }

  /** Fetches suggestions after a short pause and shows them, unless a newer request or lost focus made the result stale. */
  const refresh = (): void => {
    clearTimeout(timer)
    timer = setTimeout(async () => {
      const mine = ++seq
      let next: Suggestion[] = []
      try {
        next = await fetch(input.value)
      } catch {
        next = []
      }
      // A newer keystroke or a lost focus wins: last edit decides, as the box shows it.
      if (mine !== seq || document.activeElement !== input) return
      items = next
      active = -1
      if (items.length === 0) {
        close()
        return
      }
      place()
      paint()
      box.hidden = false
    }, 120)
  }

  input.setAttribute('autocomplete', 'off')
  input.addEventListener('input', refresh)
  input.addEventListener('focus', refresh)
  input.addEventListener('blur', () => {
    seq++
    close()
  })
  input.addEventListener('keydown', (e) => {
    if (box.hidden || items.length === 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        refresh()
      }
      return
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const n = items.length
      active = e.key === 'ArrowDown' ? (active + 1) % n : (active - 1 + n) % n
      paint()
    } else if ((e.key === 'Enter' || e.key === 'Tab') && active >= 0) {
      e.preventDefault()
      e.stopImmediatePropagation()
      choose(active)
    } else if (e.key === 'Tab' && items.length > 0) {
      // Tab with nothing highlighted completes to the first suggestion, as a shell does.
      e.preventDefault()
      e.stopImmediatePropagation()
      choose(0)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      e.stopImmediatePropagation()
      close()
    } else if (e.key === 'Enter') {
      close()
    }
  })
  window.addEventListener('resize', () => !box.hidden && place())
  return { refresh, close }
}
