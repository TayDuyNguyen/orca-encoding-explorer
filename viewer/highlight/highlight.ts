import { LANG_DEFS, langDef, langForExt, langForName, tokenizeWith } from './languages'

/**
 * Line tokenizers: hand-written ones for Basic sources (.frm/.bas/.cls), INI-like files and SQL,
 * and the table-driven ones of `languages.ts` for everything else.
 * Each line is tokenized on its own; the only state carried between lines is SQL's open block
 * comment or string, so any visible line can be tokenized without the lines before it once the
 * per-line start states are known (`lineStates`).
 */

/** 'basic' | 'ini' | 'sql' | 'plain', or the id of a `LANG_DEFS` entry. */
export type Language = string
export type TokenType = 'kw' | 'str' | 'com' | 'num' | 'type' | 'sec' | 'key' | 'op' | 'text'
export type Token = { type: TokenType; start: number; end: number }

const GROUP_ORDER = ['General', 'Web', 'C family', 'Scripting', 'Functional', 'Legacy', 'Data', 'Config', 'Documents']

export const LANGUAGES: ReadonlyArray<{ id: Language; label: string; group: string }> = [
  { id: 'plain', label: 'Plain text', group: 'General' },
  { id: 'basic', label: 'Basic (.frm .bas .cls)', group: 'Legacy' },
  { id: 'sql', label: 'SQL', group: 'Data' },
  { id: 'ini', label: 'INI / properties', group: 'Config' },
  ...LANG_DEFS.map((d) => ({ id: d.id, label: d.label, group: d.group }))
].sort((a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group))

const BASIC_EXTS = new Set(['frm', 'bas', 'cls', 'ctl', 'dsr', 'dob', 'pag'])
const INI_EXTS = new Set(['vbp', 'vbw', 'vbg', 'ini', 'inf', 'cfg', 'conf', 'properties', 'prefs', 'reg', 'desktop', 'editorconfig', 'gitconfig', 'npmrc', 'env'])
const SQL_EXTS = new Set(['sql', 'ddl', 'dml', 'prc', 'pks', 'pkb', 'trg', 'fnc', 'vw', 'tab', 'psql', 'pgsql', 'mysql', 'hql', 'cql'])

/**
 * Language for a file suffix as Orca reports it (`frm`, `.frm`, `FRM`), or for a whole file name
 * when the file has no suffix (`Dockerfile`, `Makefile`).
 */
export function languageForFileType(fileType: string | undefined): Language {
  const ext = (fileType ?? '').replace(/^\./, '').toLowerCase()
  if (BASIC_EXTS.has(ext)) return 'basic'
  if (INI_EXTS.has(ext)) return 'ini'
  if (SQL_EXTS.has(ext)) return 'sql'
  return langForName(ext) ?? langForExt(ext) ?? 'plain'
}

/** Builds a lowercase word set from a whitespace-separated list (Basic and SQL keywords are case-insensitive). */
const words = (list: string): Set<string> => new Set(list.split(/\s+/).filter(Boolean).map((w) => w.toLowerCase()))

const BASIC_KEYWORDS = words(`
  AddressOf And As ByRef ByVal Call Case Close Const Declare DefBool DefByte DefInt DefLng DefStr
  Dim Do Each Else ElseIf End Enum Eqv Erase Error Event Exit False For Friend Function Get Global
  GoSub GoTo If Imp Implements In Input Is Let Lib Like Line Loop LSet Me Mod New Next Not Nothing
  Null On Open Option Optional Or ParamArray Preserve Print Private Property Public Put RaiseEvent
  ReDim Resume Return RSet Seek Select Set Static Step Stop Sub Then To True Type TypeOf Until Wend
  While With WithEvents Write Xor Explicit Base Compare Binary Text Attribute Begin BeginProperty
  EndProperty Version Object Empty Alias Unload Load DoEvents
`)

const BASIC_TYPES = words(`
  Boolean Byte Currency Date Decimal Double Integer Long Single String Variant Collection Form
  Control Recordset Connection Command Field
`)

const SQL_KEYWORDS = words(`
  ADD ALL ALTER AND ANY AS ASC BEGIN BETWEEN BY CASE CHECK COLUMN COMMIT CONSTRAINT CREATE CROSS
  DATABASE DECLARE DEFAULT DELETE DESC DISTINCT DROP ELSE END EXCEPT EXEC EXECUTE EXISTS FOREIGN
  FROM FULL FUNCTION GO GROUP HAVING IF IN INDEX INNER INSERT INTERSECT INTO IS JOIN KEY LEFT LIKE
  LIMIT NOT NULL OFFSET ON OR ORDER OUTER PRIMARY PROCEDURE REFERENCES RETURN RETURNS RIGHT ROLLBACK
  SELECT SET TABLE THEN TOP TRANSACTION TRIGGER TRUNCATE UNION UNIQUE UPDATE USING VALUES VIEW WHEN
  WHERE WHILE WITH OVER PARTITION ROW_NUMBER COUNT SUM AVG MIN MAX COALESCE ISNULL IFNULL CAST
  CONVERT NOLOCK
`)

const SQL_TYPES = words(`
  BIGINT BIT CHAR DATE DATETIME DATETIME2 DECIMAL FLOAT INT INTEGER MONEY NCHAR NUMERIC NVARCHAR
  REAL SMALLINT TEXT TIME TIMESTAMP TINYINT VARCHAR VARBINARY BLOB DOUBLE JSON
`)

const IDENT = /[\p{L}_][\p{L}\p{N}_]*/uy
const VB_NUMBER = /(?:&H[0-9A-F]+|&O[0-7]+|\d+(?:\.\d+)?(?:E[+-]?\d+)?)[%&!#@]?/iy
const SQL_NUMBER = /\d+(?:\.\d+)?(?:E[+-]?\d+)?/iy
const OPERATORS = '=<>+-*/\\^&(),.:;[]'

/** True when `ch` can start an identifier (any Unicode letter or `_`). */
const isIdentStart = (ch: string): boolean => /[\p{L}_]/u.test(ch)

/** Length of the sticky regex match at `at`, or 0 when it does not match there. */
function matchAt(re: RegExp, line: string, at: number): number {
  re.lastIndex = at
  const m = re.exec(line)
  return m ? m[0].length : 0
}

/** SQL state between lines. */
export const SQL_NORMAL = 0
export const SQL_IN_BLOCK_COMMENT = 1
export const SQL_IN_STRING = 2

/** Tokenizes one line of Basic: `'` and `Rem` comments, strings with doubled quotes, numbers, keywords and types. */
function tokenizeBasic(line: string): Token[] {
  const tokens: Token[] = []
  let i = 0
  while (i < line.length) {
    const ch = line[i]
    if (ch === "'") {
      tokens.push({ type: 'com', start: i, end: line.length })
      break
    }
    if (ch === '"') {
      let j = i + 1
      while (j < line.length) {
        if (line[j] === '"') {
          if (line[j + 1] === '"') j += 2
          else {
            j++
            break
          }
        } else j++
      }
      tokens.push({ type: 'str', start: i, end: j })
      i = j
      continue
    }
    if (/[0-9&]/.test(ch)) {
      const len = matchAt(VB_NUMBER, line, i)
      if (len > 0 && !(i > 0 && isIdentStart(line[i - 1]))) {
        tokens.push({ type: 'num', start: i, end: i + len })
        i += len
        continue
      }
    }
    if (isIdentStart(ch)) {
      const len = matchAt(IDENT, line, i)
      const word = line.slice(i, i + len).toLowerCase()
      if (word === 'rem' && (i + len === line.length || /\s/.test(line[i + len]))) {
        tokens.push({ type: 'com', start: i, end: line.length })
        break
      }
      const type: TokenType = BASIC_KEYWORDS.has(word) ? 'kw' : BASIC_TYPES.has(word) ? 'type' : 'text'
      tokens.push({ type, start: i, end: i + len })
      i += len
      continue
    }
    tokens.push({ type: OPERATORS.includes(ch) ? 'op' : 'text', start: i, end: i + 1 })
    i++
  }
  return tokens
}

/** Tokenizes one INI line: comment, `[section]`, or `key=value` with the value as string, number or text. */
function tokenizeIni(line: string): Token[] {
  const trimmed = line.trimStart()
  const lead = line.length - trimmed.length
  if (trimmed.startsWith(';') || trimmed.startsWith('#')) {
    return [{ type: 'com', start: lead, end: line.length }]
  }
  if (trimmed.startsWith('[')) {
    return [{ type: 'sec', start: lead, end: line.length }]
  }
  const eq = line.indexOf('=')
  if (eq < 0) return [{ type: 'text', start: 0, end: line.length }]
  const tokens: Token[] = [
    { type: 'key', start: 0, end: eq },
    { type: 'op', start: eq, end: eq + 1 }
  ]
  const value = line.slice(eq + 1)
  const quote = value.indexOf('"')
  if (quote >= 0) {
    if (quote > 0) tokens.push({ type: 'text', start: eq + 1, end: eq + 1 + quote })
    tokens.push({ type: 'str', start: eq + 1 + quote, end: line.length })
  } else if (/^\s*[-\d.]+\s*$/.test(value)) {
    tokens.push({ type: 'num', start: eq + 1, end: line.length })
  } else {
    tokens.push({ type: 'text', start: eq + 1, end: line.length })
  }
  return tokens
}

/** Tokenizes one SQL line. `state` says whether the line starts inside a block comment or a string; the returned state is the one for the next line. */
function tokenizeSql(line: string, state: number): { tokens: Token[]; state: number } {
  const tokens: Token[] = []
  let i = 0
  if (state === SQL_IN_BLOCK_COMMENT) {
    const close = line.indexOf('*/')
    if (close < 0) return { tokens: line ? [{ type: 'com', start: 0, end: line.length }] : [], state }
    tokens.push({ type: 'com', start: 0, end: close + 2 })
    i = close + 2
    state = SQL_NORMAL
  } else if (state === SQL_IN_STRING) {
    const end = findSqlStringEnd(line, 0)
    if (end < 0) return { tokens: line ? [{ type: 'str', start: 0, end: line.length }] : [], state }
    tokens.push({ type: 'str', start: 0, end })
    i = end
    state = SQL_NORMAL
  }
  while (i < line.length) {
    const ch = line[i]
    if (ch === '-' && line[i + 1] === '-') {
      tokens.push({ type: 'com', start: i, end: line.length })
      break
    }
    if (ch === '/' && line[i + 1] === '*') {
      const close = line.indexOf('*/', i + 2)
      if (close < 0) {
        tokens.push({ type: 'com', start: i, end: line.length })
        return { tokens, state: SQL_IN_BLOCK_COMMENT }
      }
      tokens.push({ type: 'com', start: i, end: close + 2 })
      i = close + 2
      continue
    }
    if (ch === "'" || ((ch === 'N' || ch === 'n') && line[i + 1] === "'")) {
      const open = ch === "'" ? i : i + 1
      const end = findSqlStringEnd(line, open + 1)
      if (end < 0) {
        tokens.push({ type: 'str', start: i, end: line.length })
        return { tokens, state: SQL_IN_STRING }
      }
      tokens.push({ type: 'str', start: i, end })
      i = end
      continue
    }
    if (ch === '[' || ch === '"' || ch === '`') {
      const closeCh = ch === '[' ? ']' : ch
      const close = line.indexOf(closeCh, i + 1)
      const end = close < 0 ? line.length : close + 1
      tokens.push({ type: 'type', start: i, end })
      i = end
      continue
    }
    if (/[0-9]/.test(ch) && !(i > 0 && isIdentStart(line[i - 1]))) {
      const len = matchAt(SQL_NUMBER, line, i)
      tokens.push({ type: 'num', start: i, end: i + len })
      i += len
      continue
    }
    if (isIdentStart(ch) || ch === '@' || ch === '#') {
      const prefix = ch === '@' || ch === '#' ? 1 : 0
      const len = prefix + matchAt(IDENT, line, i + prefix)
      const word = line.slice(i, i + len).toLowerCase()
      const type: TokenType = SQL_KEYWORDS.has(word) ? 'kw' : SQL_TYPES.has(word) ? 'type' : 'text'
      tokens.push({ type, start: i, end: i + Math.max(len, 1) })
      i += Math.max(len, 1)
      continue
    }
    tokens.push({ type: OPERATORS.includes(ch) ? 'op' : 'text', start: i, end: i + 1 })
    i++
  }
  return { tokens, state }
}

/** Index just past the closing quote of a SQL string that starts before `from`, or -1. */
function findSqlStringEnd(line: string, from: number): number {
  let j = from
  while (j < line.length) {
    if (line[j] === "'") {
      if (line[j + 1] === "'") j += 2
      else return j + 1
    } else j++
  }
  return -1
}

/** Start state of every line (open block comments, multi-line strings, tags, code fences). */
export function lineStates(lines: readonly string[], language: Language): Uint8Array {
  const states = new Uint8Array(lines.length)
  const def = langDef(language)
  if (language !== 'sql' && !def) return states
  let state = 0
  for (let i = 0; i < lines.length; i++) {
    states[i] = state
    state = def ? tokenizeWith(def, lines[i], state).state : tokenizeSql(lines[i], state).state
  }
  return states
}

/** Picks the tokenizer for the language; unknown languages give one plain-text token. */
function rawTokens(line: string, language: Language, state: number): Token[] {
  switch (language) {
    case 'basic':
      return tokenizeBasic(line)
    case 'ini':
      return tokenizeIni(line)
    case 'sql':
      return tokenizeSql(line, state).tokens
    default: {
      const def = langDef(language)
      if (def) return tokenizeWith(def, line, state).tokens
      return [{ type: 'text', start: 0, end: line.length }]
    }
  }
}

/** Tokens of one line, sorted, with empty ones dropped. */
export function tokenizeLine(line: string, language: Language, state = 0): Token[] {
  return rawTokens(line, language, state).filter((t) => t.end > t.start)
}

/** Escapes `&`, `<` and `>` so text can be put in HTML safely. */
export const escapeHtml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export type Mark = { start: number; end: number; current: boolean }

/**
 * HTML for one line: tokens become spans, search matches become <mark>. Text is escaped, so a
 * file's content can never inject markup into the viewer.
 */
export function renderLine(line: string, tokens: readonly Token[], marks: readonly Mark[] = []): string {
  // Cut points where either a token or a mark starts or ends.
  const cuts = new Set<number>([0, line.length])
  for (const t of tokens) {
    cuts.add(t.start)
    cuts.add(t.end)
  }
  for (const m of marks) {
    cuts.add(Math.max(0, Math.min(line.length, m.start)))
    cuts.add(Math.max(0, Math.min(line.length, m.end)))
  }
  const points = [...cuts].sort((a, b) => a - b)
  let html = ''
  let ti = 0
  for (let p = 0; p + 1 < points.length; p++) {
    const a = points[p]
    const b = points[p + 1]
    if (a === b) continue
    while (ti < tokens.length && tokens[ti].end <= a) ti++
    const tok = ti < tokens.length && tokens[ti].start <= a ? tokens[ti] : null
    const mark = marks.find((m) => m.start <= a && m.end >= b)
    let piece = escapeHtml(line.slice(a, b))
    if (tok && tok.type !== 'text') piece = `<span class="t-${tok.type}">${piece}</span>`
    if (mark) piece = `<mark class="${mark.current ? 'hit current' : 'hit'}">${piece}</mark>`
    html += piece
  }
  return html
}
