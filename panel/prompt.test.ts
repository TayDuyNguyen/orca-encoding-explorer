import { assert, test } from 'orca/testing'
import { MAX_SNIPPET, buildPrompt, fenceFor } from './prompt'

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
