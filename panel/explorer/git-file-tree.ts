import { icon } from '../../shared/icons'

const style = document.createElement('style')
style.textContent = `
.git-folder > summary { display: flex; align-items: center; gap: 6px; list-style: none; cursor: pointer;
  min-height: 26px; padding: 0 4px; border-radius: 4px; }
.git-folder > summary::-webkit-details-marker { display: none; }
.git-folder > summary:hover { background: color-mix(in srgb, currentColor 7%, transparent); }
.git-folder > summary .ico { flex: none; color: var(--orca-muted-foreground, #999); }
.git-folder > summary .git-folder-icon { color: var(--orca-primary, #85baff); }
.git-folder > summary .git-folder-chevron { transition: transform .12s ease; }
.git-folder[open] > summary .git-folder-chevron { transform: rotate(90deg); }
.git-folder-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.git-folder-children { margin-left: 10px; padding-left: 5px; border-left: 1px solid var(--orca-border, #444); }
`
document.head.append(style)

type Folder = { folders: Map<string, Folder>; files: HTMLElement[] }

export function renderGitFileTree(
  rows: Iterable<{ path: string; row: HTMLElement }>, collapsed: Set<string>, searching: boolean, prefix = ''
): HTMLElement[] {
  const folder = (): Folder => ({ folders: new Map(), files: [] })
  const root = folder()
  for (const { path, row } of rows) {
    const parts = path.split('/')
    parts.pop()
    let parent = root
    for (const name of parts) {
      let child = parent.folders.get(name)
      if (!child) parent.folders.set(name, child = folder())
      parent = child
    }
    parent.files.push(row)
  }
  function renderFolder(parent: Folder, parentPath: string): HTMLElement[] {
    const folders = [...parent.folders].sort(([a], [b]) => a.localeCompare(b)).map(([name, child]) => {
      const path = parentPath + name
      const key = prefix + path
      const details = document.createElement('details')
      details.className = 'git-folder'
      details.open = searching || !collapsed.has(key)
      details.ontoggle = () => {
        if (searching || !details.isConnected) return
        if (details.open) collapsed.delete(key)
        else collapsed.add(key)
      }
      const summary = document.createElement('summary')
      const label = document.createElement('span')
      label.className = 'git-folder-label'
      label.textContent = name
      summary.title = path
      summary.append(icon('chevron-right', 12, 'git-folder-chevron'), icon('folder', 14, 'git-folder-icon'), label)
      const children = document.createElement('div')
      children.className = 'git-folder-children'
      children.append(...renderFolder(child, path + '/'))
      details.append(summary, children)
      return details
    })
    return [...folders, ...parent.files]
  }
  return renderFolder(root, '')
}
