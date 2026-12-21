/** Theme-aware searchable face for existing selects; the native element remains the source of truth. */
export function installSearchableSelects(): void {
  const style = document.createElement('style')
  style.textContent = `
.lev-combo { display: inline-flex; position: relative; min-width: 0; max-width: 100%; }
.lev-combo:has(select[hidden]) { display: none; }
.lev-combo-native { position: absolute !important; width: 1px !important; height: 1px !important; opacity: 0; pointer-events: none; }
.lev-combo-button { display: flex; align-items: center; gap: 8px; min-width: 110px; max-width: 100%; text-align: left; }
.lev-combo-button .value { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.lev-combo-button .arrow { margin-left: auto; color: var(--orca-muted-foreground, #999); }
.dialog .lev-combo, .dialog .lev-combo-button { width: 100%; }
.lev-combo-pop { position: fixed; z-index: 10000; box-sizing: border-box; display: grid; gap: 4px; padding: 6px;
  background: var(--orca-card, #252526); color: var(--orca-foreground, #eee);
  border: 1px solid var(--orca-border, #444); border-radius: 8px;
  box-shadow: 0 10px 28px rgba(0,0,0,.25); }
.lev-combo-pop[hidden] { display: none !important; }
.lev-combo-pop input { box-sizing: border-box; width: 100%; min-width: 0; }
.lev-combo-options { max-height: min(300px, 50vh); overflow: auto; display: grid; gap: 1px; }
.lev-combo-options button { justify-content: flex-start; width: 100%; height: auto; min-height: 27px; text-align: left; padding: 4px 7px;
  border: 0; background: transparent; border-radius: 5px; white-space: normal; }
.lev-combo-options button:hover, .lev-combo-options button:focus-visible { background: color-mix(in srgb, var(--orca-foreground, #fff) 10%, transparent); }
.lev-combo-options button[aria-selected="true"] { color: var(--orca-foreground, #fff); background: color-mix(in srgb, var(--orca-primary, #6295d6) 22%, transparent); }
.lev-combo-empty { padding: 8px; color: var(--orca-muted-foreground, #aaa); }
  `
  document.head.append(style)
  const upgraded = new WeakSet<HTMLSelectElement>()

  function upgrade(select: HTMLSelectElement): void {
    if (upgraded.has(select) || !select.parentElement) return
    upgraded.add(select)
    const wrap = document.createElement('span')
    wrap.className = 'lev-combo'
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'lev-combo-button'
    button.setAttribute('aria-haspopup', 'listbox')
    button.setAttribute('aria-expanded', 'false')
    const value = document.createElement('span')
    value.className = 'value'
    const arrow = document.createElement('span')
    arrow.className = 'arrow'
    arrow.textContent = '⌄'
    button.append(value, arrow)
    const pop = document.createElement('div')
    pop.className = 'lev-combo-pop'
    pop.hidden = true
    const search = document.createElement('input')
    search.type = 'search'
    search.placeholder = 'Search options…'
    search.setAttribute('aria-label', 'Search options')
    const options = document.createElement('div')
    options.className = 'lev-combo-options'
    options.setAttribute('role', 'listbox')
    pop.append(search, options)
    select.before(wrap)
    select.classList.add('lev-combo-native')
    select.tabIndex = -1
    wrap.append(select, button)
    document.body.append(pop)

    const sync = () => {
      value.textContent = select.selectedOptions[0]?.textContent || select.getAttribute('aria-label') || 'Choose…'
      button.title = select.title || select.getAttribute('aria-label') || value.textContent
      button.disabled = select.disabled
    }
    const close = () => {
      if (pop.hidden) return
      pop.hidden = true
      button.setAttribute('aria-expanded', 'false')
      button.focus()
    }
    const render = () => {
      const query = search.value.trim().toLocaleLowerCase()
      options.replaceChildren()
      for (const option of Array.from(select.options)) {
        if (option.hidden || !option.textContent?.toLocaleLowerCase().includes(query)) continue
        const item = document.createElement('button')
        item.type = 'button'
        item.textContent = option.textContent
        item.disabled = option.disabled
        item.setAttribute('role', 'option')
        item.setAttribute('aria-selected', String(option.selected))
        item.onclick = () => {
          select.value = option.value
          select.dispatchEvent(new Event('change', { bubbles: true }))
          sync()
          close()
        }
        options.append(item)
      }
      if (!options.childElementCount) {
        const empty = document.createElement('span')
        empty.className = 'lev-combo-empty'
        empty.textContent = 'No matching options'
        options.append(empty)
      }
    }
    button.onclick = () => {
      if (!pop.hidden) { close(); return }
      sync(); search.value = ''; render()
      const rect = button.getBoundingClientRect()
      const width = Math.min(innerWidth - 8, Math.max(230, Math.min(380, rect.width)))
      pop.style.left = `${Math.max(4, Math.min(rect.left, innerWidth - width - 4))}px`
      pop.style.width = `${width}px`
      pop.style.top = `${rect.bottom + 320 > innerHeight ? Math.max(4, rect.top - 320) : rect.bottom + 4}px`
      pop.hidden = false
      button.setAttribute('aria-expanded', 'true')
      search.focus()
    }
    search.oninput = render
    pop.onkeydown = (event) => {
      if (event.key === 'Escape') { event.preventDefault(); close() }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        const items = Array.from(options.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
        if (!items.length) return
        event.preventDefault()
        const index = items.indexOf(document.activeElement as HTMLButtonElement)
        items[(index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus()
      }
      if (event.key === 'Enter') {
        const first = options.querySelector<HTMLButtonElement>('button:not(:disabled)')
        if (first) { event.preventDefault(); first.click() }
      }
    }
    document.addEventListener('pointerdown', (event) => {
      if (!pop.hidden && !pop.contains(event.target as Node) && !wrap.contains(event.target as Node)) close()
    })
    select.addEventListener('change', sync)
    new MutationObserver(() => { sync(); if (!pop.hidden) render() }).observe(select, { childList: true, subtree: true, attributes: true })
    sync()
  }

  const scan = () => document.querySelectorAll<HTMLSelectElement>('select').forEach(upgrade)
  scan()
  new MutationObserver(scan).observe(document.body, { childList: true, subtree: true })
}
