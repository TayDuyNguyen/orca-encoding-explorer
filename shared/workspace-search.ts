import type { EncodingId } from '../viewer/encoding/encoding'
import type { SearchOptions } from '../viewer/search'

export type WorkspaceSearchQuery = SearchOptions & { query: string; encoding: EncodingId | '' }
export type WorkspaceMatch = { path: string; encoding: EncodingId; line?: number; column?: number; text?: string }
export type WorkspaceSearchPage = { hits: WorkspaceMatch[]; skipped: number; truncated: boolean }
export const WORKSPACE_SEARCH_BATCH = 96
export const WORKSPACE_SEARCH_RESULTS = 200

/** A * wildcard matches any number of characters. Other characters are literal. */
function wildcardMatch(text: string, pattern: string): boolean {
  let index = 0
  let part = 0
  let star = -1
  let retry = 0
  while (index < text.length) {
    if (pattern[part] === '*') {
      star = part++
      retry = index
    } else if (pattern[part] === text[index]) {
      index++
      part++
    } else if (star !== -1) {
      part = star + 1
      index = ++retry
    } else return false
  }
  while (pattern[part] === '*') part++
  return part === pattern.length
}

/** Comma-separated file names, path patterns, and folder prefixes (a trailing slash). */
export function workspacePathFilter(input: string): (path: string) => boolean {
  const patterns = input.toLowerCase().replaceAll('\\', '/').split(',').map((part) => part.trim()).filter(Boolean)
  return (path) => {
    const lower = path.toLowerCase()
    return patterns.some((pattern) => {
      if (pattern.endsWith('/')) return lower.startsWith(pattern)
      if (!pattern.includes('/')) return wildcardMatch(lower.slice(lower.lastIndexOf('/') + 1), pattern)
      return wildcardMatch(lower, pattern)
    })
  }
}
