/**
 * Worker for the Encoding Explorer panel: lists the files of a local folder and reads their
 * raw bytes. The viewer reads files and the tree delegates file operations to files/file-ops.ts.
 * Source Control delegates Git operations, including a user-initiated push, to Git.
 *
 * Two kinds of root are served: the workspace focused in Orca (checked on every call), and a local
 * folder the user opened in the panel (`lev.open`), registered in plugin storage. The
 * panel names a root by id. Every file inside a root is served, hidden ones included, as Orca's
 * explorer shows them; anything that resolves outside the root (`..`, absolute paths, symlinks)
 * is refused.
 */
import { spawn } from 'node:child_process'
import { watch, type FSWatcher } from 'node:fs'
import { open, readdir, readFile, realpath, stat, type Stats } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import type { AgentTarget, CurrentRoot, OpenedRoot } from '../shared/protocol'
import { MATERIAL_SVGS } from './icons/material-svgs'
import { parsePorcelain, type GitStatus } from '../shared/git-status'
import { fileOp } from './files/file-ops'
import { searchWorkspaceFiles } from './files/workspace-search'
import { listBranches, mrCommits, mrDiff, mrSummary, type RunGit } from './git/merge-request'
import { blameFile, conflictFile, exportStashPatch, lineHistory, repositoryOf, resolveConflictFile, sourceAction, sourceCommitFiles, sourceDiff, sourceHistory, sourceStatus } from './git/source-control'
import { findDefinitions, isIdentifier } from './navigation/definitions'

/** Folders the search scan does not enter (huge, rarely searched); the tree still shows them. */
const SKIP_DIRS = new Set(['node_modules', 'vendor', 'bower_components', '__pycache__', '.git'])
const SOURCE_FIRST_EXTENSIONS = new Set(['.frm', '.bas', '.cls', '.vbp'])
export const MAX_FILES = 200000
/** Files per `lev.list` answer: an answer may be at most 1 MiB. */
export const PAGE = 2000
const MAX_DEPTH = 32
/** Raw bytes per answer: base64 grows it by 4/3, and an answer may be at most 1 MiB. */
export const CHUNK = 512 * 1024
const MAX_FILE = 64 * 1024 * 1024

type Root = { id: string; name: string; path: string }

/** A user-facing error with a code the panel can act on. */
const refuse = (code: string, message: string): Error => Object.assign(new Error(message), { code })

/** Lists every file for the search, breadth first, skipping only `.git` and dependency folders. */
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
        if (SKIP_DIRS.has(entry.name)) continue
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

/** Most entries one folder answers with (an answer may be at most 1 MiB). */
export const MAX_DIR_ENTRIES = 10000

/** True when `path` is `base` or lies under it (both absolute). */
function isWithin(base: string, path: string): boolean {
  const rel = relative(base, path)
  return rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel)
}

/**
 * Resolves a folder whose path stays inside `rootPath` (`''` is the root itself). Linked folders
 * are followed, even to a target outside the workspace, so they can be browsed.
 */
async function safeDir(rootPath: string, relPath: string): Promise<string> {
  if (typeof relPath !== 'string' || isAbsolute(relPath) || relPath.includes('\0')) {
    throw refuse('invalid_params', 'A relative folder path is required.')
  }
  const rootReal = await realpath(resolve(rootPath))
  if (relPath === '') return rootReal
  const path = resolve(rootReal, relPath)
  if (!isWithin(rootReal, path)) throw refuse('not_permitted', 'The folder is outside the workspace.')
  try {
    return await realpath(path)
  } catch {
    throw refuse('invalid_params', 'Folder not found.')
  }
}

/**
 * One folder of the tree, every entry included (hidden ones, node_modules, .git), as Orca's
 * explorer shows it: the panel asks for a folder when the user opens it.
 */
export async function listDir(
  rootPath: string,
  relPath: string
): Promise<{ entries: Array<{ name: string; kind: 'dir' | 'file'; size: number }>; truncated: boolean }> {
  const dir = await safeDir(rootPath, relPath)
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    throw refuse('not_permitted', 'This folder cannot be read.')
  }
  const out: Array<{ name: string; kind: 'dir' | 'file'; size: number }> = []
  for (const entry of entries) {
    if (out.length >= MAX_DIR_ENTRIES) break
    let kind: 'dir' | 'file' | null = entry.isDirectory() ? 'dir' : entry.isFile() ? 'file' : null
    let size = 0
    try {
      // Links are followed so a linked folder opens like a folder; broken ones are left out.
      const info = await stat(join(dir, entry.name))
      kind = info.isDirectory() ? 'dir' : info.isFile() ? 'file' : null
      size = info.isFile() ? info.size : 0
    } catch {
      kind = null
    }
    if (kind) out.push({ name: entry.name, kind, size })
  }
  return { entries: out, truncated: entries.length > out.length && out.length >= MAX_DIR_ENTRIES }
}

/**
 * Resolves a file for reading. Its path must stay inside `rootPath`; linked folders are followed,
 * but a file that is itself a link out of its folder and the workspace is refused.
 */
export async function safeFile(rootPath: string, relPath: string): Promise<string> {
  if (typeof relPath !== 'string' || relPath === '' || isAbsolute(relPath) || relPath.includes('\0')) {
    throw refuse('invalid_params', 'A relative file path is required.')
  }
  const rootReal = await realpath(resolve(rootPath))
  const path = resolve(rootReal, relPath)
  if (path === rootReal || !isWithin(rootReal, path)) throw refuse('not_permitted', 'The file is outside the workspace.')
  let fileReal: string
  let folderReal: string
  try {
    fileReal = await realpath(path)
    folderReal = await realpath(dirname(path))
  } catch {
    throw refuse('invalid_params', 'File not found.')
  }
  if (!isWithin(rootReal, fileReal) && !isWithin(folderReal, fileReal)) {
    throw refuse('not_permitted', 'The file is outside the workspace.')
  }
  return fileReal
}

/** Identifies a file version (inode, size and times), so the viewer can notice that it changed. */
const fileRevision = (info: Stats): string => `${info.ino}:${info.size}:${info.mtimeMs}:${info.ctimeMs}`

/** Reads one chunk of raw bytes from the same file handle used to obtain its revision. */
export async function readChunk(file: string, offset: number): Promise<{ size: number; offset: number; data: string; revision: string }> {
  if (!(await stat(file)).isFile()) throw refuse('invalid_params', 'Not a file.')
  const handle = await open(file, 'r')
  try {
    const info = await handle.stat()
    if (!info.isFile()) throw refuse('invalid_params', 'Not a file.')
    if (info.size > MAX_FILE) throw refuse('too_large', 'Files over 64 MiB are not shown.')
    const start = Math.max(0, Math.min(Math.floor(Number(offset) || 0), info.size))
    const length = Math.min(CHUNK, info.size - start)
    const buffer = Buffer.alloc(length)
    const { bytesRead } = await handle.read(buffer, 0, length, start)
    return { size: info.size, offset: start, data: buffer.subarray(0, bytesRead).toString('base64'), revision: fileRevision(info) }
  } finally {
    await handle.close()
  }
}

let watchedRoot: string | null = null
let folderWatcher: FSWatcher | null = null
let treeRevision = 0
const watcherSession = Date.now()

/** Stops watching the current folder and forgets it. */
function stopWatching(): void {
  folderWatcher?.close()
  folderWatcher = null
  watchedRoot = null
}

/** A token that changes when something in the folder changes. Folders that cannot be watched get a token that also changes every 10 seconds, so they are refreshed by polling. */
function watchRevision(root: string): string {
  if (root !== watchedRoot) {
    stopWatching()
    watchedRoot = root
    treeRevision++
    try {
      const watcher = watch(root, { recursive: true, persistent: false }, (_event, filename) => {
        // Git's own metadata is refreshed by the existing Git status timer.
        if (!filename?.split(/[\\/]/).includes('.git')) treeRevision++
      })
      folderWatcher = watcher
      watcher.on('error', () => {
        if (folderWatcher !== watcher) return
        watcher.close()
        folderWatcher = null
      })
    } catch {
      // Some filesystems cannot be watched recursively. Refresh them periodically instead.
    }
  }
  return folderWatcher
    ? `${watcherSession}:${treeRevision}`
    : `${watcherSession}:${treeRevision}:poll:${Math.floor(Date.now() / 10_000)}`
}

/** Called when the plugin is turned off; releases the folder watcher. */
export function deactivate(): void {
  stopWatching()
}

/** At most this many icons per request (a tree view needs a few dozen). */
const MAX_ICONS = 300

/** The SVG sources of the named icons; unknown names are skipped. */
export function iconSvgs(names: unknown): { svgs: Record<string, string> } {
  const svgs: Record<string, string> = {}
  if (!Array.isArray(names)) return { svgs }
  for (const name of names.slice(0, MAX_ICONS)) {
    if (typeof name === 'string' && Object.prototype.hasOwnProperty.call(MATERIAL_SVGS, name)) svgs[name] = MATERIAL_SVGS[name]
  }
  return { svgs }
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

/** Most entries one completion answers with. */
export const MAX_COMPLETIONS = 100

/**
 * Splits a typed path into the folder to list and the name typed so far:
 * `D:\a\b` -> (`D:\a\`, `b`); `D:\a\` -> (`D:\a\`, ``); `D:` -> (`D:\`, ``).
 */
export function splitTyped(typed: string): { dir: string; prefix: string } | null {
  let p = typed
  if (/^[A-Za-z]:$/.test(p)) p += '\\'
  const cut = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'))
  if (cut < 0) return null
  return { dir: p.slice(0, cut + 1), prefix: p.slice(cut + 1) }
}

/**
 * Folders and files in the folder being typed, for the path box: names starting with what was
 * typed come first, then names containing it; folders before files.
 */
export async function completePath(
  input: unknown
): Promise<{ dir: string; entries: Array<{ name: string; kind: 'dir' | 'file' }> }> {
  const typed = normalizeInput(input)
  const parts = typed ? splitTyped(typed) : null
  if (!parts || !isAbsolute(parts.dir)) return { dir: '', entries: [] }
  let real: string
  try {
    real = await realpath(resolve(parts.dir))
  } catch {
    return { dir: parts.dir, entries: [] }
  }
  let entries
  try {
    entries = await readdir(real, { withFileTypes: true })
  } catch {
    return { dir: parts.dir, entries: [] }
  }
  const want = parts.prefix.toLowerCase()
  const scored: Array<{ name: string; kind: 'dir' | 'file'; rank: number }> = []
  for (const entry of entries) {
    const kind = entry.isDirectory() ? 'dir' : entry.isFile() ? 'file' : null
    if (!kind) continue
    const name = entry.name.toLowerCase()
    const rank = want === '' || name.startsWith(want) ? 0 : name.includes(want) ? 1 : -1
    if (rank >= 0) scored.push({ name: entry.name, kind, rank })
  }
  scored.sort(
    (a, b) => a.rank - b.rank || (a.kind === b.kind ? 0 : a.kind === 'dir' ? -1 : 1) || a.name.localeCompare(b.name)
  )
  return { dir: parts.dir, entries: scored.slice(0, MAX_COMPLETIONS).map(({ name, kind }) => ({ name, kind })) }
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
  const info = await stat(real)
  const folder = info.isDirectory() ? real : dirname(real)
  const file = info.isFile() ? basename(real) : null
  return { root: { id: `dir:${folder}`, name: basename(folder) || folder, path: folder }, file }
}


/**
 * The command that puts stdin on the system clipboard. Panels run in a sandboxed frame where the
 * Clipboard API is refused, so copying goes through the worker. PowerShell is told to read UTF-8
 * so Japanese text survives (clip.exe would use the console code page).
 */
export function clipboardCommand(platform: string): { command: string; args: string[] } {
  if (platform === 'win32') {
    return {
      command: 'powershell.exe',
      args: [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        '[Console]::InputEncoding = [Text.Encoding]::UTF8; Set-Clipboard -Value ([Console]::In.ReadToEnd())'
      ]
    }
  }
  if (platform === 'darwin') return { command: 'pbcopy', args: [] }
  return { command: 'xclip', args: ['-selection', 'clipboard'] }
}

/** Writes text to the system clipboard through the platform's copy command. */
function copyToClipboard(text: string): Promise<void> {
  const { command, args } = clipboardCommand(process.platform)
  return new Promise((done, fail) => {
    const child = spawn(command, args, { stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true })
    child.on('error', () => fail(refuse('unavailable', `Copy needs ${command} on this machine.`)))
    child.on('close', (code) => (code === 0 ? done() : fail(refuse('action_failed', 'Could not copy to the clipboard.'))))
    child.stdin?.end(new TextEncoder().encode(text))
  })
}

/** How long the folder dialog may stay open before the worker gives up on it. */
export const PICK_TIMEOUT_MS = 10 * 60 * 1000

/**
 * The native "choose a folder" dialog per platform; it prints the chosen path, or nothing when
 * cancelled. The start folder comes in through LEV_START, never inside the script, so a path
 * with quotes cannot change the command. Windows prints UTF-8 so Japanese folder names survive.
 */
export function folderDialogCommand(platform: string): { command: string; args: string[] } | null {
  if (platform === 'win32') {
    const script = [
      'Add-Type -AssemblyName System.Windows.Forms',
      '[Console]::OutputEncoding = [Text.Encoding]::UTF8',
      // A hidden topmost owner keeps the dialog in front of Orca.
      '$owner = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true; ShowInTaskbar = $false; Opacity = 0 }',
      '$owner.Show()',
      '$d = New-Object System.Windows.Forms.FolderBrowserDialog',
      "$d.Description = 'Choose a folder to view'",
      '$d.ShowNewFolderButton = $false',
      'if ($env:LEV_START -and (Test-Path -LiteralPath $env:LEV_START)) { $d.SelectedPath = $env:LEV_START }',
      "if ($d.ShowDialog($owner) -eq 'OK') { [Console]::Out.Write($d.SelectedPath) }",
      '$owner.Close()'
    ].join('; ')
    return { command: 'powershell.exe', args: ['-NoProfile', '-NonInteractive', '-STA', '-Command', script] }
  }
  if (platform === 'darwin') {
    return {
      command: 'osascript',
      args: ['-e', 'try', '-e', 'POSIX path of (choose folder with prompt "Choose a folder to view")', '-e', 'end try']
    }
  }
  if (platform === 'linux') return { command: 'zenity', args: ['--file-selection', '--directory', '--title=Choose a folder to view'] }
  return null
}

/** Runs a program without a shell and returns what it printed (UTF-8). */
function runCapture(
  command: string,
  args: string[],
  timeoutMs: number,
  env?: Record<string, string>
): Promise<string> {
  return new Promise((done, fail) => {
    const child = spawn(command, args, {
      stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true,
      ...(env ? { env: { ...process.env, ...env } } : {})
    })
    const chunks: Uint8Array[] = []
    const timer = setTimeout(() => {
      child.kill()
      fail(refuse('timeout', 'No answer in time.'))
    }, timeoutMs)
    child.stdout?.on('data', (chunk) => chunks.push(chunk))
    child.on('error', (err) => {
      clearTimeout(timer)
      fail(err)
    })
    child.on('close', () => {
      clearTimeout(timer)
      let size = 0
      for (const c of chunks) size += c.length
      const all = new Uint8Array(size)
      let at = 0
      for (const c of chunks) {
        all.set(c, at)
        at += c.length
      }
      done(new TextDecoder().decode(all))
    })
  })
}

/** Arguments for one status of the root folder: untracked and ignored folders come as one entry. */
export const GIT_STATUS_ARGS = [
  'status',
  '--porcelain=v1',
  '-z',
  '-b',
  '--ignored=matching',
  '--untracked-files=normal',
  '--',
  '.'
]
const GIT_TIMEOUT_MS = 20_000

/** Git state of a folder; not a repository (or no git on PATH) gives `repo: false`. */
async function gitStatus(rootPath: string): Promise<GitStatus> {
  const none: GitStatus = { repo: false, branch: null, entries: [], truncated: false }
  try {
    // "true" then the root's path below the repository top ("" at the top itself).
    const head = await runCapture('git', ['--no-optional-locks', '-C', rootPath, 'rev-parse', '--is-inside-work-tree', '--show-prefix'], GIT_TIMEOUT_MS)
    const [inside, prefix = ''] = head.split(/\r?\n/)
    if (inside.trim() !== 'true') return none
    // --no-optional-locks: plain `git status` may refresh .git/index; this explorer never writes.
    const out = await runCapture('git', ['--no-optional-locks', '-C', rootPath, ...GIT_STATUS_ARGS], GIT_TIMEOUT_MS)
    return { repo: true, ...parsePorcelain(out, prefix.trim()) }
  } catch {
    return none
  }
}

/** Read-only git in a folder (no index refresh); a failing command just prints nothing. */
const gitIn = (rootPath: string): RunGit => (args) =>
  runCapture('git', ['--no-optional-locks', '-C', rootPath, ...args], GIT_TIMEOUT_MS)

/** Shows the native folder dialog; null when the user cancels. */
async function pickFolder(start: unknown): Promise<string | null> {
  const dialog = folderDialogCommand(process.platform)
  if (!dialog) throw refuse('unavailable', 'No folder dialog on this system: type the path instead.')
  let out: string
  try {
    out = await runCapture(dialog.command, dialog.args, PICK_TIMEOUT_MS, {
      LEV_START: typeof start === 'string' ? start : ''
    })
  } catch (err) {
    if (err instanceof Error && 'code' in err) throw err
    throw refuse('unavailable', `The folder dialog could not be opened (${dialog.command}).`)
  }
  const path = out.replace(/^\uFEFF/, '').trim()
  return path ? path.replace(/[\\/]+$/, '') || path : null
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

/** Longest prompt sent to an agent. */
export const MAX_PROMPT = 16000

type AgentState = AgentTarget['state']
/** 1 while the agent is working, else 0; used to sort idle targets first. */
const busy = (state: AgentState): number => (state === 'working' ? 1 : 0)
/** Path in a comparable form: forward slashes, no trailing slash, lower case. */
const normPath = (p: string): string => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()

/**
 * AI agents running in terminals of the focused workspace. Plain shells are never listed, so a
 * question is never run as a shell command.
 */
export async function listTerminalAgents(orca: OrcaWorkerApi): Promise<AgentTarget[]> {
  const { agents } = await orca.host.call('agents.list', {})
  return agents
    .filter((a): a is typeof a & { terminalId: string } => typeof a.terminalId === 'string' && a.terminalId !== '')
    .map((a) => ({
      id: `term:${a.terminalId}`,
      kind: 'terminal' as const,
      title: a.title ?? '',
      agent: a.agent ?? 'agent',
      workspace: '',
      state: a.state,
      inFocus: true,
      updatedAt: a.stateStartedAt
    }))
}

type CliChat = {
  orcaSessionId?: unknown
  kind?: unknown
  agent?: unknown
  state?: unknown
  worktreeId?: unknown
  workspace?: unknown
  hostId?: unknown
  title?: unknown
  updatedAt?: unknown
}

/** The worktree path a chat runs in: `orca agent list` gives `<repo id>::<path>`. */
export function chatPath(worktreeId: unknown): string {
  if (typeof worktreeId !== 'string') return ''
  const at = worktreeId.lastIndexOf('::')
  return at >= 0 ? worktreeId.slice(at + 2) : worktreeId
}

/**
 * Orca's built-in chats on this machine from `orca agent list --json`: chats of the focused
 * workspace first, then the most recently active. Terminals are left to `listTerminalAgents`.
 */
export function parseChats(json: unknown, focusedPath: string, focusedId?: string): AgentTarget[] {
  const list = (json as { result?: { agents?: unknown } })?.result?.agents
  if (!Array.isArray(list)) return []
  const focus = normPath(focusedPath)
  const states = new Set(['working', 'blocked', 'waiting', 'done'])
  return (list as CliChat[])
    .filter((c) => c && c.kind === 'chat' && typeof c.orcaSessionId === 'string' && /^[\w-]+$/.test(c.orcaSessionId))
    .filter((c) => c.hostId === undefined || c.hostId === null || c.hostId === 'local')
    .map((c) => ({
      id: `chat:${c.orcaSessionId as string}`,
      kind: 'chat' as const,
      title: typeof c.title === 'string' ? c.title : '',
      agent: typeof c.agent === 'string' ? c.agent : 'agent',
      workspace: typeof c.workspace === 'string' ? c.workspace : '',
      state: (typeof c.state === 'string' && states.has(c.state) ? c.state : 'done') as AgentState,
      inFocus: (Boolean(focusedId) && c.worktreeId === focusedId) || (focus !== '' && normPath(chatPath(c.worktreeId)) === focus),
      updatedAt: typeof c.updatedAt === 'number' ? c.updatedAt : 0,
      path: chatPath(c.worktreeId)
    }))
    .map(({ path: _path, ...target }) => target)
}

/** Focused workspace first, idle before busy, newest first. */
export function rankTargets(targets: AgentTarget[]): AgentTarget[] {
  return [...targets].sort(
    (a, b) => Number(b.inFocus) - Number(a.inFocus) || busy(a.state) - busy(b.state) || b.updatedAt - a.updatedAt
  )
}

/**
 * Candidate paths of Orca's own CLI: in the resources folder Orca names, then next to the app, then
 * whatever PATH finds. The worker may run on a runtime inside `resources`, so `execPath` alone is
 * not enough.
 */
export function cliCandidates(platform: string, execPath: string, resourcesPath?: string): string[] {
  const exe = platform === 'win32' ? 'orca.exe' : 'orca'
  const bundled = resourcesPath ? [join(resourcesPath, 'bin', exe)] : []
  return [...bundled, join(dirname(execPath), 'resources', 'bin', exe), exe]
}

/**
 * Runs Orca's CLI without a shell: arguments go to the program as they are, so a question with
 * quotes, `&`, `|` or new lines can never become a command.
 */
async function runOrcaCli(args: string[], timeoutMs = 30000): Promise<unknown> {
  let lastError: Error | null = null
  for (const command of cliCandidates(process.platform, process.execPath, process.env.ORCA_APP_RESOURCES_PATH)) {
    if (command.includes('/') || command.includes('\\')) {
      try {
        await stat(command)
      } catch {
        continue
      }
    }
    try {
      const out = await new Promise<string>((done, fail) => {
        const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
        const chunks: Uint8Array[] = []
        const timer = setTimeout(() => {
          child.kill()
          fail(refuse('timeout', 'Orca did not answer in time.'))
        }, timeoutMs)
        child.stdout?.on('data', (chunk) => chunks.push(chunk))
        child.on('error', (err) => {
          clearTimeout(timer)
          fail(err)
        })
        child.on('close', () => {
          clearTimeout(timer)
          let size = 0
          for (const c of chunks) size += c.length
          const all = new Uint8Array(size)
          let at = 0
          for (const c of chunks) {
            all.set(c, at)
            at += c.length
          }
          done(new TextDecoder().decode(all))
        })
      })
      return JSON.parse(out)
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err))
    }
  }
  throw refuse('unavailable', `Orca's command line could not be run${lastError ? `: ${lastError.message}` : ''}.`)
}

/** Built-in Orca chats with the folder each one runs in, from `orca agent list`. */
async function listChats(orca: OrcaWorkerApi): Promise<Array<AgentTarget & { path: string }>> {
  const focused = await currentRoot(orca)
  const json = await runOrcaCli(['agent', 'list', '--json'])
  const paths = new Map<string, string>()
  const list = (json as { result?: { agents?: CliChat[] } })?.result?.agents ?? []
  for (const c of Array.isArray(list) ? list : []) {
    if (typeof c?.orcaSessionId === 'string') paths.set(`chat:${c.orcaSessionId}`, chatPath(c.worktreeId))
  }
  return parseChats(json, focused.root?.path ?? '', focused.root?.id).map((t) => ({ ...t, path: paths.get(t.id) ?? '' }))
}

/**
 * Every place a question can go: built-in chats and agent terminals, best first. `chatError` says
 * why the chats could not be listed, so a failure is not shown as "no open chat".
 */
export async function listTargets(orca: OrcaWorkerApi): Promise<{ agents: AgentTarget[]; chatError?: string }> {
  let chatError: string | undefined
  const [chats, terminals] = await Promise.all([
    listChats(orca).catch((error: unknown) => {
      chatError = error instanceof Error ? error.message : String(error)
      return []
    }),
    listTerminalAgents(orca).catch(() => [])
  ])
  const agents = rankTargets([...chats.map(({ path: _path, ...t }) => t), ...terminals])
  return chatError ? { agents, chatError } : { agents }
}

/** Sends a prompt to a built-in chat (queued behind a running turn) and shows its workspace. */
async function askChat(orca: OrcaWorkerApi, id: string, prompt: string): Promise<{ accepted: boolean; focused: boolean }> {
  const chat = (await listChats(orca)).find((c) => c.id === id)
  if (!chat) throw refuse('not_permitted', 'That chat is no longer open in Orca.')
  const sessionId = id.slice('chat:'.length)
  const answer = (await runOrcaCli(['agent', 'send', `orca_session_id:${sessionId}`, '--text', prompt, '--json'])) as {
    ok?: boolean
    error?: { message?: string }
  }
  if (!answer || answer.ok !== true) throw refuse('action_failed', answer?.error?.message ?? 'The chat did not take the message.')
  let focused = false
  try {
    const { workspaces } = await orca.host.call('workspace.list', {})
    const ws = workspaces.find((w) =>
      (w.hostId === null || w.hostId === 'local') && (w.id === chat.path || normPath(w.path) === normPath(chat.path))
    )
    if (ws) focused = (await orca.host.call('workspace.open', { workspaceId: ws.id })).opened === true
  } catch {
    focused = false // the message was still sent
  }
  return { accepted: true, focused }
}

/** Types a prompt into an agent terminal of the focused workspace, presses Enter, shows the pane. */
async function askTerminal(orca: OrcaWorkerApi, id: string, prompt: string): Promise<{ accepted: boolean; focused: boolean }> {
  // Only an agent terminal listed right now: never type into a plain shell.
  if (!(await listTerminalAgents(orca)).some((a) => a.id === id)) {
    throw refuse('not_permitted', 'That agent is no longer running in the focused workspace.')
  }
  const terminalId = id.slice('term:'.length)
  const { accepted } = await orca.host.call('terminal.sendText', { terminalId, text: prompt, enter: true })
  let focused = false
  try {
    focused = (await orca.host.call('terminal.focus', { terminalId })).focused
  } catch {
    focused = false // not on the desktop app: the question was still sent
  }
  return { accepted, focused }
}

const OPEN_FOLDERS_KEY = 'opened-local-folders'
const MAX_SAVED_FOLDERS = 10

async function savedFolders(orca: OrcaWorkerApi): Promise<string[]> {
  const { value } = await orca.host.call('storage.get', { key: OPEN_FOLDERS_KEY })
  return Array.isArray(value)
    ? value.filter((path): path is string => typeof path === 'string' && path.length <= 4096 && isAbsolute(path)).slice(0, MAX_SAVED_FOLDERS)
    : []
}

/** An explicitly opened folder, or else the focused workspace. */
async function focusedRoot(orca: OrcaWorkerApi, rootId: string, opened: Map<string, Root>): Promise<Root> {
  const typed = typeof rootId === 'string' ? opened.get(rootId) : undefined
  if (typed) return typed
  if (typeof rootId === 'string' && rootId.startsWith('dir:')) {
    const folder = rootId.slice(4)
    const saved: string[] = await savedFolders(orca).catch(() => [])
    if (saved.includes(folder)) {
      const result = await openPath(folder).catch(() => null)
      if (result?.root.id === rootId && result.file === null) {
        opened.set(rootId, result.root)
        return result.root
      }
    }
    throw refuse('not_permitted', 'The selected folder is no longer available. Choose a folder to continue.')
  }
  const { root } = await currentRoot(orca)
  if (!root || root.id !== rootId) {
    throw refuse('not_permitted', 'Only the workspace focused in Orca can be read. Reopen the panel.')
  }
  return root
}

/** Opens a file in an Orca editor tab, preferring the workspace that contains it, and falls back to the plugin host for older Orca versions. */
async function editFile(
  orca: OrcaWorkerApi, root: Root, path: string, runCli: typeof runOrcaCli
): Promise<{ opened: true }> {
  const file = await safeFile(root.path, path)
  if (!(await stat(file)).isFile()) throw refuse('invalid_params', 'Not a file.')

  const context = await orca.host.call('workspace.readContext', {})
  const { workspaces } = await orca.host.call('workspace.list', {})
  const candidates = workspaces
    .filter((workspace) => workspace.hostId === null || workspace.hostId === 'local')
    .map((workspace) => ({
      workspace,
      path: relative(workspace.path, workspace.id === root.id ? resolve(root.path, path) : file)
    }))
    .filter(({ path: rel }) => rel !== '' && rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel))
    .sort((a, b) => b.workspace.path.length - a.workspace.path.length)

  const target = candidates.find(({ workspace }) => workspace.id === root.id) ??
    candidates.find(({ workspace }) => workspace.id === context?.workspaceId) ??
    candidates[0]
  if (!target) throw refuse('not_permitted', 'Open the folder as a workspace in Orca to edit this file.')

  const workspaceId = target.workspace.id
  const relativePath = target.path.split(sep).join('/')
  // A positioned Markdown tab opens in Source, where the file can actually be edited.
  const position = /\.(md|markdown|mdown|mkd|mdx|rmarkdown)$/i.test(relativePath) ? ['--line', '1'] : []
  const reply = await runCli([
    'file', 'open', '--path', relativePath, '--worktree', `path:${target.workspace.path}`, '--focus', ...position,
    '--environment', 'local', '--json'
  ]).catch(() => null) as { ok?: boolean; result?: { opened?: boolean }; error?: { code?: string; message?: string } } | null
  if (reply?.ok && reply.result?.opened) return { opened: true }
  if (reply?.error && !['unknown_command', 'invalid_argument', 'unsupported_capability'].includes(reply.error.code ?? '')) {
    throw refuse('failed', reply.error.message ?? 'Orca could not open the file.')
  }

  // Older installations can open an editor tab through the plugin host.
  if (context?.workspaceId !== workspaceId) await orca.host.call('workspace.open', { workspaceId })
  return orca.host.call('editor.open', { workspaceId, path: relativePath })
}

export default function activate(orca: OrcaWorkerApi, runCli = runOrcaCli): void {
  orca.panels.handle('lev.current', () => currentRoot(orca))

  orca.panels.handle('lev.pickFolder', async ({ start }) => ({ path: await pickFolder(start) }))
  orca.panels.handle('lev.complete', ({ path }) => completePath(path))
  orca.panels.handle('lev.icons', ({ names }) => iconSvgs(names))
  orca.panels.handle('lev.copy', async ({ text }) => {
    if (typeof text !== 'string' || text.length > MAX_PROMPT * 4) throw refuse('invalid_params', 'Nothing to copy.')
    await copyToClipboard(text)
    return { copied: true }
  })
  orca.panels.handle('lev.agents', () => listTargets(orca))
  orca.panels.handle('lev.ask', async ({ targetId, prompt }) => {
    if (typeof prompt !== 'string' || !prompt.trim()) throw refuse('invalid_params', 'The question is empty.')
    if (prompt.length > MAX_PROMPT) throw refuse('too_large', 'The question and code are too long.')
    if (typeof targetId === 'string' && targetId.startsWith('chat:')) return askChat(orca, targetId, prompt)
    if (typeof targetId === 'string' && targetId.startsWith('term:')) return askTerminal(orca, targetId, prompt)
    throw refuse('invalid_params', 'Pick a chat or an agent.')
  })

  // Cache active roots and save explicitly opened folders for the next worker.
  const opened = new Map<string, Root>()
  let pendingFolderSave = Promise.resolve()
  orca.panels.handle('lev.open', async ({ path, restore }) => {
    if (restore === true) {
      if (typeof path !== 'string') throw refuse('invalid_params', 'A saved folder path is required.')
      return { root: await focusedRoot(orca, `dir:${path}`, opened), file: null }
    }
    const result = await openPath(path)
    opened.set(result.root.id, result.root)
    const folder = result.root.path
    if (folder.length <= 4096) {
      pendingFolderSave = pendingFolderSave.then(async () => {
        const saved = await savedFolders(orca)
        if (saved[0] === folder) return
        const value = [folder, ...saved.filter((item) => item !== folder)].slice(0, MAX_SAVED_FOLDERS)
        await orca.host.call('storage.set', { key: OPEN_FOLDERS_KEY, value })
      }).catch(() => {})
      await pendingFolderSave
    }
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

  orca.panels.handle('lev.fs', async ({ rootId, op, path, name, destination }) =>
    fileOp((await focusedRoot(orca, rootId, opened)).path, op, path, op === 'move' ? destination : name)
  )
  orca.panels.handle('lev.searchFiles', async ({ rootId, paths, options, limit }) => {
    const root = await focusedRoot(orca, rootId, opened)
    return searchWorkspaceFiles(paths, options, limit, (path) => safeFile(root.path, path))
  })
  orca.panels.handle('lev.git', async ({ rootId }) => gitStatus((await focusedRoot(orca, rootId, opened)).path))
  orca.panels.handle('lev.sourceStatus', async ({ rootId }) =>
    sourceStatus(await repositoryOf((await focusedRoot(orca, rootId, opened)).path))
  )
  orca.panels.handle('lev.sourceHistory', async ({ rootId, ref }) =>
    sourceHistory(await repositoryOf((await focusedRoot(orca, rootId, opened)).path), ref)
  )
  orca.panels.handle('lev.sourceDiff', async ({ rootId, selection }) =>
    sourceDiff(await repositoryOf((await focusedRoot(orca, rootId, opened)).path), selection)
  )
  orca.panels.handle('lev.sourceCommitFiles', async ({ rootId, commit }) =>
    sourceCommitFiles(await repositoryOf((await focusedRoot(orca, rootId, opened)).path), commit)
  )
  orca.panels.handle('lev.sourceAction', async ({ rootId, branch, action }) => {
    const repository = await repositoryOf((await focusedRoot(orca, rootId, opened)).path)
    await sourceAction(repository, branch, action)
    return { completed: true as const }
  })
  orca.panels.handle('lev.sourceConflict', async ({ rootId, path }) =>
    conflictFile(await repositoryOf((await focusedRoot(orca, rootId, opened)).path), path)
  )
  orca.panels.handle('lev.resolveConflict', async ({ rootId, branch, path, content, stage, revision }) =>
    resolveConflictFile(await repositoryOf((await focusedRoot(orca, rootId, opened)).path), branch, path, content, stage === true, revision)
  )
  orca.panels.handle('lev.exportStash', async ({ rootId, index, hash }) =>
    exportStashPatch(await repositoryOf((await focusedRoot(orca, rootId, opened)).path), index, hash)
  )
  orca.panels.handle('lev.blame', async ({ rootId, path }) => {
    const root = await focusedRoot(orca, rootId, opened)
    const repository = await repositoryOf(root.path)
    return blameFile(repository, relative(repository, await safeFile(root.path, path)))
  })
  orca.panels.handle('lev.lineHistory', async ({ rootId, path, line }) => {
    const root = await focusedRoot(orca, rootId, opened)
    const repository = await repositoryOf(root.path)
    return lineHistory(repository, relative(repository, await safeFile(root.path, path)), line)
  })
  orca.panels.handle('lev.define', async ({ rootId, name, path }) => {
    if (!isIdentifier(name)) throw refuse('invalid_params', 'Ctrl+click a function, class or constant name.')
    const root = await focusedRoot(orca, rootId, opened)
    return findDefinitions(
      {
        git: gitIn(root.path),
        files: async () => (await listFiles(root.path)).files.map((f) => f.path),
        read: async (p) => {
          try {
            return await readFile(await safeFile(root.path, p), 'utf8')
          } catch {
            return null
          }
        }
      },
      name,
      typeof path === 'string' ? path : null
    )
  })
  orca.panels.handle('lev.mrBranches', async ({ rootId }) => listBranches(gitIn((await focusedRoot(orca, rootId, opened)).path)))
  orca.panels.handle('lev.mr', async ({ rootId, target, includeLocal, range }) =>
    mrSummary(gitIn((await focusedRoot(orca, rootId, opened)).path), target, includeLocal === true, range)
  )
  orca.panels.handle('lev.mrCommits', async ({ rootId, target }) => mrCommits(gitIn((await focusedRoot(orca, rootId, opened)).path), target))
  orca.panels.handle('lev.mrDiff', async ({ rootId, target, includeLocal, path, oldPath, status, full, range }) =>
    mrDiff(gitIn((await focusedRoot(orca, rootId, opened)).path), target, includeLocal === true, path, oldPath, status, full === true, range)
  )
  orca.panels.handle('lev.dir', async ({ rootId, path }) => {
    const root = await focusedRoot(orca, rootId, opened)
    return listDir(root.path, path)
  })

  orca.panels.handle('lev.changes', async ({ rootId, path }) => {
    const root = await focusedRoot(orca, rootId, opened)
    const tree = watchRevision(root.path)
    if (path === null) return { tree, file: null }
    try {
      const info = await stat(await safeFile(root.path, path))
      return { tree, file: info.isFile() ? fileRevision(info) : null }
    } catch {
      return { tree, file: null }
    }
  })

  orca.panels.handle('lev.edit', async ({ rootId, path, repositoryRelative }) => {
    const root = await focusedRoot(orca, rootId, opened)
    if (repositoryRelative === true) return editFile(orca, { ...root, path: await repositoryOf(root.path) }, path, runCli)
    return editFile(orca, root, path, runCli)
  })

  orca.panels.handle('lev.editDiff', async ({ rootId, path, side }) => {
    const root = await focusedRoot(orca, rootId, opened)
    const repository = await repositoryOf(root.path)
    // Validates the requested path and side against the current Git status, including deleted files.
    await sourceDiff(repository, { path, side })
    const file = resolve(repository, path)
    const { workspaces } = await orca.host.call('workspace.list', {})
    const target = workspaces
      .filter((workspace) => workspace.hostId === null || workspace.hostId === 'local')
      .map((workspace) => ({ workspace, rel: relative(workspace.path, file) }))
      .filter(({ rel }) => rel !== '' && rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel))
      .sort((a, b) => b.workspace.path.length - a.workspace.path.length)[0]
    if (!target) throw refuse('not_permitted', 'Open the repository as a workspace in Orca to view its diff.')
    const reply = await runCli(['file', 'diff', '--path', target.rel.split(sep).join('/'),
      '--worktree', `path:${target.workspace.path}`, ...(side === 'staged' ? ['--staged'] : []),
      '--focus', '--environment', 'local', '--json']) as { ok?: boolean; result?: { opened?: boolean }; error?: { message?: string } }
    if (!reply?.ok || !reply.result?.opened) throw refuse('failed', reply?.error?.message ?? 'Orca could not open the diff.')
    return { opened: true as const }
  })

  orca.panels.handle('lev.read', async ({ rootId, path, offset }) => {
    const root = await focusedRoot(orca, rootId, opened)
    return readChunk(await safeFile(root.path, path), offset)
  })
}
