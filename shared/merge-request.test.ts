import { assert, test } from 'orca/testing'
import { parseDiff } from './merge-request'

test('mr: unified diff gets old and new line numbers', () => {
  const diff = [
    'diff --git a/a.txt b/a.txt',
    'index 111..222 100644',
    '--- a/a.txt',
    '+++ b/a.txt',
    '@@ -1,3 +1,3 @@ fn',
    ' one',
    '-two',
    '+TWO',
    ' three',
    '@@ -10,0 +11,2 @@',
    '+x',
    '+y',
    '\\ No newline at end of file',
    ''
  ].join('\n')
  const parsed = parseDiff(diff)
  assert.equal(parsed.binary, false)
  assert.equal(parsed.hunks.length, 2)
  const [a, b] = parsed.hunks
  assert.equal(a.lines.length, 4)
  assert.deepEqual(a.lines[1], { kind: '-', text: 'two', oldNo: 2, newNo: null })
  assert.deepEqual(a.lines[2], { kind: '+', text: 'TWO', oldNo: null, newNo: 2 })
  assert.deepEqual(a.lines[3], { kind: ' ', text: 'three', oldNo: 3, newNo: 3 })
  assert.deepEqual(b.lines[0], { kind: '+', text: 'x', oldNo: null, newNo: 11 })
  assert.equal(b.lines[2].kind, '\\')
})

test('mr: binary files have no hunks', () => {
  const parsed = parseDiff('diff --git a/i.png b/i.png\nBinary files a/i.png and b/i.png differ\n')
  assert.equal(parsed.binary, true)
  assert.equal(parsed.hunks.length, 0)
})
