/**
 * Files with no text encoding (images, executables, archives, ...): which ones the panel can draw
 * as a picture, and a hex dump for everything else.
 */
import { detectBom, detectEncoding } from './encoding/encoding'

/** NUL bytes in the first 8 KiB usually mean binary, except in Unicode text. */
export function looksBinary(bytes: Uint8Array): boolean {
  const head = bytes.subarray(0, 8192)
  if (!head.includes(0) || detectBom(head)) return false
  return !/^utf-(16|32)/.test(detectEncoding(head).encoding)
}

/** Bytes shown per hex dump page; "Show more" adds another page. */
export const HEX_PAGE_BYTES = 64 * 1024
const HEX_ROW = 16

/** True when `bytes` contains the signature `sig` at offset `at`. */
const startsWith = (bytes: Uint8Array, sig: readonly number[], at = 0): boolean =>
  bytes.length >= at + sig.length && sig.every((b, i) => bytes[at + i] === b)
/** Like `startsWith`, but the signature is given as ASCII text. */
const ascii = (bytes: Uint8Array, at: number, text: string): boolean =>
  startsWith(bytes, Array.from(text, (c) => c.charCodeAt(0)), at)

/** "BM", zero reserved words, and a known DIB header size: text starting with "BM" is not a bitmap. */
function isBmp(bytes: Uint8Array): boolean {
  if (!ascii(bytes, 0, 'BM') || bytes.length < 26) return false
  if (bytes[6] | bytes[7] | bytes[8] | bytes[9]) return false
  const dib = bytes[14] | (bytes[15] << 8) | (bytes[16] << 16) | (bytes[17] << 24)
  return [12, 40, 52, 56, 64, 108, 124].includes(dib)
}

/**
 * MIME type of an image Chromium can draw, from its first bytes (the extension can lie, or be
 * missing). SVG is text and opens in the text viewer, so it is not listed here.
 */
export function imageMime(bytes: Uint8Array): string | null {
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png'
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg'
  if (ascii(bytes, 0, 'GIF87a') || ascii(bytes, 0, 'GIF89a')) return 'image/gif'
  if (ascii(bytes, 0, 'RIFF') && ascii(bytes, 8, 'WEBP')) return 'image/webp'
  if (isBmp(bytes)) return 'image/bmp'
  if (startsWith(bytes, [0, 0, 1, 0]) || startsWith(bytes, [0, 0, 2, 0])) return 'image/x-icon'
  if (ascii(bytes, 4, 'ftyp') && (ascii(bytes, 8, 'avif') || ascii(bytes, 8, 'avis'))) return 'image/avif'
  return null
}

/** Short name of the image format for the status line ("PNG", "JPEG", ...). */
export function imageFormat(mime: string): string {
  const sub = mime.slice(mime.indexOf('/') + 1)
  return sub === 'x-icon' ? 'ICO' : sub.toUpperCase()
}

/** Base64 of the bytes, in chunks so large files do not overflow the argument list. */
export function toBase64(bytes: Uint8Array): string {
  let raw = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    raw += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(raw)
}

/** A `data:` URL the panel's image policy accepts. */
export function dataUrl(bytes: Uint8Array, mime: string): string {
  return `data:${mime};base64,${toBase64(bytes)}`
}

/** Two-digit lowercase hex for one byte. */
const hex2 = (b: number): string => (b < 16 ? '0' : '') + b.toString(16)

/**
 * Classic hex dump rows from `start` up to `end` (exclusive):
 * `00000010  48 65 6c 6c 6f 20 77 6f  72 6c 64 0a 00 01 02 03  |Hello world.....|`
 */
export function hexDump(bytes: Uint8Array, start = 0, end = bytes.length): string {
  const stop = Math.min(end, bytes.length)
  const rows: string[] = []
  for (let at = start; at < stop; at += HEX_ROW) {
    let hexPart = ''
    let text = ''
    for (let i = 0; i < HEX_ROW; i++) {
      if (i === 8) hexPart += ' '
      if (at + i < stop) {
        const b = bytes[at + i]
        hexPart += `${hex2(b)} `
        text += b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : '.'
      } else {
        hexPart += '   '
      }
    }
    rows.push(`${at.toString(16).padStart(8, '0')}  ${hexPart} |${text}|`)
  }
  return rows.join('\n')
}
