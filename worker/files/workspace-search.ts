import { open } from 'node:fs/promises'
import { Script, createContext } from 'node:vm'
import { WORKSPACE_SEARCH_BATCH, WORKSPACE_SEARCH_RESULTS, type WorkspaceMatch, type WorkspaceSearchPage, type WorkspaceSearchQuery } from '../../shared/workspace-search'
import { imageMime, looksBinary } from '../../viewer/binary'
import { ENCODINGS, decode, detectEncoding, splitLines } from '../../viewer/encoding/encoding'
import { buildPattern } from '../../viewer/search'

const MAX_FILE_BYTES = 2 * 1024 * 1024
const MAX_PREVIEW = 260

/** User regexes run with a deadline. A stuck regex must not block this plugin's worker. */
function lineMatcher(query: WorkspaceSearchQuery): (lines: string[], limit: number) => Array<[number, number]> {
  const pattern = buildPattern(query.query, query)
  if (!query.regex) return (lines, limit) => {
    const result: Array<[number, number]> = []
    for (let line = 0; line < lines.length && result.length < limit; line++) {
      pattern.lastIndex = 0
      const match = pattern.exec(lines[line])
      if (match?.[0]) result.push([line, match.index])
    }
    return result
  }
  const context = createContext({ source: pattern.source, flags: pattern.flags, lines: [] as string[], limit: 0 }, {
    codeGeneration: { strings: false, wasm: false }
  })
  const script = new Script(`
    (() => {
      const regex = new RegExp(source, flags);
      const result = [];
      for (let i = 0; i < lines.length && result.length < limit; i++) {
        regex.lastIndex = 0;
        for (const match of lines[i].matchAll(regex)) {
          if (match[0]) { result.push([i, match.index]); break; }
        }
      }
      return result;
    })()
  `)
  return (lines, limit) => {
    context.lines = lines
    context.limit = limit
    try {
      return script.runInContext(context, { timeout: 100 }) as Array<[number, number]>
    } catch {
      throw new Error('The regular expression took too long. Refine the expression and try again.')
    } finally {
      context.lines = []
    }
  }
}

async function readSmallFile(path: string): Promise<Uint8Array | null> {
  const handle = await open(path, 'r')
  try {
    const info = await handle.stat()
    if (!info.isFile() || info.size > MAX_FILE_BYTES) return null
    const bytes = new Uint8Array(info.size)
    let offset = 0
    while (offset < bytes.length) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset)
      if (bytesRead === 0) break
      offset += bytesRead
    }
    return bytes.subarray(0, offset)
  } finally {
    await handle.close()
  }
}

export async function searchWorkspaceFiles(
  paths: string[], query: WorkspaceSearchQuery, limit: number, resolveFile: (relative: string) => Promise<string>
): Promise<WorkspaceSearchPage> {
  if (!Array.isArray(paths) || paths.length > WORKSPACE_SEARCH_BATCH || !Number.isInteger(limit) || limit < 1 || limit > WORKSPACE_SEARCH_RESULTS ||
      typeof query?.query !== 'string' || query.query.length > 256 || (!query.query && !query.encoding) ||
      (query.encoding !== '' && !ENCODINGS.some((encoding) => encoding.id === query.encoding))) {
    throw new Error('Enter a search of up to 256 characters or choose an encoding.')
  }
  const matches = query.query ? lineMatcher(query) : null
  const hits: WorkspaceMatch[] = []
  let skipped = 0
  for (const path of paths) {
    let bytes: Uint8Array | null
    try {
      bytes = await readSmallFile(await resolveFile(path))
    } catch {
      bytes = null
    }
    if (!bytes || looksBinary(bytes) || imageMime(bytes)) {
      skipped++
      continue
    }
    const { encoding } = detectEncoding(bytes)
    if (query.encoding && encoding !== query.encoding) continue
    if (!matches) hits.push({ path, encoding })
    else {
      const { lines } = splitLines(decode(bytes, encoding).text)
      for (const [line, column] of matches(lines, limit - hits.length + 1)) {
        const from = Math.max(0, column - 45)
        const preview = lines[line].slice(from, from + MAX_PREVIEW)
        hits.push({ path, encoding, line: line + 1, column: column + 1,
          text: (from > 0 ? '…' : '') + preview + (from + preview.length < lines[line].length ? '…' : '') })
      }
    }
    if (hits.length >= limit) return { hits: hits.slice(0, limit), skipped, truncated: hits.length > limit || path !== paths.at(-1) }
  }
  return { hits, skipped, truncated: false }
}
