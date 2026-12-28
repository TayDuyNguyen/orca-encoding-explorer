/**
 * "Ask AI" dialog: the user types a question about selected code or paths, then picks an agent
 * running in an Orca terminal, and Enter sends the question with the code to that agent (Enter is
 * pressed for them) and shows the agent's pane. Uses the viewer's dialog styles.
 */
import '../../shared/protocol'
import type { AgentTarget } from '../../shared/protocol'
import type { CodeContext } from '../../viewer/file-viewer'
import { buildPathPrompt, buildPrompt, pathReferences, type PathReference } from './prompt'
import { icon } from '../../shared/icons'
import { closeTreeMenu, showTreeMenu, type MenuItem } from '../explorer/tree-menu'
import { fillPromptVariables } from './prompt-variable-dialog'
import { loadPromptTemplates, MAX_PROMPT_NAME, personalPrompts, promptSamples, savePromptTemplate, type PromptTemplate, type SavedPromptEntry } from './prompt-library'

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
.ask .prompt-tools, .ask .prompt-save-controls { display: flex; align-items: center; gap: 6px; }
.ask .prompt-tools select, .ask .prompt-save-controls input { flex: 1; min-width: 0; }
.ask .prompt-tools button, .ask .prompt-save-controls button { flex: none; white-space: nowrap; }
.ask .prompt-save-controls input { padding: 0 8px; }
.ask .prompt-error { color: var(--orca-destructive, #dc2626); font-size: 12px; }
.ask .tree-menu { box-sizing: border-box; min-width: min(220px, calc(100vw - 8px)); max-width: min(360px, calc(100vw - 8px));
  max-height: calc(100vh - 8px); overflow-y: auto; }
.ask .tree-menu .menu-label { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.ask .prompt-error:empty { display: none; }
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
  title: 'Right-click or press Shift+F10 for saved prompts',
  placeholder: 'Your question… (Enter to send, Shift+Enter for a new line)',
  spellcheck: false
})
const promptSelect = h('select', { title: 'Choose a saved prompt or sample' })
promptSelect.setAttribute('aria-label', 'Saved prompts')
const savePromptBtn = h('button', { type: 'button', textContent: 'Save prompt…' })
savePromptBtn.setAttribute('aria-controls', 'ask-prompt-save')
savePromptBtn.setAttribute('aria-expanded', 'false')
const promptName = h('input', { type: 'text', placeholder: 'Prompt name', maxLength: MAX_PROMPT_NAME, required: true })
promptName.setAttribute('aria-label', 'Prompt name')
promptName.setAttribute('aria-describedby', 'ask-prompt-error')
const promptError = h('div', { id: 'ask-prompt-error', className: 'prompt-error', role: 'alert' })
const confirmSaveBtn = h('button', { type: 'submit', textContent: 'Save' })
const cancelSaveBtn = h('button', { type: 'button', textContent: 'Cancel' })
const savePromptForm = h(
  'form',
  { id: 'ask-prompt-save', hidden: true },
  h('div', { className: 'prompt-save-controls' }, promptName, confirmSaveBtn, cancelSaveBtn),
  promptError
)
const result = h('span', { className: 'result', role: 'status' })
const cancelBtn = h('button', { type: 'button', textContent: 'Cancel' })
const copyBtn = h('button', { type: 'button', title: 'Copy the question and context to paste anywhere' }, icon('copy', 14), 'Copy prompt')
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
    h('div', { className: 'prompt-tools' }, promptSelect, savePromptBtn),
    question,
    savePromptForm
  ),
  h('footer', {}, result, copyBtn, cancelBtn, sendBtn)
)
dialog.setAttribute('role', 'dialog')
dialog.setAttribute('aria-modal', 'true')
dialog.setAttribute('aria-label', 'Ask AI')
const overlay = h('div', { className: 'overlay', hidden: true }, dialog)
document.body.append(overlay)

let composePrompt: (question: string) => string = () => ''
let returnFocus: HTMLElement | null = null
let lastTarget: string | null = null
let sending = false
let savingPrompt = false
let savedPrompts: SavedPromptEntry[] = []

/** Fills the prompt picker with built-in samples and the user's saved prompts. */
function renderPromptList(): void {
  const builtIn = promptSamples(savedPrompts)
  const personal = personalPrompts(savedPrompts)
  const samples = h('optgroup', { label: 'Samples' }, ...builtIn.map(({ name }, index) =>
    h('option', { value: String(index), textContent: name })
  ))
  promptSelect.replaceChildren(h('option', { value: '', textContent: 'Choose a prompt…' }), samples)
  if (personal.length) {
    promptSelect.append(h('optgroup', { label: 'Saved prompts' }, ...personal.map(({ name }, index) =>
      h('option', { value: String(builtIn.length + index), textContent: name })
    )))
  }
}

/** Loads saved prompts from storage and refreshes the list; skipped while the save form is open so it is not reset. */
async function loadSavedPrompts(): Promise<void> {
  try {
    const templates = await loadPromptTemplates()
    if (savingPrompt) return
    savedPrompts = templates
  } catch (err) {
    if (!overlay.hidden && !savingPrompt) showResult('Could not load saved prompts: ' + errorText(err))
  }
  renderPromptList()
}

/** Closes the save-prompt form and clears its error. */
function hideSavePromptForm(): void {
  savePromptForm.hidden = true
  savePromptBtn.setAttribute('aria-expanded', 'false')
  promptError.textContent = ''
}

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

/** Turns any thrown value into a readable message. */
const errorText = (err: unknown): string =>
  err instanceof Error ? err.message : typeof err === 'object' && err && 'message' in err ? String(err.message) : String(err)

/** Builds the target dropdown label: kind, agent, title, workspace (when not the focused one) and state. */
export const agentLabel = (a: AgentTarget): string => {
  const state = a.state === 'working' ? 'busy' : a.state === 'done' || a.state === 'waiting' ? 'ready' : 'needs you'
  const where = a.kind === 'chat' ? 'Chat' : 'Terminal'
  const ws = a.workspace && !a.inFocus ? ` · ${a.workspace}` : ''
  return `${where} · ${a.agent}${a.title ? ` · ${a.title}` : ''}${ws} (${state})`
}

/** Fills the target dropdown with open agents, the focused workspace first. */
async function loadAgents(): Promise<void> {
  targetSelect.replaceChildren()
  none.hidden = true
  try {
    const { agents, chatError } = await orca.plugin.request('lev.agents', undefined)
    const here = agents.filter((a) => a.inFocus)
    const other = agents.filter((a) => !a.inFocus)
    /** Adds an optgroup of agents to the dropdown; empty groups are skipped. */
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
        'No Orca chat or AI agent is open. Open a chat (or start Claude Code, Codex, … in a terminal) and press ↻; until then Enter copies the question and context to paste anywhere.'
    }
    if (chatError) {
      none.hidden = false
      none.textContent = `Could not list open chats: ${chatError}`
    }
  } catch (err) {
    none.hidden = false
    none.textContent = `Could not list agents: ${errorText(err)}`
  }
  updateButtons()
}

/** Syncs the button label (Send or Copy) and enabled state with the target and question. */
function updateButtons(): void {
  const hasTarget = Boolean(targetSelect.value)
  sendLabel.textContent = hasTarget ? 'Send' : 'Copy'
  sendIcon.replaceChildren(icon(hasTarget ? 'send' : 'copy', 14))
  const blank = !question.value.trim()
  sendBtn.disabled = sending || blank
  copyBtn.disabled = sending
  savePromptBtn.disabled = sending || savingPrompt || blank
  confirmSaveBtn.disabled = savingPrompt || blank
}

/** Shows a status line under the question; `ok` styles it as success. */
function showResult(text: string, ok = false): void {
  result.textContent = text
  result.classList.toggle('ok', ok)
}

/** Fills variables, then copies the composed prompt to the clipboard. */
async function copyPrompt(): Promise<void> {
  if (sending) return
  sending = true
  updateButtons()
  try {
    const filled = await fillPromptVariables(question.value, 'Copy prompt')
    if (filled === null) return
    await copyText(composePrompt(filled.text))
    showResult('Copied. Paste it into the chat (Ctrl+V) and press Enter.', true)
  } catch (err) {
    showResult(`Copy failed: ${errorText(err)}`)
  } finally {
    sending = false
    updateButtons()
    question.focus()
  }
}

/** Opens the dialog in paths-only mode for the selected files and folders. */
export function openAskPaths(entries: PathReference[], from: HTMLElement | null): void {
  composePrompt = (text) => buildPathPrompt(text, entries)
  meta.textContent = (entries.length === 1 ? '1 selected item' : entries.length + ' selected items') + ' · Paths only'
  preview.textContent = pathReferences(entries)
  showAsk(from)
}

/** Opens the dialog for the code the user right-clicked; `path` is the file's full path. */
export function openAsk(code: CodeContext, path: string): void {
  composePrompt = (text) => buildPrompt({
    question: text,
    file: path,
    startLine: code.startLine,
    endLine: code.endLine,
    code: code.text,
    selection: code.selection,
    encoding: code.encoding,
    language: code.language
  })
  const lines =
    code.startLine === code.endLine ? `line ${code.startLine + 1}` : `lines ${code.startLine + 1}–${code.endLine + 1}`
  meta.textContent = `${path} · ${lines} · ${code.encoding}`
  const shown = code.text.split('\n')
  preview.textContent =
    shown.slice(0, PREVIEW_LINES).join('\n') + (shown.length > PREVIEW_LINES ? `\n… (${shown.length - PREVIEW_LINES} more lines)` : '')
  showAsk(document.activeElement instanceof HTMLElement ? document.activeElement : null)
}

/** Shows the dialog and remembers `from` so focus returns there on close. */
function showAsk(from: HTMLElement | null): void {
  returnFocus = from
  meta.title = meta.textContent
  hideSavePromptForm()
  renderPromptList()
  void loadSavedPrompts()
  showResult('')
  overlay.hidden = false
  question.focus()
  updateButtons()
  void loadAgents()
}

/** Hides the dialog and returns focus to whoever opened it. */
function close(): void {
  closeTreeMenu()
  overlay.hidden = true
  returnFocus?.focus()
  returnFocus = null
}

/** Sends the prompt to the chosen agent, or copies it when no agent is chosen. */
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
  try {
    const filled = await fillPromptVariables(question.value, 'Send prompt')
    if (filled === null) return
    showResult('Sending…')
    await orca.plugin.request('lev.ask', { targetId, prompt: composePrompt(filled.text) })
    lastTarget = targetId
    question.value = ''
    returnFocus = null
    close()
  } catch (err) {
    showResult(`Not sent: ${errorText(err)}`)
  } finally {
    sending = false
    updateButtons()
    if (!overlay.hidden) question.focus()
  }
}

promptSelect.addEventListener('change', () => {
  if (!promptSelect.value) return
  const template = [...promptSamples(savedPrompts), ...personalPrompts(savedPrompts)][Number(promptSelect.value)]
  if (!template) return
  question.value = template.text
  promptSelect.value = ''
  question.focus()
  updateButtons()
})

savePromptBtn.addEventListener('click', () => {
  if (!savePromptForm.hidden) {
    hideSavePromptForm()
    return
  }
  promptName.value = ''
  savePromptForm.hidden = false
  savePromptBtn.setAttribute('aria-expanded', 'true')
  promptName.focus()
})

cancelSaveBtn.addEventListener('click', () => {
  hideSavePromptForm()
  savePromptBtn.focus()
})

savePromptForm.addEventListener('submit', async (event) => {
  event.preventDefault()
  if (confirmSaveBtn.disabled) return
  const name = promptName.value
  const text = question.value
  savingPrompt = true
  updateButtons()
  promptError.textContent = ''
  try {
    savedPrompts = await savePromptTemplate(name, text)
    renderPromptList()
    if (!savePromptForm.hidden && !overlay.hidden) {
      hideSavePromptForm()
      showResult('Prompt saved.', true)
      promptSelect.focus()
    }
  } catch (err) {
    promptError.textContent = errorText(err)
    if (!savePromptForm.hidden && !overlay.hidden) promptName.focus()
  } finally {
    savingPrompt = false
    updateButtons()
  }
})

/** Opens a menu of prompts that replace the current selection in the question box. */
function openPromptMenu(x: number, y: number): void {
  const start = question.selectionStart
  const end = question.selectionEnd
  /** Menu entry that inserts the template text over the saved selection. */
  const menuItem = (template: PromptTemplate): MenuItem => ({
    label: template.name,
    icon: 'file-text',
    run: () => {
      question.setRangeText(template.text, start, end, 'end')
      question.focus()
      updateButtons()
    }
  })
  const items: MenuItem[] = personalPrompts(savedPrompts).map(menuItem)
  if (items.length > 0) items.push('sep')
  items.push(...promptSamples(savedPrompts).map(menuItem))
  showTreeMenu(x, y, 'Prompts', items, question, dialog)
}

question.addEventListener('contextmenu', (event) => {
  if (event.shiftKey) return
  event.preventDefault()
  openPromptMenu(event.clientX, event.clientY)
})

question.addEventListener('input', updateButtons)
targetSelect.addEventListener('change', updateButtons)
question.addEventListener('keydown', (e) => {
  if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
    e.preventDefault()
    const bounds = question.getBoundingClientRect()
    openPromptMenu(bounds.left, bounds.top)
    return
  }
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
    if (!savePromptForm.hidden) {
      hideSavePromptForm()
      savePromptBtn.focus()
    } else close()
  }
})
sendBtn.addEventListener('click', () => void send())
cancelBtn.addEventListener('click', close)
reloadBtn.addEventListener('click', () => void loadAgents())
copyBtn.addEventListener('click', () => void copyPrompt())
overlay.addEventListener('click', (e) => {
  if (e.target === overlay) close()
})
