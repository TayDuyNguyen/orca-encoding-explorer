import { assert, test } from 'orca/testing'
import { promptVariables, substitutePromptVariables } from './prompt-variables'

test('prompt variables are listed once in first-use order', () => {
  const text = 'FB <MÃ_MỤC> trong <WORKTREE_PATH>, chạy <WORKTREE_PATH>. SQL <> và <a href=x> không phải biến.'
  assert.deepEqual(promptVariables(text), ['MÃ_MỤC', 'WORKTREE_PATH'])
})

test('substitution preserves Windows paths and does not scan inserted values again', () => {
  const path = String.raw`D:\\project-goline\\ETC`
  const values = new Map([['PATH', path], ['NAME', 'FB $& <PATH>']])
  assert.equal(substitutePromptVariables('<NAME> <PATH> <PATH>', values), 'FB $& <PATH> ' + path + ' ' + path)
})
