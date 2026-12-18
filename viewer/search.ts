/** Content search over decoded lines. Pure; runs in the frame and in Node tests. */

export type SearchOptions = { caseSensitive: boolean; regex: boolean; wholeWord: boolean }
export type Match = { line: number; start: number; end: number }
export type SearchResult = { matches: Match[]; truncated: boolean; error?: string }

export const MAX_MATCHES = 20000

/** Escapes regex metacharacters so the query matches literally. */
const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Compiles the query into a global, Unicode RegExp; throws if a regex query is invalid.
 * Whole-word mode uses Unicode letter/digit lookarounds because `\b` is ASCII-only.
 */
export function buildPattern(query: string, options: SearchOptions): RegExp {
  let source = options.regex ? query : escapeRegExp(query)
  if (options.wholeWord) source = `(?<![\\p{L}\\p{N}_])(?:${source})(?![\\p{L}\\p{N}_])`
  return new RegExp(source, `gu${options.caseSensitive ? '' : 'i'}`)
}

/** Finds every match line by line, capped at MAX_MATCHES. A bad regex is reported in `error` instead of thrown. */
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

/**
 * Reads a "go to line" entry. Accepts "120", "120:5" (column ignored), "-1" (last line) and
 * "+N"/"-N" relative to the current line. Returns a 0-based index clamped to the file, or null.
 */
export function parseLineTarget(input: string, total: number, current: number | null = null): number | null {
  const m = /^\s*([+-]?)(\d+)(?::\d*)?\s*$/.exec(input)
  if (!m || total <= 0) return null
  const n = Number(m[2])
  let index: number
  if (m[1] && current !== null) index = m[1] === '+' ? current + n : current - n
  else if (m[1] === '-') index = total - n
  else index = n - 1
  return Math.min(total - 1, Math.max(0, index))
}
