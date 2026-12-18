import { assert, test } from 'orca/testing'
import { MAX_DIFF_CHARS, listBranches, mrDiff, mrSummary, parseBranches, parseCommits, parseNameStatus, parseNumstat, suggestTarget, type RunGit } from './merge-request'

test('mr: branches, without the remote HEAD pointer', () => {
  const out = 'main\trefs/heads/main\norigin/main\trefs/remotes/origin/main\norigin\trefs/remotes/origin/HEAD\n'
  assert.deepEqual(parseBranches(out), [
    { name: 'main', remote: false },
    { name: 'origin/main', remote: true }
  ])
})

test('mr: the usual target branch is suggested, never the current one', () => {
  const b = (name: string) => ({ name, remote: false })
  assert.equal(suggestTarget([b('feature'), b('origin/main'), b('main')], 'feature'), 'origin/main')
  assert.equal(suggestTarget([b('main'), b('develop')], 'main'), 'develop')
  assert.equal(suggestTarget([b('x'), b('y')], 'x'), 'y')
  assert.equal(suggestTarget([b('only')], 'only'), null)
})

test('mr: name-status with renames', () => {
  const out = 'M\0a.txt\0A\0dir/new.ts\0D\0gone.md\0R087\0old.ts\0renamed.ts\0'
  assert.deepEqual(parseNameStatus(out), [
    { status: 'M', path: 'a.txt', oldPath: null },
    { status: 'A', path: 'dir/new.ts', oldPath: null },
    { status: 'D', path: 'gone.md', oldPath: null },
    { status: 'R', path: 'renamed.ts', oldPath: 'old.ts' }
  ])
})

test('mr: numstat with renames and binary files', () => {
  const out = '3\t1\ta.txt\0-\t-\timg.png\0'+'5\t0\t\0old.ts\0renamed.ts\0'
  const c = parseNumstat(out)
  assert.deepEqual(c.get('a.txt'), { additions: 3, deletions: 1 })
  assert.deepEqual(c.get('img.png'), { additions: null, deletions: null })
  assert.deepEqual(c.get('renamed.ts'), { additions: 5, deletions: 0 })
})

// A fake git: answers by the sub-command, records what it was asked.
function fakeGit(answers: Record<string, string>, log: string[][] = []): RunGit {
  return async (args) => {
    log.push(args)
    const key = args[0] === 'diff' ? `diff ${args.find((a) => a.startsWith('--name-') || a === '--numstat') ?? ''}`.trim() : args.slice(0, 2).join(' ')
    return answers[key] ?? ''
  }
}

const REFS = 'feature\trefs/heads/feature\nmain\trefs/heads/main\n'

test('mr: summary merges status, counts, local and untracked files', async () => {
  const run = fakeGit({
    'rev-parse --is-inside-work-tree': 'true\n',
    'for-each-ref --sort=-committerdate': REFS,
    'rev-parse --abbrev-ref': 'feature\n',
    'merge-base main': 'abcdef1234567\n',
    'diff --name-status': 'M\0src/a.ts\0A\0src/b.ts\0',
    'diff --numstat': '2\t1\tsrc/a.ts\0-\t-\tsrc/b.ts\0',
    'diff --name-only': 'src/a.ts\0',
    'ls-files --others': 'notes.txt\0',
    'rev-list --count': '4\n'
  })
  const s = await mrSummary(run, 'main', true)
  assert.equal(s.head, 'feature')
  assert.equal(s.commits, 4)
  assert.deepEqual(s.files.map((f) => [f.path, f.status, f.local, f.binary]), [
    ['notes.txt', 'U', true, false],
    ['src/a.ts', 'M', true, false],
    ['src/b.ts', 'A', false, true]
  ])
})

test('mr: only listed branches reach git, and committed-only mode compares with HEAD', async () => {
  const log: string[][] = []
  const run = fakeGit(
    { 'rev-parse --is-inside-work-tree': 'true\n', 'for-each-ref --sort=-committerdate': REFS, 'rev-parse --abbrev-ref': 'feature\n', 'merge-base main': 'abcdef1234567\n' },
    log
  )
  await assert.rejects(() => mrSummary(run, '--output=/tmp/x', true))
  await mrSummary(run, 'main', false)
  const diffs = log.filter((a) => a[0] === 'diff')
  assert.ok(diffs.length > 0 && diffs.every((a) => a.includes('HEAD')))
})

test('mr: a file diff names its paths literally and refuses paths outside the folder', async () => {
  const log: string[][] = []
  const run = fakeGit(
    { 'rev-parse --is-inside-work-tree': 'true\n', 'for-each-ref --sort=-committerdate': REFS, 'rev-parse --abbrev-ref': 'feature\n', 'merge-base main': 'abcdef1234567\n', diff: '@@ -1 +1 @@\n-a\n+b\n' },
    log
  )
  const out = await mrDiff(run, 'main', true, 'src/a*.ts', null, 'M')
  assert.equal(out.truncated, false)
  assert.ok(log.some((a) => a.includes(':(literal)src/a*.ts')))
  await assert.rejects(() => mrDiff(run, 'main', true, '../secret', null, 'M'))
  await assert.rejects(() => mrDiff(run, 'main', true, '/etc/passwd', null, 'M'))
  const big = await mrDiff(fakeGit({ diff: 'x'.repeat(MAX_DIFF_CHARS + 5) }), 'main', true, 'a.txt', null, 'U')
  assert.equal(big.truncated, true)
})

test('mr: outside a repository there is nothing to compare', async () => {
  assert.equal((await listBranches(fakeGit({}))).repo, false)
})

test('mr: the suggested target is the nearest usual branch, not just origin/main', async () => {
  const refs = 'feature\trefs/heads/feature\norigin/main\trefs/remotes/origin/main\norigin/develop\trefs/remotes/origin/develop\n'
  const run: RunGit = async (args) => {
    if (args[0] === 'rev-parse' && args[1] === '--is-inside-work-tree') return 'true\n'
    if (args[0] === 'for-each-ref') return refs
    if (args[0] === 'rev-parse') return 'feature\n'
    if (args[0] === 'symbolic-ref') return 'origin/main\n'
    if (args[0] === 'rev-list') return args[2].startsWith('origin/develop') ? '8\n' : '1508\n'
    return ''
  }
  assert.equal((await listBranches(run)).suggested, 'origin/develop')
})

const A = 'a'.repeat(40)
const B = 'b'.repeat(40)

test('mr: commits of the branch are parsed from git log', () => {
  const out = `${A}\x1faaaaaaa\x1fTay\x1f2026-12-17T10:00:00+07:00\x1f${B}\x1ffix: keep data\x1fconsistent\n${B}\x1fbbbbbbb\x1fNam\x1f2026-12-16T09:00:00+07:00\x1f${A} ${B}\x1fMerge develop\nnot a commit\n`
  const commits = parseCommits(out)
  assert.equal(commits.length, 2)
  assert.deepEqual(commits[0], { sha: A, short: 'aaaaaaa', author: 'Tay', date: '2026-12-17T10:00:00+07:00', merge: false, subject: 'fix: keep data\x1fconsistent' })
  assert.equal(commits[1].merge, true)
})

test('mr: a chosen run of commits diffs from the oldest commit\'s parent, and only branch commits are accepted', async () => {
  const log: string[][] = []
  const run: RunGit = async (args) => {
    log.push(args)
    if (args[0] === 'rev-parse' && args[1] === '--is-inside-work-tree') return 'true\n'
    if (args[0] === 'for-each-ref') return REFS
    if (args[0] === 'rev-parse') return 'feature\n'
    if (args[0] === 'merge-base') return 'c'.repeat(40) + '\n'
    if (args[0] === 'rev-list' && args[1] !== '--count') return `${A}\n${B}\n`
    if (args[0] === 'rev-list') return '2\n'
    return ''
  }
  const s = await mrSummary(run, 'main', true, { from: B, to: A })
  assert.equal(s.commits, 2)
  const diff = log.find((a) => a[0] === 'diff' && a.includes('--name-status'))!
  // B is the oldest commit of the branch: the run starts at the merge base itself.
  assert.ok(diff.includes('c'.repeat(40)) && diff.includes(A))
  log.length = 0
  await mrSummary(run, 'main', true, { from: A, to: A })
  assert.ok(log.find((a) => a[0] === 'diff' && a.includes('--name-status'))!.includes(`${A}^`))
  // Uncommitted work is not part of a run of commits.
  assert.equal(log.some((a) => a[0] === 'ls-files'), false)
  await assert.rejects(() => mrSummary(run, 'main', true, { from: 'd'.repeat(40), to: A }))
  await assert.rejects(() => mrSummary(run, 'main', true, { from: '--output=x', to: A }))
  const d = await mrDiff(run, 'main', true, 'a.ts', null, 'M', false, { from: B, to: A })
  assert.equal(d.truncated, false)
})
