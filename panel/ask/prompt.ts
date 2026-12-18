/**
 * Builds the message sent to an AI agent: the user's question, where the code is, and the code
 * itself already decoded (so the agent does not need to guess the file's legacy encoding).
 */

/** Longest snippet sent as is; longer ones are cut and the agent is told where to read the rest. */
export const MAX_SNIPPET = 12000

export type PromptInput = {
  question: string
  /** Absolute path of the file, or its name when the folder is unknown. */
  file: string
  /** 0-based inclusive line range. */
  startLine: number
  endLine: number
  code: string
  selection: boolean
  encoding: string
  language: string
}

/** A fence longer than any backtick run inside the code, so the snippet cannot close it early. */
export function fenceFor(code: string): string {
  let longest = 0
  for (const run of code.match(/`+/g) ?? []) longest = Math.max(longest, run.length)
  return '`'.repeat(Math.max(3, longest + 1))
}

export type PathReference = { kind: 'file' | 'folder'; path: string }

/** Lists the entries one per line as "File: ..." or "Folder: ...". */
export function pathReferences(entries: readonly PathReference[]): string {
  return entries.map(({ kind, path }) => (kind === 'folder' ? 'Folder: ' : 'File: ') + JSON.stringify(path)).join('\n')
}

/** Builds a prompt of the question followed by the fenced path list. */
export function buildPathPrompt(question: string, entries: readonly PathReference[]): string {
  const paths = pathReferences(entries)
  const fence = fenceFor(paths)
  return [
    question.trim(),
    '',
    'Use the selected local paths as context. Read the files relevant to the question if you have access.',
    'Each path below is a JSON-quoted string.',
    fence,
    paths,
    fence
  ].join('\n')
}

/** Builds a prompt from the question and the selected lines or line, with their text fenced. */
export function buildPrompt(input: PromptInput): string {
  const question = input.question.trim()
  const lines =
    input.startLine === input.endLine ? `line ${input.startLine + 1}` : `lines ${input.startLine + 1}-${input.endLine + 1}`
  const what = input.selection ? `Selected text, ${lines}` : `Line ${input.startLine + 1}`
  let code = input.code.replace(/\r/g, '')
  let cut = ''
  if (code.length > MAX_SNIPPET) {
    code = code.slice(0, MAX_SNIPPET)
    cut = `\n(The snippet was cut at ${MAX_SNIPPET} characters; read the file for the rest.)`
  }
  const fence = fenceFor(code)
  const lang = input.language && input.language !== 'plain' ? input.language : ''
  return [
    question,
    '',
    `${what} of ${input.file} (file encoding: ${input.encoding}; the text below is already decoded):`,
    `${fence}${lang}`,
    code,
    fence + cut
  ].join('\n')
}
