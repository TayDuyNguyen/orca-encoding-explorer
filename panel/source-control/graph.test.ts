import { assert, test } from 'orca/testing'
import { graphRows } from './graph'

test('history graph keeps a straight line and joins a merge into two parent lanes', () => {
  const rows = graphRows([
    { hash: 'merge', parents: ['left', 'right'] },
    { hash: 'left', parents: ['base'] },
    { hash: 'right', parents: ['base'] },
    { hash: 'base', parents: [] }
  ])
  assert.equal(rows.length, 4)
  assert.equal(rows[0].lane, 0)
  assert.equal(rows[0].lines.filter((line) => line.half === 'bottom').length, 2)
  assert.equal(rows[1].lane, 0)
  assert.equal(rows[2].lane, 1)
  assert.ok(rows[2].lines.some((line) => line.half === 'bottom' && line.from === 1 && line.to === 0))
})
