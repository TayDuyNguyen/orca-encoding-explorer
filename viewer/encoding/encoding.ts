/**
 * Encoding detection and decoding for legacy source files.
 *
 * Pure functions over raw bytes: nothing here touches Orca, the DOM or the network, so the same
 * code runs in the editor frame and in `orca plugin test` (Node).
 */

/**
 * Every encoding the platform `TextDecoder` reads (the WHATWG Encoding Standard), plus a strict
 * Shift-JIS that refuses the CP932-only rows. `cp932` is WHATWG "shift_jis" (Windows-31J).
 */
const ALL_ENCODINGS = [
  { id: 'utf-8', label: 'UTF-8', group: 'Unicode' },
  { id: 'utf-16le', label: 'UTF-16 LE', group: 'Unicode' },
  { id: 'utf-16be', label: 'UTF-16 BE', group: 'Unicode' },
  { id: 'utf-32le', label: 'UTF-32 LE', group: 'Unicode' },
  { id: 'utf-32be', label: 'UTF-32 BE', group: 'Unicode' },
  { id: 'shift_jis', label: 'Shift-JIS (JIS X 0208, strict)', group: 'Japanese' },
  { id: 'cp932', label: 'CP932 (Windows-31J)', group: 'Japanese' },
  { id: 'euc-jp', label: 'EUC-JP', group: 'Japanese' },
  { id: 'iso-2022-jp', label: 'ISO-2022-JP (JIS)', group: 'Japanese' },
  { id: 'gbk', label: 'GBK (CP936)', group: 'Chinese' },
  { id: 'gb18030', label: 'GB18030', group: 'Chinese' },
  { id: 'big5', label: 'Big5 (CP950 / HKSCS)', group: 'Chinese' },
  { id: 'euc-kr', label: 'EUC-KR (CP949)', group: 'Korean' },
  { id: 'windows-1252', label: 'Windows-1252 (Western)', group: 'Western' },
  { id: 'iso-8859-1', label: 'ISO-8859-1 (Latin-1, strict)', group: 'Western' },
  { id: 'us-ascii', label: 'US-ASCII (7-bit)', group: 'Western' },
  { id: 'iso-8859-15', label: 'ISO-8859-15 (Latin-9)', group: 'Western' },
  { id: 'macintosh', label: 'Mac Roman', group: 'Western' },
  { id: 'windows-1250', label: 'Windows-1250 (Central European)', group: 'European' },
  { id: 'iso-8859-2', label: 'ISO-8859-2 (Latin-2)', group: 'European' },
  { id: 'iso-8859-3', label: 'ISO-8859-3 (Latin-3)', group: 'European' },
  { id: 'iso-8859-4', label: 'ISO-8859-4 (Baltic)', group: 'European' },
  { id: 'iso-8859-10', label: 'ISO-8859-10 (Nordic)', group: 'European' },
  { id: 'iso-8859-13', label: 'ISO-8859-13 (Baltic)', group: 'European' },
  { id: 'iso-8859-14', label: 'ISO-8859-14 (Celtic)', group: 'European' },
  { id: 'iso-8859-16', label: 'ISO-8859-16 (South-Eastern)', group: 'European' },
  { id: 'windows-1257', label: 'Windows-1257 (Baltic)', group: 'European' },
  { id: 'windows-1251', label: 'Windows-1251 (Cyrillic)', group: 'Cyrillic' },
  { id: 'koi8-r', label: 'KOI8-R', group: 'Cyrillic' },
  { id: 'koi8-u', label: 'KOI8-U', group: 'Cyrillic' },
  { id: 'iso-8859-5', label: 'ISO-8859-5 (Cyrillic)', group: 'Cyrillic' },
  { id: 'ibm866', label: 'IBM866 (DOS Cyrillic)', group: 'Cyrillic' },
  { id: 'x-mac-cyrillic', label: 'Mac Cyrillic', group: 'Cyrillic' },
  { id: 'windows-1253', label: 'Windows-1253 (Greek)', group: 'Other' },
  { id: 'iso-8859-7', label: 'ISO-8859-7 (Greek)', group: 'Other' },
  { id: 'windows-1254', label: 'Windows-1254 (Turkish)', group: 'Other' },
  { id: 'windows-1255', label: 'Windows-1255 (Hebrew)', group: 'Other' },
  { id: 'iso-8859-8', label: 'ISO-8859-8 (Hebrew, visual)', group: 'Other' },
  { id: 'iso-8859-8-i', label: 'ISO-8859-8-I (Hebrew, logical)', group: 'Other' },
  { id: 'windows-1256', label: 'Windows-1256 (Arabic)', group: 'Other' },
  { id: 'iso-8859-6', label: 'ISO-8859-6 (Arabic)', group: 'Other' },
  { id: 'windows-874', label: 'Windows-874 (Thai)', group: 'Other' },
  { id: 'windows-1258', label: 'Windows-1258 (Vietnamese)', group: 'Other' },
  { id: 'ibm437', label: 'CP437 (DOS, US)', group: 'DOS' },
  { id: 'x-user-defined', label: 'x-user-defined (bytes as U+F780-F7FF)', group: 'Other' }
] as const

export type EncodingId = (typeof ALL_ENCODINGS)[number]['id']

/** Encodings decoded here rather than by `TextDecoder` (no platform decoder, or not a strict one). */
const OWN_DECODERS: ReadonlySet<string> = new Set(['utf-32le', 'utf-32be', 'iso-8859-1', 'us-ascii', 'ibm437', 'x-user-defined'])

/** CP437 (IBM PC, DOS) bytes 0x80-0xFF; 0x00-0x7F are ASCII. */
export const CP437_HIGH =
  'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐' +
  '└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0'

/** True when this runtime can decode `id` (Chromium has them all; some Node builds lack a few). */
function supported(id: EncodingId): boolean {
  if (OWN_DECODERS.has(id)) return true
  try {
    new TextDecoder(id === 'cp932' ? 'shift_jis' : id)
    return true
  } catch {
    return false
  }
}

/** The encodings offered in the menus: every one this runtime can decode. */
export const ENCODINGS: ReadonlyArray<(typeof ALL_ENCODINGS)[number]> = ALL_ENCODINGS.filter((e) => supported(e.id))

export type Confidence = 'certain' | 'high' | 'medium' | 'low'

export type Detection = {
  encoding: EncodingId
  confidence: Confidence
  /** Short reason shown to the user, e.g. "BOM", "valid UTF-8". */
  reason: string
  bom: boolean
  /** No byte above 0x7F: every candidate decodes the file the same way. */
  asciiOnly: boolean
  /** Double-byte characters that exist only in CP932 (NEC / IBM extensions, user-defined area). */
  cp932Extensions: number
}

/** Display name of an encoding id; falls back to the id itself. */
export function encodingLabel(id: EncodingId): string {
  return ENCODINGS.find((e) => e.id === id)?.label ?? id
}

/** Accepts an ArrayBuffer or a Uint8Array and returns a Uint8Array view. */
const toBytes = (input: ArrayBuffer | Uint8Array): Uint8Array =>
  input instanceof Uint8Array ? input : new Uint8Array(input)

/** Byte-order mark at the start of the buffer, if any. */
export function detectBom(bytes: Uint8Array): { encoding: EncodingId; length: number } | null {
  // UTF-32 first: its little-endian BOM starts with the UTF-16 LE one.
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xfe && bytes[2] === 0 && bytes[3] === 0) {
    return { encoding: 'utf-32le', length: 4 }
  }
  if (bytes.length >= 4 && bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 0xfe && bytes[3] === 0xff) {
    return { encoding: 'utf-32be', length: 4 }
  }
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return { encoding: 'utf-8', length: 3 }
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return { encoding: 'utf-16le', length: 2 }
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return { encoding: 'utf-16be', length: 2 }
  }
  return null
}

/** Number of invalid sequences when the bytes are read as strict UTF-8 (no overlongs, no surrogates). */
export function countUtf8Errors(bytes: Uint8Array): number {
  let errors = 0
  let i = 0
  while (i < bytes.length) {
    const b = bytes[i]
    if (b < 0x80) {
      i++
      continue
    }
    let need = 0
    let lower = 0x80
    let upper = 0xbf
    if (b >= 0xc2 && b <= 0xdf) {
      need = 1
    } else if (b >= 0xe0 && b <= 0xef) {
      need = 2
      if (b === 0xe0) lower = 0xa0
      if (b === 0xed) upper = 0x9f
    } else if (b >= 0xf0 && b <= 0xf4) {
      need = 3
      if (b === 0xf0) lower = 0x90
      if (b === 0xf4) upper = 0x8f
    } else {
      errors++
      i++
      continue
    }
    let ok = true
    for (let k = 1; ok && k <= need; k++) {
      const c = bytes[i + k]
      if (c === undefined) {
        ok = false
        break
      }
      const lo = k === 1 ? lower : 0x80
      const hi = k === 1 ? upper : 0xbf
      if (c < lo || c > hi) ok = false
    }
    if (ok) {
      i += need + 1
    } else {
      errors++
      i++
    }
  }
  return errors
}

/** True for a Shift-JIS double-byte lead byte (0x81-0x9F, 0xE0-0xFC). */
export const isSjisLead = (b: number): boolean => (b >= 0x81 && b <= 0x9f) || (b >= 0xe0 && b <= 0xfc)
/** True for a Shift-JIS trail byte (0x40-0xFC except 0x7F). */
export const isSjisTrail = (b: number): boolean => b >= 0x40 && b <= 0xfc && b !== 0x7f
/** Lead bytes outside JIS X 0208: NEC special row (0x87), NEC-selected IBM (0xED-0xEE),
 *  user-defined area (0xF0-0xF9) and IBM extensions (0xFA-0xFC). */
export const isCp932OnlyLead = (b: number): boolean =>
  b === 0x87 || b === 0xed || b === 0xee || (b >= 0xf0 && b <= 0xfc)

type SjisScan = { errors: number; score: number; cp932Extensions: number }

/** Walks the bytes as Shift-JIS / CP932 and scores how much they look like Japanese text. */
export function scanShiftJis(bytes: Uint8Array): SjisScan {
  let errors = 0
  let score = 0
  let cp932Extensions = 0
  let i = 0
  while (i < bytes.length) {
    const b = bytes[i]
    if (b < 0x80) {
      i++
    } else if (b >= 0xa1 && b <= 0xdf) {
      // Half-width katakana; letters (0xA6-0xDF) are common in legacy screens, punctuation is not.
      // A pair of them (2.0) must outweigh the same two bytes read as one EUC-JP kanji (1.5).
      score += b >= 0xa6 ? 1 : 0.1
      i++
    } else if (isSjisLead(b)) {
      const t = bytes[i + 1]
      if (t !== undefined && isSjisTrail(t)) {
        if (isCp932OnlyLead(b)) cp932Extensions++
        // Hiragana / katakana rows and level-1/2 kanji are what real Japanese text is made of.
        if (b === 0x82 || b === 0x83) score += 2
        else if (b >= 0x88 && b <= 0x9f) score += 1.5
        else score += 1
        i += 2
      } else {
        errors++
        i++
      }
    } else {
      errors++
      i++
    }
  }
  return { errors, score, cp932Extensions }
}

/** Walks the bytes as EUC-JP and scores how much they look like Japanese text. */
export function scanEucJp(bytes: Uint8Array): { errors: number; score: number } {
  let errors = 0
  let score = 0
  let i = 0
  /** True for a defined EUC-JP double-byte value (0xA1-0xFE). */
  const inRange = (v: number | undefined): boolean => v !== undefined && v >= 0xa1 && v <= 0xfe
  while (i < bytes.length) {
    const b = bytes[i]
    if (b < 0x80) {
      i++
    } else if (b === 0x8e) {
      const t = bytes[i + 1]
      if (t !== undefined && t >= 0xa1 && t <= 0xdf) {
        score += 0.5
        i += 2
      } else {
        errors++
        i++
      }
    } else if (b === 0x8f) {
      if (inRange(bytes[i + 1]) && inRange(bytes[i + 2])) {
        score += 0.5
        i += 3
      } else {
        errors++
        i++
      }
    } else if (inRange(b)) {
      if (inRange(bytes[i + 1])) {
        if (b === 0xa4 || b === 0xa5) score += 2
        else if (b >= 0xb0 && b <= 0xf4) score += 1.5
        else score += 1
        i += 2
      } else {
        errors++
        i++
      }
    } else {
      errors++
      i++
    }
  }
  return { errors, score }
}

/** UTF-16 without a BOM: ASCII-heavy text leaves a zero in every other byte. */
export function guessUtf16(bytes: Uint8Array): EncodingId | null {
  const n = Math.min(bytes.length, 64 * 1024) & ~1
  if (n < 4) return null
  let evenZero = 0
  let oddZero = 0
  for (let i = 0; i < n; i += 2) {
    if (bytes[i] === 0) evenZero++
    if (bytes[i + 1] === 0) oddZero++
  }
  const pairs = n / 2
  if (oddZero / pairs > 0.3 && evenZero / pairs < 0.05) return 'utf-16le'
  if (evenZero / pairs > 0.3 && oddZero / pairs < 0.05) return 'utf-16be'
  return null
}

/** Picks the most likely encoding of the bytes. Never throws; empty input is UTF-8. */
export function detectEncoding(input: ArrayBuffer | Uint8Array): Detection {
  const bytes = toBytes(input)
  const bom = detectBom(bytes)
  if (bom) {
    return {
      encoding: bom.encoding,
      confidence: 'certain',
      reason: 'BOM',
      bom: true,
      asciiOnly: false,
      cp932Extensions: 0
    }
  }

  const utf16 = guessUtf16(bytes)
  if (utf16) {
    return {
      encoding: utf16,
      confidence: 'high',
      reason: 'zero bytes in alternate positions',
      bom: false,
      asciiOnly: false,
      cp932Extensions: 0
    }
  }

  let high = false
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] >= 0x80) {
      high = true
      break
    }
  }
  if (!high) {
    return {
      encoding: 'utf-8',
      confidence: 'certain',
      reason: 'ASCII only',
      bom: false,
      asciiOnly: true,
      cp932Extensions: 0
    }
  }

  if (countUtf8Errors(bytes) === 0) {
    return {
      encoding: 'utf-8',
      confidence: 'high',
      reason: 'valid UTF-8',
      bom: false,
      asciiOnly: false,
      cp932Extensions: 0
    }
  }

  const sjis = scanShiftJis(bytes)
  const euc = scanEucJp(bytes)
  const sjisId: EncodingId = sjis.cp932Extensions > 0 ? 'cp932' : 'shift_jis'
  /** Builds a Detection result for the chosen encoding, carrying the CP932 extension count. */
  const pick = (encoding: EncodingId, confidence: Confidence, reason: string): Detection => ({
    encoding,
    confidence,
    reason,
    bom: false,
    asciiOnly: false,
    cp932Extensions: encoding === 'euc-jp' ? 0 : sjis.cp932Extensions
  })

  if (sjis.errors === 0 && euc.errors > 0) {
    return pick(sjisId, 'high', sjisId === 'cp932' ? 'valid Shift-JIS with CP932 extensions' : 'valid Shift-JIS')
  }
  if (euc.errors === 0 && sjis.errors > 0) {
    return pick('euc-jp', 'high', 'valid EUC-JP')
  }
  if (sjis.errors === 0 && euc.errors === 0) {
    // Both structures fit; the character mix decides. Ties go to Shift-JIS (the usual default of legacy Windows tools).
    return euc.score > sjis.score
      ? pick('euc-jp', 'medium', 'EUC-JP character mix')
      : pick(sjisId, 'medium', 'Shift-JIS character mix')
  }
  // Nothing fits cleanly: take the one with the fewest broken sequences, UTF-8 on a tie.
  const utf8Errors = countUtf8Errors(bytes)
  const best = Math.min(utf8Errors, sjis.errors, euc.errors)
  if (utf8Errors === best) return pick('utf-8', 'low', `no encoding fits; UTF-8 has fewest errors (${utf8Errors})`)
  return euc.errors < sjis.errors
    ? pick('euc-jp', 'low', `fewest errors (${euc.errors})`)
    : pick(sjisId, 'low', `fewest errors (${sjis.errors})`)
}

export type Decoded = {
  text: string
  /** Characters replaced by U+FFFD because the bytes are not valid in the chosen encoding. */
  invalid: number
}

/** Counts U+FFFD characters, i.e. bytes the decoder could not map. */
const countReplacement = (text: string): number => {
  let n = 0
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 0xfffd) n++
  return n
}

/**
 * Strict Shift-JIS (JIS X 0208 + JIS X 0201): CP932-only characters become U+FFFD so they stand
 * out. Valid runs are handed to the platform decoder at character boundaries.
 */
function decodeStrictShiftJis(bytes: Uint8Array): string {
  const decoder = new TextDecoder('shift_jis')
  let out = ''
  let runStart = 0
  let i = 0
  /** Decodes the pending valid run (from `runStart` up to `end`) and appends it to the output. */
  const flush = (end: number): void => {
    if (end > runStart) out += decoder.decode(bytes.subarray(runStart, end))
  }
  while (i < bytes.length) {
    const b = bytes[i]
    if (isSjisLead(b) && bytes[i + 1] !== undefined && isSjisTrail(bytes[i + 1])) {
      if (isCp932OnlyLead(b)) {
        flush(i)
        out += '�'
        runStart = i + 2
      }
      i += 2
    } else if (b === 0x80 || b === 0xa0 || b >= 0xfd) {
      // Single bytes CP932 maps but JIS X 0201 / 0208 does not define.
      flush(i)
      out += '�'
      runStart = i + 1
      i++
    } else {
      i++
    }
  }
  flush(bytes.length)
  return out
}

/** Decodes UTF-32 (the platform has no decoder for it); invalid or surrogate values become U+FFFD and a matching BOM is skipped. */
function decodeUtf32(bytes: Uint8Array, littleEndian: boolean): string {
  const start = detectBom(bytes)?.encoding === (littleEndian ? 'utf-32le' : 'utf-32be') ? 4 : 0
  const parts: string[] = []
  let chunk: number[] = []
  for (let i = start; i < bytes.length; i += 4) {
    let cp = 0xfffd
    if (i + 3 < bytes.length) {
      const v = littleEndian
        ? bytes[i] | (bytes[i + 1] << 8) | (bytes[i + 2] << 16) | (bytes[i + 3] << 24)
        : (bytes[i] << 24) | (bytes[i + 1] << 16) | (bytes[i + 2] << 8) | bytes[i + 3]
      const u = v >>> 0
      if (u <= 0x10ffff && (u < 0xd800 || u > 0xdfff)) cp = u
    }
    chunk.push(cp)
    if (chunk.length >= 8192) {
      parts.push(String.fromCodePoint(...chunk))
      chunk = []
    }
  }
  parts.push(String.fromCodePoint(...chunk))
  return parts.join('')
}

/** Decodes a single-byte encoding through a per-byte mapping. */
function decodeBytewise(bytes: Uint8Array, map: (b: number) => number): string {
  const parts: string[] = []
  for (let i = 0; i < bytes.length; i += 8192) {
    const end = Math.min(bytes.length, i + 8192)
    const codes = new Array<number>(end - i)
    for (let j = i; j < end; j++) codes[j - i] = map(bytes[j])
    parts.push(String.fromCharCode(...codes))
  }
  return parts.join('')
}

/** Decodes the bytes for display. A leading BOM of the chosen encoding is dropped. */
export function decode(input: ArrayBuffer | Uint8Array, encoding: EncodingId): Decoded {
  const bytes = toBytes(input)
  let text: string
  switch (encoding) {
    case 'shift_jis':
      text = decodeStrictShiftJis(bytes)
      break
    case 'cp932':
      // WHATWG "shift_jis" is Windows-31J: it includes the NEC and IBM extensions.
      text = new TextDecoder('shift_jis').decode(bytes)
      break
    case 'utf-32le':
    case 'utf-32be':
      text = decodeUtf32(bytes, encoding === 'utf-32le')
      break
    case 'iso-8859-1':
      text = decodeBytewise(bytes, (b) => b) // true Latin-1: 0x80-0x9F are C1 controls
      break
    case 'us-ascii':
      text = decodeBytewise(bytes, (b) => (b < 0x80 ? b : 0xfffd))
      break
    case 'ibm437':
      text = decodeBytewise(bytes, (b) => (b < 0x80 ? b : CP437_HIGH.charCodeAt(b - 0x80)))
      break
    case 'x-user-defined':
      text = decodeBytewise(bytes, (b) => (b < 0x80 ? b : 0xf700 + b))
      break
    default:
      text = new TextDecoder(encoding).decode(bytes)
  }
  return { text, invalid: countReplacement(text) }
}

export type LineEnding = 'CRLF' | 'LF' | 'CR' | 'Mixed' | 'None'

/** Splits decoded text into lines the same way `lineByteRanges` splits the bytes. */
export function splitLines(text: string): { lines: string[]; eol: LineEnding } {
  let crlf = 0
  let lf = 0
  let cr = 0
  const lines: string[] = []
  let start = 0
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    if (c === 0x0d) {
      lines.push(text.slice(start, i))
      if (text.charCodeAt(i + 1) === 0x0a) {
        crlf++
        i++
      } else {
        cr++
      }
      start = i + 1
    } else if (c === 0x0a) {
      lines.push(text.slice(start, i))
      lf++
      start = i + 1
    }
  }
  lines.push(text.slice(start))
  const kinds = (crlf > 0 ? 1 : 0) + (lf > 0 ? 1 : 0) + (cr > 0 ? 1 : 0)
  const eol: LineEnding =
    kinds === 0 ? 'None' : kinds > 1 ? 'Mixed' : crlf > 0 ? 'CRLF' : lf > 0 ? 'LF' : 'CR'
  return { lines, eol }
}

/**
 * Byte offsets of each line (without its line break), so the raw bytes behind a line can be
 * shown. CR and LF never occur inside Shift-JIS, CP932, EUC-JP or UTF-8 multi-byte characters.
 */
export function lineByteRanges(
  input: ArrayBuffer | Uint8Array,
  encoding: EncodingId
): Array<[number, number]> {
  const bytes = toBytes(input)
  const bom = detectBom(bytes)
  const skip = bom && bom.encoding === encoding ? bom.length : 0
  const ranges: Array<[number, number]> = []
  const width = encoding.startsWith('utf-16') ? 2 : encoding.startsWith('utf-32') ? 4 : 1
  if (width > 1) {
    const le = encoding.endsWith('le')
    /** Reads one UTF-16/32 code unit at byte offset `i` with the file's byte order. */
    const unit = (i: number): number => {
      let v = 0
      for (let k = 0; k < width; k++) v = le ? v | (bytes[i + k] << (8 * k)) : (v << 8) | bytes[i + k]
      return v >>> 0
    }
    let start = skip
    let i = skip
    while (i + width - 1 < bytes.length) {
      const u = unit(i)
      if (u === 0x0d || u === 0x0a) {
        ranges.push([start, i])
        if (u === 0x0d && i + 2 * width - 1 < bytes.length && unit(i + width) === 0x0a) i += width
        start = i + width
      }
      i += width
    }
    ranges.push([start, bytes.length])
    return ranges
  }
  let start = skip
  for (let i = skip; i < bytes.length; i++) {
    const b = bytes[i]
    if (b === 0x0d || b === 0x0a) {
      ranges.push([start, i])
      if (b === 0x0d && bytes[i + 1] === 0x0a) i++
      start = i + 1
    }
  }
  ranges.push([start, bytes.length])
  return ranges
}

/** Hex dump of a byte range, at most `limit` bytes. */
export function hexOf(input: ArrayBuffer | Uint8Array, start: number, end: number, limit = 512): string {
  const bytes = toBytes(input)
  const stop = Math.min(end, start + limit)
  const parts: string[] = []
  for (let i = start; i < stop; i++) parts.push(bytes[i].toString(16).toUpperCase().padStart(2, '0'))
  return parts.join(' ') + (end > stop ? ` … (+${end - stop} bytes)` : '')
}
