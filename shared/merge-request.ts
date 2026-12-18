/**
 * Merge request preview: what a branch would add to a target branch, like the Changes tab of a
 * GitLab merge request. Types shared by the worker and the panel, plus the unified diff parser.
 */

export type MrStatus = 'A' | 'M' | 'D' | 'R' | 'U'

export interface MrFile {
  /** Path relative to the explorer root, `/` separated. */
  path: string
  /** Old path of a rename. */
  oldPath: string | null
  /** A added · M modified · D deleted · R renamed · U untracked (local only, never committed). */
  status: MrStatus
  /** Null for binary files and untracked files (not counted). */
  additions: number | null
  deletions: number | null
  binary: boolean
  /** Changed in the working tree since HEAD: not committed yet. */
  local: boolean
}

export interface MrBranch {
  name: string
  remote: boolean
}

export interface MrBranches {
  repo: boolean
  current: string | null
  branches: MrBranch[]
  /** The branch a merge request usually targets (origin/main, main, develop…). */
  suggested: string | null
}

export interface MrSummary {
  head: string | null
  target: string
  /** Where the branch left the target: the commit the diff starts from. */
  base: string
  /** Commits of the branch that the target does not have. */
  commits: number
  /** Commits not pushed to the branch's upstream; null when it has none. */
  unpushed: number | null
  files: MrFile[]
  truncated: boolean
}

export interface MrCommit {
  sha: string
  short: string
  subject: string
  author: string
  /** ISO 8601 author date. */
  date: string
  /** A merge commit: its changes are measured against its first parent only. */
  merge: boolean
}

/** Oldest and newest commit of a run of the branch's commits (a single commit: both the same). */
export interface MrRange {
  from: string
  to: string
}

export interface MrDiff {
  diff: string
  truncated: boolean
}

export interface DiffLine {
  kind: ' ' | '+' | '-' | '\\'
  text: string
  oldNo: number | null
  newNo: number | null
}

export interface DiffHunk {
  header: string
  lines: DiffLine[]
}

export interface ParsedDiff {
  binary: boolean
  hunks: DiffHunk[]
}

const HUNK = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/

/** Parses the output of `git diff` for one file into hunks with old and new line numbers. */
export function parseDiff(text: string): ParsedDiff {
  const hunks: DiffHunk[] = []
  let binary = false
  let cur: DiffHunk | null = null
  let oldNo = 0
  let newNo = 0
  for (const line of text.split('\n')) {
    const m = HUNK.exec(line)
    if (m) {
      cur = { header: line, lines: [] }
      hunks.push(cur)
      oldNo = Number(m[1])
      newNo = Number(m[2])
      continue
    }
    if (!cur) {
      if (line.startsWith('Binary files ') || line.startsWith('GIT binary patch')) binary = true
      continue
    }
    const c = line[0]
    if (c === '+') cur.lines.push({ kind: '+', text: line.slice(1), oldNo: null, newNo: newNo++ })
    else if (c === '-') cur.lines.push({ kind: '-', text: line.slice(1), oldNo: oldNo++, newNo: null })
    else if (c === ' ') cur.lines.push({ kind: ' ', text: line.slice(1), oldNo: oldNo++, newNo: newNo++ })
    else if (c === '\\') cur.lines.push({ kind: '\\', text: line.slice(1).trim(), oldNo: null, newNo: null })
    // Anything else is a blank line at the end of the output.
  }
  return { binary, hunks }
}
