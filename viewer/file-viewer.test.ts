import { assert, test } from 'orca/testing'
import { decode, detectEncoding, hexOf, lineByteRanges, splitLines } from './encoding/encoding'
import { renderLine, tokenizeLine, lineStates } from './highlight/highlight'
import { findMatches, parseLineTarget } from './search'

const b = (...xs: number[]): Uint8Array => new Uint8Array(xs)
const ascii = (s: string): number[] => [...s].map((c) => c.charCodeAt(0))

// "日本語" in each encoding.
const SJIS_NIHONGO = [0x93, 0xfa, 0x96, 0x7b, 0x8c, 0xea]
const EUC_NIHONGO = [0xc6, 0xfc, 0xcb, 0xdc, 0xb8, 0xec]
// "①" exists only in CP932 (NEC special row 0x87).
const CP932_CIRCLED_ONE = [0x87, 0x40]

test('BOMs are certain', () => {
  assert.equal(detectEncoding(b(0xef, 0xbb, 0xbf, ...ascii('x'))).encoding, 'utf-8')
  assert.equal(detectEncoding(b(0xff, 0xfe, 0x41, 0x00)).encoding, 'utf-16le')
  assert.equal(detectEncoding(b(0xfe, 0xff, 0x00, 0x41)).encoding, 'utf-16be')
  assert.equal(detectEncoding(b(0xff, 0xfe, 0x41, 0x00)).confidence, 'certain')
})

test('UTF-16 without BOM is found from zero bytes', () => {
  const le = new Uint8Array(ascii("Private Sub Form_Load()\r\n").flatMap((c) => [c, 0]))
  const be = new Uint8Array(ascii("Private Sub Form_Load()\r\n").flatMap((c) => [0, c]))
  assert.equal(detectEncoding(le).encoding, 'utf-16le')
  assert.equal(detectEncoding(be).encoding, 'utf-16be')
  assert.equal(decode(le, 'utf-16le').text, 'Private Sub Form_Load()\r\n')
})

test('ASCII only and valid UTF-8', () => {
  assert.equal(detectEncoding(b(...ascii('Dim a As Long'))).asciiOnly, true)
  const utf8 = new TextEncoder().encode("' 日本語のコメント")
  assert.equal(detectEncoding(utf8).encoding, 'utf-8')
})

test('Shift-JIS Japanese text', () => {
  const bytes = b(...ascii("' "), ...SJIS_NIHONGO, ...ascii('\r\nDim x\r\n'))
  const d = detectEncoding(bytes)
  assert.equal(d.encoding, 'shift_jis')
  assert.equal(d.confidence, 'high')
  assert.equal(decode(bytes, d.encoding).text, "' 日本語\r\nDim x\r\n")
})

test('CP932 extensions switch the detection to CP932', () => {
  const bytes = b(...SJIS_NIHONGO, ...CP932_CIRCLED_ONE)
  const d = detectEncoding(bytes)
  assert.equal(d.encoding, 'cp932')
  assert.equal(d.cp932Extensions, 1)
  assert.equal(decode(bytes, 'cp932').text, '日本語①')
  // Strict Shift-JIS shows the CP932-only character as invalid instead of guessing.
  const strict = decode(bytes, 'shift_jis')
  assert.equal(strict.text, '日本語�')
  assert.equal(strict.invalid, 1)
})

test('EUC-JP Japanese text', () => {
  // "日本語です" ("です" = A4 C7 A4 B9): hiragana rows make EUC-JP win.
  const bytes = b(...EUC_NIHONGO, 0xa4, 0xc7, 0xa4, 0xb9)
  const d = detectEncoding(bytes)
  assert.equal(d.encoding, 'euc-jp')
  assert.equal(decode(bytes, 'euc-jp').text, '日本語です')
})

test('half-width katakana stays Shift-JIS', () => {
  // "ｶﾅ" (B6 C5) is also a valid EUC-JP pair; ties go to Shift-JIS.
  const d = detectEncoding(b(...ascii('Caption = "'), 0xb6, 0xc5, ...ascii('"')))
  assert.equal(d.encoding, 'shift_jis')
  assert.equal(decode(b(0xb6, 0xc5), 'shift_jis').text, 'ｶﾅ')
})

test('wrong manual encoding reports invalid characters', () => {
  const bytes = b(...SJIS_NIHONGO)
  assert.ok(decode(bytes, 'utf-8').invalid > 0)
})

test('lines and byte ranges line up', () => {
  const bytes = b(...ascii('A\r\n'), ...SJIS_NIHONGO, ...ascii('\nB'))
  const { lines, eol } = splitLines(decode(bytes, 'shift_jis').text)
  assert.deepEqual(lines, ['A', '日本語', 'B'])
  assert.equal(eol, 'Mixed')
  const ranges = lineByteRanges(bytes, 'shift_jis')
  assert.deepEqual(ranges, [[0, 1], [3, 9], [10, 11]])
  assert.equal(hexOf(bytes, ranges[1][0], ranges[1][1]), '93 FA 96 7B 8C EA')
})

test('UTF-16 byte ranges skip the BOM', () => {
  const bytes = b(0xff, 0xfe, 0x41, 0, 0x0d, 0, 0x0a, 0, 0x42, 0)
  assert.deepEqual(lineByteRanges(bytes, 'utf-16le'), [[2, 4], [8, 10]])
})

test('decoding never changes the input bytes', () => {
  const bytes = b(...SJIS_NIHONGO, ...CP932_CIRCLED_ONE)
  const copy = bytes.slice()
  for (const enc of ['utf-8', 'shift_jis', 'cp932', 'euc-jp', 'utf-16le', 'utf-16be'] as const) decode(bytes, enc)
  assert.deepEqual([...bytes], [...copy])
})

test('Basic tokens: keywords, strings, comments, hex numbers', () => {
  const line = `Private Const A As Long = &HFF ' note "x"`
  const types = tokenizeLine(line, 'basic').map((t) => `${t.type}:${line.slice(t.start, t.end)}`)
  assert.ok(types.includes('kw:Private'))
  assert.ok(types.includes('type:Long'))
  assert.ok(types.includes('num:&HFF'))
  assert.ok(types.includes(`com:' note "x"`))
  const str = `s = "it''s ' not a comment"`
  assert.ok(tokenizeLine(str, 'basic').some((t) => t.type === 'str' && str.slice(t.start, t.end) === `"it''s ' not a comment"`))
})

test('SQL block comments carry across lines', () => {
  const lines = ['SELECT 1 /* start', 'still comment', 'end */ FROM t']
  const states = lineStates(lines, 'sql')
  assert.equal(tokenizeLine(lines[1], 'sql', states[1])[0].type, 'com')
  const last = tokenizeLine(lines[2], 'sql', states[2])
  assert.ok(last.some((t) => t.type === 'kw' && lines[2].slice(t.start, t.end) === 'FROM'))
})

test('rendered HTML escapes file content', () => {
  const line = '<script>alert(1)</script>'
  const html = renderLine(line, tokenizeLine(line, 'plain'))
  assert.ok(!html.includes('<script>'))
  assert.match(html, /&lt;script&gt;/)
})

test('search: case, whole word, regex, invalid regex', () => {
  const lines = ['Dim Name As String', 'name = "x"', 'Rename']
  const opts = { caseSensitive: false, regex: false, wholeWord: false }
  assert.equal(findMatches(lines, 'name', opts).matches.length, 3)
  assert.equal(findMatches(lines, 'name', { ...opts, caseSensitive: true }).matches.length, 2)
  assert.equal(findMatches(lines, 'name', { ...opts, wholeWord: true }).matches.length, 2)
  assert.equal(findMatches(lines, '^\\w+', { ...opts, regex: true }).matches.length, 3)
  assert.ok(findMatches(lines, '(', { ...opts, regex: true }).error)
  assert.equal(findMatches(['日本語の日本'], '日本', opts).matches.length, 2)
})

test('marks wrap matches inside tokens', () => {
  const line = 'Dim Name'
  const html = renderLine(line, tokenizeLine(line, 'basic'), [{ start: 4, end: 8, current: true }])
  assert.match(html, /<mark class="hit current">Name<\/mark>/)
})

test('go to line: absolute, clamped, relative and invalid', () => {
  assert.equal(parseLineTarget('120', 500), 119)
  assert.equal(parseLineTarget(' 7:3 ', 500), 6)
  assert.equal(parseLineTarget('0', 500), 0)
  assert.equal(parseLineTarget('9999', 500), 499)
  assert.equal(parseLineTarget('-1', 500), 499)
  assert.equal(parseLineTarget('+10', 500, 20), 30)
  assert.equal(parseLineTarget('-30', 500, 20), 0)
  assert.equal(parseLineTarget('abc', 500), null)
  assert.equal(parseLineTarget('', 500), null)
  assert.equal(parseLineTarget('5', 0), null)
})
