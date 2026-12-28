import { mkdir, mkdtemp, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { MATERIAL } from '../shared/material'
import * as main from './main'
import { fileOp } from './files/file-ops'
import { MATERIAL_SVGS } from './icons/material-svgs'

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

test('a manually opened folder can still be read after worker reload', async () => {
  const fx = await fixture()
  const host = hostFor(fx.root)
  let worker = await mountWorker(main, { host })
  try {
    const folder = join(fx.root, 'SRC')
    const opened = (await worker.request('lev.open', { path: folder })) as { root: { id: string; path: string }; file: null }
    const read = () => worker.request('lev.read', { rootId: opened.root.id, path: 'basPublic.BAS', offset: 0 })
    const before = await read()
    await worker.deactivate()
    worker = await mountWorker(main, { host })

    assert.deepEqual(await read(), before)
    assert.deepEqual(await worker.request('lev.open', { path: opened.root.path, restore: true }), opened)
    for (const call of [
      () => worker.request('lev.open', { path: fx.outside, restore: true }),
      () => worker.request('lev.read', { rootId: `dir:${fx.outside}`, path: 'secret.txt', offset: 0 }),
      () => worker.request('lev.read', { rootId: opened.root.id, path: '../notes.md', offset: 0 })
    ]) {
      let refused = false
      try { await call() } catch { refused = true }
      assert.ok(refused, 'restoring a folder must not grant access to other paths')
    }
  } finally {
    await worker.deactivate()
    await fx.done()
  }
})

test('file revision matches the bytes read and changes after an equal-size replacement', async () => {
  const fx = await fixture()
  const worker = await mountWorker(main, { host: hostFor(fx.root) })
  const path = 'notes.md'
  const changes = () => worker.request('lev.changes', { rootId: 'w1', path }) as Promise<{ tree: string; file: string | null }>
  try {
    const first = (await worker.request('lev.read', { rootId: 'w1', path, offset: 0 })) as { revision: string }
    assert.equal((await changes()).file, first.revision)
    await writeFile(join(fx.root, 'replacement.md'), '# now listed')
    await rename(join(fx.root, 'replacement.md'), join(fx.root, path))
    const replaced = await changes()
    assert.ok(replaced.file !== first.revision)
    assert.ok(replaced.file !== null)
    await rename(join(fx.root, path), join(fx.root, 'renamed.md'))
    assert.equal((await changes()).file, null)
    const invalid = (await worker.request('lev.changes', { rootId: 'w1', path: '../secret.txt' })) as { file: string | null }
    assert.equal(invalid.file, null)
  } finally {
    await worker.deactivate()
    await fx.done()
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

test('edit focuses the file in Orca and opens Markdown in Source', async () => {
  const fx = await fixture()
  const host = mockHost({
    results: {
      'workspace.list': { workspaces: [{ id: 'w1', kind: 'folder', name: 'legacy', path: fx.root, branch: null, hostId: null }], truncated: false },
      'workspace.readContext': { workspaceId: 'w1', branch: '', displayName: 'legacy', terminals: [] },
      'editor.open': { opened: true }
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
    assert.deepEqual(await worker.request('lev.edit', { rootId: 'w1', path: 'SRC/M_test/Frm1.frm' }), { opened: true })
    assert.deepEqual(await worker.request('lev.edit', { rootId: 'w1', path: 'notes.md' }), { opened: true })
    await assert.rejects(() => worker.request('lev.edit', { rootId: 'w1', path: '../secret.txt' }))
    await assert.rejects(() => worker.request('lev.edit', { rootId: 'w1', path: 'SRC' }))
    assert.deepEqual(calls, [
      ['file', 'open', '--path', 'SRC/M_test/Frm1.frm', '--worktree', `path:${fx.root}`, '--focus', '--environment', 'local', '--json'],
      ['file', 'open', '--path', 'notes.md', '--worktree', `path:${fx.root}`, '--focus', '--line', '1', '--environment', 'local', '--json']
    ])
    assert.equal(host.callsOf('editor.open').length, 0)
    assert.equal(host.callsOf('workspace.open').length, 0)
  } finally {
    await worker.deactivate()
    await fx.done()
  }
})

test('edit from a typed folder prefers the active workspace and falls back to the host API', async () => {
  const fx = await fixture()
  const host = mockHost({
    results: {
      'workspace.list': {
        workspaces: [
          { id: 'outer', kind: 'folder', name: 'legacy', path: fx.root, branch: null, hostId: null },
          { id: 'nested', kind: 'folder', name: 'src', path: join(fx.root, 'SRC'), branch: null, hostId: 'local' },
          { id: 'remote', kind: 'folder', name: 'remote', path: join(fx.root, 'SRC', 'M_test'), branch: null, hostId: 'ssh:box' }
        ],
        truncated: false
      },
      'workspace.readContext': { workspaceId: 'outer', branch: '', displayName: 'legacy', terminals: [] },
      'workspace.open': { opened: true },
      'editor.open': { opened: true }
    }
  })
  const worker = await mountWorker({
    ...main,
    default: (orca: Parameters<typeof main.default>[0]) => main.default(orca, async () => ({
      ok: false, error: { code: 'unknown_command' }
    }))
  }, { host })
  try {
    const { root } = (await worker.request('lev.open', { path: fx.outside })) as { root: { id: string } }
    await worker.request('lev.edit', { rootId: root.id, path: 'ws/SRC/M_test/Frm1.frm' })
    await assert.rejects(() => worker.request('lev.edit', { rootId: root.id, path: 'secret.txt' }))
    assert.equal(host.callsOf('workspace.open').length, 0)
    assert.deepEqual(host.callsOf('editor.open'), [{ workspaceId: 'outer', path: 'SRC/M_test/Frm1.frm' }])
  } finally {
    await worker.deactivate()
    await fx.done()
  }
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

test('search index: every file, hidden ones included, Basic sources first; .git and node_modules not searched', async () => {
  const fx = await fixture()
  const worker = await mountWorker(main, { host: hostFor(fx.root) })
  const out = (await worker.request('lev.list', { rootId: 'w1' })) as { files: Array<{ path: string }> }
  assert.deepEqual(out.files.map((f) => f.path), ['SRC/basPublic.BAS', 'SRC/M_test/Frm1.frm', '.env', 'notes.md'])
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

test('reads hidden files too, but refuses paths outside the workspace and unknown workspaces', async () => {
  const fx = await fixture()
  const worker = await mountWorker(main, { host: hostFor(fx.root) })
  const tries: Array<[string, string]> = [
    ['w1', '../secret.txt'],
    ['w1', join(fx.outside, 'secret.txt')],
    ['w1', 'SRC/../../secret.txt'],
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
  // Shown like Orca's explorer shows them.
  for (const path of ['.env', '.git/skip.sql', 'SRC/../.env', 'node_modules/pkg/skip.txt']) {
    const read = (await worker.request('lev.read', { rootId: 'w1', path, offset: 0 })) as { size: number }
    assert.ok(read.size > 0, `should read ${path}`)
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

test('a symlink cannot lead out of the workspace; links inside it work', async () => {
  const fx = await fixture()
  try {
    await symlink(join(fx.outside, 'secret.txt'), join(fx.root, 'out.txt'), 'file')
    await symlink(join(fx.root, '.env'), join(fx.root, 'link.txt'), 'file')
  } catch {
    await fx.done()
    return // creating symlinks needs extra rights on some Windows setups
  }
  const worker = await mountWorker(main, { host: hostFor(fx.root) })
  let refused = false
  try {
    await worker.request('lev.read', { rootId: 'w1', path: 'out.txt', offset: 0 })
  } catch {
    refused = true
  }
  assert.ok(refused, 'a link to a file outside the workspace must be refused')
  const inside = (await worker.request('lev.read', { rootId: 'w1', path: 'link.txt', offset: 0 })) as { size: number }
  assert.equal(inside.size, 8)
  await worker.deactivate()
  await fx.done()
})

test('typed paths: quotes and file:// links are accepted', () => {
  assert.equal(main.normalizeInput('  "D:\\legacy\\src"  '), 'D:\\legacy\\src')
  assert.equal(main.normalizeInput('file:///D:/legacy/my%20src'), 'D:/legacy/my src')
  assert.equal(main.normalizeInput('file:///home/me/x'), '/home/me/x')
  assert.equal(main.normalizeInput('   '), null)
  assert.equal(main.normalizeInput(42), null)
})

test('a folder opened by path is served like the workspace, with the same refusals', async () => {
  const fx = await fixture()
  const other = join(fx.outside, 'other')
  await mkdir(other, { recursive: true })
  await writeFile(join(other, 'query.sql'), 'SELECT 1;')
  // The focused workspace is fx.root; the typed folder is a different one.
  const worker = await mountWorker(main, { host: hostFor(fx.root) })
  const opened = (await worker.request('lev.open', { path: `"${other}"` })) as {
    root: { id: string; path: string }
    file: string | null
  }
  assert.equal(opened.file, null)
  const listed = (await worker.request('lev.list', { rootId: opened.root.id })) as { files: Array<{ path: string }> }
  assert.deepEqual(listed.files.map((f) => f.path), ['query.sql'])
  const read = (await worker.request('lev.read', { rootId: opened.root.id, path: 'query.sql', offset: 0 })) as { size: number }
  assert.equal(read.size, 9)
  // A path to one file opens its folder and names the file.
  const byFile = (await worker.request('lev.open', { path: join(fx.root, 'SRC', 'basPublic.BAS') })) as {
    root: { id: string }
    file: string | null
  }
  assert.equal(byFile.file, 'basPublic.BAS')
  // Still refused: escaping the folder, relative or missing paths, unknown roots.
  const refusals: Array<() => Promise<unknown>> = [
    () => worker.request('lev.read', { rootId: opened.root.id, path: '../secret.txt', offset: 0 }),
    () => worker.request('lev.open', { path: 'relative/path' }),
    () => worker.request('lev.open', { path: join(fx.outside, 'missing') }),
    () => worker.request('lev.list', { rootId: `dir:${fx.outside}` })
  ]
  for (const call of refusals) {
    let refused = false
    try {
      await call()
    } catch {
      refused = true
    }
    assert.ok(refused, 'must be refused')
  }
  const hidden = (await worker.request('lev.open', { path: join(fx.root, '.git') })) as { root: { name: string } }
  assert.equal(hidden.root.name, '.git')
  await worker.deactivate()
  await fx.done()
})

const hostWithAgents = (root: string) =>
  mockHost({
    results: {
      'workspace.list': {
        workspaces: [{ id: 'w1', kind: 'folder', name: 'legacy-app', path: root, branch: null, hostId: null }],
        truncated: false
      },
      'workspace.readContext': {
        workspaceId: 'w1',
        branch: '',
        displayName: 'legacy-app',
        terminals: [{ id: 't-shell' }, { id: 't-busy' }, { id: 't-idle' }]
      },
      'agents.list': {
        agents: [
          { terminalId: 't-busy', title: 'refactor', agent: 'codex', state: 'working', stateStartedAt: 300 },
          { terminalId: 't-idle', title: 'chat', agent: 'claude', state: 'done', stateStartedAt: 100 },
          { terminalId: null, title: 'gone', agent: 'claude', state: 'done', stateStartedAt: 400 }
        ]
      },
      'terminal.sendText': { accepted: true },
      'terminal.focus': { focused: true }
    }
  })

test('Ask AI lists agent terminals only and types the prompt with Enter', async () => {
  const fx = await fixture()
  const host = hostWithAgents(fx.root)
  const worker = await mountWorker(main, { host })
  const { agents } = (await worker.request('lev.agents')) as { agents: Array<{ id: string }> }
  // No orca CLI answer in tests, so only the two agent terminals are listed; the idle one first.
  assert.deepEqual(agents.map((a) => a.id).filter((id) => id.startsWith('term:')), ['term:t-idle', 'term:t-busy'])
  const answer = await worker.request('lev.ask', { targetId: 'term:t-idle', prompt: 'Why?\n```\nx = 1\n```' })
  assert.deepEqual(host.refusals, [])
  assert.deepEqual(answer, { accepted: true, focused: true })
  assert.deepEqual(host.callsOf('terminal.sendText'), [{ terminalId: 't-idle', text: 'Why?\n```\nx = 1\n```', enter: true }])
  for (const params of [
    { targetId: 'term:t-shell', prompt: 'rm -rf /' },
    { targetId: 'term:nope', prompt: 'x' },
    { targetId: 't-idle', prompt: 'x' },
    { targetId: 'term:t-idle', prompt: '   ' },
    { targetId: 'term:t-idle', prompt: 'x'.repeat(main.MAX_PROMPT + 1) }
  ]) {
    let refused = false
    try {
      await worker.request('lev.ask', params)
    } catch {
      refused = true
    }
    assert.ok(refused, `should refuse ${params.targetId}`)
  }
  assert.equal(host.callsOf('terminal.sendText').length, 1)
  await worker.deactivate()
  await fx.done()
})

test('built-in chats: parsed from orca agent list, focused workspace first, odd ids dropped', () => {
  const json = {
    ok: true,
    result: {
      agents: [
        { orcaSessionId: 'old-1', kind: 'chat', agent: 'codex', state: 'done', worktreeId: 'r::C:/w/other', workspace: 'other', hostId: 'local', title: 'Old', updatedAt: 50 },
        { orcaSessionId: 'new-2', kind: 'chat', agent: 'claude', state: 'done', worktreeId: 'r::C:/w/other', workspace: 'other', hostId: 'local', title: 'New', updatedAt: 90 },
        { orcaSessionId: 'here-3', kind: 'chat', agent: 'claude', state: 'working', worktreeId: 'r::C:\\w\\focus', workspace: 'focus', hostId: 'local', title: 'Here', updatedAt: 10 },
        { orcaSessionId: 'term-4', kind: 'terminal', agent: 'claude', state: 'done', updatedAt: 99 },
        { orcaSessionId: 'bad id; rm', kind: 'chat', agent: 'claude', state: 'done', updatedAt: 99 },
        { orcaSessionId: 'ssh-5', kind: 'chat', agent: 'claude', state: 'done', hostId: 'ssh:box', updatedAt: 99 }
      ]
    }
  }
  const ranked = main.rankTargets(main.parseChats(json, 'C:/w/focus/'))
  assert.deepEqual(ranked.map((t) => t.id), ['chat:here-3', 'chat:new-2', 'chat:old-1'])
  assert.equal(ranked[0].inFocus, true)
  assert.deepEqual(main.parseChats({ nope: 1 }, ''), [])
  assert.equal(main.chatPath('abc::D:/x'), 'D:/x')
  const folderChat = { result: { agents: [{ orcaSessionId: 'folder-chat', kind: 'chat', worktreeId: 'folder:abc' }] } }
  assert.equal(main.parseChats(folderChat, 'D:/x', 'folder:abc')[0].inFocus, true)
  assert.equal(main.parseChats(folderChat, 'D:/x', 'folder:other')[0].inFocus, false)
})

test('clipboard command per platform; Windows reads UTF-8 so Japanese survives', () => {
  const win = main.clipboardCommand('win32')
  assert.equal(win.command, 'powershell.exe')
  assert.match(win.args.join(' '), /InputEncoding = \[Text\.Encoding\]::UTF8; Set-Clipboard/)
  assert.equal(main.clipboardCommand('darwin').command, 'pbcopy')
  assert.equal(main.clipboardCommand('linux').command, 'xclip')
})

test('path box suggestions: folders first, prefix before contains, hidden ones included', async () => {
  const fx = await fixture()
  await writeFile(join(fx.root, 'SRC', 'srcNotes.txt'), 'x')
  assert.deepEqual(main.splitTyped('D:'), { dir: 'D:\\', prefix: '' })
  assert.deepEqual(main.splitTyped('D:\\a\\b'), { dir: 'D:\\a\\', prefix: 'b' })
  assert.equal(main.splitTyped('relative'), null)
  const all = await main.completePath(`${fx.root}/`)
  assert.deepEqual(all.entries.map((e) => `${e.kind}:${e.name}`), ['dir:.git', 'dir:node_modules', 'dir:SRC', 'file:.env', 'file:notes.md'])
  const some = await main.completePath(join(fx.root, 'SRC', 's'))
  assert.deepEqual(some.entries.map((e) => `${e.kind}:${e.name}`), ['file:srcNotes.txt', 'dir:M_test', 'file:basPublic.BAS'])
  assert.deepEqual((await main.completePath(join(fx.root, '.git') + '/')).entries.map((e) => e.name), ['skip.sql'])
  assert.deepEqual((await main.completePath('no/such')).entries, [])
  await fx.done()
})

test('tree folders: every entry, hidden and dependency folders included, and no way out', async () => {
  const fx = await fixture()
  const worker = await mountWorker(main, { host: hostFor(fx.root) })
  const top = (await worker.request('lev.dir', { rootId: 'w1', path: '' })) as { entries: Array<{ name: string; kind: string; size: number }> }
  assert.deepEqual(top.entries.map((e) => `${e.kind}:${e.name}`).sort(), ['dir:.git', 'dir:SRC', 'dir:node_modules', 'file:.env', 'file:notes.md'])
  assert.equal(top.entries.find((e) => e.name === '.env')?.size, 8)
  const dep = (await worker.request('lev.dir', { rootId: 'w1', path: 'node_modules/pkg' })) as { entries: Array<{ name: string }> }
  assert.deepEqual(dep.entries.map((e) => e.name), ['skip.txt'])
  for (const path of ['..', 'SRC/../..', fx.outside]) {
    let refused = false
    try {
      await worker.request('lev.dir', { rootId: 'w1', path })
    } catch {
      refused = true
    }
    assert.ok(refused, `should refuse ${path}`)
  }
  await worker.deactivate()
  await fx.done()
})

test('folder dialog per platform; the start folder never goes into the script', () => {
  const win = main.folderDialogCommand('win32')
  assert.equal(win?.command, 'powershell.exe')
  assert.ok(win?.args.includes('-STA'))
  const script = win?.args[win.args.length - 1] ?? ''
  assert.match(script, /FolderBrowserDialog/)
  assert.match(script, /\$env:LEV_START/)
  assert.match(script, /OutputEncoding = \[Text\.Encoding\]::UTF8/)
  assert.equal(main.folderDialogCommand('darwin')?.command, 'osascript')
  assert.equal(main.folderDialogCommand('linux')?.command, 'zenity')
  assert.equal(main.folderDialogCommand('aix'), null)
})

test('material icons: every icon the tables name is bundled, folders with their open twin', () => {
  const files = [MATERIAL.file, ...Object.values(MATERIAL.ext), ...Object.values(MATERIAL.names), ...Object.values(MATERIAL.light.ext), ...Object.values(MATERIAL.light.names), 'visualstudio']
  for (const icon of files) assert.ok(MATERIAL_SVGS[icon], icon)
  const folders = [MATERIAL.folder, MATERIAL.root, ...Object.values(MATERIAL.folders), ...Object.values(MATERIAL.light.folders)]
  for (const icon of folders) {
    assert.ok(MATERIAL_SVGS[icon], icon)
    const open = icon.replace(/(_light)?$/, '-open$1')
    assert.ok(MATERIAL_SVGS[open], open)
  }
})

test('lev.icons returns only known icons, and never more than 300', () => {
  const { svgs } = main.iconSvgs(['typescript', 'folder-src', 'no-such-icon', 42])
  assert.deepEqual(Object.keys(svgs).sort(), ['folder-src', 'typescript'])
  assert.ok(svgs.typescript.startsWith('<svg'))
  assert.equal(Object.keys(main.iconSvgs(Object.keys(MATERIAL_SVGS)).svgs).length, 300)
  assert.deepEqual(main.iconSvgs('typescript').svgs, {})
})

test('git status arguments: porcelain v1, NUL-separated, branch line, ignored and untracked folders as one', () => {
  assert.deepEqual(main.GIT_STATUS_ARGS, [
    'status', '--porcelain=v1', '-z', '-b', '--ignored=matching', '--untracked-files=normal', '--', '.'
  ])
})

test('Orca CLI is looked up in the resources folder first, even from a runtime inside it', () => {
  const found = main.cliCandidates('win32', join('r', 'runtime', 'orca-runtime.exe'), 'r')
  assert.equal(found[0], join('r', 'bin', 'orca.exe'))
  assert.equal(found[found.length - 1], 'orca.exe')
  assert.equal(main.cliCandidates('linux', join('app', 'orca'))[0], join('app', 'resources', 'bin', 'orca'))
})

test('a linked folder outside the workspace can be browsed and read, but not written', async () => {
  const fx = await fixture()
  // A junction needs no extra rights on Windows; other systems make a normal symlink.
  await symlink(fx.outside, join(fx.root, 'linked'), 'junction')
  const worker = await mountWorker(main, { host: hostFor(fx.root) })
  const dir = (await worker.request('lev.dir', { rootId: 'w1', path: 'linked' })) as { entries: Array<{ name: string }> }
  assert.ok(dir.entries.some((entry) => entry.name === 'secret.txt'))
  const read = (await worker.request('lev.read', { rootId: 'w1', path: 'linked/secret.txt', offset: 0 })) as { size: number }
  assert.ok(read.size > 0)
  await assert.rejects(worker.request('lev.dir', { rootId: 'w1', path: 'linked/../..' }))
  await assert.rejects(fileOp(fx.root, 'newFile', 'linked', 'x.txt'))
  await worker.deactivate()
  await fx.done()
})
