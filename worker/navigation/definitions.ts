/**
 * Go to definition without a language server: find the lines that declare a name (function, method,
 * class, constant…) in the files of the same language family. Text based, so it can be wrong in
 * rare cases, but it works for every language the viewer highlights and never runs project code.
 */
import type { RunGit } from '../git/merge-request'

export interface DefinitionHit {
  /** Relative to the explorer root, `/` separated. */
  path: string
  /** 1-based. */
  line: number
  /** The declaring line, trimmed. */
  text: string
}

export const MAX_DEFINITIONS = 50
const MAX_FALLBACK_FILES = 20000
const MAX_FALLBACK_SIZE = 1024 * 1024

/** Extensions that can define the same names as the file the click came from. */
const FAMILIES: string[][] = [
  ['php', 'phtml', 'inc'],
  ['js', 'jsx', 'mjs', 'cjs', 'ts', 'tsx', 'mts', 'cts', 'vue', 'svelte'],
  ['py', 'pyi'],
  ['java', 'kt', 'kts', 'scala', 'groovy'],
  ['cs'],
  ['bas', 'frm', 'cls', 'vb', 'vbs'],
  ['go'],
  ['rs'],
  ['c', 'h', 'cpp', 'hpp', 'cc', 'cxx', 'hh', 'm', 'mm'],
  ['rb'],
  ['swift'],
  ['dart'],
  ['lua'],
  ['sql', 'psql'],
  ['sh', 'bash', 'zsh'],
  ['ps1', 'psm1']
]

/** File extensions that share a language (or an empty list when unknown); a definition is searched only in such files. */
export function familyOf(path: string | null): string[] {
  const dot = path ? path.lastIndexOf('.') : -1
  const ext = dot >= 0 ? path!.slice(dot + 1).toLowerCase() : ''
  return FAMILIES.find((f) => f.includes(ext)) ?? (ext ? [ext] : [])
}

const CASE_INSENSITIVE = new Set(['bas', 'frm', 'cls', 'vb', 'vbs', 'sql', 'psql', 'ps1', 'psm1', 'php', 'phtml', 'inc'])
/** Words that start a statement, so `return foo(x)` is a call and not a declaration of foo. */
const NOT_A_TYPE = new Set(['return', 'new', 'else', 'throw', 'await', 'yield', 'case', 'echo', 'print', 'use', 'include', 'require',
  'and', 'or', 'not', 'delete', 'typeof', 'goto', 'in', 'of', 'is', 'as', 'call', 'set', 'let'])
const COMMENT = /^\s*(?:\/\/|#|\*|\/\*|--|'|rem\s)/i

/** Escapes a text so it matches literally inside a regular expression. */
const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Whether a name is something we can look up: an identifier, not a path or a pattern. */
export const isIdentifier = (name: unknown): name is string => typeof name === 'string' && /^[A-Za-z_$][\w$]*$/.test(name) && name.length <= 100

/** Regular expressions that match a line declaring `name`, across many languages. */
export function definitionPatterns(name: string, ignoreCase: boolean): RegExp[] {
  const n = escapeRe(name)
  const flags = ignoreCase ? 'i' : ''
  const end = '(?![\\w$])'
  return [
    // function foo · def foo · class Foo · interface Foo · Sub Foo …
    new RegExp(`\\b(?:function|def|fn|func|fun|sub|proc|procedure|class|interface|trait|enum|struct|type|object|record|protocol|macro|define|property|get|set)\\s*[*&]?\\s*${n}${end}`, flags),
    // const foo = · let foo: · val foo
    new RegExp(`\\b(?:const|let|var|val|final)\\s+(?:[\\w$<>,.?\\[\\]]+\\s+)?${n}\\s*(?:[:=]|$)`, flags),
    // Go method: func (r *T) Foo(
    new RegExp(`\\bfunc\\s*\\([^)]*\\)\\s*${n}\\s*[(\\[]`, flags),
    // public static Foo<Bar> name(  ·  private async name(
    new RegExp(`\\b(?:public|private|protected|static|async|abstract|final|override|internal|virtual|readonly|open|export|default)\\s+(?:[\\w$<>,\\[\\]?|&*:.\\s]+?\\s+)?${n}\\s*\\(`, flags),
    // name: function ( · name = (a) => · name: async x =>
    new RegExp(`(?:^|[^\\w$.>:])${n}\\s*[:=]\\s*(?:async\\s+)?(?:function\\b|\\([^)]*\\)\\s*(?::[^=]+)?=>|[\\w$]+\\s*=>)`, flags),
    // class method shorthand:   name(args) {
    new RegExp(`^\\s*(?:(?:async|static|get|set)\\s+)*\\*?${n}\\s*\\([^;]*\\)\\s*(?::\\s*[^{;]+)?\\{\\s*$`, flags),
    // C, C++, C#, Java: Type name(args) … without a trailing semicolon
    new RegExp(`^\\s*(?:[\\w$<>,\\[\\]*&:.]+\\s+)+[*&]*${n}\\s*\\([^;]*$`, flags)
  ]
}

/** True when this line declares `name`. */
export function declares(line: string, patterns: readonly RegExp[]): boolean {
  if (line.length > 600 || COMMENT.test(line)) return false
  if (!patterns.some((p) => p.test(line))) return false
  // `return foo(x)` also matches the C-like pattern: a call is not a declaration.
  const first = /^\s*([A-Za-z_]+)/.exec(line)?.[1]?.toLowerCase()
  return !(first && NOT_A_TYPE.has(first))
}

/** Orders hits: the file asked from first, then those in the nearest folder, then by path and line. */
function rank(hits: DefinitionHit[], from: string | null): DefinitionHit[] {
  const dir = from && from.includes('/') ? from.slice(0, from.lastIndexOf('/') + 1) : ''
  /** How many leading characters of the path it shares with the folder of the asking file. */
  const near = (p: string): number => {
    let i = 0
    while (i < dir.length && i < p.length && dir[i] === p[i]) i++
    return i
  }
  return hits.sort((a, b) => {
    const sa = a.path === from ? 1 : 0
    const sb = b.path === from ? 1 : 0
    if (sa !== sb) return sb - sa
    return near(b.path) - near(a.path) || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0) || a.line - b.line
  })
}

export interface Source {
  git: RunGit
  /** Every file path of the root, for folders that are not a git repository. */
  files: () => Promise<string[]>
  read: (path: string) => Promise<string | null>
}

/** Finds where `name` is declared in files of the same language, using git when available and a plain file scan otherwise. */
export async function findDefinitions(src: Source, name: string, from: string | null): Promise<{ definitions: DefinitionHit[]; truncated: boolean }> {
  const family = familyOf(from)
  if (family.length === 0) return { definitions: [], truncated: false }
  const ignoreCase = family.some((e) => CASE_INSENSITIVE.has(e)) && !family.includes('php')
  const patterns = definitionPatterns(name, ignoreCase)
  const hits: DefinitionHit[] = []
  /** Files that are never searched: minified files and dependency or git folders. */
  const skip = (p: string): boolean => /\.min\.[a-z]+$/i.test(p) || /(^|\/)(node_modules|\.git)\//.test(p)

  const inRepo = (await src.git(['rev-parse', '--is-inside-work-tree'])).trim() === 'true'
  if (inRepo) {
    // git narrows the search to lines that mention the name; the patterns pick the declarations.
    const out = await src.git(['-c', 'core.quotepath=false', 'grep', '-n', '-I', '--untracked', '-F', ...(ignoreCase ? ['-i'] : []), '-w', '-e', name, '--', ...family.map((e) => `*.${e}`)])
    for (const row of out.split(/\r?\n/)) {
      const m = /^(.+?):(\d+):(.*)$/.exec(row)
      if (!m || skip(m[1])) continue
      if (declares(m[3], patterns)) hits.push({ path: m[1], line: Number(m[2]), text: m[3].trim().slice(0, 160) })
    }
  } else {
    const wanted = new Set(family)
    const files = (await src.files()).filter((p) => wanted.has(p.slice(p.lastIndexOf('.') + 1).toLowerCase()) && !skip(p)).slice(0, MAX_FALLBACK_FILES)
    const word = new RegExp(`(?<![\\w$])${escapeRe(name)}(?![\\w$])`, ignoreCase ? 'i' : '')
    for (let i = 0; i < files.length; i += 16) {
      await Promise.all(
        files.slice(i, i + 16).map(async (p) => {
          const text = await src.read(p)
          if (!text || text.length > MAX_FALLBACK_SIZE || !word.test(text)) return
          text.split(/\r?\n/).forEach((line, at) => {
            if (word.test(line) && declares(line, patterns)) hits.push({ path: p, line: at + 1, text: line.trim().slice(0, 160) })
          })
        })
      )
    }
  }
  const ranked = rank(hits, from)
  return { definitions: ranked.slice(0, MAX_DEFINITIONS), truncated: ranked.length > MAX_DEFINITIONS }
}
