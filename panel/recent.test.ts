import { assert, test } from 'orca/testing'
import { MAX_TERMS, RecentStore, parseRecent, pushRecent, pushRecentFile } from './recent'

test('recent items: newest first, no duplicates, capped', () => {
  assert.deepEqual(pushRecent(['b', 'a'], 'a', 5), ['a', 'b'])
  assert.deepEqual(pushRecent(['Form'], 'form', 5, true), ['form'])
  assert.deepEqual(pushRecent(['x'], '   ', 5), ['x'])
  const many = Array.from({ length: 20 }, (_, i) => `t${i}`)
  assert.equal(pushRecent(many, 'new', MAX_TERMS).length, MAX_TERMS)
  const a = { root: 'D:/a', path: 'x.frm' }
  const b = { root: 'D:/b', path: 'x.frm' }
  assert.deepEqual(pushRecentFile([a, b], a), [a, b])
  assert.deepEqual(pushRecentFile([a], b), [b, a])
})

test('stored history is read defensively', () => {
  assert.deepEqual(parseRecent(null), { terms: [], folders: [], files: [] })
  assert.deepEqual(parseRecent({ terms: ['a', 3, '', 'b'], folders: 'nope', files: [{ root: 'r', path: 'p' }, 'x', { root: 1 }] }), {
    terms: ['a', 'b'],
    folders: [],
    files: [{ root: 'r', path: 'p' }]
  })
})

test('old file history is trimmed to the latest ten and stays capped after opening a file', () => {
  const files = Array.from({ length: 15 }, (_, i) => ({ root: 'D:/legacy', path: String(i) + '.frm' }))
  const stored = parseRecent({ files })
  assert.deepEqual(stored.files, files.slice(0, 10))
  const next = pushRecentFile(stored.files, { root: 'D:/legacy', path: 'new.frm' })
  assert.equal(next.length, 10)
  assert.equal(next[0].path, 'new.frm')
  assert.equal(next[9].path, '8.frm')
})

test('one history for every folder, saved to the store', async () => {
  const saved = new Map<string, unknown>()
  const store = new RecentStore({
    get: async (k) => saved.get(k) ?? null,
    set: async (k, v) => {
      saved.set(k, v)
    }
  })
  await store.load()
  store.addTerm('frm')
  store.addFolder('D:/legacy')
  store.addFile('D:/legacy', 'src/a.frm')
  const fresh = new RecentStore({ get: async (k) => saved.get(k) ?? null, set: async () => undefined })
  assert.deepEqual(await fresh.load(), {
    terms: ['frm'],
    folders: ['D:/legacy'],
    files: [{ root: 'D:/legacy', path: 'src/a.frm' }]
  })
})

test('without storage permission the history still works in memory', async () => {
  const store = new RecentStore({
    get: async () => {
      throw new Error('not permitted')
    },
    set: async () => {
      throw new Error('not permitted')
    }
  })
  await store.load()
  store.addTerm('x')
  assert.deepEqual(store.current.terms, ['x'])
  assert.deepEqual((await store.load()).terms, ['x'])
})
