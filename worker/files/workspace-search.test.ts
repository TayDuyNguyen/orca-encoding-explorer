import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, test } from 'orca/testing'
import { workspacePathFilter, type WorkspaceSearchQuery } from '../../shared/workspace-search'
import { safeFile } from '../main'
import { searchWorkspaceFiles } from './workspace-search'

const base: WorkspaceSearchQuery = { query: '', caseSensitive: false, regex: false, wholeWord: false, encoding: '' }

test('workspace search matches CP932 and Shift-JIS text and reports the decoded line and encoding', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lev-search-'))
  try {
    await writeFile(join(root, 'cp932.bas'), Uint8Array.from([65, 10, 0x87, 0x40, 0x93, 0xfa]))
    await writeFile(join(root, 'sjis.bas'), Uint8Array.from([0x93, 0xfa]))
    await writeFile(join(root, 'plain.txt'), '日')
    const find = (options: WorkspaceSearchQuery, limit = 5) =>
      searchWorkspaceFiles(['cp932.bas', 'sjis.bas', 'plain.txt'], options, limit, (path) => safeFile(root, path))
    const result = await find({ ...base, query: '日' })
    assert.deepEqual(result.hits.map(({ path, line, column }) => [path, line, column]), [
      ['cp932.bas', 2, 2], ['sjis.bas', 1, 1], ['plain.txt', 1, 1]
    ])
    assert.equal(result.hits[0].encoding, 'cp932')
    assert.equal(result.hits[1].encoding, 'shift_jis')
    assert.deepEqual((await find({ ...base, encoding: 'cp932' })).hits, [{ path: 'cp932.bas', encoding: 'cp932' }])
    assert.equal((await find({ ...base, query: '(日)', regex: true }, 1)).truncated, true)
  } finally {
    await rm(root, { force: true, recursive: true })
  }
})

test('workspace regex timeouts leave the search worker responsive', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lev-search-regex-'))
  try {
    await writeFile(join(root, 'long.txt'), 'a'.repeat(200) + '!')
    const find = (options: WorkspaceSearchQuery) =>
      searchWorkspaceFiles(['long.txt'], options, 1, (path) => safeFile(root, path))
    await assert.rejects(() => find({ ...base, query: '^(a+)+$', regex: true }), /took too long/)
    assert.equal((await find({ ...base, query: '!' })).hits[0].column, 201)
  } finally {
    await rm(root, { force: true, recursive: true })
  }
})

test('workspace path filters match extensions, folder prefixes, and exact names', () => {
  const match = workspacePathFilter('*.bas, database/, README.md')
  assert.equal(match('src/Billing.BAS'), true)
  assert.equal(match('database/legacy/data.sql'), true)
  assert.equal(match('docs/readme.md'), true)
  assert.equal(match('src/database/data.sql'), false)
  assert.equal(match('src/test.bas.old'), false)
})
