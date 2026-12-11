/**
 * Worker for the Legacy Encoding Viewer panel: lists legacy source files of a local workspace and
 * reads their raw bytes. READ-ONLY: it only uses readdir / stat / realpath / open('r') / read; it
 * never writes, renames or deletes, and it never opens the network.
 *
 * Two kinds of root are served: the workspace focused in Orca (checked on every call), and a local
 * folder the user typed into the panel (`lev.open`), registered under an id for this session. The
 * panel names a root by id. Inside a root the worker refuses any file that resolves outside it
 * (`..`, absolute paths, symlinks) and every hidden file or folder (`.env`, `.git`, ...).
 */
import { open, readdir, realpath, stat } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import type { AgentTarget, CurrentRoot, OpenedRoot } from '../shared/protocol'

/** Directories that never hold sources worth browsing, and can be huge. */
const SKIP_DIRS = new Set(['node_modules', 'vendor', 'bower_components', '__pycache__', '.git'])
const SOURCE_FIRST_EXTENSIONS = new Set(['.frm', '.bas', '.cls', '.vbp'])
export const MAX_FILES = 50000
/** Files per `lev.list` answer: an answer may be at most 1 MiB. */
export const PAGE = 2000
const MAX_DEPTH = 16
/** Raw bytes per answer: base64 grows it by 4/3, and an answer may be at most 1 MiB. */
export const CHUNK = 512 * 1024
const MAX_FILE = 64 * 1024 * 1024

type Root = { id: string; name: string; path: string }

const refuse = (code: string, message: string): Error => Object.assign(new Error(message), { code })

/** Lists every file, breadth first, skipping hidden files and folders and dependency folders. */
export async function listFiles(rootPath: string): Promise<{ files: Array<{ path: string; size: number }>; truncated: boolean }> {
  const files: Array<{ path: string; size: number }> = []
  let queue: Array<{ dir: string; depth: number }> = [{ dir: resolve(rootPath), depth: 0 }]
  let truncated = false
  while (queue.length > 0 && !truncated) {
    const next: typeof queue = []
    for (const { dir, depth } of queue) {
      let entries
      try {
        entries = await readdir(dir, { withFileTypes: true })
      } catch {
        continue // unreadable folder: skip it, keep the rest
      }
      for (const entry of entries) {
        if (entry.name.startsWith('.') || SKIP_DIRS.has(entry.name)) continue
        const full = join(dir, entry.name)
        if (entry.isDirectory()) {
          if (depth < MAX_DEPTH) next.push({ dir: full, depth: depth + 1 })
        } else if (entry.isFile()) {
          let size = 0
          try {
            size = (await stat(full)).size
          } catch {
            continue
          }
          files.push({ path: relative(rootPath, full).split(sep).join('/'), size })
          if (files.length >= MAX_FILES) {
            truncated = true
            break
          }
        }
      }
      if (truncated) break
    }
    queue = next
  }
  // Legacy Basic sources first: in a mixed workspace they are what the viewer is mostly for.
  const rank = (p: string) => (SOURCE_FIRST_EXTENSIONS.has(extname(p).toLowerCase()) ? 0 : 1)
  files.sort((a, b) => rank(a.path) - rank(b.path) || a.path.localeCompare(b.path))
  return { files, truncated }
}

/** True when a segment is hidden (.env, .git, ...) or a skipped dependency folder: never served. */
function isHiddenPath(path: string): boolean {
  return path
    .split(/[\\/]/)
    .some((part) => (part.startsWith('.') && part !== '.' && part !== '..') || SKIP_DIRS.has(part))
}

/** Resolves `relPath` inside `rootPath`, following symlinks, or throws `not_permitted`. */
export async function safeFile(rootPath: string, relPath: string): Promise<string> {
  if (typeof relPath !== 'string' || relPath === '' || isAbsolute(relPath) || relPath.includes('\0')) {
    throw refuse('invalid_params', 'A relative file path is required.')
  }
  if (isHiddenPath(relPath)) throw refuse('not_permitted', 'Hidden files and folders are not shown.')
  const rootReal = await realpath(resolve(rootPath))
  let fileReal: string
  try {
    fileReal = await realpath(resolve(rootReal, relPath))
  } catch {
    throw refuse('invalid_params', 'File not found.')
  }
  const rel = relative(rootReal, fileReal)
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) {
    throw refuse('not_permitted', 'The file is outside the workspace.')
  }
  // Checked again on the real path, so a plain-named symlink cannot point at `.env` or `.git/…`.
  if (isHiddenPath(rel)) throw refuse('not_permitted', 'Hidden files and folders are not shown.')
  return fileReal
}

/** Reads one chunk of raw bytes; the file is opened read-only. */
export async function readChunk(file: string, offset: number): Promise<{ size: number; offset: number; data: string }> {
  const info = await stat(file)
  if (!info.isFile()) throw refuse('invalid_params', 'Not a file.')
  if (info.size > MAX_FILE) throw refuse('too_large', 'Files over 64 MiB are not shown.')
  const start = Math.max(0, Math.min(Math.floor(Number(offset) || 0), info.size))
  const length = Math.min(CHUNK, info.size - start)
  const handle = await open(file, 'r')
  try {
    const buffer = Buffer.alloc(length)
    const { bytesRead } = await handle.read(buffer, 0, length, start)
    return { size: info.size, offset: start, data: buffer.subarray(0, bytesRead).toString('base64') }
  } finally {
    await handle.close()
  }
}

/**
 * Turns what the user typed or pasted into a path: trims it, drops surrounding quotes (Windows
 * "Copy as path") and accepts file:// links. Returns null when nothing usable is left.
 */
export function normalizeInput(input: unknown): string | null {
  if (typeof input !== 'string') return null
  let p = input.trim().replace(/^(["'])(.*)\1$/, '$2').trim()
  if (/^file:\/\//i.test(p)) {
    try {
      p = decodeURIComponent(p.replace(/^file:\/\/(localhost)?/i, ''))
    } catch {
      return null
    }
    if (/^\/[A-Za-z]:/.test(p)) p = p.slice(1) // file:///D:/x -> D:/x
  }
  if (!p || p.includes('\0') || p.length > 4096) return null
  return p
}

/** Hidden segments anywhere in an absolute path (a typed folder may not be inside .ssh or .git). */
function hasHiddenSegment(absolute: string): boolean {
  return absolute.split(/[\\/]/).some((part) => part.startsWith('.') && part !== '.' && part !== '..')
}

/**
 * Resolves a typed folder (or file) path to a root. A file opens its folder and names the file,
 * so a pasted path to one file lands straight in the viewer.
 */
export async function openPath(input: unknown): Promise<OpenedRoot> {
  const p = normalizeInput(input)
  if (!p || !isAbsolute(p)) throw refuse('invalid_params', 'Type a full path, for example D:/legacy/src or /home/me/project.')
  let real: string
  try {
    real = await realpath(resolve(p))
  } catch {
    throw refuse('invalid_params', 'Folder or file not found.')
  }
  if (hasHiddenSegment(real)) throw refuse('not_permitted', 'Hidden folders are not opened.')
  const info = await stat(real)
  const folder = info.isDirectory() ? real : dirname(real)
  const file = info.isFile() ? basename(real) : null
  return { root: { id: `dir:${folder}`, name: basename(folder) || folder, path: folder }, file }
}

/** Longest prompt typed into an agent. */
export const MAX_PROMPT = 16000

/**
 * AI agents running in terminals of the focused workspace, the idle ones (waiting for input or
 * done) first, newest state first. Plain shells are never listed, so a question is never run
 * as a shell command.
 */
export async function listAgents(orca: OrcaWorkerApi): Promise<AgentTarget[]> {
  const { agents } = await orca.host.call('agents.list', {})
  const busy = (state: AgentTarget['state']): number => (state === 'working' ? 1 : 0)
  return agents
    .filter((a): a is typeof a & { terminalId: string } => typeof a.terminalId === 'string' && a.terminalId !== '')
    .sort((a, b) => busy(a.state) - busy(b.state) || b.stateStartedAt - a.stateStartedAt)
    .map((a) => ({ terminalId: a.terminalId, title: a.title ?? '', agent: a.agent ?? 'agent', state: a.state }))
}

/** The workspace focused in Orca, when it is a local one. */
async function currentRoot(orca: OrcaWorkerApi): Promise<CurrentRoot> {
  const context = await orca.host.call('workspace.readContext', {})
  if (!context?.workspaceId) return { root: null, reason: 'none' }
  const { workspaces } = await orca.host.call('workspace.list', {})
  const focused = workspaces.find((w) => w.id === context.workspaceId)
  if (!focused) return { root: null, reason: 'none' }
  if (focused.hostId !== null && focused.hostId !== 'local') return { root: null, reason: 'remote' }
  return { root: { id: focused.id, name: focused.name, path: focused.path } }
}

/** A folder opened by path this session, or else the focused workspace: any other id is refused. */
async function focusedRoot(orca: OrcaWorkerApi, rootId: string, opened: Map<string, Root>): Promise<Root> {
  const typed = typeof rootId === 'string' ? opened.get(rootId) : undefined
  if (typed) return typed
  const { root } = await currentRoot(orca)
  if (!root || root.id !== rootId) {
    throw refuse('not_permitted', 'Only the workspace focused in Orca can be read. Reopen the panel.')
  }
  return root
}

export default function activate(orca: OrcaWorkerApi): void {
  orca.panels.handle('lev.current', () => currentRoot(orca))

  orca.panels.handle('lev.agents', async () => ({ agents: await listAgents(orca) }))
  orca.panels.handle('lev.ask', async ({ terminalId, prompt }) => {
    if (typeof prompt !== 'string' || !prompt.trim()) throw refuse('invalid_params', 'The question is empty.')
    if (prompt.length > MAX_PROMPT) throw refuse('too_large', 'The question and code are too long.')
    // Only an agent terminal listed right now: never type into a plain shell.
    const agents = await listAgents(orca)
    if (!agents.some((a) => a.terminalId === terminalId)) {
      throw refuse('not_permitted', 'That agent is no longer running in the focused workspace.')
    }
    const { accepted } = await orca.host.call('terminal.sendText', { terminalId, text: prompt, enter: true })
    let focused = false
    try {
      focused = (await orca.host.call('terminal.focus', { terminalId })).focused
    } catch {
      focused = false // not on the desktop app (focus needs workspace:write): the question was still sent
    }
    return { accepted, focused }
  })

  // Folders the user opened by path, for this worker session only.
  const opened = new Map<string, Root>()
  orca.panels.handle('lev.open', async ({ path }) => {
    const result = await openPath(path)
    opened.set(result.root.id, result.root)
    return result
  })

  // The scan runs once per listing (offset 0); later pages come from this cache.
  let cache: { rootId: string; files: Array<{ path: string; size: number }>; truncated: boolean } | null = null
  orca.panels.handle('lev.list', async ({ rootId, offset }) => {
    const root = await focusedRoot(orca, rootId, opened)
    const start = Math.max(0, Math.floor(Number(offset) || 0))
    if (start === 0 || !cache || cache.rootId !== root.id) cache = { rootId: root.id, ...(await listFiles(root.path)) }
    const end = Math.min(start + PAGE, cache.files.length)
    return {
      files: cache.files.slice(start, end),
      total: cache.files.length,
      truncated: cache.truncated,
      next: end < cache.files.length ? end : null
    }
  })

  orca.panels.handle('lev.read', async ({ rootId, path, offset }) => {
    const root = await focusedRoot(orca, rootId, opened)
    return readChunk(await safeFile(root.path, path), offset)
  })
}
