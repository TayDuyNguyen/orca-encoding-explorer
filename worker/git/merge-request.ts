/**
 * Merge request preview, git side: which files a branch changes against a target branch, and the
 * diff of each. Read-only: only `diff`, `log`, `merge-base`, `rev-list`, `for-each-ref` and `ls-files`.
 * Paths come out relative to the explorer root (`--relative`), like the tree's own paths.
 */
import type { MrBranch, MrBranches, MrCommit, MrDiff, MrFile, MrRange, MrStatus, MrSummary } from '../../shared/merge-request'

/** Runs git in the explorer root with these arguments and returns what it printed. */
export type RunGit = (args: string[]) => Promise<string>

export const MAX_MR_FILES = 5000
export const MAX_DIFF_CHARS = 2_000_000

const PREFERRED = ['origin/main', 'origin/master', 'origin/develop', 'main', 'master', 'develop']

/** Local and remote branches; the remote `HEAD` pointer is not a branch. */
export function parseBranches(out: string): MrBranch[] {
  const branches: MrBranch[] = []
  for (const line of out.split(/\r?\n/)) {
    const [name, full] = line.split('\t')
    if (!name || !full || full.endsWith('/HEAD')) continue
    branches.push({ name, remote: full.startsWith('refs/remotes/') })
  }
  return branches
}

/** Usual merge targets that exist, the remote's default branch first, then the common names. */
export function targetCandidates(branches: MrBranch[], current: string | null, remoteDefault: string | null = null): string[] {
  const names = new Set(branches.map((b) => b.name))
  const list = [remoteDefault, ...PREFERRED].filter((n): n is string => !!n && names.has(n) && n !== current)
  return [...new Set(list)]
}

/** The most likely merge target: the first usual candidate, else any other branch. */
export function suggestTarget(branches: MrBranch[], current: string | null, remoteDefault: string | null = null): string | null {
  return targetCandidates(branches, current, remoteDefault)[0] ?? branches.find((b) => b.name !== current)?.name ?? null
}

/** `git diff --name-status -z`: a status token, then one path (two for renames). */
export function parseNameStatus(out: string): Array<{ status: MrStatus; path: string; oldPath: string | null }> {
  const tokens = out.split('\0')
  const files: Array<{ status: MrStatus; path: string; oldPath: string | null }> = []
  for (let i = 0; i < tokens.length; i++) {
    const code = tokens[i]
    if (!code) continue
    const letter = code[0]
    if (letter === 'R' || letter === 'C') {
      const oldPath = tokens[i + 1]
      const path = tokens[i + 2]
      i += 2
      if (path) files.push({ status: 'R', path, oldPath: letter === 'R' ? oldPath : null })
    } else {
      const path = tokens[++i]
      if (!path) continue
      files.push({ status: letter === 'A' ? 'A' : letter === 'D' ? 'D' : 'M', path, oldPath: null })
    }
  }
  return files
}

/** `git diff --numstat -z`: `added TAB deleted TAB path`; renames leave the path empty, then old and new. */
export function parseNumstat(out: string): Map<string, { additions: number | null; deletions: number | null }> {
  const tokens = out.split('\0')
  const counts = new Map<string, { additions: number | null; deletions: number | null }>()
  for (let i = 0; i < tokens.length; i++) {
    const m = /^(-|\d+)\t(-|\d+)\t(.*)$/s.exec(tokens[i])
    if (!m) continue
    let path = m[3]
    if (!path) {
      path = tokens[i + 2] ?? ''
      i += 2
    }
    if (path) counts.set(path, { additions: m[1] === '-' ? null : Number(m[1]), deletions: m[2] === '-' ? null : Number(m[2]) })
  }
  return counts
}

/** Splits NUL-separated git output into its non-empty items. */
const lines = (out: string): string[] => out.split('\0').filter(Boolean)

/** Branches the user can pick from and the suggested target; not inside a repository gives `repo: false`. */
export async function listBranches(run: RunGit): Promise<MrBranches> {
  let inside = ''
  try {
    inside = (await run(['rev-parse', '--is-inside-work-tree'])).trim()
  } catch {
    inside = ''
  }
  if (inside !== 'true') return { repo: false, current: null, branches: [], suggested: null }
  const [refs, head] = await Promise.all([
    run(['for-each-ref', '--sort=-committerdate', '--format=%(refname:short)%09%(refname)', 'refs/heads', 'refs/remotes']),
    run(['rev-parse', '--abbrev-ref', 'HEAD'])
  ])
  const branches = parseBranches(refs)
  const current = head.trim() && head.trim() !== 'HEAD' ? head.trim() : null
  const remoteDefault = (await run(['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'])).trim() || null
  const candidates = targetCandidates(branches, current, remoteDefault)
  // A merge request usually goes to the nearest of them: the one this branch is the fewest commits ahead of.
  // (A branch stacked on develop is 8 commits ahead of it and 1,500 ahead of main.)
  let suggested = suggestTarget(branches, current, remoteDefault)
  if (current && candidates.length > 1) {
    const ahead = await Promise.all(candidates.map(async (c) => Number((await run(['rev-list', '--count', `${c}..HEAD`])).trim())))
    let best = Infinity
    candidates.forEach((c, i) => {
      if (Number.isFinite(ahead[i]) && ahead[i] < best) {
        best = ahead[i]
        suggested = c
      }
    })
  }
  return { repo: true, current, branches, suggested }
}

/** Only a branch git itself listed may reach a command line: no option or revision tricks. */
async function knownBranch(run: RunGit, target: unknown): Promise<string> {
  const { branches } = await listBranches(run)
  if (typeof target !== 'string' || !branches.some((b) => b.name === target)) {
    throw Object.assign(new Error('Pick a branch from the list.'), { code: 'invalid_params' })
  }
  return target
}

/** The commit where HEAD left the target; refuses branches with no shared history. */
async function mergeBase(run: RunGit, target: string): Promise<string> {
  const base = (await run(['merge-base', target, 'HEAD'])).trim()
  if (!/^[0-9a-f]{7,64}$/.test(base)) {
    throw Object.assign(new Error(`HEAD and ${target} share no history.`), { code: 'not_found' })
  }
  return base
}

export const MAX_COMMITS = 500

/** `git log` with fields split by the unit separator: sha, short sha, author, date, parents, subject. */
export function parseCommits(out: string): MrCommit[] {
  const commits: MrCommit[] = []
  for (const line of out.split(/\r?\n/)) {
    const [sha, short, author, date, parents, ...subject] = line.split('\x1f')
    if (sha && /^[0-9a-f]{40}$/.test(sha)) commits.push({ sha, short, author, date, merge: (parents ?? '').trim().split(' ').filter(Boolean).length > 1, subject: subject.join('\x1f') })
  }
  return commits
}

/** Commits of this branch that are not in the target, newest first, capped at MAX_COMMITS. */
export async function mrCommits(run: RunGit, targetInput: unknown): Promise<{ commits: MrCommit[]; truncated: boolean }> {
  const target = await knownBranch(run, targetInput)
  const base = await mergeBase(run, target)
  const out = await run(['log', `-n${MAX_COMMITS + 1}`, '--format=%H%x1f%h%x1f%an%x1f%aI%x1f%P%x1f%s', `${base}..HEAD`])
  const commits = parseCommits(out)
  return { commits: commits.slice(0, MAX_COMMITS), truncated: commits.length > MAX_COMMITS }
}

/**
 * A run of the branch's own commits becomes the two revisions to diff: the parent of the oldest
 * one and the newest one. Only commits of the branch (not in the target) are accepted.
 */
async function rangeRevs(run: RunGit, base: string, range: unknown): Promise<{ from: string; to: string } | null> {
  if (range === null || range === undefined) return null
  const { from, to } = range as Partial<MrRange>
  if (typeof from !== 'string' || typeof to !== 'string' || !/^[0-9a-f]{40}$/.test(from) || !/^[0-9a-f]{40}$/.test(to)) {
    throw Object.assign(new Error('Pick commits of this branch.'), { code: 'invalid_params' })
  }
  const list = (await run(['rev-list', `${base}..HEAD`])).split(/\r?\n/).filter(Boolean)
  const own = new Set(list)
  if (!own.has(from) || !own.has(to)) throw Object.assign(new Error('That commit is not part of this branch any more. Compare again.'), { code: 'not_found' })
  // The oldest commit starts at the merge base itself: its first parent can lie outside the branch
  // (a merge of the target into it), and taking every commit must give the same files as "all".
  return { from: from === list[list.length - 1] ? base : `${from}^`, to }
}

const DIFF = ['diff', '--no-color', '--relative', '-M']

/** Files this branch changes against `target`; with `includeLocal`, uncommitted work counts too. */
export async function mrSummary(run: RunGit, targetInput: unknown, includeLocalInput: boolean, rangeInput: unknown = null): Promise<MrSummary> {
  const target = await knownBranch(run, targetInput)
  const mergeBaseSha = await mergeBase(run, target)
  const picked = await rangeRevs(run, mergeBaseSha, rangeInput)
  // A chosen run of commits is history only: uncommitted work is not part of it.
  const includeLocal = includeLocalInput && !picked
  const base = picked ? picked.from : mergeBaseSha
  const to = picked ? [picked.to] : includeLocal ? [] : ['HEAD']
  const [status, numstat, localNames, untracked, commits, unpushed, head] = await Promise.all([
    run([...DIFF, '--name-status', '-z', base, ...to]),
    run([...DIFF, '--numstat', '-z', base, ...to]),
    includeLocal ? run([...DIFF, '--name-only', '-z', 'HEAD']) : Promise.resolve(''),
    includeLocal ? run(['ls-files', '--others', '--exclude-standard', '-z']) : Promise.resolve(''),
    run(['rev-list', '--count', `${base}..${picked ? picked.to : 'HEAD'}`]),
    run(['rev-list', '--count', '@{upstream}..HEAD']),
    run(['rev-parse', '--abbrev-ref', 'HEAD'])
  ])
  const counts = parseNumstat(numstat)
  const local = new Set(lines(localNames))
  const files: MrFile[] = parseNameStatus(status).map((f) => {
    const c = counts.get(f.path)
    return {
      path: f.path,
      oldPath: f.oldPath,
      status: f.status,
      additions: c?.additions ?? null,
      deletions: c?.deletions ?? null,
      binary: c ? c.additions === null : false,
      local: local.has(f.path)
    }
  })
  const seen = new Set(files.map((f) => f.path))
  for (const path of lines(untracked)) {
    if (!seen.has(path)) files.push({ path, oldPath: null, status: 'U', additions: null, deletions: null, binary: false, local: true })
  }
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
  /** A git count as a number, or null when the output is not one. */
  const count = (out: string): number | null => (/^\d+$/.test(out.trim()) ? Number(out.trim()) : null)
  const abbrev = head.trim()
  return {
    head: abbrev && abbrev !== 'HEAD' ? abbrev : null,
    target,
    base: mergeBaseSha,
    commits: count(commits) ?? 0,
    unpushed: count(unpushed),
    files: files.slice(0, MAX_MR_FILES),
    truncated: files.length > MAX_MR_FILES
  }
}

/** Makes a path match literally, so git does not read `*` or `:` in it as a pattern. */
const literal = (path: string): string => `:(literal)${path}`

/** Accepts only a relative path that stays inside the repository. */
function cleanPath(path: unknown): string {
  if (typeof path !== 'string' || !path || path.includes('\0') || path.startsWith('/') || path.split('/').includes('..')) {
    throw Object.assign(new Error('A relative file path is required.'), { code: 'invalid_params' })
  }
  return path
}

/** The diff of one file of the preview. Untracked files are shown as entirely new. */
export async function mrDiff(
  run: RunGit,
  targetInput: unknown,
  includeLocal: boolean,
  pathInput: unknown,
  oldPathInput: unknown,
  status: unknown,
  full = false,
  rangeInput: unknown = null
): Promise<MrDiff> {
  const path = cleanPath(pathInput)
  // Whole file: so much context that no unchanged line is left out.
  const context = full ? 1_000_000 : 3
  let out: string
  if (status === 'U') {
    // Exit code 1 just means "there are differences"; the output is all that matters.
    out = await run(['diff', '--no-color', '--no-index', `-U${context}`, '--', '/dev/null', path])
  } else {
    const target = await knownBranch(run, targetInput)
    const mergeBaseSha = await mergeBase(run, target)
    const picked = await rangeRevs(run, mergeBaseSha, rangeInput)
    const base = picked ? picked.from : mergeBaseSha
    const paths = [literal(path)]
    if (status === 'R' && typeof oldPathInput === 'string' && oldPathInput) paths.push(literal(cleanPath(oldPathInput)))
    out = await run([...DIFF, `-U${context}`, base, ...(picked ? [picked.to] : includeLocal ? [] : ['HEAD']), '--', ...paths])
  }
  return out.length > MAX_DIFF_CHARS ? { diff: out.slice(0, MAX_DIFF_CHARS), truncated: true } : { diff: out, truncated: false }
}
