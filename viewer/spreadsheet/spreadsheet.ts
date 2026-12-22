import { read, utils, type WorkBook } from './vendor/xlsx.mjs'
import { unzipSync, zipSync } from './vendor/fflate.mjs'

export const TABLE_MAX_BYTES = 8 * 1024 * 1024
const MAX_EXPANDED_BYTES = 32 * 1024 * 1024
const MAX_ROWS = 2_000
const MAX_COLUMNS = 100

/** Validate and expand with fixed output limits before handing an XLSX archive to SheetJS. */
function boundedWorkbook(bytes: Uint8Array): Uint8Array {
  if (bytes.length > TABLE_MAX_BYTES || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    throw new Error('This file is not a supported XLSX workbook up to 8 MiB.')
  }
  let expanded = 0
  let entries = 0
  const files = unzipSync(bytes, { filter: ({ name, size, originalSize, compression }) => {
    expanded += compression === 0 ? Math.max(size, originalSize) : originalSize
    if (++entries > 2_048 || expanded > MAX_EXPANDED_BYTES) throw new Error('This workbook exceeds the preview limit.')
    return !name.endsWith('/') && !name.split('/').some((part) =>
      part === '..' || part === '__proto__' || part === 'constructor' || part === 'prototype')
  } })
  if (!files['[Content_Types].xml'] || !files['_rels/.rels']) throw new Error('Invalid Excel workbook.')
  return zipSync(files, { level: 0 })
}

export type TableSource = { bytes: Uint8Array } | { text: string; delimiter?: string }

export function openSpreadsheet(source: TableSource) {
  let archive: Uint8Array | undefined
  let first: WorkBook
  if ('bytes' in source) {
    archive = boundedWorkbook(source.bytes)
    first = read(archive, { type: 'array', bookSheets: true })
  } else {
    first = read(source.text, { type: 'string', raw: true, FS: source.delimiter, sheetRows: MAX_ROWS })
  }
  return {
    names: first.SheetNames,
    sheet(index: number) {
      const name = first.SheetNames[index]
      const book = archive ? read(archive, {
        type: 'array', sheets: index, sheetRows: MAX_ROWS, cellFormula: false, cellHTML: false
      }) : first
      const sheet = book.Sheets[name]
      if (!sheet?.['!ref']) return { columns: [], rows: 0, firstRow: 0, limited: false, cell: () => '' }
      const range = utils.decode_range(sheet['!ref'])
      const rows = Math.max(0, Math.min(MAX_ROWS, range.e.r - range.s.r + 1))
      const columns = Array.from({ length: Math.max(0, Math.min(MAX_COLUMNS, range.e.c - range.s.c + 1)) },
        (_, i) => utils.encode_col(range.s.c + i))
      return {
        columns, rows, firstRow: range.s.r,
        limited: Boolean(sheet['!fullref']) || range.e.c - range.s.c + 1 > MAX_COLUMNS || rows === MAX_ROWS,
        cell(row: number, column: number): string {
          const value = sheet[columns[column] + (row + range.s.r + 1)]
          return String(value?.w ?? value?.v ?? '')
        }
      }
    }
  }
}
