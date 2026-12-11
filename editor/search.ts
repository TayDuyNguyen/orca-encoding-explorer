/** Content search over decoded lines. Pure; runs in the frame and in Node tests. */

export type SearchOptions = { caseSensitive: boolean; regex: boolean; wholeWord: boolean }
export type Match = { line: number; start: number; end: number }
export type SearchResult = { matches: Match[]; truncated: boolean; error?: string }

export const MAX_MATCHES = 20000

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export function buildPattern(query: string, options: SearchOptions): RegExp {
  let source = options.regex ? query : escapeRegExp(query)
  if (options.wholeWord) source = `(?<![\\p{L}\\p{N}_])(?:${source})(?![\\p{L}\\p{N}_])`
  return new RegExp(source, `gu${options.caseSensitive ? '' : 'i'}`)
}

export function findMatches(lines: readonly string[], query: string, options: SearchOptions): SearchResult {
  if (query === '') return { matches: [], truncated: false }
  let pattern: RegExp
  try {
    pattern = buildPattern(query, options)
  } catch (err) {
    return { matches: [], truncated: false, error: err instanceof Error ? err.message : String(err) }
  }
  const matches: Match[] = []
  for (let line = 0; line < lines.length; line++) {
    const text = lines[line]
    pattern.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = pattern.exec(text)) !== null) {
      if (m[0].length === 0) {
        // Zero-width match (e.g. `^`): step past it so the loop always advances.
        pattern.lastIndex++
        continue
      }
      matches.push({ line, start: m.index, end: m.index + m[0].length })
      if (matches.length >= MAX_MATCHES) return { matches, truncated: true }
    }
  }
  return { matches, truncated: false }
}
