/**
 * The file list as a folder tree, like Orca's explorer: built once per scan from the flat list of
 * relative paths, then flattened into the rows to draw for the folders that are open. With a
 * filter, only matching files and the folders leading to them are kept, all open.
 */

export type FileEntry = { path: string; size: number }
export type Folder = { path: string; name: string; dirs: Folder[]; files: FileEntry[]; count: number }
export type Row =
  | { kind: 'dir'; path: string; name: string; depth: number; open: boolean; count: number }
  | { kind: 'file'; path: string; name: string; depth: number; size: number }
  /** A line inside an open folder: loading, an error, or entries left out. */
  | { kind: 'note'; path: string; name: string; depth: number }

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
/** The last segment of a slash-separated path. */
const baseName = (p: string): string => p.slice(p.lastIndexOf('/') + 1)

/** Builds a folder tree from flat file paths, with natural-order sorting and file counts. */
export function buildTree(files: readonly FileEntry[]): Folder {
  const root: Folder = { path: '', name: '', dirs: [], files: [], count: 0 }
  const folders = new Map<string, Folder>([['', root]])
  /** Returns the folder for a path, creating it and its parents when missing. */
  const folderOf = (path: string): Folder => {
    let folder = folders.get(path)
    if (folder) return folder
    const cut = path.lastIndexOf('/')
    const parent = folderOf(cut >= 0 ? path.slice(0, cut) : '')
    folder = { path, name: baseName(path), dirs: [], files: [], count: 0 }
    parent.dirs.push(folder)
    folders.set(path, folder)
    return folder
  }
  for (const f of files) {
    const cut = f.path.lastIndexOf('/')
    folderOf(cut >= 0 ? f.path.slice(0, cut) : '').files.push(f)
  }
  /** Sorts a folder's children and fills in its file count, recursively. */
  const finish = (folder: Folder): number => {
    folder.dirs.sort((a, b) => byName.compare(a.name, b.name))
    folder.files.sort((a, b) => byName.compare(baseName(a.path), baseName(b.path)))
    folder.count = folder.files.length + folder.dirs.reduce((n, d) => n + finish(d), 0)
    return folder.count
  }
  finish(root)
  return root
}

/** Every folder that holds `path`, outermost first: opening them all reveals the file. */
export function ancestors(path: string): string[] {
  const parts = path.split('/')
  const out: string[] = []
  for (let i = 1; i < parts.length; i++) out.push(parts.slice(0, i).join('/'))
  return out
}

/**
 * The rows to draw: folders first, then files, children of open folders only. With `terms`, a
 * file is kept when its path holds every term, and every folder on the way to one is open.
 * Stops after `max` rows; `more` says how many were left out.
 */
export function visibleRows(
  root: Folder,
  open: ReadonlySet<string>,
  terms: readonly string[] = [],
  max = 5000
): { rows: Row[]; matches: number; more: number } {
  const rows: Row[] = []
  let more = 0
  let matches = 0
  const filtering = terms.length > 0
  /** True when the path contains every filter term, case-insensitively. */
  const hit = (p: string): boolean => {
    const low = p.toLowerCase()
    return terms.every((t) => low.includes(t))
  }
  // With a filter, count the matches under each folder first, so empty branches disappear.
  const under = new Map<Folder, number>()
  /** Counts the matching files under a folder, recursively, and records it. */
  const countHits = (folder: Folder): number => {
    let n = folder.files.reduce((k, f) => k + (hit(f.path) ? 1 : 0), 0)
    for (const d of folder.dirs) n += countHits(d)
    under.set(folder, n)
    return n
  }
  if (filtering) matches = countHits(root)
  else matches = root.count

  /** Adds a row, or counts it as hidden once `max` rows are reached. */
  const push = (row: Row): void => {
    if (rows.length < max) rows.push(row)
    else more++
  }
  /** Adds rows for the folder's subfolders and files, descending into open folders or all folders while filtering. */
  const walk = (folder: Folder, depth: number): void => {
    for (const d of folder.dirs) {
      if (filtering && !under.get(d)) continue
      const isOpen = filtering || open.has(d.path)
      push({ kind: 'dir', path: d.path, name: d.name, depth, open: isOpen, count: filtering ? under.get(d) ?? 0 : d.count })
      if (isOpen) walk(d, depth + 1)
    }
    for (const f of folder.files) {
      if (filtering && !hit(f.path)) continue
      push({ kind: 'file', path: f.path, name: baseName(f.path), depth, size: f.size })
    }
  }
  walk(root, 0)
  return { rows, matches, more }
}
