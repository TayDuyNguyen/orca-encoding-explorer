import { spawn } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { isAbsolute, relative, resolve as resolvePath } from 'node:path'
import { commitUrlBase, isStaged, isUnstaged, parseBlame, type BlameLine, type GitChange, type GitStash, type SourceAction, type SourceCommit, type SourceDiff, type SourceStatus } from '../../shared/source-control'

const MAX_OUTPUT = 350 * 1024
const busyRepositories = new Set<string>()

function git(root: string, args: string[], options: { diff?: boolean; allowOne?: boolean; input?: string; timeout?: number; literalPathspecs?: boolean } = {}) {
  return new Promise<{ text: string; truncated: boolean }>((resolve, reject) => {
    // `--literal-pathspecs` protects explicit paths, but it stops `stash push -u/--all` from clearing
    // untracked/ignored files; callers that pass their own `:(literal)` pathspecs opt out of it.
    const base = ['--no-pager', ...(options.literalPathspecs === false ? [] : ['--literal-pathspecs']), '-C', root]
    const child = spawn('git', [...base, ...args], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }
    })
    const decoder = new TextDecoder()
    const errorDecoder = new TextDecoder()
    let output = ''
    let size = 0
    let truncated = false
    let timedOut = false
    let error = ''
    const timer = setTimeout(() => {
      timedOut = true
      child.kill()
    }, options.timeout ?? 20_000)
    child.stdin?.on('error', () => { /* Git may exit before it consumes stdin. */ })
    child.stdin?.end(options.input ?? '')
    child.stdout?.on('data', (chunk) => {
      const available = MAX_OUTPUT - size
      if (chunk.length > available) truncated = true
      const part = chunk.subarray(0, available)
      output += decoder.decode(part, { stream: true })
      size += part.length
    })
    child.stderr?.on('data', (chunk) => {
      if (error.length < 4000) error += errorDecoder.decode(chunk, { stream: true }).slice(0, 4000 - error.length)
    })
    child.on('error', reject)
    child.on('close', (code) => {
      clearTimeout(timer)
      if (timedOut) reject(new Error('Git timed out. Refresh to check the current state.'))
      else if (code !== 0 && !(options.allowOne && code === 1)) {
        error += errorDecoder.decode()
        reject(new Error(error.trim() || `Git ${args[0]} failed (exit ${code}).`))
      } else if (truncated && !options.diff) reject(new Error('Git returned too many changes to display.'))
      else resolve({ text: output + decoder.decode(), truncated })
    })
  })
}

export async function repositoryOf(root: string): Promise<string> {
  const top = await git(root, ['rev-parse', '--show-toplevel'])
  return top.text.replace(/\r?\n$/, '')
}

const STATUS = ['--no-optional-locks', 'status', '--porcelain=v2', '-z', '--branch', '--ahead-behind', '--untracked-files=all', '--ignore-submodules=none']

async function readStatus(repository: string) {
  const { text } = await git(repository, STATUS)
  const headers = new Map<string, string>()
  const changes: GitChange[] = []
  const entries = text.split('\0')
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i]
    if (entry.startsWith('# ')) {
      const split = entry.indexOf(' ', 2)
      headers.set(entry.slice(2, split), entry.slice(split + 1))
    } else if (entry.startsWith('? ')) {
      changes.push({ path: entry.slice(2), oldPath: null, index: ' ', worktree: '?', conflict: false })
    } else if (/^[12u] /.test(entry)) {
      const fields = entry.split(' ')
      const kind = fields[0]
      const path = fields.slice(kind === '1' ? 8 : kind === '2' ? 9 : 10).join(' ')
      const [index, worktree] = fields[1].replaceAll('.', ' ')
      changes.push({ path, oldPath: kind === '2' ? entries[++i] : null, index, worktree, conflict: kind === 'u' })
    }
  }
  const head = headers.get('branch.head')
  const [ahead, behind] = (headers.get('branch.ab') ?? '+0 -0').split(' ').map((n) => Math.abs(Number(n)))
  return {
    changes, ahead, behind,
    branch: head && head !== '(detached)' ? head : null,
    unborn: headers.get('branch.oid') === '(initial)',
    upstream: headers.get('branch.upstream') ?? null
  }
}

/** `git log --format=%H%x00%s -z`: a full hash and its subject per commit. */
export function parseCommitList(text: string): Array<{ hash: string; subject: string }> {
  const fields = text.split('\0')
  const commits: Array<{ hash: string; subject: string }> = []
  for (let i = 0; i + 1 < fields.length; i += 2) {
    if (/^[0-9a-f]{40}$/.test(fields[i]) || /^[0-9a-f]{64}$/.test(fields[i])) commits.push({ hash: fields[i], subject: fields[i + 1] })
  }
  return commits
}
const HASH = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/
const HISTORY_LIMIT = 200

export function parseSourceHistory(text: string): SourceCommit[] {
  const fields = text.split('\0')
  const result: SourceCommit[] = []
  for (let index = 0; index + 6 < fields.length; index += 6) {
    const [hash, parents, author, date, refs, subject] = fields.slice(index, index + 6)
    if (HASH.test(hash)) result.push({ hash, author, date, refs, subject, parents: parents.split(' ').filter((parent) => HASH.test(parent)) })
  }
  return result
}

export async function sourceHistory(repository: string, ref: string | undefined): Promise<{ commits: SourceCommit[]; truncated: boolean }> {
  let revisions = ['--branches', '--remotes']
  if (ref !== undefined) {
    if (typeof ref !== 'string' || !/^refs\/(?:heads|remotes)\//.test(ref)) throw new Error('Choose a local or remote branch.')
    const { text } = await git(repository, ['show-ref', '--verify', '--hash', '--', ref])
    const hash = text.trim()
    if (!HASH.test(hash)) throw new Error('This branch is no longer available.')
    revisions = [hash]
  } else {
    const { text } = await git(repository, ['rev-parse', '--verify', '--quiet', 'HEAD'], { allowOne: true })
    if (HASH.test(text.trim())) revisions.push(text.trim())
  }
  const result = await git(repository, ['log', '-z', '--topo-order', '-n', String(HISTORY_LIMIT + 1),
    '--format=%H%x00%P%x00%an%x00%aI%x00%D%x00%s', ...revisions, '--'], { diff: true })
  const commits = parseSourceHistory(result.text)
  return { commits: commits.slice(0, HISTORY_LIMIT), truncated: result.truncated || commits.length > HISTORY_LIMIT }
}

/** The columns of a stash list record: selector, commit hash, relative date, recorded subject. */
export const STASH_LIST = ['stash', 'list', '-z', '--format=%gd%x1f%H%x1f%cr%x1f%gs']

/**
 * Parses `git stash list` with the STASH_LIST format: the selector (`stash@{N}`), the stash commit
 * hash, a relative date and the subject ("WIP on branch: …" / "On branch: message"), one per record.
 */
export function parseStashList(text: string): GitStash[] {
  const stashes: GitStash[] = []
  for (const record of text.split('\0')) {
    if (!record) continue
    const [selector, hash = '', date = '', subject = ''] = record.split('\x1f')
    const at = /^stash@\{(\d+)\}$/.exec(selector ?? '')
    if (!at) continue
    const on = /^(?:WIP on|On) ([^:]+):/.exec(subject)
    stashes.push({ index: Number(at[1]), hash, message: subject, branch: on ? on[1] : null, date })
  }
  return stashes
}

async function pushTarget(repository: string, branch: string | null) {
  if (!branch) return { pushRemote: null, pushRef: null }
  const { text } = await git(repository, ['for-each-ref', '--format=%(upstream:remotename)%00%(upstream:remoteref)', `refs/heads/${branch}`])
  const [remote, ref] = text.trimEnd().split('\0')
  return { pushRemote: remote || null, pushRef: ref || null }
}

export async function sourceStatus(repository: string): Promise<SourceStatus> {
  const state = await readStatus(repository)
  const [remotes, target, history, incoming, stashList] = await Promise.all([
    git(repository, ['remote']),
    pushTarget(repository, state.branch),
    state.unborn || (state.upstream && state.ahead === 0) ? null
      : git(repository, ['log', '-z', '-n', '30', '--format=%H%x00%s', state.upstream ? '@{upstream}..HEAD' : 'HEAD', '--']),
    state.upstream && state.behind > 0
      ? git(repository, ['log', '-z', '-n', '30', '--format=%H%x00%s', 'HEAD..@{upstream}', '--'])
      : null,
    git(repository, STASH_LIST)
  ])
  return {
    repository, ...state, ...target,
    remotes: remotes.text.split(/\r?\n/).filter(Boolean),
    commits: history ? parseCommitList(history.text) : [],
    incoming: incoming ? parseCommitList(incoming.text) : [],
    stashes: parseStashList(stashList.text)
  }
}

function pathsFor(change: GitChange, code: string): string[] {
  return code === 'R' && change.oldPath ? [change.path, change.oldPath] : [change.path]
}

/** The absolute path of a repository-relative file, refusing anything that escapes the repository. */
function repoFile(repository: string, path: unknown): string {
  if (typeof path !== 'string' || !path || path.includes('\0') || isAbsolute(path) || path.split(/[\\/]/).includes('..')) {
    throw new Error('A relative file path is required.')
  }
  const full = resolvePath(repository, path)
  const rel = relative(repository, full)
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) throw new Error('The file is outside the repository.')
  return full
}

/** The working-tree text of a file that is currently in conflict (so markers are present to resolve). */
export async function conflictFile(repository: string, path: string): Promise<{ text: string }> {
  const { changes } = await readStatus(repository)
  if (!changes.some((change) => change.path === path && change.conflict)) {
    throw new Error('This file is no longer in conflict. Refresh and try again.')
  }
  const text = await readFile(repoFile(repository, path), 'utf8')
  if (text.length > MAX_OUTPUT * 4) throw new Error('This file is too large to resolve here. Edit it in Orca instead.')
  return { text }
}

/**
 * Writes the merged content back to a conflicted file. With `stage`, the file is added so Git marks
 * it resolved; the caller passes the content it built from the user's per-hunk choices.
 */
export async function resolveConflictFile(repository: string, branch: string | null, path: string, content: unknown, stage: boolean): Promise<{ staged: boolean }> {
  if (typeof content !== 'string') throw new Error('Nothing to save.')
  if (content.length > MAX_OUTPUT * 4) throw new Error('The resolved file is too large to save here.')
  const { changes } = await readStatus(repository)
  if (!changes.some((change) => change.path === path && change.conflict)) {
    throw new Error('This file is no longer in conflict. Refresh and try again.')
  }
  if (stage && /^(?:<{7}|>{7})(?: |$)/m.test(content)) throw new Error('Resolve every conflict block before staging.')
  await writeFile(repoFile(repository, path), content)
  if (stage) await sourceAction(repository, branch, { kind: 'stage', path })
  return { staged: stage }
}

export async function sourceDiff(repository: string, selection: SourceDiff) {
  const flags = ['--no-ext-diff', '--no-textconv', '--no-color', '--submodule=short', '--ignore-submodules=none']
  if ('stash' in selection) {
    const entry = await checkedStash(repository, selection.stash, selection.hash)
    return git(repository, ['stash', 'show', '--patch', '--include-untracked', ...flags, entry.hash], { diff: true })
  }
  if ('commit' in selection) {
    if (!HASH.test(selection.commit)) throw new Error('Invalid commit.')
    return git(repository, ['show', ...flags, '--format=fuller', '--first-parent', '--diff-merges=first-parent', selection.commit, '--'], { diff: true })
  }
  if (selection.side !== 'staged' && selection.side !== 'unstaged') throw new Error('Invalid diff selection.')
  const staged = selection.side === 'staged'
  const { changes } = await readStatus(repository)
  const change = changes.find((entry) => entry.path === selection.path && (staged ? isStaged(entry) : isUnstaged(entry)))
  if (!change) throw new Error('This change is no longer in the list. Refresh and try again.')
  if (!staged && change.worktree === '?') {
    return git(repository, ['diff', '--no-index', ...flags, '--', '/dev/null', change.path], { diff: true, allowOne: true })
  }
  const paths = pathsFor(change, staged ? change.index : change.worktree)
  return git(repository, ['diff', ...flags, ...(staged ? ['--cached'] : []), '--', ...paths], { diff: true })
}

/** Writes a stash's full diff to a `.patch` file at the repository root and returns its path. */
export async function exportStashPatch(repository: string, index: number, hash?: string): Promise<{ path: string }> {
  const stash = await checkedStash(repository, index, hash)
  const { text, truncated } = await git(repository, ['stash', 'show', '-p', '--binary', '--no-color', '--no-ext-diff',
    '--no-textconv', '--include-untracked', stash.hash], { diff: true })
  if (truncated) throw new Error('The stash patch exceeds the export limit.')
  const base = (stash.message || `stash-${index}`).replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || `stash-${index}`
  const full = repoFile(repository, `${base}.patch`)
  await writeFile(full, text, { flag: 'wx' })
  return { path: full }
}

/**
 * Blame for a whole file: one entry per line (who last touched it, when and in which commit), plus
 * the base of a commit URL built from the repository's remote so the panel can link to each commit.
 */
export async function blameFile(repository: string, relPath: string): Promise<{ lines: BlameLine[]; webBase: string | null }> {
  repoFile(repository, relPath)
  const path = relPath.replace(/\\/g, '/')
  const { text } = await git(repository, ['blame', '--line-porcelain', '--', path], { diff: true, timeout: 60_000 })
  const lines = parseBlame(text)
  let webBase: string | null = null
  try {
    webBase = commitUrlBase((await git(repository, ['remote', 'get-url', 'origin'])).text.trim())
  } catch {
    try {
      const first = (await git(repository, ['remote'])).text.split('\n').map((s) => s.trim()).filter(Boolean)[0]
      if (first) webBase = commitUrlBase((await git(repository, ['remote', 'get-url', first])).text.trim())
    } catch { /* no remote configured: links stay off */ }
  }
  return { lines, webBase }
}

/** The commit history of a single line: `git log -L n,n:file`, newest first (capped). */
export async function lineHistory(repository: string, relPath: string, line: unknown): Promise<{ text: string }> {
  repoFile(repository, relPath)
  if (typeof line !== 'number' || !Number.isInteger(line) || line < 1) throw new Error('Pick a line to trace.')
  const path = relPath.replace(/\\/g, '/')
  const { text } = await git(repository, ['log', '--no-color', '-L', `${line},${line}:${path}`, '-n', '30'], { diff: true, timeout: 60_000 })
  return { text }
}

/** A non-negative integer stash index, rebuilt into a safe `stash@{N}` selector. */
function stashRef(index: unknown): string {
  if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index > 1000) throw new Error('Pick a stash from the list.')
  return `stash@{${index}}`
}

async function checkedStash(repository: string, index: number, hash?: string): Promise<GitStash> {
  stashRef(index)
  const stash = parseStashList((await git(repository, STASH_LIST)).text).find((entry) => entry.index === index)
  if (!stash || (hash !== undefined && hash !== stash.hash)) {
    throw new Error('The stash list changed. Refresh and try again.')
  }
  return stash
}

export async function sourceAction(repository: string, branch: string | null, action: SourceAction): Promise<void> {
  if (busyRepositories.has(repository)) throw new Error('Another Git action is running in this repository.')
  busyRepositories.add(repository)
  try {
    const state = await readStatus(repository)
    if (state.branch !== branch) throw new Error('The checked-out branch changed. Refresh and try again.')
    switch (action.kind) {
      case 'stage':
      case 'unstage': {
        const stage = action.kind === 'stage'
        let paths = ['.']
        if (action.path !== undefined) {
          const entry = state.changes.find((change) => change.path === action.path && (stage ? isUnstaged(change) : isStaged(change)))
          if (!entry) throw new Error('This change is no longer in the list. Refresh and try again.')
          paths = pathsFor(entry, stage ? entry.worktree : entry.index)
        }
        const args = stage ? ['add', '-A'] : state.unborn ? ['rm', '-r', '--cached', '-f', '--ignore-unmatch'] : ['restore', '--staged']
        await git(repository, [...args, '--', ...paths])
        break
      }
      case 'discard': {
        if (action.path === undefined) {
          // Every tracked change in the working tree, back to the index. Untracked files are left alone.
          await git(repository, ['restore', '--worktree', '--', '.'])
          break
        }
        const entry = state.changes.find((change) => change.path === action.path && isUnstaged(change) && !change.conflict)
        if (!entry) throw new Error('This change is no longer in the list. Refresh and try again.')
        if (entry.worktree === '?') await git(repository, ['clean', '-f', '--', entry.path])
        else await git(repository, ['restore', '--worktree', '--', ...pathsFor(entry, entry.worktree)])
        break
      }
      case 'resolve': {
        const entry = state.changes.find((change) => change.path === action.path && change.conflict)
        if (!entry) throw new Error('This conflict is no longer in the list. Refresh and try again.')
        if (action.side !== 'ours' && action.side !== 'theirs') throw new Error('Choose a side to keep.')
        await git(repository, ['checkout', `--${action.side}`, '--', entry.path])
        await git(repository, ['add', '--', entry.path])
        break
      }
      case 'commit': {
        if (typeof action.message !== 'string' || !action.message.trim() || action.message.includes('\0')) {
          throw new Error('Enter a commit message.')
        }
        if (action.amend && state.unborn) throw new Error('There is no commit to amend yet.')
        if (state.changes.some((change) => change.conflict)) throw new Error('Resolve the conflicts before committing.')
        const amend = action.amend ? ['--amend'] : []
        await git(repository, ['commit', ...amend, '-F', '-'], { input: action.message, timeout: 120_000 })
        break
      }
      case 'push': {
        if (!branch || state.unborn) throw new Error('Check out a branch with a commit before pushing.')
        const { pushRemote, pushRef } = await pushTarget(repository, branch)
        const remotes = (await git(repository, ['remote'])).text.split(/\r?\n/).filter(Boolean)
        const ref = pushRef ?? `refs/heads/${branch}`
        if (!remotes.includes(action.remote) || (pushRemote && pushRemote !== action.remote) || action.ref !== ref) {
          throw new Error('The push destination changed. Refresh and try again.')
        }
        await git(repository, ['-c', 'push.followTags=false', 'push', ...(pushRemote ? [] : ['--set-upstream']),
          '--', action.remote, `refs/heads/${branch}:${ref}`], { timeout: 120_000 })
        break
      }
      case 'fetch': {
        const remotes = (await git(repository, ['remote'])).text.split(/\r?\n/).filter(Boolean)
        if (!remotes.includes(action.remote)) throw new Error('The remote changed. Refresh and try again.')
        await git(repository, ['fetch', '--prune', '--', action.remote], { timeout: 120_000 })
        break
      }
      case 'pull': {
        if (!state.upstream) throw new Error('This branch has no upstream to pull from.')
        if (state.changes.some((change) => change.conflict)) throw new Error('Resolve the conflicts before pulling.')
        // Fast-forward only: a pull never creates a merge commit or leaves the tree half-merged.
        await git(repository, ['pull', '--ff-only'], { timeout: 120_000 })
        break
      }
      case 'stash': {
        if (action.message !== undefined && (typeof action.message !== 'string' || action.message.includes('\0'))) {
          throw new Error('The stash message is not valid.')
        }
        const message = action.message?.trim() ? ['-m', action.message.trim()] : []
        // --staged ignores the untracked/ignored/keep-index flags, so it is its own scope.
        const scope = action.stagedOnly
          ? ['--staged']
          : [
              ...(action.includeIgnored ? ['--all'] : action.includeUntracked ? ['--include-untracked'] : []),
              ...(action.keepStaged ? ['--keep-index'] : [])
            ]
        const paths: string[] = []
        if (!action.stagedOnly && Array.isArray(action.paths) && action.paths.length) {
          const known = new Set(state.changes.map((c) => c.path))
          for (const p of action.paths) {
            if (typeof p !== 'string' || !known.has(p)) throw new Error('A selected file is no longer in the list. Refresh and try again.')
            paths.push(p)
          }
        }
        const spec = paths.length ? ['--', ...paths.map((p) => `:(literal)${p}`)] : []
        const { text } = await git(repository, ['stash', 'push', ...scope, ...message, ...spec], { literalPathspecs: false })
        if (/no local changes to save/i.test(text)) throw new Error('There is nothing to stash.')
        break
      }
      case 'stashApply': {
        const ref = stashRef(action.index)
        const stash = await checkedStash(repository, action.index, action.hash)
        await git(repository, ['stash', action.pop ? 'pop' : 'apply', ...(action.withIndex ? ['--index'] : []),
          action.pop ? ref : stash.hash], { timeout: 120_000 })
        break
      }
      case 'stashRename': {
        const target = await checkedStash(repository, action.index, action.hash)
        const message = typeof action.message === 'string' ? action.message.trim() : ''
        if (!message || message.includes('\0')) throw new Error('Enter a stash message.')
        // Git has no rename. Drop the entry first (its commit stays reachable), then store that same
        // commit under the new message: it lands on top as stash@{0}. Storing before dropping would be
        // a no-op when renaming stash@{0}, because refs/stash already points at that commit.
        await git(repository, ['stash', 'drop', stashRef(action.index)])
        await git(repository, ['stash', 'store', '-m', message, target.hash])
        break
      }
      case 'stashDrop': {
        const ref = stashRef(action.index)
        await checkedStash(repository, action.index, action.hash)
        await git(repository, ['stash', 'drop', ref])
        break
      }
      case 'stashClear': {
        if (action.hashes !== undefined) {
          const hashes = parseStashList((await git(repository, STASH_LIST)).text).map((stash) => stash.hash)
          if (hashes.length !== action.hashes.length || hashes.some((hash, index) => hash !== action.hashes?.[index])) {
            throw new Error('The stash list changed. Refresh and try again.')
          }
        }
        await git(repository, ['stash', 'clear'])
        break
      }
      case 'stashBranch': {
        const ref = stashRef(action.index)
        await checkedStash(repository, action.index, action.hash)
        const name = typeof action.name === 'string' ? action.name.trim() : ''
        // Git itself rejects bad branch names; this keeps options and odd characters out of the argv.
        if (!name || name.startsWith('-') || /[\s~^:?*[\\\0]/.test(name)) throw new Error('Enter a valid branch name.')
        await git(repository, ['stash', 'branch', name, ref], { timeout: 120_000 })
        break
      }
      case 'abort': {
        // Abort whichever operation left the conflict: a merge, a rebase, or a cherry-pick.
        const inMerge = (await git(repository, ['rev-parse', '--verify', '--quiet', 'MERGE_HEAD'], { allowOne: true })).text.trim()
        const inRebase = (await git(repository, ['rev-parse', '--verify', '--quiet', 'REBASE_HEAD'], { allowOne: true })).text.trim()
        if (inMerge) await git(repository, ['merge', '--abort'], { timeout: 60_000 })
        else if (inRebase) await git(repository, ['rebase', '--abort'], { timeout: 60_000 })
        else await git(repository, ['cherry-pick', '--abort'], { timeout: 60_000 })
        break
      }
      default:
        throw new Error('Unknown Git action.')
    }
  } finally {
    busyRepositories.delete(repository)
  }
}
