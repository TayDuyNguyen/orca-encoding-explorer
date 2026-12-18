/**
 * File operations behind the tree: new file / folder, rename, move, duplicate, move to
 * the Recycle Bin, reveal in the system file manager. The viewer itself stays read-only.
 *
 * Safety rules:
 * - Paths come from the panel relative to the root; the parent folder is resolved with realpath and
 *   must be inside the root, and the entry is then addressed as parent + its own name, so a link is
 *   renamed or deleted itself and never the file it points to.
 * - Create, rename, move and duplicate refuse an existing target.
 * - Delete goes to the Recycle Bin (Windows), so the user can restore it. There is no permanent delete.
 */
import { spawn } from 'node:child_process'
import { copyFile, cp, link, lstat, mkdir, open, readdir, realpath, rename, rmdir, unlink } from 'node:fs/promises'
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'

export type FsOp = 'newFile' | 'newFolder' | 'rename' | 'move' | 'duplicate' | 'delete' | 'reveal'

type Refusal = Error & { code: string }
/** A user-facing error with a code the panel can act on. */
const refuse = (code: string, message: string): Refusal => Object.assign(new Error(message), { code })

const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i

/** A name for one new or renamed entry: one path segment that Windows, macOS and Linux all accept. */
export function checkName(name: unknown): string {
  if (typeof name !== 'string') throw refuse('invalid_params', 'Type a name.')
  const n = name.trim()
  if (!n) throw refuse('invalid_params', 'Type a name.')
  if (n === '.' || n === '..') throw refuse('invalid_params', 'This name is not allowed.')
  if (/[\\/:*?"<>|\u0000-\u001f]/.test(n)) throw refuse('invalid_params', 'A name cannot contain \\ / : * ? " < > |')
  if (/[. ]$/.test(n)) throw refuse('invalid_params', 'A name cannot end with a dot or a space.')
  if (RESERVED.test(n)) throw refuse('invalid_params', `"${n}" is reserved by Windows.`)
  if (n.length > 255) throw refuse('invalid_params', 'The name is too long.')
  return n
}

/** True for paths that are absolute or could leave the root: empty, `.` or `..` parts and, on Windows, characters it treats specially. */
function invalidRelativePath(rel: string): boolean {
  return isAbsolute(rel) || rel.includes('\0') || rel.split('/').some((part) =>
    part === '' || part === '.' || part === '..' ||
    (process.platform === 'win32' && (/[\\:]/.test(part) || /[. ]$/.test(part)))
  )
}

/** Splits "a/b/c" into ["a/b", "c"]; "" (the root itself) is refused for entry operations. */
function splitRel(rel: unknown): [string, string] {
  if (typeof rel !== 'string' || invalidRelativePath(rel)) {
    throw refuse('invalid_params', 'A relative path is required.')
  }
  const parts = rel.split('/')
  return [parts.slice(0, -1).join('/'), parts[parts.length - 1]]
}

/** The real path of a folder inside the root ("" = the root). */
async function folderIn(rootPath: string, rel: string): Promise<{ rootReal: string; dir: string }> {
  if (typeof rel !== 'string' || (rel !== '' && invalidRelativePath(rel))) {
    throw refuse('invalid_params', 'A relative folder path is required.')
  }
  const rootReal = await realpath(resolve(rootPath))
  let dir: string
  try {
    dir = rel === '' ? rootReal : await realpath(resolve(rootReal, rel))
  } catch {
    throw refuse('invalid_params', 'Folder not found.')
  }
  const back = relative(rootReal, dir)
  if ((back === '..' || back.startsWith('..' + sep)) || isAbsolute(back)) throw refuse('not_permitted', 'The folder is outside the workspace.')
  if (!(await lstat(dir)).isDirectory()) throw refuse('invalid_params', 'Not a folder.')
  return { rootReal, dir }
}

/** An existing entry, addressed as its real parent folder + its own name. */
async function entryIn(rootPath: string, rel: unknown): Promise<{ rootReal: string; parentRel: string; full: string; name: string }> {
  const [parentRel, name] = splitRel(rel)
  const { rootReal, dir } = await folderIn(rootPath, parentRel)
  const full = join(dir, name)
  try {
    await lstat(full)
  } catch {
    throw refuse('invalid_params', 'It no longer exists. Refresh the tree.')
  }
  return { rootReal, parentRel, full, name }
}

/** Whether something (even a broken link) exists at the path; only a missing path counts as no. */
async function exists(path: string): Promise<boolean> {
  try {
    await lstat(path)
    return true
  } catch (error) {
    if ((error as { code?: string }).code === 'ENOENT') return false
    throw error
  }
}

/** Joins a root-relative parent and a name with `/`; the root itself is "". */
const joinRel = (parent: string, name: string): string => (parent ? `${parent}/${name}` : name)

/** "report.csv" → "report copy.csv", then "report copy 2.csv", ... (folders: "src copy"). */
export function copyName(name: string, isDir: boolean, n: number): string {
  const ext = isDir ? '' : extname(name)
  const stem = ext && ext !== name ? name.slice(0, -ext.length) : name
  return `${stem} copy${n > 1 ? ` ${n}` : ''}${ext && ext !== name ? ext : ''}`
}

/** PowerShell that moves `$env:LEV_TARGET` to the Recycle Bin (file or folder). */
export const RECYCLE_SCRIPT =
  'Add-Type -AssemblyName Microsoft.VisualBasic; $p = $env:LEV_TARGET; ' +
  "if (Test-Path -LiteralPath $p -PathType Container) { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($p, 'OnlyErrorDialogs', 'SendToRecycleBin') } " +
  "else { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($p, 'OnlyErrorDialogs', 'SendToRecycleBin') }"

/** Runs a program without a shell and resolves with its exit code; its output is discarded. */
function run(command: string, args: string[], env?: Record<string, string>): Promise<number | null> {
  return new Promise((done, fail) => {
    const child = spawn(command, args, {
      stdio: ['ignore', 'ignore', 'ignore'],
      windowsHide: true,
      ...(env ? { env: { ...process.env, ...env } } : {})
    })
    child.on('error', fail)
    child.on('close', done)
  })
}

/** Moves an entry to the Recycle Bin through PowerShell; only available on Windows. */
async function moveToTrash(full: string): Promise<void> {
  if (process.platform !== 'win32') {
    throw refuse('unavailable', 'Delete to the Recycle Bin is only available on Windows for now.')
  }
  await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', RECYCLE_SCRIPT], { LEV_TARGET: full })
  if (await exists(full)) throw refuse('failed', 'It could not be moved to the Recycle Bin (in use, or no permission).')
}

/** Moves a folder without ever replacing an existing destination. */
async function moveDirectory(from: string, to: string, name: string): Promise<void> {
  /** The error for a destination that already exists. */
  const collision = () => refuse('exists', `"${name}" already exists in the destination folder.`)
  if (process.platform === 'win32') {
    if (await exists(to)) throw collision()
    // Directory.Move refuses existing destinations, including empty folders and regular files.
    const result = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      "$ErrorActionPreference = 'Stop'; [IO.Directory]::Move($env:LEV_SOURCE, $env:LEV_TARGET)"],
      { LEV_SOURCE: from, LEV_TARGET: to })
    if (result === 0) return
    if (await exists(to)) throw collision()
    throw refuse('failed', 'The folder could not be moved. Check permissions and that both folders are on the same volume.')
  }

  // POSIX rename can replace an empty folder. Reserve this pathname exclusively for the move.
  try {
    await mkdir(to)
  } catch (error) {
    if ((error as { code?: string }).code === 'EEXIST') throw collision()
    throw error
  }
  const reserved = await lstat(to)
  try {
    await rename(from, to)
  } catch (error) {
    try {
      if (await exists(to) && (await lstat(to)).ino === reserved.ino) await rmdir(to)
    } catch {
      throw refuse('failed', 'The move could not be completed. Check the destination folder before retrying.')
    }
    throw error
  }
}

/** Runs one operation; returns the root-relative path of the created or relocated entry, if any. */
export async function fileOp(rootPath: string, op: FsOp, rel: unknown, argument?: unknown): Promise<{ path: string | null }> {
  switch (op) {
    case 'newFile':
    case 'newFolder': {
      if (typeof rel !== 'string') throw refuse('invalid_params', 'A folder is required.')
      const clean = checkName(argument)
      const { dir } = await folderIn(rootPath, rel)
      const target = join(dir, clean)
      if (await exists(target)) throw refuse('exists', `"${clean}" already exists here.`)
      if (op === 'newFolder') await mkdir(target)
      else await (await open(target, 'wx')).close() // 'wx': fails instead of overwriting
      return { path: joinRel(rel, clean) }
    }
    case 'rename': {
      const clean = checkName(argument)
      const entry = await entryIn(rootPath, rel)
      if (clean === entry.name) return { path: joinRel(entry.parentRel, clean) }
      const target = join(dirname(entry.full), clean)
      if (await exists(target)) {
        const names = await readdir(dirname(entry.full))
        const sameEntry = clean.toLowerCase() === entry.name.toLowerCase() &&
          names.includes(entry.name) && !names.includes(clean)
        if (!sameEntry) throw refuse('exists', `"${clean}" already exists here.`)
      }
      await rename(entry.full, target)
      return { path: joinRel(entry.parentRel, clean) }
    }
    case 'move': {
      if (typeof argument !== 'string') throw refuse('invalid_params', 'Choose a destination folder.')
      const entry = await entryIn(rootPath, rel)
      const source = await lstat(entry.full)
      if (!source.isFile() && !source.isDirectory()) throw refuse('invalid_params', 'Only regular files and folders can be moved.')
      const { dir } = await folderIn(rootPath, argument)
      const target = join(dir, entry.name)
      if (relative(dirname(entry.full), dir) === '') {
        throw refuse('invalid_params', 'The item is already in this folder.')
      }
      if (source.isDirectory()) {
        const inside = relative(entry.full, dir)
        if (!inside || (!isAbsolute(inside) && inside !== '..' && !inside.startsWith(`..${sep}`))) {
          throw refuse('invalid_params', 'A folder cannot be moved into itself or one of its subfolders.')
        }
        await moveDirectory(entry.full, target, entry.name)
        return { path: joinRel(argument, entry.name) }
      }
      // A hard link reserves the destination atomically and preserves the file's data and metadata.
      try {
        await link(entry.full, target)
      } catch (error) {
        const code = (error as { code?: string }).code
        if (code === 'EEXIST') throw refuse('exists', `"${entry.name}" already exists in the destination folder.`)
        if (code === 'EXDEV' || code === 'ENOTSUP') {
          throw refuse('unavailable', 'Move requires folders on the same volume with hard link support.')
        }
        throw error
      }
      try {
        if ((await lstat(entry.full)).ino !== source.ino || (await lstat(target)).ino !== source.ino) {
          throw refuse('conflict', 'The file changed during the move.')
        }
        await unlink(entry.full)
      } catch (error) {
        try {
          if (await exists(target) && (await lstat(target)).ino === source.ino) await unlink(target)
        } catch {
          throw refuse('failed', 'The move could not be completed. Check both folders before retrying.')
        }
        throw error
      }
      return { path: joinRel(argument, entry.name) }
    }
    case 'duplicate': {
      const entry = await entryIn(rootPath, rel)
      const source = await lstat(entry.full)
      if (source.isSymbolicLink()) throw refuse('not_permitted', 'Links cannot be duplicated.')
      const isDir = source.isDirectory()
      for (let n = 1; n < 100; n++) {
        const candidate = copyName(entry.name, isDir, n)
        const target = join(dirname(entry.full), candidate)
        if (await exists(target)) continue
        if (isDir) await cp(entry.full, target, { recursive: true, errorOnExist: true, force: false })
        else await copyFile(entry.full, target, COPYFILE_EXCL)
        return { path: joinRel(entry.parentRel, candidate) }
      }
      throw refuse('exists', 'Too many copies already.')
    }
    case 'delete': {
      const entry = await entryIn(rootPath, rel)
      await moveToTrash(entry.full)
      return { path: null }
    }
    case 'reveal': {
      const full = typeof rel === 'string' && rel === '' ? (await folderIn(rootPath, '')).dir : (await entryIn(rootPath, rel)).full
      if (process.platform === 'win32') await run('explorer.exe', [`/select,${full}`])
      else if (process.platform === 'darwin') await run('open', ['-R', full])
      else await run('xdg-open', [dirname(full)])
      return { path: null }
    }
    default:
      throw refuse('invalid_params', 'Unknown operation.')
  }
}

/** fs.constants.COPYFILE_EXCL: fail when the target exists. */
const COPYFILE_EXCL = 1
