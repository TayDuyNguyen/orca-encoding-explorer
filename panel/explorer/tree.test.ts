import { assert, test } from 'orca/testing'
import { ancestors, buildTree, visibleRows } from './tree'

const files = [
  { path: 'README.md', size: 1 },
  { path: 'src/b.bas', size: 2 },
  { path: 'src/a.frm', size: 3 },
  { path: 'src/forms/F10.frm', size: 4 },
  { path: 'src/forms/F2.frm', size: 5 },
  { path: 'docs/guide.md', size: 6 }
]
const show = (rows: ReturnType<typeof visibleRows>['rows']): string[] =>
  rows.map((r) => `${'  '.repeat(r.depth)}${r.kind === 'dir' ? `${r.open ? 'v' : '>'} ${r.name}/` : r.name}`)

test('tree: folders first, natural order, closed folders hide their children', () => {
  const tree = buildTree(files)
  assert.equal(tree.count, 6)
  assert.deepEqual(show(visibleRows(tree, new Set()).rows), ['> docs/', '> src/', 'README.md'])
  assert.deepEqual(show(visibleRows(tree, new Set(['src', 'src/forms'])).rows), [
    '> docs/',
    'v src/',
    '  v forms/',
    '    F2.frm',
    '    F10.frm',
    '  a.frm',
    '  b.bas',
    'README.md'
  ])
})

test('tree: a filter keeps matching files and opens the folders leading to them', () => {
  const tree = buildTree(files)
  const { rows, matches } = visibleRows(tree, new Set(), ['forms', 'frm'])
  assert.equal(matches, 2)
  assert.deepEqual(show(rows), ['v src/', '  v forms/', '    F2.frm', '    F10.frm'])
  assert.equal(visibleRows(tree, new Set(), ['nothing']).rows.length, 0)
})

test('tree: row cap and ancestors', () => {
  const tree = buildTree(files)
  const capped = visibleRows(tree, new Set(['src', 'src/forms', 'docs']), [], 3)
  assert.equal(capped.rows.length, 3)
  assert.equal(capped.more, 6)
  assert.deepEqual(ancestors('a/b/c.txt'), ['a', 'a/b'])
  assert.deepEqual(ancestors('c.txt'), [])
})
