import { assert, test } from 'orca/testing'
import { TARGETS, applyEol, convertText, type TargetId } from './convert'
import { CP437_HIGH, ENCODINGS, decode, detectEncoding } from './encoding'

const hex = (bytes: Uint8Array): string =>
  [...bytes].map((x) => x.toString(16).toUpperCase().padStart(2, '0')).join(' ')

test('CP932 keeps NEC extensions', () => {
  const r = convertText('日本語①', 'cp932')
  assert.equal(hex(r.bytes), '93 FA 96 7B 8C EA 87 40')
  assert.equal(r.unmappableTotal, 0)
  assert.equal(r.roundTrip, true)
})

test('strict Shift-JIS reports CP932-only characters with their position', () => {
  const r = convertText('A\r\nx①', 'shift_jis')
  assert.equal(r.unmappableTotal, 1)
  assert.deepEqual(r.unmappable[0], { line: 2, column: 2, char: '①', codePoint: 0x2460 })
  assert.equal(hex(r.bytes), '41 0D 0A 78 3F')
  assert.equal(r.roundTrip, false)
})

test('EUC-JP with half-width katakana', () => {
  assert.equal(hex(convertText('日本語ｶ', 'euc-jp').bytes), 'C6 FC CB DC B8 EC 8E B6')
})

test('half-width katakana in CP932 is one byte', () => {
  assert.equal(hex(convertText('ｶﾅ', 'cp932').bytes), 'B6 C5')
})

test('IBM extension kanji prefer the 0xFA-0xFC rows', () => {
  // 髙 is in both the NEC-selected IBM row (0xFBFC) and the IBM row; Windows writes FB FC.
  assert.equal(hex(convertText('髙', 'cp932').bytes), 'FB FC')
})

test('wave dash and minus from UTF-8 sources map to their CP932 look-alikes', () => {
  assert.equal(hex(convertText('〜−', 'cp932').bytes), '81 60 81 7C')
})

test('emoji cannot be encoded in CP932', () => {
  const r = convertText('a😀b', 'cp932')
  assert.equal(r.unmappableTotal, 1)
  assert.equal(r.unmappable[0].char, '😀')
  assert.equal(hex(r.bytes), '61 3F 62')
})

test('UTF-8 BOM and UTF-16 BOMs', () => {
  assert.equal(hex(convertText('A', 'utf-8-bom').bytes), 'EF BB BF 41')
  assert.equal(hex(convertText('A', 'utf-16le').bytes), 'FF FE 41 00')
  assert.equal(hex(convertText('A', 'utf-16be').bytes), 'FE FF 00 41')
  assert.equal(convertText('日本語', 'utf-16le').roundTrip, true)
})

test('line endings', () => {
  assert.equal(applyEol('a\nb\r\nc\rd', 'crlf'), 'a\r\nb\r\nc\r\nd')
  assert.equal(applyEol('a\r\nb\rc', 'lf'), 'a\nb\nc')
  assert.equal(convertText('a\nb', 'utf-8', 'crlf').lines, 2)
  assert.equal(hex(convertText('a\nb', 'cp932', 'crlf').bytes), '61 0D 0A 62')
})

test('every encoding in the menu can be a conversion target', () => {
  for (const e of ENCODINGS) assert.ok(TARGETS.some((t) => t.id === e.id), `missing target ${e.id}`)
})

test('each target writes its own script and reads it back unchanged', () => {
  const samples: Array<[TargetId, string]> = [
    ['gbk', '中文编码 €'],
    ['gb18030', '中文 𠀀 😀'],
    ['big5', '繁體中文'],
    ['euc-kr', '한국어 인코딩'],
    ['windows-1252', 'café ñ'],
    ['iso-8859-15', 'œuvre €'],
    ['windows-1250', 'Žluťoučký kůň'],
    ['windows-1251', 'Привет'],
    ['koi8-r', 'Привет'],
    ['koi8-u', 'Привіт'],
    ['ibm866', 'Привет'],
    ['windows-1253', 'Καλημέρα'],
    ['windows-1254', 'İstanbul ğ'],
    ['windows-1255', 'שלום'],
    ['windows-1256', 'مرحبا'],
    ['windows-874', 'สวัสดี'],
    ['windows-1258', 'Xin chào'],
    ['macintosh', 'Café ©'],
    ['iso-2022-jp', 'ASCII と日本語 mixed']
  ]
  for (const [target, text] of samples) {
    const r = convertText(text, target)
    assert.equal(r.unmappableTotal, 0, `${target}: unexpected unmappable`)
    assert.ok(r.roundTrip, `${target}: round trip`)
  }
})

test('GB18030 supplementary characters use the four-byte arithmetic range', () => {
  // U+20000 is 95 32 82 36 in GB18030.
  assert.equal(hex(convertText('\u{20000}', 'gb18030').bytes), '95 32 82 36')
})

test('ISO-2022-JP switches with escapes, returns to ASCII, and widens half-width katakana', () => {
  assert.equal(hex(convertText('a日b', 'iso-2022-jp').bytes), '61 1B 24 42 46 7C 1B 28 42 62')
  const r = convertText('ｶﾞ', 'iso-2022-jp')
  assert.equal(r.unmappableTotal, 0)
  assert.equal(decode(r.bytes, 'iso-2022-jp').text, 'カ゛')
})

test('a character outside a single-byte code page is reported and written as ?', () => {
  const r = convertText('Привет 日', 'windows-1252')
  assert.equal(r.unmappableTotal, 7)
  assert.equal(r.bytes[r.bytes.length - 1], 0x3f)
})

test('every table entry round-trips through its own decoder', () => {
  for (const e of ENCODINGS) {
    if (e.id.startsWith('utf-')) continue
    // Encode every character the decoder can produce from single and double bytes, then decode.
    const probe: string[] = []
    // Our own decode(): some ids (us-ascii, iso-8859-1) are windows-1252 labels in TextDecoder.
    const decoder = { decode: (b: Uint8Array) => decode(b, e.id).text }
    // Lone high bytes only for single-byte code pages: Node (ICU) maps a few lone bytes of CJK
    // encodings to private-use characters that the WHATWG decoders in Chromium reject.
    const singleByte = !['cp932', 'shift_jis', 'euc-jp', 'iso-2022-jp', 'gbk', 'gb18030', 'big5', 'euc-kr'].includes(e.id)
    for (let a = 0x80; a <= 0xff; a++) {
      if (singleByte || a === 0x80) probe.push(decoder.decode(Uint8Array.of(a)))
      if (!singleByte && (a === 0x80 || a === 0xff)) continue // not lead bytes in CJK encodings
      for (let b = 0x40; b <= 0xfe; b += 7) probe.push(decoder.decode(Uint8Array.of(a, b)))
    }
    // C1 controls are left out: Node maps some 0x80-0x9F bytes to them, Chromium does not.
    // Alias sources (〜 ‖ − — ¢ £ ¬) are written as their Japanese look-alikes on purpose.
    const chars = [...new Set(probe.join('').replace(/[\uFFFD\x00-\x9F\u301C\u2016\u2212\u2014\u00A2\u00A3\u00AC]/g, ''))].join('')
    const r = convertText(chars, e.id)
    if (e.id === 'shift_jis') continue // strict mode drops CP932-only rows by design
    assert.equal(r.unmappableTotal, 0, `${e.id}: ${r.unmappable.slice(0, 5).map((u) => u.char).join(' ')}`)
    assert.equal(decode(r.bytes, e.id).text, chars, `${e.id}: table round trip`)
  }
})

test('UTF-32 is written with a BOM, read back, and detected by it', () => {
  for (const target of ['utf-32le', 'utf-32be'] as const) {
    const r = convertText('a😀日', target)
    assert.equal(r.bytes.length, 16)
    assert.ok(r.roundTrip)
    assert.equal(detectEncoding(r.bytes).encoding, target)
  }
  assert.equal(hex(convertText('A', 'utf-32le').bytes), 'FF FE 00 00 41 00 00 00')
})

test('strict Latin-1, ASCII, CP437 and x-user-defined', () => {
  assert.equal(CP437_HIGH.length, 128)
  assert.equal(decode(Uint8Array.of(0x80, 0xb0, 0xc9, 0xe1, 0xfe), 'ibm437').text, 'Ç░╔ß■')
  assert.equal(hex(convertText('╔═╗', 'ibm437').bytes), 'C9 CD BB')
  assert.equal(decode(Uint8Array.of(0x80, 0xe9), 'iso-8859-1').text, '\u0080é')
  assert.equal(decode(Uint8Array.of(0x41, 0xe9), 'us-ascii').text, 'A\uFFFD')
  assert.equal(convertText('é', 'us-ascii').unmappableTotal, 1)
  assert.equal(decode(Uint8Array.of(0x80, 0xff), 'x-user-defined').text, '\uF780\uF7FF')
})

test('auto-detection falls back to UTF-8 when nothing fits better', () => {
  // A lone 0xFF breaks UTF-8, Shift-JIS and EUC-JP alike: ties go to UTF-8.
  assert.equal(detectEncoding(Uint8Array.of(0x41, 0xff)).encoding, 'utf-8')
})
