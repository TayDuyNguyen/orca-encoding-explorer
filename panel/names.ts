/** Name checks for the tree's new / rename dialogs (pure, so they can be tested without a DOM). */

/** The part of a file name to select for renaming: the name without its extension. */
export function stemRange(name: string, isDir: boolean): [number, number] {
  const dot = name.lastIndexOf('.')
  return isDir || dot <= 0 ? [0, name.length] : [0, dot]
}

/** The same checks as the worker, so mistakes show while typing. */
export function nameProblem(value: string, taken: Set<string>, same = ''): string | null {
  const n = value.trim()
  if (!n) return 'Type a name.'
  if (n === '.' || n === '..') return 'This name is not allowed.'
  if (/[\\/:*?"<>|\u0000-\u001f]/.test(n)) return 'A name cannot contain \\ / : * ? " < > |'
  if (/[. ]$/.test(n)) return 'A name cannot end with a dot or a space.'
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(n)) return `"${n}" is reserved by Windows.`
  if (n !== same && n.toLowerCase() !== same.toLowerCase() && taken.has(n.toLowerCase())) return `"${n}" already exists here.`
  return null
}
