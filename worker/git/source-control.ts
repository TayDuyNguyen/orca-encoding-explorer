import { spawn } from 'node:child_process'
import { isStaged, isUnstaged, type GitChange, type SourceAction, type SourceDiff, type SourceStatus } from '../../shared/source-control'

const MAX_OUTPUT = 350 * 1024
const busyRepositories = new Set<string>()

function git(root: string, args: string[], options: { diff?: boolean; allowOne?: boolean; input?: string; timeout?: number } = {}) {
  return new Promise<{ text: string; truncated: boolean }>((resolve, reject) => {
    const child = spawn('git', ['--no-pager', '--literal-pathspecs', '-C', root, ...args], {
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

async function pushTarget(repository: string, branch: string | null) {
  if (!branch) return { pushRemote: null, pushRef: null }
  const { text } = await git(repository, ['for-each-ref', '--format=%(upstream:remotename)%00%(upstream:remoteref)', `refs/heads/${branch}`])
  const [remote, ref] = text.trimEnd().split('\0')
  return { pushRemote: remote || null, pushRef: ref || null }
}

export async function sourceStatus(repository: string): Promise<SourceStatus> {
  const state = await readStatus(repository)
  const [remotes, target, history] = await Promise.all([
    git(repository, ['remote']),
    pushTarget(repository, state.branch),
    state.unborn || (state.upstream && state.ahead === 0) ? null
      : git(repository, ['log', '-z', '-n', '30', '--format=%H%x00%s', state.upstream ? '@{upstream}..HEAD' : 'HEAD', '--'])
  ])
  const fields = history?.text.split('\0') ?? []
  const commits: SourceStatus['commits'] = []
  for (let i = 0; i + 1 < fields.length; i += 2) commits.push({ hash: fields[i], subject: fields[i + 1] })
  return { repository, ...state, ...target, remotes: remotes.text.split(/\r?\n/).filter(Boolean), commits }
}

function pathsFor(change: GitChange, code: string): string[] {
  return code === 'R' && change.oldPath ? [change.path, change.oldPath] : [change.path]
}

export async function sourceDiff(repository: string, selection: SourceDiff) {
  const flags = ['--no-ext-diff', '--no-textconv', '--no-color', '--submodule=short', '--ignore-submodules=none']
  if ('commit' in selection) {
    if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(selection.commit)) throw new Error('Invalid commit.')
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
      case 'commit':
        if (typeof action.message !== 'string' || !action.message.trim() || action.message.includes('\0')) {
          throw new Error('Enter a commit message.')
        }
        await git(repository, ['commit', '-F', '-'], { input: action.message, timeout: 120_000 })
        break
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
      default:
        throw new Error('Unknown Git action.')
    }
  } finally {
    busyRepositories.delete(repository)
  }
}
