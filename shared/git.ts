/**
 * Git status for the explorer: parsing `git status --porcelain=v1 -z` (worker) and deciding which
 * files and folders to color (panel). Paths are relative to the explorer root, with `/`.
 */

/** M modified · A added · R renamed · D deleted · U untracked · C conflict · I ignored */
export type GitCode = 'M' | 'A' | 'R' | 'D' | 'U' | 'C' | 'I'

export interface GitStatus {
  /** False when the folder is not inside a git work tree (or git is not installed). */
  repo: boolean
  branch: string | null
  /** [path, code]; a path ending in `/` covers a whole folder (untracked or ignored as one). */
  entries: Array<[string, GitCode]>
  truncated: boolean
}

export const GIT_LABEL: Record<GitCode, string> = {
  M: 'Modified',
  A: 'Added',
  R: 'Renamed',
  D: 'Deleted',
  U: 'Untracked',
  C: 'Conflict',
  I: 'Ignored'
}

/** The code of one porcelain XY pair. */
export function codeOf(xy: string): GitCode {
  if (xy === '??') return 'U'
  if (xy === '!!') return 'I'
  if (xy.includes('U') || xy === 'AA' || xy === 'DD') return 'C'
  if (xy.includes('D')) return 'D'
  if (xy[0] === 'R' || xy[0] === 'C') return 'R'
  if (xy[0] === 'A') return 'A'
  return 'M'
}

/**
 * Parses `git status --porcelain=v1 -z -b` output. `prefix` is the explorer root relative to the
 * repository top (`git rev-parse --show-prefix`, e.g. `app/` or ``): porcelain paths are relative to
 * the top, and are returned relative to the root.
 */
export function parsePorcelain(out: string, prefix: string, max = 20000): Omit<GitStatus, 'repo'> {
  const tokens = out.split('\0')
  let branch: string | null = null
  const entries: Array<[string, GitCode]> = []
  const ignored: Array<[string, GitCode]> = []
  let truncated = false
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    if (t.length < 4) continue
    if (t.startsWith('## ')) {
      const head = t.slice(3).replace(/^No commits yet on /, '').replace(/^Initial commit on /, '')
      branch = head.startsWith('HEAD (no branch)') ? 'detached HEAD' : head.split('...')[0].split(' ')[0]
      continue
    }
    const xy = t.slice(0, 2)
    const path = t.slice(3)
    // Renames and copies carry the old path as the next token.
    if (xy[0] === 'R' || xy[0] === 'C') i++
    if (!path.startsWith(prefix)) continue
    const rel = path.slice(prefix.length)
    if (!rel) continue
    const code = codeOf(xy)
    // Ignored paths (build caches, sessions…) can be many: they never crowd out real changes.
    if (code === 'I') {
      if (ignored.length < max) ignored.push([rel, code])
    } else if (entries.length < max) entries.push([rel, code])
    else truncated = true
  }
  return { branch, entries: entries.concat(ignored), truncated }
}

/** Strongest first: the color a folder takes from what changed inside it. */
const RANK: Record<GitCode, number> = { C: 6, D: 5, M: 4, A: 3, R: 3, U: 2, I: 0 }

/** Lookups for drawing the tree. */
export class GitDecor {
  private readonly exact = new Map<string, GitCode>()
  /** Whole folders (untracked or ignored as one), as `dir/`. */
  private readonly whole: Array<[string, GitCode]> = []
  /** Folders holding changes, with the strongest code found below them. */
  private readonly folders = new Map<string, GitCode>()
  readonly changes: number

  constructor(entries: Array<[string, GitCode]>) {
    let changes = 0
    for (const [path, code] of entries) {
      const isWhole = path.endsWith('/')
      const clean = isWhole ? path.slice(0, -1) : path
      if (isWhole) this.whole.push([path, code])
      else this.exact.set(clean, code)
      if (code === 'I') continue
      changes++
      const parts = clean.split('/')
      for (let i = 1; i < parts.length; i++) {
        const dir = parts.slice(0, i).join('/')
        const had = this.folders.get(dir)
        if (!had || RANK[code] > RANK[had]) this.folders.set(dir, code)
      }
    }
    this.changes = changes
  }

  /** The code to show for a file or folder, or null when it is clean. */
  of(path: string, isDir: boolean): GitCode | null {
    const hit = this.exact.get(path)
    if (hit) return hit
    for (const [dir, code] of this.whole) if (path === dir.slice(0, -1) || path.startsWith(dir)) return code
    return isDir ? (this.folders.get(path) ?? null) : null
  }
}
