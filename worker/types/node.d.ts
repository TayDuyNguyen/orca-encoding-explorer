// Minimal Node typings for the worker, so `tsc` checks it without
// an npm install. Orca runs the worker in Node, where these modules exist.
declare module 'node:fs/promises' {
  export type Dirent = { name: string; isDirectory(): boolean; isFile(): boolean }
  export type Stats = { size: number; mode: number; mtimeMs: number; ctimeMs: number; ino: number; isFile(): boolean; isDirectory(): boolean; isSymbolicLink(): boolean }
  export type FileHandle = {
    stat(): Promise<Stats>
    read(buffer: Uint8Array, offset: number, length: number, position: number): Promise<{ bytesRead: number }>
    close(): Promise<void>
  }
  export function readdir(path: string): Promise<string[]>
  export function readdir(path: string, options: { withFileTypes: true }): Promise<Dirent[]>
  export function readFile(path: string, encoding: 'utf8'): Promise<string>
  export function stat(path: string): Promise<Stats>
  export function realpath(path: string): Promise<string>
  export function chmod(path: string, mode: number): Promise<void>
  export function open(path: string, flags: 'r' | 'wx'): Promise<FileHandle>
  export function lstat(path: string): Promise<Stats>
  export function rename(from: string, to: string): Promise<void>
  export function link(from: string, to: string): Promise<void>
  export function unlink(path: string): Promise<void>
  export function rmdir(path: string): Promise<void>
  export function copyFile(from: string, to: string, mode?: number): Promise<void>
  export function cp(from: string, to: string, options?: { recursive?: boolean; errorOnExist?: boolean; force?: boolean }): Promise<void>
  export function mkdtemp(prefix: string): Promise<string>
  export function mkdir(path: string, options?: { recursive?: boolean }): Promise<unknown>
  export function writeFile(path: string, data: string | Uint8Array): Promise<void>
  export function rm(path: string, options?: { recursive?: boolean; force?: boolean }): Promise<void>
  /** Tests only: the worker itself never creates links. */
  export function symlink(target: string, path: string, type?: 'file' | 'dir' | 'junction'): Promise<void>
}

declare module 'node:fs' {
  export type FSWatcher = { close(): void; on(event: 'error', listener: (error: Error) => void): void }
  export function watch(path: string, options: { recursive: boolean; persistent: boolean },
    listener: (event: 'rename' | 'change', filename: string | null) => void): FSWatcher
}

declare module 'node:path' {
  export const sep: string
  export function join(...parts: string[]): string
  export function resolve(...parts: string[]): string
  export function relative(from: string, to: string): string
  export function extname(path: string): string
  export function isAbsolute(path: string): boolean
  export function basename(path: string): string
  export function dirname(path: string): string
}

declare module 'node:os' {
  export function tmpdir(): string
}

declare class Buffer extends Uint8Array {
  static alloc(size: number): Buffer
  subarray(start?: number, end?: number): Buffer
  toString(encoding?: 'base64' | 'utf8'): string
}

declare module 'node:child_process' {
  export type ChildProcess = {
    stdin: { end(data: string | Uint8Array): void; on(event: 'error', listener: (error: Error) => void): void } | null
    stdout: { on(event: 'data', listener: (chunk: Uint8Array) => void): void } | null
    stderr: { on(event: 'data', listener: (chunk: Uint8Array) => void): void } | null
    kill(): void
    on(event: 'error', listener: (err: Error) => void): void
    on(event: 'close', listener: (code: number | null) => void): void
  }
  export function spawn(command: string, args: string[], options?: { stdio?: Array<'pipe' | 'ignore'>; windowsHide?: boolean; env?: Record<string, string | undefined> }): ChildProcess
}

declare const process: { platform: string; execPath: string; env: Record<string, string | undefined> }
