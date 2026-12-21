import { spawn } from 'node:child_process'
import { lstat, mkdir, mkdtemp, open, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { canDiscard } from '../../shared/source-control'
import { convertText } from '../../viewer/encoding/convert'
import { decode } from '../../viewer/encoding/encoding'
import { conflictFile, resolveConflictFile, sourceAction, sourceCommitFiles, sourceDiff, sourceStatus } from './source-control'

test('commit history lists every changed file and loads each patch separately', () => withRepository(async (root) => {
  await writeFile(join(root, 'first.txt'), 'one\n')
  await writeFile(join(root, 'second.txt'), 'two\n')
  await git(root, ['add', '.'])
  await git(root, ['commit', '--quiet', '-m', 'Two files'])
  const hash = (await git(root, ['rev-parse', 'HEAD'])).trim()
  assert.deepEqual((await sourceCommitFiles(root, hash)).files, ['first.txt', 'second.txt'])
  const patch = await sourceDiff(root, { commit: hash, path: 'second.txt' })
  assert.match(patch.text, /two/)
  assert.ok(!/first\.txt/.test(patch.text))
}))

test('merge history lists files changed against the first parent', () => withRepository(async (root) => {
  await writeFile(join(root, 'base.txt'), 'base\n')
  await git(root, ['add', '.'])
  await git(root, ['commit', '--quiet', '-m', 'Base'])
  await git(root, ['checkout', '-q', '-b', 'feature'])
  await writeFile(join(root, 'feature.txt'), 'feature\n')
  await git(root, ['add', '.'])
  await git(root, ['commit', '--quiet', '-m', 'Feature'])
  await git(root, ['checkout', '-q', 'main'])
  await writeFile(join(root, 'main.txt'), 'main\n')
  await git(root, ['add', '.'])
  await git(root, ['commit', '--quiet', '-m', 'Main'])
  await git(root, ['merge', '--no-ff', '-q', 'feature', '-m', 'Merge feature'])
  const hash = (await git(root, ['rev-parse', 'HEAD'])).trim()
  assert.deepEqual((await sourceCommitFiles(root, hash)).files, ['feature.txt'])
  assert.match((await sourceDiff(root, { commit: hash, path: 'feature.txt' })).text, /feature/)
}))
import * as main from '../main'

function git(root: string, args: string[], expectedExit = 0): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn('git', ['-C', root, '-c', 'core.autocrlf=false', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=.git/no-hooks', ...args],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    const decoder = new TextDecoder()
    let output = ''
    let stderr = ''
    child.stdout?.on('data', (bytes) => { output += decoder.decode(bytes, { stream: true }) })
    child.stderr?.on('data', (bytes) => { stderr += new TextDecoder().decode(bytes) })
    child.on('error', reject)
    child.on('close', (code) => code === expectedExit ? resolve(output + decoder.decode()) : reject(new Error(stderr || output)))
  })
}

async function withRepository(run: (root: string) => Promise<void>) {
  const parent = await realpath(tmpdir())
  const root = await mkdtemp(join(parent, 'lev-source-check-'))
  assert.equal(dirname(root), parent)
  try {
    await git(root, ['init', '--initial-branch=main', '--quiet'])
    await git(root, ['config', 'user.name', 'Fixture Author'])
    await git(root, ['config', 'user.email', 'fixture@example.test'])
    await git(root, ['config', 'core.autocrlf', 'false'])
    await run(root)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

const approvedChanges = async (root: string) => (await sourceStatus(root)).changes.filter(canDiscard)
  .map(({ path, index, worktree, oldPath }) => ({ path, index, worktree, oldPath }))

test('discard all works in an untracked-only repository and treats pathspecs literally', () => withRepository(async (root) => {
  const name = 'notes [test].txt'
  await writeFile(join(root, name), 'untracked')
  const changes = await approvedChanges(root)
  assert.equal(changes.length, 1)
  await writeFile(join(root, 'notes t.txt'), 'created after confirmation')
  await sourceAction(root, 'main', { kind: 'discardAll', changes })
  await assert.rejects(() => lstat(join(root, name)), /ENOENT/)
  assert.equal(await readFile(join(root, 'notes t.txt'), 'utf8'), 'created after confirmation')
  await sourceAction(root, 'main', { kind: 'stage' })
  assert.equal((await sourceStatus(root)).changes[0].index, 'A')
  await sourceAction(root, 'main', { kind: 'unstage' })
  assert.equal((await sourceStatus(root)).changes[0].worktree, '?')
  assert.equal(await readFile(join(root, 'notes t.txt'), 'utf8'), 'created after confirmation')
}))

test('a stash with an explicitly empty selection leaves the working tree unchanged', () => withRepository(async (root) => {
  await writeFile(join(root, 'tracked.txt'), 'base\n')
  await git(root, ['add', '.'])
  await git(root, ['commit', '-m', 'Initial file'])
  await writeFile(join(root, 'tracked.txt'), 'do not stash this\n')
  await assert.rejects(() => sourceAction(root, 'main', { kind: 'stash', paths: [] }), /Select at least one file/)
  assert.equal(await readFile(join(root, 'tracked.txt'), 'utf8'), 'do not stash this\n')
  assert.equal((await sourceStatus(root)).stashes.length, 0)
}))

test('discard all restores the index version and refuses a changed confirmation before altering any file', () => withRepository(async (root) => {
  await writeFile(join(root, 'tracked.txt'), 'HEAD\n')
  await writeFile(join(root, '.gitignore'), '*.local\n')
  await git(root, ['add', '.'])
  await git(root, ['commit', '-m', 'Initial files'])
  await writeFile(join(root, 'tracked.txt'), 'index\n')
  await git(root, ['add', 'tracked.txt'])
  await writeFile(join(root, 'tracked.txt'), 'working tree\n')
  await writeFile(join(root, 'scratch.txt'), 'new\n')
  await writeFile(join(root, 'data.local'), 'ignored\n')
  const stale = await approvedChanges(root)
  await git(root, ['add', 'scratch.txt'])
  await assert.rejects(() => sourceAction(root, 'main', { kind: 'discardAll', changes: stale }), /no longer match/)
  assert.equal(await readFile(join(root, 'tracked.txt'), 'utf8'), 'working tree\n')
  await git(root, ['restore', '--staged', '--', 'scratch.txt'])
  await sourceAction(root, 'main', { kind: 'discardAll', changes: await approvedChanges(root) })
  assert.equal(await readFile(join(root, 'tracked.txt'), 'utf8'), 'index\n')
  assert.equal(await git(root, ['show', ':tracked.txt']), 'index\n')
  assert.equal(await readFile(join(root, 'data.local'), 'utf8'), 'ignored\n')
  await assert.rejects(() => lstat(join(root, 'scratch.txt')), /ENOENT/)
}))

test('bulk stage and unstage leave merge conflicts alone, and the editor saves CP932 without losing text', () => withRepository(async (root) => {
  const file = join(root, 'inventory.csv')
  const write = (text: string) => writeFile(file, convertText(text, 'cp932').bytes)
  await write('id,name\n1,①初期\n')
  await git(root, ['add', '.'])
  await git(root, ['commit', '-m', 'Initial file'])
  await git(root, ['switch', '-c', 'incoming'])
  await write('id,name\n1,①新規\n')
  await git(root, ['commit', '-am', 'Incoming inventory'])
  await git(root, ['switch', 'main'])
  await write('id,name\n1,①既存\n')
  await git(root, ['commit', '-am', 'Current inventory'])
  await git(root, ['merge', 'incoming'], 1)
  await writeFile(join(root, 'scratch.txt'), 'staging fixture')
  await sourceAction(root, 'main', { kind: 'stage' })
  let status = await sourceStatus(root)
  assert.equal(status.changes.find((entry) => entry.path === 'inventory.csv')?.conflict, true)
  assert.equal(status.changes.find((entry) => entry.path === 'scratch.txt')?.index, 'A')
  await sourceAction(root, 'main', { kind: 'unstage' })
  status = await sourceStatus(root)
  assert.equal(status.changes.find((entry) => entry.path === 'inventory.csv')?.conflict, true)
  assert.equal(status.changes.find((entry) => entry.path === 'scratch.txt')?.worktree, '?')
  const original = await conflictFile(root, 'inventory.csv')
  assert.match(original.text, /①既存/)
  await assert.rejects(
    () => resolveConflictFile(root, 'main', 'inventory.csv', 'wrong branch check', false, 'stale'),
    /changed on disk/
  )
  await assert.rejects(
    () => resolveConflictFile(root, 'main', 'inventory.csv', 'id,name\n1,😀\n', false, original.revision),
    /cannot represent/
  )
  const content = 'id,name\n1,①新規\n'
  const saved = await resolveConflictFile(root, 'main', 'inventory.csv', content, false, original.revision)
  assert.equal(saved.staged, false)
  assert.notEqual(saved.revision, original.revision)
  const resolved = await resolveConflictFile(root, 'main', 'inventory.csv', content, true, saved.revision)
  assert.equal(resolved.staged, true)
  const handle = await open(file, 'r')
  try {
    const bytes = new Uint8Array((await handle.stat()).size)
    await handle.read(bytes, 0, bytes.length, 0)
    assert.equal(decode(bytes, 'cp932').text, content)
  } finally {
    await handle.close()
  }
  assert.equal((await sourceStatus(root)).changes.some((entry) => entry.conflict), false)
}))

test('source control opens repository-relative files when the explorer is on a subfolder', () => withRepository(async (root) => {
  await mkdir(join(root, 'nested'))
  await writeFile(join(root, 'inventory.csv'), 'sku,title\n')
  await git(root, ['add', 'inventory.csv'])
  await git(root, ['commit', '--quiet', '-m', 'Initial inventory'])
  await writeFile(join(root, 'inventory.csv'), 'sku,title\n1,Book\n')
  const host = mockHost({
    results: {
      'workspace.list': {
        workspaces: [{ id: 'repo', kind: 'folder', name: 'inventory', path: root, branch: null, hostId: null }],
        truncated: false
      },
      'workspace.readContext': { workspaceId: 'repo', branch: 'main', displayName: 'inventory', terminals: [] }
    }
  })
  const calls: string[][] = []
  const worker = await mountWorker({
    ...main,
    default: (orca: Parameters<typeof main.default>[0]) => main.default(orca, async (args) => {
      calls.push(args)
      return { ok: true, result: { opened: true } }
    })
  }, { host })
  try {
    const opened = await worker.request('lev.open', { path: join(root, 'nested') }) as { root: { id: string } }
    const rootId = opened.root.id
    const path = 'inventory.csv'
    await assert.rejects(() => worker.request('lev.edit', { rootId, path }))
    assert.deepEqual(await worker.request('lev.edit', { rootId, path, repositoryRelative: true }), { opened: true })
    assert.deepEqual(await worker.request('lev.editDiff', { rootId, path, side: 'unstaged' }), { opened: true })
    assert.deepEqual(calls, [
      ['file', 'open', '--path', 'inventory.csv', '--worktree', `path:${root}`, '--focus', '--environment', 'local', '--json'],
      ['file', 'diff', '--path', 'inventory.csv', '--worktree', `path:${root}`, '--focus', '--environment', 'local', '--json']
    ])
  } finally {
    await worker.deactivate()
  }
}))
