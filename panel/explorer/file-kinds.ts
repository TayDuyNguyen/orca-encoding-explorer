/**
 * File kinds for the explorer (which files are binary), and the Material Icon Theme
 * icon each file and folder gets.
 */
import { MATERIAL } from '../../shared/material'

export type FileKind =
  | 'vb'
  | 'code'
  | 'web'
  | 'data'
  | 'config'
  | 'doc'
  | 'sheet'
  | 'image'
  | 'archive'
  | 'shell'
  | 'lock'
  | 'binary'
  | 'plain'

const EXT: Record<string, FileKind> = {}
/** Maps every extension in the space-separated list to `kind`. */
const add = (kind: FileKind, list: string): void => {
  for (const ext of list.split(' ')) EXT[ext] = kind
}
add('vb', 'frm bas cls ctl vbp dsr vbg')
add('code', 'ts tsx js jsx mjs cjs php py java cs go rs c h cpp hpp cc rb kt swift scala dart lua pl r vb fs m mm groovy')
add('web', 'html htm css scss sass less vue svelte astro blade twig')
add('data', 'sql db sqlite psql ddl')
add('config', 'json jsonc yaml yml xml toml ini cfg conf env properties editorconfig gitignore gitattributes')
add('doc', 'md markdown txt log rst adoc tex rtf')
add('sheet', 'csv tsv xls xlsx ods')
add('image', 'png jpg jpeg gif bmp ico webp svg tif tiff psd heic avif')
add('archive', 'zip 7z rar gz tgz bz2 xz zst cab iso dmg msi jar war')
add('shell', 'sh bash zsh bat cmd ps1 psm1 fish')
add('lock', 'lock')
add(
  'binary',
  'exe dll ocx sys so dylib bin obj o a lib pdb class pyc pyo wasm pdf doc docx ppt pptx odt odp mdb accdb frx ctx ' +
    'mp3 wav ogg flac m4a mp4 mov avi mkv webm wmv ttf otf woff woff2 eot'
)

const NAMES: Record<string, FileKind> = {
  dockerfile: 'config',
  makefile: 'shell',
  license: 'doc',
  readme: 'doc',
  '.env': 'config',
  'package-lock.json': 'lock',
  'composer.lock': 'lock',
  'yarn.lock': 'lock',
  'pnpm-lock.yaml': 'lock'
}

/** Returns the kind of a file from its exact name, then its extension. */
export function fileKind(name: string): FileKind {
  const low = name.toLowerCase()
  if (NAMES[low]) return NAMES[low]
  if (low.startsWith('.env')) return 'config'
  const dot = low.lastIndexOf('.')
  if (dot < 0) return 'plain'
  return EXT[low.slice(dot + 1)] ?? 'plain'
}

/** Kinds with no text to show or convert (images and archives are shown dimmed as well). */
export const NOT_TEXT = new Set<FileKind>(['binary', 'archive'])
const TEXT_IMAGES = new Set(['svg'])
/** Spreadsheets that are not plain text (CSV and TSV are). */
const BINARY_SHEETS = new Set(['xls', 'xlsx', 'ods'])

/** True when the name suggests a non-text file, judged by name only. */
export function isBinaryName(name: string): boolean {
  const kind = fileKind(name)
  const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase()
  if (NOT_TEXT.has(kind)) return true
  if (kind === 'sheet') return BINARY_SHEETS.has(ext)
  if (kind !== 'image') return false
  return !TEXT_IMAGES.has(ext)
}

// ---------------------------------------------------------------------------------------------
// Material Icon Theme (shared/material.ts): the icon a file or folder gets, looked up like VS Code.
// ---------------------------------------------------------------------------------------------

/**
 * Overrides on top of the theme. VB6 sources: the theme maps `.frm` to a database and `.cls` to
 * TeX, which is wrong for the VB6 projects this explorer is mostly used on.
 */
const EXTRA_EXT: Record<string, string> = {
  frm: 'visualstudio',
  bas: 'visualstudio',
  cls: 'visualstudio',
  ctl: 'visualstudio',
  dsr: 'visualstudio',
  vbp: 'visualstudio',
  vbw: 'visualstudio',
  vbg: 'visualstudio',
  frx: 'visualstudio',
  ctx: 'visualstudio'
}

/** The icon name for a file: whole name, then the longest known extension ("d.ts" before "ts"). */
export function fileIconName(name: string, light = false): string {
  const low = name.toLowerCase()
  if (light && MATERIAL.light.names[low]) return MATERIAL.light.names[low]
  if (MATERIAL.names[low]) return MATERIAL.names[low]
  const parts = low.split('.')
  for (let i = 1; i < parts.length; i++) {
    const ext = parts.slice(i).join('.')
    if (i === parts.length - 1 && EXTRA_EXT[ext]) return EXTRA_EXT[ext]
    if (light && MATERIAL.light.ext[ext]) return MATERIAL.light.ext[ext]
    if (MATERIAL.ext[ext]) return MATERIAL.ext[ext]
  }
  // Last resort: an extension that is also a language id the theme knows (e.g. "vb").
  const last = parts.length > 1 ? parts[parts.length - 1] : ''
  return (last && MATERIAL.langs[last]) || MATERIAL.file
}

/** The icon name for a folder; `root` is the top of the tree. */
export function folderIconName(name: string, open: boolean, light = false, root = false): string {
  const low = name.toLowerCase()
  const base = root
    ? MATERIAL.root
    : (light && MATERIAL.light.folders[low]) || MATERIAL.folders[low] || MATERIAL.folder
  return open && OPEN_VARIANTS.has(base) ? openName(base) : base
}

/** "folder-x" → "folder-x-open", and "folder-x_light" → "folder-x-open_light". */
export const openName = (icon: string): string => icon.replace(/(_light)?$/, '-open$1')

/** Folder icons with an "-open" twin: every folder icon the theme maps, plus the defaults. */
const OPEN_VARIANTS = new Set([MATERIAL.folder, MATERIAL.root, ...Object.values(MATERIAL.folders), ...Object.values(MATERIAL.light.folders)])

// The SVGs live in the worker (an html panel has a size limit): images ask for them in batches,
// and every icon is fetched once. Until it arrives the image stays empty at its final size.
type IconLoader = (names: string[]) => Promise<Record<string, string>>
let loader: IconLoader | null = null
const uris = new Map<string, string>()
const waiting = new Map<string, HTMLImageElement[]>()
let flushQueued = false

/** Registers the function that fetches icon SVGs. */
export function setIconLoader(load: IconLoader): void {
  loader = load
}

/** Wraps SVG text into a data URI usable as an image source. */
const toUri = (svg: string): string => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`

/** Fetches all icons requested so far in one call and sets them on the waiting images. */
function flush(): void {
  flushQueued = false
  const names = [...waiting.keys()]
  if (names.length === 0 || !loader) return
  const batch = new Map(names.map((n) => [n, waiting.get(n) ?? []]))
  for (const n of names) waiting.delete(n)
  loader(names).then(
    (svgs) => {
      for (const [name, imgs] of batch) {
        const svg = svgs[name]
        if (!svg) continue
        const uri = toUri(svg)
        uris.set(name, uri)
        for (const img of imgs) img.src = uri
      }
    },
    () => undefined // A failed fetch leaves blank icons; the next render asks again.
  )
}

/** An <img> for a theme icon; SVGs are used as images so their ids and colors never clash. */
export function materialImg(iconName: string, size = 16): HTMLImageElement {
  const img = document.createElement('img')
  img.width = size
  img.height = size
  img.alt = ''
  img.className = 'micon'
  img.draggable = false
  const uri = uris.get(iconName)
  if (uri) img.src = uri
  else {
    const list = waiting.get(iconName)
    if (list) list.push(img)
    else waiting.set(iconName, [img])
    if (!flushQueued) {
      flushQueued = true
      queueMicrotask(flush)
    }
  }
  return img
}

/** True when Orca shows its light theme (light variants of a few icons). */
export const isLight = (): boolean => document.documentElement.classList.contains('light')

/** Icon image for a file name, using the light or dark variant. */
export function fileImg(name: string, size = 16): HTMLImageElement {
  return materialImg(fileIconName(name, isLight()), size)
}

/** Icon image for a folder name, with open and root variants. */
export function folderImg(name: string, open = false, root = false, size = 16): HTMLImageElement {
  return materialImg(folderIconName(name, open, isLight(), root), size)
}
