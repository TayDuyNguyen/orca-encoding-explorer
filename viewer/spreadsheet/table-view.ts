import type { openSpreadsheet, TableSource } from './spreadsheet'

const PAGE_ROWS = 75
const style = document.createElement('style')
style.textContent = `
.table-preview { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
.table-controls { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; padding: 6px 8px;
  background: var(--orca-card, #252526); border-bottom: 1px solid var(--orca-border, #444); }
.table-controls select { min-width: 0; max-width: 200px; }
.table-note { color: var(--orca-muted-foreground, #aaa); font-size: 12px; }
.table-scroll { flex: 1; min-height: 0; overflow: auto; }
.table-scroll table { border-collapse: separate; border-spacing: 0; min-width: 100%; font-size: 12px; }
.table-scroll :is(th, td) { box-sizing: border-box; min-width: 88px; max-width: 280px; padding: 5px 8px;
  border-bottom: 1px solid var(--orca-border, #444); border-right: 1px solid var(--orca-border, #444);
  overflow: hidden; text-overflow: ellipsis; white-space: pre; text-align: left; }
.table-scroll thead th { position: sticky; top: 0; z-index: 1; }
.table-scroll th:first-child { position: sticky; left: 0; min-width: 42px; text-align: right; }
.table-scroll thead th:first-child { z-index: 2; }
.table-scroll th { background: var(--orca-card, #252526); color: var(--orca-muted-foreground, #aaa); }
.table-scroll tr:hover td { background: var(--orca-accent, #303030); }
`
document.head.append(style)

export function createTablePreview() {
  const element = document.createElement('div')
  element.className = 'table-preview'
  element.hidden = true
  const bar = document.createElement('div')
  bar.className = 'table-controls'
  const sheets = document.createElement('select')
  sheets.setAttribute('aria-label', 'Worksheet')
  const previous = document.createElement('button')
  const next = document.createElement('button')
  previous.type = next.type = 'button'
  previous.textContent = 'Previous'
  next.textContent = 'Next'
  const note = document.createElement('span')
  note.className = 'table-note'
  note.setAttribute('role', 'status')
  const scroll = document.createElement('div')
  scroll.className = 'table-scroll'
  scroll.tabIndex = 0
  scroll.setAttribute('aria-label', 'Spreadsheet cells')
  bar.append(sheets, previous, next, note)
  element.append(bar, scroll)

  let generation = 0
  let book: ReturnType<typeof openSpreadsheet> | undefined
  let data: ReturnType<NonNullable<typeof book>['sheet']> | undefined
  let start = 0

  function render() {
    const table = document.createElement('table')
    const header = table.createTHead().insertRow()
    const gutter = document.createElement('th')
    gutter.textContent = '#'
    header.append(gutter)
    if (!data) return
    const { columns, rows, firstRow, limited, cell } = data
    for (const column of columns) {
      const th = document.createElement('th')
      th.scope = 'col'
      th.textContent = column
      header.append(th)
    }
    const body = table.createTBody()
    const end = Math.min(start + PAGE_ROWS, rows)
    for (let r = start; r < end; r++) {
      const row = body.insertRow()
      const rowNumber = document.createElement('th')
      rowNumber.scope = 'row'
      rowNumber.textContent = String(firstRow + r + 1)
      row.append(rowNumber)
      for (let c = 0; c < columns.length; c++) {
        const td = row.insertCell()
        td.textContent = cell(r, c)
        td.title = td.textContent
      }
    }
    scroll.replaceChildren(...(rows ? [table] : []))
    scroll.scrollTop = 0
    previous.hidden = next.hidden = rows <= PAGE_ROWS
    previous.disabled = start === 0
    next.disabled = end >= rows
    note.textContent = rows ? `Rows ${firstRow + start + 1}–${firstRow + end} · ${columns.length} columns${limited ? ' · preview limited' : ''}` : 'Empty sheet.'
  }

  function showSheet() {
    try {
      data = book?.sheet(sheets.selectedIndex)
      start = 0
      render()
    } catch (error) {
      scroll.replaceChildren()
      previous.hidden = next.hidden = true
      note.textContent = error instanceof Error ? error.message : 'Could not read the sheet.'
    }
  }
  sheets.onchange = showSheet
  previous.onclick = () => { start = Math.max(0, start - PAGE_ROWS); render() }
  next.onclick = () => { start += PAGE_ROWS; render() }

  return {
    element, scroll,
    clear() {
      generation++
      book = undefined
      data = undefined
      sheets.replaceChildren()
      scroll.replaceChildren()
      sheets.hidden = previous.hidden = next.hidden = true
      note.textContent = ''
    },
    async load(source: TableSource) {
      this.clear()
      const request = generation
      note.textContent = 'Loading table…'
      try {
        const { openSpreadsheet } = await import('./spreadsheet')
        if (request !== generation) return
        book = openSpreadsheet(source)
        sheets.replaceChildren(...book.names.map((name) => new Option(name)))
        sheets.hidden = book.names.length < 2
        showSheet()
      } catch (error) {
        if (request !== generation) return
        note.textContent = error instanceof Error ? error.message : 'Could not read the spreadsheet.'
      }
    }
  }
}
