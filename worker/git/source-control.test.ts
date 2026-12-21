import { assert, test } from 'orca/testing'
import { commitUrlBase, numberDiffLines, parseBlame, parseConflicts, splitDiffFiles } from '../../shared/source-control'

test('multi-file history diff gives each file its own named patch', () => {
  const files = splitDiffFiles('commit abc\nmessage\ndiff --git a/docs/a.md b/docs/a.md\n--- a/docs/a.md\n+++ b/docs/a.md\n@@ -1 +1 @@\n-old\n+new\ndiff --git a/src/b.ts b/src/b.ts\n--- a/src/b.ts\n+++ b/src/b.ts\n@@ -2 +2 @@\n-x\n+y')
  assert.deepEqual(files.map((file) => file.path), ['docs/a.md', 'src/b.ts'])
  assert.ok(files[0].patch.includes('+new'))
  assert.ok(!files[0].patch.includes('src/b.ts'))
  assert.ok(files[1].patch.includes('+y'))
})

test('source diff numbers old and new lines separately across files', () => {
  const lines = numberDiffLines('diff --git a/a b/a\n--- a/a\n+++ b/a\n@@ -7,2 +7,3 @@\n context\n-old\n+new\n+extra\ndiff --git a/b b/b\n@@ -2 +4 @@\n-before\n+after')
  assert.deepEqual(lines.filter((line) => line.kind !== 'meta').map(({ oldNo, newNo }) => [oldNo, newNo]),
    [[7, 7], [8, null], [null, 8], [null, 9], [2, null], [null, 4]])
  assert.equal(lines[2].kind, 'meta')
})
import { parseCommitList, parseSourceHistory, parseStashList } from './source-control'

const A = 'a'.repeat(40)
const B = 'b'.repeat(40)
const SHA256 = 'c'.repeat(64)

test('source history keeps full hashes, merge parents, and ref labels', () => {
  const date = '2026-01-01T12:00:00+00:00'
  const fields = [A, B + ' ' + SHA256, 'Mai Nguyen', date, 'HEAD -> main', 'Merge legacy sources', B, '', 'Partial result']
  assert.deepEqual(parseSourceHistory(fields.join('\0')), [{
    hash: A, parents: [B, SHA256], author: 'Mai Nguyen', date, refs: 'HEAD -> main', subject: 'Merge legacy sources'
  }])
})

test('source: a commit list is full hashes and their subjects, ignoring stray fields', () => {
  const text = `${A}\0fix: keep data\0${B}\0Merge develop\0${SHA256}\0sha-256 repo\0`
  assert.deepEqual(parseCommitList(text), [
    { hash: A, subject: 'fix: keep data' },
    { hash: B, subject: 'Merge develop' },
    { hash: SHA256, subject: 'sha-256 repo' }
  ])
  // A short or non-hex token is not a commit, and an unpaired trailing field is dropped.
  assert.deepEqual(parseCommitList('abc\0nope\0'), [])
  assert.deepEqual(parseCommitList(`${A}\0only hash with no pair`), [{ hash: A, subject: 'only hash with no pair' }])
  assert.deepEqual(parseCommitList(''), [])
})

test('source: the stash list keeps its index, hash, branch, date and message', () => {
  const h = (c: string) => c.repeat(40)
  const text =
    `stash@{0}\x1f${h('1')}\x1f10 minutes ago\x1fWIP on develop: 1a2b3c4 fuel billing\0` +
    `stash@{1}\x1f${h('2')}\x1f1 day ago\x1fOn feature/fuel: manual stash\0` +
    `stash@{2}\x1f${h('3')}\x1f2 days ago\x1fWIP on main: tidy\0`
  assert.deepEqual(parseStashList(text), [
    { index: 0, hash: h('1'), message: 'WIP on develop: 1a2b3c4 fuel billing', branch: 'develop', date: '10 minutes ago' },
    { index: 1, hash: h('2'), message: 'On feature/fuel: manual stash', branch: 'feature/fuel', date: '1 day ago' },
    { index: 2, hash: h('3'), message: 'WIP on main: tidy', branch: 'main', date: '2 days ago' }
  ])
})

test('source: stash entries without a recognisable selector or branch are handled', () => {
  assert.deepEqual(parseStashList(''), [])
  assert.deepEqual(parseStashList('not-a-stash\x1fabc\x1fnow\x1fmessage\0'), [])
  const [only] = parseStashList(`stash@{0}\x1f${'a'.repeat(40)}\x1f\x1fcustom message with no "on" prefix\0`)
  assert.deepEqual(only, { index: 0, hash: 'a'.repeat(40), message: 'custom message with no "on" prefix', branch: null, date: '' })
})

test('conflict: splits text and a default-style hunk, keeping labels and line ending', () => {
  const text = 'line a\r\n<<<<<<< HEAD\r\n$price = 100;\r\n=======\r\n$price = 200;\r\n>>>>>>> develop\r\nline b\r\n'
  const { parts, count, eol } = parseConflicts(text)
  assert.equal(count, 1)
  assert.equal(eol, '\r\n')
  assert.deepEqual(parts[0], { text: ['line a'] })
  assert.deepEqual(parts[1], { hunk: { current: ['$price = 100;'], base: null, incoming: ['$price = 200;'], currentLabel: 'HEAD', incomingLabel: 'develop' } })
  assert.deepEqual(parts[2], { text: ['line b', ''] })
})

test('conflict: diff3 style keeps the common-ancestor base section', () => {
  const text = '<<<<<<< ours\na\n||||||| base\nb\n=======\nc\n>>>>>>> theirs\n'
  const { parts, count } = parseConflicts(text)
  assert.equal(count, 1)
  assert.deepEqual(parts[0].hunk, { current: ['a'], base: ['b'], incoming: ['c'], currentLabel: 'ours', incomingLabel: 'theirs' })
})

test('conflict: a file with no markers is one text part, and an unterminated hunk stays as text', () => {
  assert.deepEqual(parseConflicts('just code\nmore\n').count, 0)
  const broken = parseConflicts('<<<<<<< HEAD\nx\n=======\ny\n')
  assert.equal(broken.count, 0)
  assert.equal(broken.parts.length, 1)
  assert.ok(broken.parts[0].text!.join('\n').includes('<<<<<<< HEAD'))
})

test('blame: line-porcelain gives one entry per line with author, time, summary and hash', () => {
  const text =
    `${A} 1 1 2\n` +
    'author Dang Thi\n' +
    'author-mail <taynd@golineglobal.vn>\n' +
    'author-time 1700000000\n' +
    'author-tz +0700\n' +
    'summary fix: fuel totals\n' +
    'filename app.ts\n' +
    '\tconst a = 1\n' +
    `${B} 2 2 1\n` +
    'author Someone Else\n' +
    'author-mail <dev@example.com>\n' +
    'author-time 1690000000\n' +
    'summary chore: tidy\n' +
    'filename app.ts\n' +
    '\tconst b = 2\n'
  assert.deepEqual(parseBlame(text), [
    { hash: A, author: 'Dang Thi', email: 'taynd@golineglobal.vn', time: 1700000000, summary: 'fix: fuel totals', uncommitted: false },
    { hash: B, author: 'Someone Else', email: 'dev@example.com', time: 1690000000, summary: 'chore: tidy', uncommitted: false }
  ])
})

test('blame: the all-zero commit marks an uncommitted line, and empty input is no lines', () => {
  const zero = '0'.repeat(40)
  const text = `${zero} 3 3 1\nauthor Not Committed Yet\nauthor-mail <not.committed.yet>\nauthor-time 1710000000\nsummary Uncommitted\nfilename app.ts\n\tconst c = 3\n`
  assert.deepEqual(parseBlame(text), [
    { hash: zero, author: 'Not Committed Yet', email: 'not.committed.yet', time: 1710000000, summary: 'Uncommitted', uncommitted: true }
  ])
  assert.deepEqual(parseBlame(''), [])
})

test('blame: commit URL base handles https and scp-like remotes, GitLab subgroups and null', () => {
  assert.equal(commitUrlBase('https://github.com/acme/fuel.git'), 'https://github.com/acme/fuel/commit/')
  assert.equal(commitUrlBase('git@github.com:acme/fuel.git'), 'https://github.com/acme/fuel/commit/')
  assert.equal(commitUrlBase('https://gitlab.com/group/sub/fuel.git'), 'https://gitlab.com/group/sub/fuel/-/commit/')
  assert.equal(commitUrlBase('git@gitlab.com:group/sub/fuel'), 'https://gitlab.com/group/sub/fuel/-/commit/')
  assert.equal(commitUrlBase(''), null)
  assert.equal(commitUrlBase('C:/local/path'), null)
  assert.equal(commitUrlBase('/srv/git/bare.git'), null)
})
