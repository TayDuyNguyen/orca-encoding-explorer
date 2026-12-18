import { assert, test } from 'orca/testing'
import { GitDecor, codeOf, parsePorcelain } from './git-status'

test('git: porcelain codes', () => {
  assert.equal(codeOf(' M'), 'M')
  assert.equal(codeOf('M '), 'M')
  assert.equal(codeOf('MM'), 'M')
  assert.equal(codeOf('A '), 'A')
  assert.equal(codeOf('AM'), 'A')
  assert.equal(codeOf(' D'), 'D')
  assert.equal(codeOf('R '), 'R')
  assert.equal(codeOf('??'), 'U')
  assert.equal(codeOf('!!'), 'I')
  assert.equal(codeOf('UU'), 'C')
  assert.equal(codeOf('AA'), 'C')
})

test('git: parse -z output with branch, rename, prefix and Japanese names', () => {
  const out = [
    '## test/pre-fb-a115-ui...origin/test/pre-fb-a115-ui [ahead 1]',
    ' M app/Http/Kernel.php',
    'R  app/New.php',
    'app/Old.php',
    '?? app/燃料/',
    '!! app/vendor/',
    ' M outside.txt',
    ''
  ].join('\0')
  const parsed = parsePorcelain(out, 'app/')
  assert.equal(parsed.branch, 'test/pre-fb-a115-ui')
  assert.deepEqual(parsed.entries, [
    ['Http/Kernel.php', 'M'],
    ['New.php', 'R'],
    ['燃料/', 'U'],
    ['vendor/', 'I'] // ignored paths come last
  ])
  assert.equal(parsed.truncated, false)
  assert.equal(parsePorcelain('## No commits yet on main\0', '').branch, 'main')
  assert.equal(parsePorcelain('## HEAD (no branch)\0', '').branch, 'detached HEAD')
  assert.equal(parsePorcelain(' M a\0 M b\0 M c\0', '', 2).truncated, true)
  // Many ignored paths never push a real change out of the list.
  const crowded = parsePorcelain('!! x1\0!! x2\0!! x3\0 M real.php\0', '', 2)
  assert.deepEqual(crowded.entries, [['real.php', 'M'], ['x1', 'I'], ['x2', 'I']])
  assert.equal(crowded.truncated, false)
})

test('git: decor colors files, whole folders and the folders above changes', () => {
  const g = new GitDecor([
    ['app/Http/Kernel.php', 'M'],
    ['app/New.php', 'A'],
    ['routes/web.php', 'D'],
    ['docs/new/', 'U'],
    ['vendor/', 'I'],
    ['app/Http/Conflict.php', 'C']
  ])
  assert.equal(g.of('app/Http/Kernel.php', false), 'M')
  assert.equal(g.of('app/Other.php', false), null)
  assert.equal(g.of('app', true), 'C') // the strongest change below wins
  assert.equal(g.of('app/Http', true), 'C')
  assert.equal(g.of('routes', true), 'D')
  assert.equal(g.of('docs', true), 'U')
  assert.equal(g.of('docs/new', true), 'U')
  assert.equal(g.of('docs/new/a/b.md', false), 'U')
  assert.equal(g.of('vendor', true), 'I')
  assert.equal(g.of('vendor/x/y.php', false), 'I')
  assert.equal(g.of('config', true), null)
  assert.equal(g.changes, 5) // ignored paths are not changes
})
