/**
 * Recent searches, folders and opened files, shared by every workspace and folder (one history for
 * the whole plugin). Pure list logic plus a small store that keeps them in the plugin's own storage
 * (`storage:own`, local to this machine) and falls back to memory when storage is not available.
 */

export const MAX_TERMS = 10
export const MAX_FOLDERS = 10
export const MAX_FILES = 10
export const STORAGE_KEY = 'recent'

/** A file is remembered with the folder it was opened from, so it can be reopened from anywhere. */
export type RecentFile = { root: string; path: string }
export type Recent = { terms: string[]; folders: string[]; files: RecentFile[] }

/** A history with no terms, folders or files. */
export const emptyRecent = (): Recent => ({ terms: [], folders: [], files: [] })

/** Puts `item` first, drops an older copy (case-insensitive when asked) and keeps at most `max`. */
export function pushRecent(list: readonly string[], item: string, max: number, caseInsensitive = false): string[] {
  const value = item.trim()
  if (!value) return [...list]
  /** True when `x` equals the new item, ignoring case if requested. */
  const same = (x: string): boolean => (caseInsensitive ? x.toLowerCase() === value.toLowerCase() : x === value)
  return [value, ...list.filter((x) => !same(x))].slice(0, max)
}

/** Returns the list without `item`. */
export function removeRecent(list: readonly string[], item: string): string[] {
  return list.filter((x) => x !== item)
}

/** Two recent files are the same when root and path both match. */
const sameFile = (a: RecentFile, b: RecentFile): boolean => a.root === b.root && a.path === b.path

/** Puts the file first, drops an older copy and keeps at most `max`; entries without root or path are ignored. */
export function pushRecentFile(list: readonly RecentFile[], item: RecentFile, max = MAX_FILES): RecentFile[] {
  if (!item.root || !item.path) return [...list]
  return [item, ...list.filter((x) => !sameFile(x, item))].slice(0, max)
}

/** Reads a stored value defensively: anything malformed is dropped. */
export function parseRecent(value: unknown): Recent {
  /** Accepts only non-empty strings of at most 1024 characters. */
  const ok = (x: unknown): x is string => typeof x === 'string' && x.length > 0 && x.length <= 1024
  /** Keeps the valid strings of an array, up to `max`; anything else gives an empty list. */
  const strings = (v: unknown, max: number): string[] => (Array.isArray(v) ? v.filter(ok).slice(0, max) : [])
  if (!value || typeof value !== 'object') return emptyRecent()
  const o = value as { terms?: unknown; folders?: unknown; files?: unknown }
  const files = Array.isArray(o.files)
    ? o.files
        .filter((f): f is RecentFile => !!f && typeof f === 'object' && ok((f as RecentFile).root) && ok((f as RecentFile).path))
        .map((f) => ({ root: f.root, path: f.path }))
        .slice(0, MAX_FILES)
    : []
  return { terms: strings(o.terms, MAX_TERMS), folders: strings(o.folders, MAX_FOLDERS), files }
}

type Store = {
  get(key: string): Promise<unknown>
  set(key: string, value: Recent): Promise<void>
}

/** One history for the whole plugin; saves after every change. */
export class RecentStore {
  current: Recent = emptyRecent()
  private revision = 0

  constructor(private readonly store: Store | null, private readonly key = STORAGE_KEY) {}

  async load(): Promise<Recent> {
    const revision = this.revision
    let value: unknown = null
    if (this.store) {
      try {
        value = await this.store.get(this.key)
      } catch {
        value = null // no storage permission or store unavailable: memory only
      }
    }
    // Keep what this session already recorded when the store has nothing (or is unavailable).
    if (revision === this.revision && value !== null && value !== undefined) this.current = parseRecent(value)
    return this.current
  }

  addTerm(term: string): void {
    this.save({ ...this.current, terms: pushRecent(this.current.terms, term, MAX_TERMS, true) })
  }

  addFolder(path: string): void {
    this.save({ ...this.current, folders: pushRecent(this.current.folders, path, MAX_FOLDERS, true) })
  }

  addFile(root: string, path: string): void {
    this.save({ ...this.current, files: pushRecentFile(this.current.files, { root, path }) })
  }

  removeTerm(term: string): void {
    this.save({ ...this.current, terms: removeRecent(this.current.terms, term) })
  }

  removeFolder(path: string): void {
    this.save({ ...this.current, folders: removeRecent(this.current.folders, path) })
  }

  removeFile(root: string, path: string): void {
    this.save({ ...this.current, files: this.current.files.filter((f) => !sameFile(f, { root, path })) })
  }

  updateFiles(update: (file: RecentFile) => RecentFile | null): void {
    const files = this.current.files.flatMap((file) => {
      const next = update(file)
      return next ? [next] : []
    })
    if (files.length !== this.current.files.length || files.some((file, index) => file !== this.current.files[index])) {
      const unique = files.filter((file, index) => files.findIndex((other) => sameFile(other, file)) === index)
      this.save({ ...this.current, files: unique })
    }
  }

  clear(): void {
    this.save(emptyRecent())
  }

  private save(next: Recent): void {
    this.revision++
    this.current = next
    this.store?.set(this.key, next).catch(() => undefined)
  }
}
