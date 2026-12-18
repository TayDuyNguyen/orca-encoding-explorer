import { assert, test } from 'orca/testing'
import { dataUrl, hexDump, imageFormat, imageMime, toBase64 } from './binary'

const bytes = (...parts: Array<number[] | string>): Uint8Array =>
  Uint8Array.from(parts.flatMap((p) => (typeof p === 'string' ? Array.from(p, (c) => c.charCodeAt(0)) : p)))

test('image formats are recognized from their first bytes, not the name', () => {
  assert.equal(imageMime(bytes([0x89], 'PNG', [0x0d, 0x0a, 0x1a, 0x0a, 0, 0])), 'image/png')
  assert.equal(imageMime(bytes([0xff, 0xd8, 0xff, 0xe0])), 'image/jpeg')
  assert.equal(imageMime(bytes('GIF89a', [1, 0])), 'image/gif')
  assert.equal(imageMime(bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8 ')), 'image/webp')
  const bmp = bytes('BM', new Array(30).fill(0))
  bmp[14] = 40
  assert.equal(imageMime(bmp), 'image/bmp')
  assert.equal(imageMime(bytes('BMW cars are listed in this plain text file.')), null)
  assert.equal(imageMime(bytes([0, 0, 1, 0, 1, 0])), 'image/x-icon')
  assert.equal(imageMime(bytes([0, 0, 0, 0x1c], 'ftypavif')), 'image/avif')
  assert.equal(imageMime(bytes('PK', [3, 4])), null)
  assert.equal(imageMime(bytes('MZ', [0x90, 0])), null)
  assert.equal(imageMime(new Uint8Array(0)), null)
  assert.equal(imageFormat('image/x-icon'), 'ICO')
  assert.equal(imageFormat('image/png'), 'PNG')
})

test('base64 matches btoa for sizes past one chunk', () => {
  const big = Uint8Array.from({ length: 70000 }, (_, i) => (i * 7) & 0xff)
  let raw = ''
  for (const b of big) raw += String.fromCharCode(b)
  assert.equal(toBase64(big), btoa(raw))
  assert.equal(dataUrl(bytes('hi'), 'image/png'), 'data:image/png;base64,aGk=')
})

test('hex dump: offset, two groups of eight, printable ASCII, short last row padded', () => {
  const data = bytes('Hello world', [0x0a, 0, 1, 2, 3], 'AB')
  const rows = hexDump(data).split('\n')
  assert.equal(rows.length, 2)
  assert.equal(rows[0], '00000000  48 65 6c 6c 6f 20 77 6f  72 6c 64 0a 00 01 02 03  |Hello world.....|')
  assert.equal(rows[1], `00000010  41 42 ${'   '.repeat(6)} ${'   '.repeat(8)} |AB|`)
  assert.equal(rows[0].length, rows[1].length - 'AB'.length + 16)
  assert.equal(hexDump(data, 16).split('\n').length, 1)
  assert.equal(hexDump(data, 0, 8), '00000000  48 65 6c 6c 6f 20 77 6f  ' + '   '.repeat(8) + ' |Hello wo|')
  assert.equal(hexDump(new Uint8Array(0)), '')
})
