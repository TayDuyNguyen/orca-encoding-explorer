import { assert, test } from 'orca/testing'
import { MAX_SNIPPET, buildPathPrompt, buildPrompt, fenceFor } from './prompt'

const base = {
  question: '  What does this do?  ',
  file: 'D:/legacy/src/Form1.frm',
  startLine: 9,
  endLine: 11,
  code: 'Private Sub A()\r\n  x = 1\r\nEnd Sub',
  selection: true,
  encoding: 'Shift-JIS',
  language: 'basic'
}

test('prompt: question first, then file, lines, encoding and the fenced code', () => {
  const p = buildPrompt(base)
  assert.equal(
    p,
    [
      'What does this do?',
      '',
      'Selected text, lines 10-12 of D:/legacy/src/Form1.frm (file encoding: Shift-JIS; the text below is already decoded):',
      '```basic',
      'Private Sub A()\n  x = 1\nEnd Sub',
      '```'
    ].join('\n')
  )
})

test('prompt: one line under the pointer, plain text has no language tag', () => {
  const p = buildPrompt({ ...base, startLine: 4, endLine: 4, code: '日本語', selection: false, language: 'plain' })
  assert.match(p, /^What does this do\?\n\nLine 5 of /)
  assert.match(p, /\n```\n日本語\n```$/)
})

test('prompt: the fence outgrows backticks in the code, long snippets are cut', () => {
  assert.equal(fenceFor('a ```` b'), '`````')
  assert.equal(fenceFor('none'), '```')
  const p = buildPrompt({ ...base, code: 'x'.repeat(MAX_SNIPPET + 50) })
  assert.ok(p.includes('cut at'))
  assert.ok(!p.includes('x'.repeat(MAX_SNIPPET + 1)))
})

test('path prompt includes mixed items in order and quotes unusual file names', () => {
  const ticks = String.fromCharCode(96)
  const folder = 'D:/VB6 source/日本語'
  const file = '/legacy/test' + String.fromCharCode(10) + ticks.repeat(4) + '.frm'
  const prompt = buildPathPrompt('  Compare these  ', [
    { kind: 'folder', path: folder },
    { kind: 'file', path: file }
  ])
  const lines = prompt.split('\n')
  assert.equal(lines[0], 'Compare these')
  assert.deepEqual(lines.slice(-4), [ticks.repeat(5), 'Folder: ' + JSON.stringify(folder), 'File: ' + JSON.stringify(file), ticks.repeat(5)])
})
