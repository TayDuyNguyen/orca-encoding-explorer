/**
 * Whole-file conversion: encodes decoded text into a target encoding and line-ending style.
 *
 * Browsers only ship a UTF-8 encoder, so every other encoder is built at run time by inverting
 * the platform decoder: over the 128 high bytes for single-byte code pages, over every
 * double-byte code for CJK encodings, plus the four-byte BMP range and the algorithmic
 * supplementary range for GB18030. ISO-2022-JP reuses the JIS X 0208 rows of EUC-JP. Pure: no
 * Orca, no DOM, no network; the result is returned as bytes for the caller to save as a new file.
 */
import { ENCODINGS, decode, encodingLabel, isCp932OnlyLead, isSjisLead, isSjisTrail, type EncodingId } from './encoding'

export type TargetId = EncodingId | 'utf-8-bom'
export type EolMode = 'keep' | 'crlf' | 'lf'

export const TARGETS: ReadonlyArray<{ id: TargetId; label: string; group: string }> = [
  { id: 'utf-8', label: 'UTF-8', group: 'Unicode' },
  { id: 'utf-8-bom', label: 'UTF-8 with BOM', group: 'Unicode' },
  ...ENCODINGS.filter((e) => e.id !== 'utf-8').map((e) => ({
    id: e.id,
    label: e.id.startsWith('utf-16') || e.id.startsWith('utf-32') ? `${e.label} (BOM)` : e.label,
    group: e.group
  }))
]

export const EOL_MODES: ReadonlyArray<{ id: EolMode; label: string }> = [
  { id: 'keep', label: 'Keep as is' },
  { id: 'crlf', label: 'CRLF (Windows)' },
  { id: 'lf', label: 'LF (Unix)' }
]

export type Unmappable = { line: number; column: number; char: string; codePoint: number }

export type ConvertResult = {
  bytes: Uint8Array
  /** First `MAX_REPORTED` characters the target cannot hold; each was written as `?`. */
  unmappable: Unmappable[]
  unmappableTotal: number
  /** Decoding the output with the target gives back exactly the (line-ending adjusted) input. */
  roundTrip: boolean
  lines: number
}

export const MAX_REPORTED = 200

/** Display name of a target encoding; plain UTF-8 and UTF-8 with BOM share one decoder but differ here. */
export const targetLabel = (id: TargetId): string =>
  id === 'utf-8-bom' ? 'UTF-8 with BOM' : encodingLabel(id)

/** Decoder used to read a target back, for the round-trip check. */
export function decoderFor(target: TargetId): EncodingId {
  return target === 'utf-8-bom' ? 'utf-8' : target
}

/** Rewrites every line break to the chosen style; "keep" returns the text unchanged. */
export function applyEol(text: string, mode: EolMode): string {
  if (mode === 'crlf') return text.replace(/\r\n|\r|\n/g, '\r\n')
  if (mode === 'lf') return text.replace(/\r\n|\r/g, '\n')
  return text
}

/**
 * Characters that UTF-8 sources commonly use where CP932 / EUC-JP data has a look-alike
 * (the classic "wave dash" problem). Each maps to the code point the Japanese decoder produces.
 * Applied to every table, but only where the target lacks the original character.
 */
const ALIASES: ReadonlyArray<[number, number]> = [
  [0x301c, 0xff5e], // WAVE DASH -> FULLWIDTH TILDE
  [0x2016, 0x2225], // DOUBLE VERTICAL LINE -> PARALLEL TO
  [0x2212, 0xff0d], // MINUS SIGN -> FULLWIDTH HYPHEN-MINUS
  [0x2014, 0x2015], // EM DASH -> HORIZONTAL BAR
  [0x00a2, 0xffe0], // CENT SIGN -> FULLWIDTH CENT SIGN
  [0x00a3, 0xffe1], // POUND SIGN -> FULLWIDTH POUND SIGN
  [0x00ac, 0xffe2] // NOT SIGN -> FULLWIDTH NOT SIGN
]

type Table = Map<number, number[]> // code point -> bytes

const tables = new Map<string, Table>()

/** Lets look-alike characters (see ALIASES) reuse the bytes of their Japanese counterpart when the target has no entry of its own. */
function addAliases(table: Table): Table {
  for (const [from, to] of ALIASES) {
    const bytes = table.get(to)
    if (bytes !== undefined && !table.has(from)) table.set(from, bytes)
  }
  return table
}

/** Decodes `bytes`; returns the code point only when they make exactly one non-ASCII character. */
function single(decoder: TextDecoder, bytes: Uint8Array): number | null {
  const chars = [...decoder.decode(bytes)]
  if (chars.length !== 1) return null
  const cp = chars[0].codePointAt(0) ?? 0xfffd
  return cp === 0xfffd || cp < 0x80 ? null : cp
}

/** Inverts a decoder over the given byte sequences; the first sequence for a character wins. */
function invert(encoding: string, sequences: Iterable<number[]>, table: Table = new Map()): Table {
  const decoder = new TextDecoder(encoding)
  for (const seq of sequences) {
    const cp = single(decoder, Uint8Array.from(seq))
    if (cp !== null && !table.has(cp)) table.set(cp, seq)
  }
  return table
}

/** Every lead/trail byte pair whose trail byte passes the `trail` test. */
function* pairs(leads: Iterable<number>, trail: (b: number) => boolean): Generator<number[]> {
  for (const lead of leads) for (let t = 0x40; t <= 0xfe; t++) if (trail(t)) yield [lead, t]
}

/** Inclusive list of integers from `from` to `to`. */
const range = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, i) => from + i)

/** Code point -> bytes table for Shift-JIS; `strict` drops the CP932-only extension rows, otherwise they are included. */
function buildSjisTable(strict: boolean): Table {
  const table: Table = new Map()
  table.set(0x80, [0x80]) // WHATWG Shift-JIS reads a lone 0x80 as U+0080
  for (let b = 0xa1; b <= 0xdf; b++) table.set(0xff61 + (b - 0xa1), [b])
  // NEC-selected IBM rows (0xED-0xEE) duplicate the IBM rows; like Windows, prefer 0xFA-0xFC.
  const leads = range(0x81, 0xfc).filter((l) => isSjisLead(l) && l !== 0xed && l !== 0xee && !(strict && isCp932OnlyLead(l)))
  if (!strict) leads.push(0xed, 0xee)
  return invert('shift_jis', pairs(leads, isSjisTrail), table)
}

/** Code point -> bytes table for EUC-JP, with half-width katakana as 0x8E + byte. Also serves ISO-2022-JP. */
function buildEucJpTable(): Table {
  const table: Table = new Map()
  for (let b = 0xa1; b <= 0xdf; b++) table.set(0xff61 + (b - 0xa1), [0x8e, b])
  return invert('euc-jp', pairs(range(0xa1, 0xfe), (t) => t >= 0xa1), table)
}

/** Every four-byte GB18030 sequence for the Basic Multilingual Plane. */
function* gb18030FourByte(): Generator<number[]> {
  // Four-byte codes of the BMP: 81 30 81 30 .. 84 31 A4 39; the rest of 0x84 decodes to U+FFFD.
  for (let a = 0x81; a <= 0x84; a++)
    for (let b = 0x30; b <= 0x39; b++)
      for (let c = 0x81; c <= 0xfe; c++) for (let d = 0x30; d <= 0x39; d++) yield [a, b, c, d]
}

/** Builds the encode table for a target by inverting the platform decoder (or our own decoder for the single-byte tables the platform lacks). */
function buildTable(target: EncodingId): Table {
  switch (target) {
    case 'cp932':
      return buildSjisTable(false)
    case 'shift_jis':
      return buildSjisTable(true)
    case 'euc-jp':
    case 'iso-2022-jp':
      return buildEucJpTable()
    case 'gbk':
    case 'gb18030': {
      const table = invert(target, [[0x80]]) // 0x80 is the euro sign
      invert(target, pairs(range(0x81, 0xfe), (t) => t !== 0x7f && t !== 0xff), table)
      return target === 'gb18030' ? invert(target, gb18030FourByte(), table) : table
    }
    case 'big5':
      // Big5 proper first, then the HKSCS rows (0x81-0xA0), as the WHATWG encoder prefers.
      return invert(target, pairs([...range(0xa1, 0xfe), ...range(0x81, 0xa0)], (t) => t <= 0x7e || t >= 0xa1))
    case 'euc-kr':
      return invert(target, pairs(range(0x81, 0xfe), (t) => t >= 0x41))
    case 'iso-8859-1':
    case 'us-ascii':
    case 'ibm437':
    case 'x-user-defined': {
      // Decoded here, not by TextDecoder: invert our own decoder over the high bytes.
      const table: Table = new Map()
      for (let b = 0x80; b <= 0xff; b++) {
        const cp = decode(Uint8Array.of(b), target).text.codePointAt(0) ?? 0xfffd
        if (cp !== 0xfffd && !table.has(cp)) table.set(cp, [b])
      }
      return table
    }
    default:
      return invert(target, range(0x80, 0xff).map((b) => [b]))
  }
}

/** Encode table for a target, built on first use and cached because building it decodes thousands of sequences. */
function tableFor(target: EncodingId): Table {
  let table = tables.get(target)
  if (!table) {
    table = addAliases(buildTable(target))
    tables.set(target, table)
  }
  return table
}

/** GB18030 four-byte code for a supplementary-plane character (an arithmetic range). */
function gb18030Astral(cp: number): number[] {
  let n = cp - 0x10000 + 189000
  const d = n % 10
  n = Math.floor(n / 10)
  const c = n % 126
  n = Math.floor(n / 126)
  const b = n % 10
  const a = Math.floor(n / 10)
  return [0x81 + a, 0x30 + b, 0x81 + c, 0x30 + d]
}

const ESC_ASCII = [0x1b, 0x28, 0x42] // ESC ( B
const ESC_JIS0208 = [0x1b, 0x24, 0x42] // ESC $ B

/** Growable byte buffer. */
class ByteSink {
  private buf = new Uint8Array(1024)
  length = 0
  push(b: number): void {
    if (this.length === this.buf.length) {
      const next = new Uint8Array(this.buf.length * 2)
      next.set(this.buf)
      this.buf = next
    }
    this.buf[this.length++] = b
  }
  bytes(): Uint8Array {
    return this.buf.slice(0, this.length)
  }
}

/** Encodes text as UTF-32 with a BOM; characters are written by code point. */
function encodeUtf32(text: string, littleEndian: boolean): Uint8Array {
  const cps = Array.from(text, (c) => c.codePointAt(0) ?? 0xfffd)
  const out = new Uint8Array(4 + cps.length * 4)
  const view = new DataView(out.buffer)
  view.setUint32(0, 0xfeff, littleEndian)
  cps.forEach((cp, i) => view.setUint32(4 + i * 4, cp, littleEndian))
  return out
}

/** Encodes text as UTF-16 with a BOM; surrogate pairs are written as they are in the string. */
function encodeUtf16(text: string, littleEndian: boolean): Uint8Array {
  const out = new Uint8Array(2 + text.length * 2)
  const view = new DataView(out.buffer)
  view.setUint16(0, 0xfeff, littleEndian)
  for (let i = 0; i < text.length; i++) view.setUint16(2 + i * 2, text.charCodeAt(i), littleEndian)
  return out
}

/** Converts decoded text. Characters the target cannot hold are written as `?` and reported. */
export function convertText(text: string, target: TargetId, eol: EolMode = 'keep'): ConvertResult {
  const source = applyEol(text, eol)
  const unmappable: Unmappable[] = []
  let unmappableTotal = 0
  let bytes: Uint8Array

  if (target === 'utf-8' || target === 'utf-8-bom') {
    const body = new TextEncoder().encode(source)
    if (target === 'utf-8-bom') {
      bytes = new Uint8Array(body.length + 3)
      bytes.set([0xef, 0xbb, 0xbf])
      bytes.set(body, 3)
    } else {
      bytes = body
    }
  } else if (target === 'utf-16le' || target === 'utf-16be') {
    bytes = encodeUtf16(source, target === 'utf-16le')
  } else if (target === 'utf-32le' || target === 'utf-32be') {
    bytes = encodeUtf32(source, target === 'utf-32le')
  } else {
    const table = tableFor(target)
    const jis = target === 'iso-2022-jp'
    let jisMode = false
    const sink = new ByteSink()
    let line = 1
    let column = 1
    let afterCr = false
    for (const ch of source) {
      const cp = ch.codePointAt(0) ?? 0
      let code: number[] | undefined
      if (cp < 0x80) code = [cp]
      else if (jis) {
        // ISO-2022-JP holds JIS X 0208 only: half-width katakana become full-width, as Windows does.
        const wide = cp === 0xff9e ? 0x309b : cp === 0xff9f ? 0x309c : (ch.normalize('NFKC').codePointAt(0) ?? cp)
        const euc = table.get(wide)
        if (euc && euc.length === 2) code = [euc[0] - 0x80, euc[1] - 0x80]
      } else if (target === 'gb18030' && cp >= 0x10000) code = gb18030Astral(cp)
      else code = table.get(cp)

      if (code === undefined) {
        unmappableTotal++
        if (unmappable.length < MAX_REPORTED) unmappable.push({ line, column, char: ch, codePoint: cp })
        code = [0x3f]
      }
      if (jis) {
        const wantJis = code.length === 2
        if (wantJis !== jisMode) {
          for (const b of wantJis ? ESC_JIS0208 : ESC_ASCII) sink.push(b)
          jisMode = wantJis
        }
      }
      for (const b of code) sink.push(b)
      if (cp === 0x0d || (cp === 0x0a && !afterCr)) {
        // CR, LF and CRLF each end one line (the LF of a CRLF was counted on its CR).
        line++
        column = 1
      } else if (cp !== 0x0a) {
        column++
      }
      afterCr = cp === 0x0d
    }
    if (jisMode) for (const b of ESC_ASCII) sink.push(b)
    bytes = sink.bytes()
  }

  const back = decode(bytes, decoderFor(target)).text
  const lines = source.length === 0 ? 1 : source.split(/\r\n|\r|\n/).length
  return { bytes, unmappable, unmappableTotal, roundTrip: back === source, lines }
}
