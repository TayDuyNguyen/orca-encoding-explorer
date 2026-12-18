import { assert, test } from 'orca/testing'
import { LANGUAGES, languageForFileType, lineStates, renderLine, tokenizeLine } from './highlight'
import { LANG_DEFS } from './languages'

const kinds = (line: string, language: string, state = 0): string[] =>
  tokenizeLine(line, language, state)
    .filter((t) => t.type !== 'text' && t.type !== 'op')
    .map((t) => `${t.type}:${line.slice(t.start, t.end)}`)

test('the Highlight menu lists every language once, grouped', () => {
  assert.ok(LANGUAGES.length >= 60, `only ${LANGUAGES.length} languages`)
  assert.equal(new Set(LANGUAGES.map((l) => l.id)).size, LANGUAGES.length)
  for (const l of LANGUAGES) assert.ok(l.group, `${l.id} has no group`)
})

test('file names and suffixes pick the language', () => {
  const cases: Array<[string, string]> = [
    ['frm', 'basic'], ['sql', 'sql'], ['vbp', 'ini'], ['ts', 'typescript'], ['tsx', 'typescript'],
    ['php', 'php'], ['py', 'python'], ['cs', 'csharp'], ['java', 'java'], ['go', 'go'], ['rs', 'rust'],
    ['html', 'html'], ['vue', 'html'], ['xml', 'xml'], ['json', 'json'], ['yml', 'yaml'], ['md', 'markdown'],
    ['ps1', 'powershell'], ['bat', 'batch'], ['sh', 'shell'], ['cob', 'cobol'], ['pas', 'pascal'],
    ['diff', 'diff'], ['Dockerfile', 'dockerfile'], ['Makefile', 'makefile'], ['Gemfile', 'ruby'],
    ['.FRM', 'basic'], ['unknownext', 'plain'], [undefined as unknown as string, 'plain']
  ]
  for (const [type, lang] of cases) assert.equal(languageForFileType(type), lang, `${type}`)
})

test('C-like: keywords, types, strings, comments, numbers, preprocessor', () => {
  const out = kinds('#include <stdio.h> int main() { return 0x1F; } // done', 'c')
  assert.ok(out.includes('kw:#include'))
  assert.ok(out.includes('type:int'))
  assert.ok(out.includes('kw:return'))
  assert.ok(out.includes('num:0x1F'))
  assert.ok(out.includes('com:// done'))
  assert.deepEqual(kinds('const s = "a\\"b" // x', 'javascript'), ['kw:const', 'str:"a\\"b"', 'com:// x'])
})

test('block comments and multi-line strings carry over lines', () => {
  const js = ['let a = 1 /* start', 'still comment', 'end */ let b = `x', 'y` + 2']
  const s = lineStates(js, 'javascript')
  assert.deepEqual(kinds(js[1], 'javascript', s[1]), ['com:still comment'])
  assert.deepEqual(kinds(js[2], 'javascript', s[2]).slice(0, 2), ['com:end */', 'kw:let'])
  assert.equal(kinds(js[3], 'javascript', s[3])[0], 'str:y`')
  const py = ['x = """doc', 'more', 'end""" + 1']
  const ps = lineStates(py, 'python')
  assert.deepEqual(kinds(py[1], 'python', ps[1]), ['str:more'])
  assert.deepEqual(kinds(py[2], 'python', ps[2]), ['str:end"""', 'num:1'])
})

test('markup: tags, attributes, strings, comments over lines', () => {
  const html = ['<div class="a" id=\'b\'>Hi &amp; bye</div> <!-- note', 'still -->']
  const s = lineStates(html, 'html')
  const first = kinds(html[0], 'html', s[0])
  for (const k of ['kw:div', 'key:class', 'str:"a"', "str:'b'", 'num:&amp;', 'com:<!-- note']) assert.ok(first.includes(k), k)
  assert.deepEqual(kinds(html[1], 'html', s[1]), ['com:still -->'])
})

test('Markdown, YAML, JSON, diff, batch, PHP variables', () => {
  const md = ['# Title', '```js', 'code', '```', 'use `x` and **bold**']
  const ms = lineStates(md, 'markdown')
  assert.deepEqual(kinds(md[0], 'markdown', ms[0]), ['sec:# Title'])
  assert.deepEqual(kinds(md[2], 'markdown', ms[2]), ['str:code'])
  assert.deepEqual(kinds(md[4], 'markdown', ms[4]), ['str:`x`', 'kw:**bold**'])
  assert.deepEqual(kinds('name: "x" # c', 'yaml'), ['key:name', 'str:"x"', 'com:# c'])
  assert.deepEqual(kinds('{"a": true}', 'json'), ['key:"a"', 'num:true'])
  assert.deepEqual(kinds('+added', 'diff'), ['com:+added'])
  assert.deepEqual(kinds('REM note', 'batch'), ['com:REM note'])
  assert.deepEqual(kinds('$x = null;', 'php'), ['key:$x', 'num:null'])
})

test('every language: tokens are sorted, inside the line, never overlap, and render escaped', () => {
  const samples = [
    'if (x < 10 && y > "a<b>") { return \'q\' } // c # d -- e ; f % g',
    '/* open " \' ` <!-- {- (* """ \'\'\' [[ =begin',
    '  key: value = 1.5e3 @dec $var %v& <tag attr="v"> </tag> ```',
    '\t日本語 ｶﾅ é ü \\ \\\\ "unterminated',
    ''
  ]
  for (const l of LANGUAGES) {
    const states = lineStates(samples, l.id)
    samples.forEach((line, n) => {
      const tokens = tokenizeLine(line, l.id, states[n])
      let end = 0
      for (const t of tokens) {
        assert.ok(t.start >= end && t.end > t.start && t.end <= line.length, `${l.id} line ${n}: bad token ${JSON.stringify(t)}`)
        end = t.end
      }
      assert.ok(!renderLine(line, tokens).includes('<tag'), `${l.id}: markup leaked`)
    })
  }
  assert.ok(LANG_DEFS.length >= 55)
})
