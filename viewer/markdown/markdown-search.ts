import { findMatches, type SearchOptions, type SearchResult } from '../search'

type TextPart = { node: Text; offset: number; end: number }
type TextBlock = { text: string; parts: TextPart[] }

// These elements separate the text emitted by the Markdown renderer into searchable blocks.
const BLOCKS = /^(BLOCKQUOTE|BR|DD|DIV|DL|DT|H[1-6]|HR|LI|OL|P|PRE|TABLE|TBODY|TD|TH|THEAD|TR|UL)$/

/** Splits the rendered DOM into searchable text blocks (one per block element or `<pre>` line), remembering which text node each character came from. */
function textBlocks(root: HTMLElement): TextBlock[] {
  const blocks: TextBlock[] = []
  let block: TextBlock = { text: '', parts: [] }
  /** Closes the current block, ignoring empty ones. */
  function endBlock(): void {
    if (block.parts.length === 0) return
    blocks.push(block)
    block = { text: '', parts: [] }
  }

  /** Adds text from `node` (starting at `offset` inside it) to the current block. */
  function append(node: Text, text: string, offset: number): void {
    if (text === '') return
    block.text += text
    block.parts.push({ node, offset, end: block.text.length })
  }

  /** Walks the DOM depth first, collapsing whitespace except inside `<pre>`. */
  function visit(node: Node, preformatted: boolean): void {
    if (node instanceof Text) {
      if (preformatted) {
        let offset = 0
        for (const line of node.data.split('\n')) {
          if (offset > 0) endBlock()
          append(node, line, offset)
          offset += line.length + 1
        }
      } else {
        append(node, node.data.replace(/[\t\n\r\f]/g, ' '), 0)
      }
    } else if (node instanceof Element) {
      const boundary = BLOCKS.test(node.tagName)
      if (boundary) endBlock()
      for (let child = node.firstChild; child; child = child.nextSibling) {
        visit(child, preformatted || node.tagName === 'PRE')
      }
      if (boundary) endBlock()
    }
  }

  for (let child = root.firstChild; child; child = child.nextSibling) visit(child, false)
  endBlock()
  return blocks
}

/** Searches the rendered Markdown text and maps each match back to a DOM Range for highlighting. */
export function findMarkdownMatches(
  root: HTMLElement, query: string, options: SearchOptions
): Omit<SearchResult, 'matches'> & { matches: Range[] } {
  if (query === '' || root.firstElementChild?.classList.contains('empty')) {
    return { matches: [], truncated: false }
  }
  const blocks = textBlocks(root)
  const result = findMatches(blocks.map((block) => block.text), query, options)
  let previousBlock = -1
  let partIndex = 0
  const matches = result.matches.map(({ line, start, end }) => {
    if (line !== previousBlock) {
      previousBlock = line
      partIndex = 0
    }
    const { parts } = blocks[line]
    while (parts[partIndex].end <= start) partIndex++
    const range = root.ownerDocument.createRange()
    let part = parts[partIndex]
    range.setStart(part.node, part.offset + start - (parts[partIndex - 1]?.end ?? 0))
    while (parts[partIndex].end < end) partIndex++
    part = parts[partIndex]
    range.setEnd(part.node, part.offset + end - (parts[partIndex - 1]?.end ?? 0))
    return range
  })
  return { ...result, matches }
}
