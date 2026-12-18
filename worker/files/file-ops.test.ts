import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, test } from 'orca/testing'
import { checkName, copyName, fileOp, RECYCLE_SCRIPT } from './file-ops'
import { listDir } from '../main'

async function withRoot(run: (root: string) => Promise<void>): Promise<void> {
  const root = await mkdtemp(join(tmpdir(), 'lev-ops-'))
  try {
    await mkdir(join(root, 'src'))
    await writeFile(join(root, 'src', 'a.txt'), 'A')
    await run(root)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

const names = async (root: string, rel: string): Promise<string[]> =>
  (await listDir(root, rel)).entries.map((e) => e.name).sort()

async function refused(run: () => Promise<unknown>, code: string): Promise<void> {
  try {
    await run()
  } catch (err) {
    assert.equal((err as { code?: string }).code, code)
    return
  }
  assert.fail(`expected a ${code} refusal`)
}

test('fileops: names are one safe segment', async () => {
  assert.equal(checkName('  new.txt '), 'new.txt')
  for (const bad of ['', ' ', '.', '..', 'a/b', 'a\\b', 'a:b', 'what?', 'end.', 'CON', 'nul.txt']) {
    await refused(async () => checkName(bad), 'invalid_params')
  }
})

test('fileops: copy names', () => {
  assert.equal(copyName('report.csv', false, 1), 'report copy.csv')
  assert.equal(copyName('report.csv', false, 2), 'report copy 2.csv')
  assert.equal(copyName('.env', false, 1), '.env copy')
  assert.equal(copyName('src.v2', true, 1), 'src.v2 copy')
})

test('fileops: new file and folder, never over an existing one', () =>
  withRoot(async (root) => {
    assert.deepEqual(await fileOp(root, 'newFile', 'src', 'b.txt'), { path: 'src/b.txt' })
    assert.deepEqual(await fileOp(root, 'newFolder', '', 'docs'), { path: 'docs' })
    assert.deepEqual(await names(root, 'src'), ['a.txt', 'b.txt'])
    assert.deepEqual(await names(root, ''), ['docs', 'src'])
    await refused(() => fileOp(root, 'newFile', 'src', 'a.txt'), 'exists')
    await refused(() => fileOp(root, 'newFolder', '', 'src'), 'exists')
    await refused(() => fileOp(root, 'newFile', '../', 'x.txt'), 'invalid_params')
    await refused(() => fileOp(root, 'newFile', 'missing', 'x.txt'), 'invalid_params')
  }))

test('fileops: rename, case-only rename, no overwrite', () =>
  withRoot(async (root) => {
    await writeFile(join(root, 'src', 'b.txt'), 'B')
    await refused(() => fileOp(root, 'rename', 'src/a.txt', 'b.txt'), 'exists')
    assert.deepEqual(await fileOp(root, 'rename', 'src/a.txt', 'c.txt'), { path: 'src/c.txt' })
    assert.deepEqual(await fileOp(root, 'rename', 'src/c.txt', 'C.txt'), { path: 'src/C.txt' })
    assert.deepEqual(await names(root, 'src'), ['C.txt', 'b.txt'])
    assert.deepEqual(await fileOp(root, 'rename', 'src', 'lib'), { path: 'lib' })
    await refused(() => fileOp(root, 'rename', 'src/gone.txt', 'x.txt'), 'invalid_params')
    await refused(() => fileOp(root, 'rename', '', 'x'), 'invalid_params')
    await refused(() => fileOp(root, 'rename', 'lib/../lib/b.txt', 'x'), 'invalid_params')
  }))

test('fileops: rejects Windows path aliases in file and folder operations', async () => {
  if (process.platform !== 'win32') return
  await withRoot(async (root) => {
    await refused(() => fileOp(root, 'rename', 'src/..\\src\\a.txt', 'b.txt'), 'invalid_params')
    await refused(() => fileOp(root, 'newFile', 'src\\..', 'b.txt'), 'invalid_params')
    await refused(() => fileOp(root, 'rename', 'src/a.txt.', 'b.txt'), 'invalid_params')
    assert.deepEqual(await names(root, 'src'), ['a.txt'])
  })
})

test('fileops: case-only rename refuses a distinct destination on case-sensitive volumes', () =>
  withRoot(async (root) => {
    try {
      await fileOp(root, 'newFile', 'src', 'A.txt')
    } catch (error) {
      if ((error as { code?: string }).code === 'exists') return
      throw error
    }
    await refused(() => fileOp(root, 'rename', 'src/a.txt', 'A.txt'), 'exists')
    assert.deepEqual(await names(root, 'src'), ['A.txt', 'a.txt'])
  }))

test('fileops: duplicate a file and a folder', () =>
  withRoot(async (root) => {
    assert.deepEqual(await fileOp(root, 'duplicate', 'src/a.txt'), { path: 'src/a copy.txt' })
    assert.deepEqual(await fileOp(root, 'duplicate', 'src/a.txt'), { path: 'src/a copy 2.txt' })
    assert.deepEqual(await fileOp(root, 'duplicate', 'src'), { path: 'src copy' })
    assert.deepEqual(await names(root, 'src copy'), ['a copy 2.txt', 'a copy.txt', 'a.txt'])
  }))

test('fileops: move a file between folders and back to the root', () =>
  withRoot(async (root) => {
    await mkdir(join(root, 'docs'))
    assert.deepEqual(await fileOp(root, 'move', 'src/a.txt', 'docs'), { path: 'docs/a.txt' })
    assert.deepEqual(await names(root, 'src'), [])
    assert.deepEqual(await names(root, 'docs'), ['a.txt'])
    await refused(() => fileOp(root, 'move', 'docs/a.txt', 'docs'), 'invalid_params')
    await refused(() => fileOp(root, 'move', 'docs/a.txt', '../'), 'invalid_params')
    await refused(() => fileOp(root, 'move', 'docs/a.txt', 'docs/a.txt'), 'invalid_params')
    assert.deepEqual(await fileOp(root, 'move', 'docs/a.txt', ''), { path: 'a.txt' })
    assert.deepEqual(await names(root, 'docs'), [])
    assert.deepEqual(await names(root, ''), ['a.txt', 'docs', 'src'])
  }))

test('fileops: move a folder with its children without overwriting or nesting it in itself', () =>
  withRoot(async (root) => {
    await mkdir(join(root, 'src', 'child'))
    await writeFile(join(root, 'src', 'child', 'sample.txt'), 'sample')
    await mkdir(join(root, 'docs'))
    await mkdir(join(root, 'docs', 'src'))
    await mkdir(join(root, 'other'))
    await writeFile(join(root, 'other', 'src'), 'existing file')
    await refused(() => fileOp(root, 'move', 'src', 'src'), 'invalid_params')
    await refused(() => fileOp(root, 'move', 'src', 'src/child'), 'invalid_params')
    await refused(() => fileOp(root, 'move', 'src', 'docs'), 'exists')
    await refused(() => fileOp(root, 'move', 'src', 'other'), 'exists')
    assert.deepEqual(await fileOp(root, 'move', 'src', 'docs/src'), { path: 'docs/src/src' })
    assert.deepEqual(await names(root, 'docs/src/src'), ['a.txt', 'child'])
    assert.deepEqual(await names(root, 'docs/src/src/child'), ['sample.txt'])
    assert.deepEqual(await names(root, ''), ['docs', 'other'])
    assert.deepEqual(await fileOp(root, 'move', 'docs/src/src', ''), { path: 'src' })
  }))

test('fileops: concurrent moves to the same name preserve the other source', () =>
  withRoot(async (root) => {
    await mkdir(join(root, 'docs'))
    await writeFile(join(root, 'docs', 'a.txt'), 'B')
    const paths = ['src/a.txt', 'docs/a.txt']
    const outcomes = await Promise.allSettled(paths.map((path) => fileOp(root, 'move', path, '')))
    assert.equal(outcomes.filter((outcome) => outcome.status === 'fulfilled').length, 1)
    const refusedMove = outcomes.findIndex((outcome) => outcome.status === 'rejected')
    const failure = outcomes[refusedMove] as PromiseRejectedResult
    assert.equal(failure.reason.code, 'exists')
    assert.deepEqual(await names(root, paths[refusedMove].split('/')[0]), ['a.txt'])
    assert.deepEqual(await names(root, ''), ['a.txt', 'docs', 'src'])
  }))

test('fileops: a folder linked from outside the root is refused', () =>
  withRoot(async (root) => {
    const outside = await mkdtemp(join(tmpdir(), 'lev-out-'))
    try {
      await symlink(outside, join(root, 'link'), 'junction')
      await refused(() => fileOp(root, 'newFile', 'link', 'x.txt'), 'not_permitted')
      await refused(() => fileOp(root, 'move', 'src/a.txt', 'link'), 'not_permitted')
      await refused(() => fileOp(root, 'duplicate', 'link'), 'not_permitted')
    } finally {
      await rm(outside, { recursive: true, force: true })
    }
  }))

test('fileops: delete sends to the Recycle Bin, never removes for good', () => {
  assert.ok(RECYCLE_SCRIPT.includes("'SendToRecycleBin'"))
  assert.ok(RECYCLE_SCRIPT.includes('$env:LEV_TARGET')) // the path is never put into the command text
})
