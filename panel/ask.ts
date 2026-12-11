/**
 * "Ask AI" dialog: the user types a question about the code they right-clicked, picks an agent
 * running in an Orca terminal, and Enter sends the question with the code to that agent (Enter is
 * pressed for them) and shows the agent's pane. Uses the viewer's dialog styles.
 */
import '../shared/protocol'
import type { AgentTarget } from '../shared/protocol'
import type { CodeContext } from '../editor/viewer'
import { buildPrompt } from './prompt'

const style = document.createElement('style')
style.textContent = `
.ask .meta { color: var(--orca-muted-foreground, #aaa); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ask pre { margin: 0; max-height: 160px; overflow: auto; padding: 8px 10px; border-radius: 6px;
  background: var(--orca-background, #1e1e1e); border: 1px solid var(--orca-border, #444);
  font: 12px/1.5 var(--orca-font-mono, ui-monospace, Consolas, monospace); white-space: pre; }
.ask textarea { width: 100%; box-sizing: border-box; min-height: 72px; resize: vertical; padding: 6px 8px;
  font: inherit; color: inherit; background: var(--orca-background, #1e1e1e);
  border: 1px solid var(--orca-input, #444); border-radius: 4px; }
.ask textarea:focus-visible { outline: 2px solid var(--orca-ring, #007fd4); outline-offset: -1px; }
.ask .target { display: flex; gap: 6px; align-items: center; }
.ask .target select { flex: 1; min-width: 0; }
.ask .none { color: var(--orca-muted-foreground, #aaa); font-size: 12px; }
`
document.head.append(style)

const h = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> & { className?: string } = {},
  ...children: Array<Node | string>
): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag)
  Object.assign(node, props)
  node.append(...children)
  return node
}

const PREVIEW_LINES = 12

const meta = h('div', { className: 'meta' })
const preview = h('pre')
const targetSelect = h('select', { title: 'AI agent running in an Orca terminal of the focused workspace' })
const reloadBtn = h('button', { type: 'button', title: 'Look for running agents again', textContent: '↻' })
const none = h('div', { className: 'none', hidden: true })
const question = h('textarea', {
  placeholder: 'Your question… (Enter to send, Shift+Enter for a new line)',
  spellcheck: false
})
const result = h('span', { className: 'result' })
const cancelBtn = h('button', { type: 'button', textContent: 'Cancel' })
const copyBtn = h('button', { type: 'button', textContent: 'Copy prompt', title: 'Copy the question and code to paste anywhere' })
const sendBtn = h('button', { type: 'button', textContent: 'Send (Enter)' })
const dialog = h(
  'div',
  { className: 'dialog ask' },
  h('h2', { textContent: 'Ask AI' }),
  h(
    'div',
    { className: 'body' },
    meta,
    preview,
    h('label', { className: 'target' }, 'Send to', targetSelect, reloadBtn),
    none,
    question
  ),
  h('footer', {}, result, copyBtn, cancelBtn, sendBtn)
)
dialog.setAttribute('role', 'dialog')
dialog.setAttribute('aria-modal', 'true')
dialog.setAttribute('aria-label', 'Ask AI about the code')
const overlay = h('div', { className: 'overlay', hidden: true }, dialog)
document.body.append(overlay)

let context: CodeContext | null = null
let filePath = ''
let lastTarget: string | null = null
let sending = false

const errorText = (err: unknown): string =>
  err instanceof Error ? err.message : typeof err === 'object' && err && 'message' in err ? String(err.message) : String(err)

const agentLabel = (a: AgentTarget): string => {
  const state = a.state === 'working' ? 'busy' : a.state === 'done' || a.state === 'waiting' ? 'ready' : 'needs you'
  return `${a.agent}${a.title ? ` · ${a.title}` : ''} (${state})`
}

async function loadAgents(): Promise<void> {
  targetSelect.replaceChildren()
  none.hidden = true
  try {
    const { agents } = await orca.plugin.request('lev.agents', undefined)
    for (const a of agents) targetSelect.append(h('option', { value: a.terminalId, textContent: agentLabel(a) }))
    if (lastTarget && agents.some((a) => a.terminalId === lastTarget)) targetSelect.value = lastTarget
    if (agents.length === 0) {
      none.hidden = false
      none.textContent =
        'No AI agent is running in the focused workspace. Start one (Claude Code, Codex, …) in an Orca terminal and press ↻, or use Copy prompt.'
    }
  } catch (err) {
    none.hidden = false
    none.textContent = `Could not list agents: ${errorText(err)}`
  }
  updateButtons()
}

function updateButtons(): void {
  sendBtn.disabled = sending || !targetSelect.value || !question.value.trim()
}

function prompt(): string {
  if (!context) return ''
  return buildPrompt({
    question: question.value,
    file: filePath,
    startLine: context.startLine,
    endLine: context.endLine,
    code: context.text,
    selection: context.selection,
    encoding: context.encoding,
    language: context.language
  })
}

/** Opens the dialog for the code the user right-clicked; `path` is the file's full path. */
export function openAsk(code: CodeContext, path: string): void {
  context = code
  filePath = path
  const lines =
    code.startLine === code.endLine ? `line ${code.startLine + 1}` : `lines ${code.startLine + 1}–${code.endLine + 1}`
  meta.textContent = `${path} · ${lines} · ${code.encoding}`
  meta.title = meta.textContent
  const shown = code.text.split('\n')
  preview.textContent =
    shown.slice(0, PREVIEW_LINES).join('\n') + (shown.length > PREVIEW_LINES ? `\n… (${shown.length - PREVIEW_LINES} more lines)` : '')
  result.textContent = ''
  overlay.hidden = false
  question.focus()
  updateButtons()
  void loadAgents()
}

function close(): void {
  overlay.hidden = true
}

async function send(): Promise<void> {
  updateButtons()
  if (sendBtn.disabled) return
  const terminalId = targetSelect.value
  sending = true
  updateButtons()
  result.textContent = 'Sending…'
  try {
    await orca.plugin.request('lev.ask', { terminalId, prompt: prompt() })
    lastTarget = terminalId
    question.value = ''
    close()
  } catch (err) {
    result.textContent = `Not sent: ${errorText(err)}`
  } finally {
    sending = false
    updateButtons()
  }
}

question.addEventListener('input', updateButtons)
targetSelect.addEventListener('change', updateButtons)
question.addEventListener('keydown', (e) => {
  // isComposing: Enter that confirms Japanese or Vietnamese IME input must not send.
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault()
    void send()
  }
})
dialog.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    e.preventDefault()
    e.stopPropagation()
    close()
  }
})
sendBtn.addEventListener('click', () => void send())
cancelBtn.addEventListener('click', close)
reloadBtn.addEventListener('click', () => void loadAgents())
copyBtn.addEventListener('click', () => {
  navigator.clipboard
    ?.writeText(prompt())
    .then(() => (result.textContent = 'Copied.'))
    .catch(() => (result.textContent = 'Copy is not allowed here.'))
})
overlay.addEventListener('click', (e) => {
  if (e.target === overlay) close()
})
