import type { SourceCommit } from '../../shared/source-control'

export interface GraphRow {
  lane: number
  color: number
  width: number
  lines: Array<{ from: number; to: number; color: number; half: 'top' | 'bottom' }>
}

/** Lay out a bounded, children-first Git log without changing its commit order. */
export function graphRows(commits: readonly Pick<SourceCommit, 'hash' | 'parents'>[]): GraphRow[] {
  let lanes: Array<string | null> = []
  let colors: number[] = []
  let nextColor = 0
  return commits.map((commit) => {
    const before = lanes.slice()
    const oldColors = colors.slice()
    let lane = before.indexOf(commit.hash)
    if (lane < 0) {
      lane = before.indexOf(null)
      if (lane < 0) lane = before.length
    }
    const color = before[lane] === commit.hash ? oldColors[lane] : nextColor++ % 6
    const lines: GraphRow['lines'] = []
    before.forEach((hash, i) => {
      if (hash === null) return
      lines.push({ from: i, to: hash === commit.hash ? lane : i, color: oldColors[i], half: 'top' })
      if (hash !== commit.hash) lines.push({ from: i, to: i, color: oldColors[i], half: 'bottom' })
    })
    const after = before.map((hash) => hash === commit.hash ? null : hash)
    const newColors = oldColors.slice()
    commit.parents.forEach((parent, index) => {
      let target = after.indexOf(parent)
      if (target < 0) {
        target = index === 0 ? lane : after.indexOf(null)
        if (target < 0) target = after.length
        after[target] = parent
        newColors[target] = index === 0 ? color : nextColor++ % 6
      }
      lines.push({ from: lane, to: target, color: newColors[target], half: 'bottom' })
    })
    while (after.at(-1) === null) { after.pop(); newColors.pop() }
    lanes = after
    colors = newColors
    return { lane, color, width: Math.max(before.length, after.length, lane + 1), lines }
  })
}
