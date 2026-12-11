/**
 * "Ask AI" dialog: the user types a question about the code they right-clicked, picks an agent
 * running in an Orca terminal, and Enter sends the question with the code to that agent (Enter is
 * pressed for them) and shows the agent's pane. Uses the viewer's dialog styles.
 */
import '../shared/protocol'
import type { AgentTarget } from '../shared/protocol'
import type { CodeContext } from '../editor/viewer'
import { buildPrompt } from './prompt'
import { icon } from '../shared/icons'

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
.ask .target { color: var(--orca-muted-foreground, #aaa); }
.ask .ai-mark { display: grid; place-items: center; width: 26px; height: 26px; border-radius: 7px; color: #fff;
  background: linear-gradient(135deg, #8b5cf6, #3b82f6); }
.ask .send-ico { display: grid; place-items: center; }
.ask kbd { font: inherit; font-size: 11px; padding: 0 5px; border-radius: 4px; background: rgba(255, 255, 255, .18); }
.ask .none { color: var(--orca-muted-foreground, #aaa); font-size: 12px; }
.ask .result.ok { color: #22c55e; } html.light .ask .result.ok { color: #15803d; }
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
const targetSelect = h('select', { title: 'Orca chat or AI agent terminal; the focused workspace comes first' })
const reloadBtn = h('button', { type: 'button', className: 'icon-btn', title: 'Look for open chats and agents again' }, icon('refresh-cw', 15))
const none = h('div', { className: 'none', hidden: true })
const question = h('textarea', {
  placeholder: 'Your question… (Enter to send, Shift+Enter for a new line)',
  spellcheck: false
})
const result = h('span', { className: 'result' })
const cancelBtn = h('button', { type: 'button', textContent: 'Cancel' })
const copyBtn = h('button', { type: 'button', title: 'Copy the question and code to paste anywhere' }, icon('copy', 14), 'Copy prompt')
const sendBtn = h('button', { type: 'button', className: 'primary' })
const sendLabel = h('span', { textContent: 'Send' })
const sendIcon = h('span', { className: 'send-ico' })
sendBtn.append(sendIcon, sendLabel, h('kbd', { textContent: '↵' }))
const dialog = h(
  'div',
  { className: 'dialog ask' },
  h('h2', {}, h('span', { className: 'ai-mark' }, icon('sparkles', 16)), 'Ask AI'),
  h(
    'div',
    { className: 'body' },
    meta,
    preview,
    h('label', { className: 'target' }, icon('message-square-text', 15), targetSelect, reloadBtn),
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

/**
 * Copies through the worker: the panel frame is sandboxed and refuses the Clipboard API, which
 * is only tried first because it is instant where it works.
 */
export async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
    return
  } catch {
    // refused in the sandboxed frame: fall through to the worker
  }
  await orca.plugin.request('lev.copy', { text })
}

const errorText = (err: unknown): string =>
  err instanceof Error ? err.message : typeof err === 'object' && err && 'message' in err ? String(err.message) : String(err)

const agentLabel = (a: AgentTarget): string => {
  const state = a.state === 'working' ? 'busy' : a.state === 'done' || a.state === 'waiting' ? 'ready' : 'needs you'
  const where = a.kind === 'chat' ? 'Chat' : 'Terminal'
  const ws = a.workspace && !a.inFocus ? ` · ${a.workspace}` : ''
  return `${where} · ${a.agent}${a.title ? ` · ${a.title}` : ''}${ws} (${state})`
}

async function loadAgents(): Promise<void> {
  targetSelect.replaceChildren()
  none.hidden = true
  try {
    const { agents } = await orca.plugin.request('lev.agents', undefined)
    const here = agents.filter((a) => a.inFocus)
    const other = agents.filter((a) => !a.inFocus)
    const group = (label: string, list: typeof agents): void => {
      if (list.length === 0) return
      const g = h('optgroup', { label })
      for (const a of list) g.append(h('option', { value: a.id, textContent: agentLabel(a), title: a.title }))
      targetSelect.append(g)
    }
    group('This workspace', here)
    group('Other workspaces', other)
    if (lastTarget && agents.some((a) => a.id === lastTarget)) targetSelect.value = lastTarget
    if (agents.length === 0) {
      none.hidden = false
      none.textContent =
        'No Orca chat or AI agent is open. Open a chat (or start Claude Code, Codex, … in a terminal) and press ↻; until then Enter copies the question with the code to paste anywhere.'
    }
  } catch (err) {
    none.hidden = false
    none.textContent = `Could not list agents: ${errorText(err)}`
  }
  updateButtons()
}

function updateButtons(): void {
  const hasTarget = Boolean(targetSelect.value)
  sendLabel.textContent = hasTarget ? 'Send' : 'Copy'
  sendIcon.replaceChildren(icon(hasTarget ? 'send' : 'copy', 14))
  sendBtn.disabled = sending || !question.value.trim()
}

function showResult(text: string, ok = false): void {
  result.textContent = text
  result.classList.toggle('ok', ok)
}

async function copyPrompt(): Promise<boolean> {
  try {
    await copyText(prompt())
    showResult('Copied. Paste it into the chat (Ctrl+V) and press Enter.', true)
    return true
  } catch (err) {
    showResult(`Copy failed: ${errorText(err)}`)
    return false
  }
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
  showResult('')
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
  const targetId = targetSelect.value
  if (!targetId) {
    // No agent terminal: the closest thing to sending is the clipboard, ready for Orca's chat.
    await copyPrompt()
    return
  }
  sending = true
  updateButtons()
  showResult('Sending…')
  try {
    await orca.plugin.request('lev.ask', { targetId, prompt: prompt() })
    lastTarget = targetId
    question.value = ''
    close()
  } catch (err) {
    showResult(`Not sent: ${errorText(err)}`)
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
copyBtn.addEventListener('click', () => void copyPrompt())
overlay.addEventListener('click', (e) => {
  if (e.target === overlay) close()
})
