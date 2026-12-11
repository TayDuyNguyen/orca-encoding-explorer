import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import * as main from './main'

// "日本語" in Shift-JIS, then CRLF.
const SJIS = new Uint8Array([0x93, 0xfa, 0x96, 0x7b, 0x8c, 0xea, 0x0d, 0x0a])

async function fixture(): Promise<{ root: string; outside: string; done: () => Promise<void> }> {
  const base = await mkdtemp(join(tmpdir(), 'lev-'))
  const root = join(base, 'ws')
  await mkdir(join(root, 'SRC', 'M_test'), { recursive: true })
  await mkdir(join(root, 'node_modules', 'pkg'), { recursive: true })
  await mkdir(join(root, '.git'), { recursive: true })
  await writeFile(join(root, 'SRC', 'M_test', 'Frm1.frm'), SJIS)
  await writeFile(join(root, 'SRC', 'basPublic.BAS'), 'Option Explicit\r\n')
  await writeFile(join(root, 'notes.md'), '# not listed')
  await writeFile(join(root, 'node_modules', 'pkg', 'skip.txt'), 'skip')
  await writeFile(join(root, '.git', 'skip.sql'), 'skip')
  await writeFile(join(root, '.env'), 'SECRET=1')
  await writeFile(join(base, 'secret.txt'), 'outside the workspace')
  return { root, outside: base, done: () => rm(base, { recursive: true, force: true }) }
}

const hostFor = (root: string) =>
  mockHost({
    results: {
      'workspace.list': {
        workspaces: [
          { id: 'w1', kind: 'folder', name: 'legacy-app', path: root, branch: null, hostId: null },
          { id: 'remote', kind: 'worktree', name: 'R', path: '/srv/r', branch: 'main', hostId: 'ssh:box' }
        ],
        truncated: false
      },
      'workspace.readContext': { workspaceId: 'w1', branch: '', displayName: 'legacy-app', terminals: [] }
    }
  })

const hostFocused = (root: string, other: string, focus: string | null) =>
  mockHost({
    results: {
      'workspace.list': {
        workspaces: [
          { id: 'w1', kind: 'folder', name: 'legacy-app', path: root, branch: null, hostId: null },
          { id: 'web', kind: 'worktree', name: 'web-app', path: other, branch: 'main', hostId: 'local' },
          { id: 'remote', kind: 'worktree', name: 'R', path: '/srv/r', branch: 'main', hostId: 'ssh:box' }
        ],
        truncated: false
      },
      'workspace.readContext': focus === null ? null : { workspaceId: focus, branch: '', displayName: focus, terminals: [] }
    }
  })

test('serves only the workspace focused in Orca', async () => {
  const fx = await fixture()
  const webApp = join(fx.outside, 'web-app')
  await mkdir(webApp, { recursive: true })
  await writeFile(join(webApp, 'schema.sql'), 'SELECT 1;')
  const worker = await mountWorker(main, { host: hostFocused(fx.root, webApp, 'web') })
  assert.deepEqual(await worker.request('lev.current'), { root: { id: 'web', name: 'web-app', path: webApp } })
  const listed = (await worker.request('lev.list', { rootId: 'web' })) as { files: Array<{ path: string }> }
  assert.deepEqual(listed.files.map((f) => f.path), ['schema.sql'])
  for (const call of [
    () => worker.request('lev.list', { rootId: 'w1' }),
    () => worker.request('lev.read', { rootId: 'w1', path: 'SRC/basPublic.BAS', offset: 0 })
  ]) {
    let refused = false
    try {
      await call()
    } catch {
      refused = true
    }
    assert.ok(refused, 'a workspace that is not focused must be refused')
  }
  await worker.deactivate()
  await fx.done()
})

test('reports SSH or missing focus instead of serving it', async () => {
  const fx = await fixture()
  const remote = await mountWorker(main, { host: hostFocused(fx.root, fx.root, 'remote') })
  assert.deepEqual(await remote.request('lev.current'), { root: null, reason: 'remote' })
  await remote.deactivate()
  const none = await mountWorker(main, { host: hostFocused(fx.root, fx.root, null) })
  assert.deepEqual(await none.request('lev.current'), { root: null, reason: 'none' })
  await none.deactivate()
  await fx.done()
})

test('lists every file, Basic sources first, skipping node_modules and hidden files', async () => {
  const fx = await fixture()
  const worker = await mountWorker(main, { host: hostFor(fx.root) })
  const out = (await worker.request('lev.list', { rootId: 'w1' })) as { files: Array<{ path: string }> }
  assert.deepEqual(out.files.map((f) => f.path), ['SRC/basPublic.BAS', 'SRC/M_test/Frm1.frm', 'notes.md'])
  await worker.deactivate()
  await fx.done()
})

test('reads raw bytes unchanged', async () => {
  const fx = await fixture()
  const worker = await mountWorker(main, { host: hostFor(fx.root) })
  const out = (await worker.request('lev.read', { rootId: 'w1', path: 'SRC/M_test/Frm1.frm', offset: 0 })) as {
    size: number
    data: string
  }
  assert.equal(out.size, SJIS.length)
  const raw = atob(out.data)
  assert.deepEqual([...raw].map((c) => c.charCodeAt(0)), [...SJIS])
  await worker.deactivate()
  await fx.done()
})

test('refuses paths outside the workspace, hidden files and unknown workspaces', async () => {
  const fx = await fixture()
  const worker = await mountWorker(main, { host: hostFor(fx.root) })
  const tries: Array<[string, string]> = [
    ['w1', '../secret.txt'],
    ['w1', join(fx.outside, 'secret.txt')],
    ['w1', '.env'],
    ['w1', '.git/skip.sql'],
    ['w1', 'SRC/../.env'],
    ['remote', 'x.txt'],
    ['nope', 'SRC/basPublic.BAS']
  ]
  for (const [rootId, path] of tries) {
    let refused = false
    try {
      await worker.request('lev.read', { rootId, path, offset: 0 })
    } catch {
      refused = true
    }
    assert.ok(refused, `should refuse ${rootId}:${path}`)
  }
  await worker.deactivate()
  await fx.done()
})

test('large files come back in chunks', async () => {
  const fx = await fixture()
  const big = new Uint8Array(main.CHUNK + 10).fill(0x41)
  await writeFile(join(fx.root, 'big.txt'), big)
  const worker = await mountWorker(main, { host: hostFor(fx.root) })
  const first = (await worker.request('lev.read', { rootId: 'w1', path: 'big.txt', offset: 0 })) as {
    size: number
    data: string
  }
  assert.equal(first.size, main.CHUNK + 10)
  assert.equal(atob(first.data).length, main.CHUNK)
  const second = (await worker.request('lev.read', { rootId: 'w1', path: 'big.txt', offset: main.CHUNK })) as {
    data: string
  }
  assert.equal(atob(second.data).length, 10)
  await worker.deactivate()
  await fx.done()
})

test('any file type can be read, and long lists come in pages', async () => {
  const fx = await fixture()
  const worker = await mountWorker(main, { host: hostFor(fx.root) })
  const md = (await worker.request('lev.read', { rootId: 'w1', path: 'notes.md', offset: 0 })) as { data: string }
  assert.equal(atob(md.data), '# not listed')
  await mkdir(join(fx.root, 'many'))
  for (let i = 0; i < main.PAGE + 5; i++) await writeFile(join(fx.root, 'many', `f${i}.json`), '{}')
  type Page = { files: Array<{ path: string }>; total: number; next: number | null }
  const first = (await worker.request('lev.list', { rootId: 'w1', offset: 0 })) as Page
  assert.equal(first.files.length, main.PAGE)
  assert.equal(first.next, main.PAGE)
  const second = (await worker.request('lev.list', { rootId: 'w1', offset: first.next })) as Page
  assert.equal(second.next, null)
  assert.equal(first.files.length + second.files.length, first.total)
  await worker.deactivate()
  await fx.done()
})

test('a symlink with a plain name cannot reach hidden files or dependency folders', async () => {
  const fx = await fixture()
  try {
    await symlink(join(fx.root, '.env'), join(fx.root, 'link.txt'), 'file')
    await symlink(join(fx.root, 'node_modules', 'pkg', 'skip.txt'), join(fx.root, 'dep.txt'), 'file')
  } catch {
    await fx.done()
    return // creating symlinks needs extra rights on some Windows setups
  }
  const worker = await mountWorker(main, { host: hostFor(fx.root) })
  for (const path of ['link.txt', 'dep.txt', 'node_modules/pkg/skip.txt']) {
    let refused = false
    try {
      await worker.request('lev.read', { rootId: 'w1', path, offset: 0 })
    } catch {
      refused = true
    }
    assert.ok(refused, `should refuse ${path}`)
  }
  await worker.deactivate()
  await fx.done()
})
