import { assert, test } from 'orca/testing'
import { nameProblem, stemRange } from './names'

test('tree menu: rename selects the name without its extension', () => {
  assert.deepEqual(stemRange('report.final.csv', false), [0, 12])
  assert.deepEqual(stemRange('.env', false), [0, 4])
  assert.deepEqual(stemRange('Makefile', false), [0, 8])
  assert.deepEqual(stemRange('src.v2', true), [0, 6])
})

test('tree menu: name problems while typing', () => {
  const taken = new Set(['a.txt', 'src'])
  assert.equal(nameProblem('b.txt', taken), null)
  assert.equal(nameProblem('A.TXT', taken), '"A.TXT" already exists here.')
  assert.equal(nameProblem('A.txt', taken, 'a.txt'), null) // case-only rename of itself
  assert.equal(nameProblem('', taken), 'Type a name.')
  assert.equal(nameProblem('x/y', taken), 'A name cannot contain \\ / : * ? " < > |')
  assert.equal(nameProblem('end.', taken), 'A name cannot end with a dot or a space.')
  assert.equal(nameProblem('aux.js', taken), '"aux.js" is reserved by Windows.')
})
