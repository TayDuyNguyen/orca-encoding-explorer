export interface GitChange {
  path: string
  oldPath: string | null
  index: string
  worktree: string
  conflict: boolean
}

/** One entry of `git stash list`: `stash@{index}` with the subject git recorded. */
export interface GitStash {
  index: number
  hash: string
  message: string
  branch: string | null
  date: string
}

export interface SourceStatus {
  repository: string
  branch: string | null
  upstream: string | null
  ahead: number
  behind: number
  unborn: boolean
  changes: GitChange[]
  remotes: string[]
  pushRemote: string | null
  pushRef: string | null
  /** Commits this branch has that the upstream does not, newest first. */
  commits: Array<{ hash: string; subject: string }>
  /** Commits the upstream has that this branch does not (behind), newest first. */
  incoming: Array<{ hash: string; subject: string }>
  stashes: GitStash[]
}

export type SourceDiff =
  | { path: string; side: 'staged' | 'unstaged' }
  | { commit: string }
  | { stash: number; hash: string }

export interface SourceCommit {
  hash: string
  subject: string
  author: string
  date: string
  refs: string
  parents: string[]
}

export type SourceAction =
  | { kind: 'stage' | 'unstage'; path?: string }
  | { kind: 'discard'; path?: string }
  | { kind: 'discardAll'; changes: Array<Pick<GitChange, 'path' | 'oldPath' | 'index' | 'worktree'>> }
  | { kind: 'commit'; message: string; amend?: boolean }
  | { kind: 'push'; remote: string; ref: string }
  | { kind: 'fetch'; remote: string }
  | { kind: 'pull' }
  | { kind: 'stash'; message?: string; includeUntracked?: boolean; includeIgnored?: boolean; keepStaged?: boolean; stagedOnly?: boolean; paths?: string[] }
  | { kind: 'stashApply'; index: number; hash?: string; pop: boolean; withIndex?: boolean }
  | { kind: 'stashDrop'; index: number; hash?: string }
  | { kind: 'stashClear'; hashes?: string[] }
  | { kind: 'stashBranch'; index: number; hash?: string; name: string }
  | { kind: 'stashRename'; index: number; hash?: string; message: string }
  | { kind: 'resolve'; path: string; side: 'ours' | 'theirs' }
  | { kind: 'abort' }

export const isStaged = (change: GitChange): boolean => !change.conflict && change.index !== ' '
export const isUnstaged = (change: GitChange): boolean => change.conflict || change.worktree !== ' '
export const canDiscard = (change: GitChange): boolean => !change.conflict && isUnstaged(change)

/** One `<<<<<<< / ======= / >>>>>>>` block, with the optional `||||||| base` middle of diff3 style. */
export interface ConflictHunk {
  current: string[]
  base: string[] | null
  incoming: string[]
  currentLabel: string
  incomingLabel: string
}

/** A run of ordinary lines, or a conflict hunk, in file order. */
export type ConflictPart = { text: string[]; hunk?: undefined } | { hunk: ConflictHunk; text?: undefined }

/**
 * Splits a working-tree file that still has Git conflict markers into ordinary text and hunks.
 * Handles both the default style and diff3's `|||||||` base section. `eol` is the file's own
 * line ending, so a rebuilt file keeps it.
 */
export function parseConflicts(text: string): { parts: ConflictPart[]; count: number; eol: '\n' | '\r\n' } {
  const eol: '\n' | '\r\n' = /\r\n/.test(text) ? '\r\n' : '\n'
  const lines = text.split(/\r?\n/)
  const parts: ConflictPart[] = []
  let textLines: string[] = []
  let hunk: ConflictHunk | null = null
  let section: 'current' | 'base' | 'incoming' = 'current'
  let count = 0
  const flushText = () => { if (textLines.length) { parts.push({ text: textLines }); textLines = [] } }
  for (const line of lines) {
    const open = /^<{7}(?: (.*))?$/.exec(line)
    if (open && !hunk) {
      flushText()
      hunk = { current: [], base: null, incoming: [], currentLabel: open[1] ?? '', incomingLabel: '' }
      section = 'current'
      continue
    }
    if (hunk) {
      if (section === 'current' && /^\|{7}/.test(line)) { hunk.base = []; section = 'base'; continue }
      if ((section === 'current' || section === 'base') && /^={7}$/.test(line)) { section = 'incoming'; continue }
      const close = section === 'incoming' ? /^>{7}(?: (.*))?$/.exec(line) : null
      if (close) {
        hunk.incomingLabel = close[1] ?? ''
        parts.push({ hunk })
        count++
        hunk = null
        continue
      }
      if (section === 'current') hunk.current.push(line)
      else if (section === 'base') hunk.base!.push(line)
      else hunk.incoming.push(line)
      continue
    }
    textLines.push(line)
  }
  // An unterminated hunk is treated as plain text so nothing is lost.
  if (hunk) {
    textLines.push(`<<<<<<<${hunk.currentLabel ? ' ' + hunk.currentLabel : ''}`, ...hunk.current)
    if (hunk.base) textLines.push('|||||||', ...hunk.base)
    textLines.push('=======', ...hunk.incoming)
  }
  flushText()
  return { parts, count, eol }
}

/** One source line's blame: which commit last touched it and who. `time` is Unix seconds. */
export interface BlameLine {
  hash: string
  author: string
  email: string
  time: number
  summary: string
  /** True for the all-zero commit git uses for lines not yet committed. */
  uncommitted: boolean
}

/**
 * Parses `git blame --line-porcelain` output into one entry per source line, in file order.
 * Line-porcelain repeats every header for each line, so each content line (the `\t`-prefixed one)
 * closes an entry.
 */
export function parseBlame(text: string): BlameLine[] {
  const out: BlameLine[] = []
  let hash = ''
  let author = ''
  let email = ''
  let time = 0
  let summary = ''
  for (const line of text.split('\n')) {
    const head = /^([0-9a-f]{40,64}) \d+ \d+(?: \d+)?$/.exec(line)
    if (head) {
      hash = head[1]
      author = email = summary = ''
      time = 0
      continue
    }
    if (line.startsWith('author ')) author = line.slice(7)
    else if (line.startsWith('author-mail ')) email = line.slice(12).replace(/^<|>$/g, '')
    else if (line.startsWith('author-time ')) time = Number(line.slice(12)) || 0
    else if (line.startsWith('summary ')) summary = line.slice(8)
    else if (line.startsWith('\t') && hash) {
      out.push({ hash, author, email, time, summary, uncommitted: /^0{40,64}$/.test(hash) })
    }
  }
  return out
}

/**
 * Turns a git remote URL (https or scp-like `git@host:path`) into the base of a commit URL, so
 * appending a hash opens that commit on the host. GitLab uses `/-/commit/`, others `/commit/`.
 * Returns null when the URL is not recognisable.
 */
export function commitUrlBase(remoteUrl: string): string | null {
  const url = remoteUrl.trim()
  if (!url) return null
  let host = ''
  let path = ''
  const ssh = /^(?:ssh:\/\/)?git@([^:/]+)[:/](.+?)(?:\.git)?\/?$/.exec(url)
  const https = /^https?:\/\/(?:[^@/]+@)?([^/]+)\/(.+?)(?:\.git)?\/?$/.exec(url)
  if (ssh) { host = ssh[1]; path = ssh[2] }
  else if (https) { host = https[1]; path = https[2] }
  else return null
  path = path.replace(/^\/+/, '').replace(/\/+$/, '')
  if (!host || !path) return null
  const segment = /gitlab/i.test(host) ? '/-/commit/' : '/commit/'
  return `https://${host}/${path}${segment}`
}
