
import { agentLabel } from './ask-dialog'
import { icon } from '../../shared/icons'
import { openSmallDialog } from '../explorer/tree-menu'
import { fillPromptVariables } from './prompt-variable-dialog'
import { promptVariables } from './prompt-variables'
import type { AgentTarget } from '../../shared/protocol'
import { deletePromptTemplate, loadPromptTemplates, MAX_PROMPT_NAME, personalPrompts, promptSamples, savePromptTemplate, type PromptTemplate, type SavedPromptEntry } from './prompt-library'

const style = document.createElement('style')
style.textContent = `
.prompt-library .prompt-list { display: grid; gap: 12px; }
.prompt-library .prompt-search { position: sticky; top: 0; }
.prompt-library .prompt-group h3 { margin: 0 0 4px; font-size: 12px; color: var(--orca-muted-foreground, #999); }
.prompt-library .prompt-row { display: flex; justify-content: space-between; align-items: center; gap: 10px; min-height: 34px; }
.prompt-library .prompt-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.prompt-library .prompt-actions { display: flex; flex: none; gap: 4px; }
.prompt-library .prompt-delete:hover { color: var(--orca-destructive, #dc2626); }
.prompt-library form h3 { margin: 0; font-size: 13px; }
.prompt-library form:not([hidden]) { display: grid; gap: 6px; }
.prompt-library input, .prompt-library textarea { box-sizing: border-box; width: 100%; padding: 6px 8px; }
.prompt-library textarea { resize: vertical; min-height: 64px; font: inherit; color: inherit; background: var(--orca-background, #1e1e1e);
  border: 1px solid var(--orca-input, #444); border-radius: 5px; }
.prompt-library .variable-summary:not([hidden]) { display: grid; gap: 4px; }
.prompt-library .variable-summary span { font-size: 12px; color: var(--orca-muted-foreground, #aaa); }
.prompt-library .variable-summary code { font-family: var(--orca-font-mono, monospace); font-size: 12px; overflow-wrap: anywhere; }
.prompt-library .form-actions { display: flex; gap: 6px; justify-content: flex-end; }
.prompt-library .prompt-action { display: inline-flex; align-items: center; gap: 5px; }
.prompt-library .prompt-action .ico { flex: none; }
.prompt-library .prompt-action.primary .ico { color: inherit; }
.prompt-library .library-status { font-size: 12px; color: var(--orca-muted-foreground, #aaa); }
.prompt-library .library-status:empty { display: none; }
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

const chat = h('select')
chat.setAttribute('aria-label', 'Destination chat')
const promptList = h('div', { className: 'prompt-list' })
const search = h('input', { type: 'search', className: 'prompt-search', placeholder: 'Search prompts…' })
search.setAttribute('aria-label', 'Search prompts')
const newBtn = h('button', { type: 'button', className: 'prompt-action' }, icon('file-plus', 14), 'Add prompt')
newBtn.setAttribute('aria-expanded', 'false')
newBtn.setAttribute('aria-controls', 'library-prompt-form')
const closeBtn = h('button', { type: 'button', className: 'prompt-action' }, icon('x', 14), 'Close')
const name = h('input', { type: 'text', maxLength: MAX_PROMPT_NAME, required: true, placeholder: 'Prompt name' })
name.setAttribute('aria-label', 'Prompt name')
const text = h('textarea', { rows: 4, required: true, placeholder: 'Prompt text' })
text.setAttribute('aria-label', 'Prompt text')
const variableSummary = h('div', { className: 'variable-summary', role: 'status', hidden: true })
const cancelBtn = h('button', { type: 'button', className: 'prompt-action' }, icon('x', 14), 'Cancel')
const saveBtn = h('button', { type: 'submit', className: 'primary prompt-action' }, icon('check', 14), 'Save')
const formTitle = h('h3')
const form = h('form', { id: 'library-prompt-form', hidden: true }, formTitle, name, text, variableSummary, h('div', { className: 'form-actions' }, cancelBtn, saveBtn))
const status = h('div', { className: 'library-status', role: 'status' })
const dialog = h('div', { className: 'dialog prompt-library', role: 'dialog' },
  h('h2', {}, icon('clipboard-list', 16), 'Prompt library'),
  h('div', { className: 'body' }, chat, search, promptList, form, status),
  h('footer', {}, closeBtn, newBtn)
)
dialog.setAttribute('aria-label', 'Prompt library')
dialog.setAttribute('aria-modal', 'true')
const overlay = h('div', { className: 'overlay', hidden: true }, dialog)
document.body.append(overlay)

let chats: AgentTarget[] = []
let saved: SavedPromptEntry[] = []
let from: HTMLButtonElement | null = null
let onSent: ((name: string) => void) | null = null
let editing: PromptTemplate | undefined
let saving = false
let sending = false
let opening = 0
let promptRevision = 0

/** Turns any thrown value into a readable message. */
const errorText = (error: unknown): string => error instanceof Error ? error.message
  : typeof error === 'object' && error && 'message' in error ? String(error.message) : String(error)

/** Shows or hides the add/edit form and updates the New button state. */
function setForm(open: boolean): void {
  form.hidden = !open
  newBtn.setAttribute('aria-expanded', String(open))
}

/** Disables the controls while a send or save is running. */
function updateButtons(): void {
  const busy = sending || saving
  closeBtn.disabled = busy
  saveBtn.disabled = busy
  newBtn.disabled = busy
  cancelBtn.disabled = busy
  chat.disabled = busy || chats.length === 0
  promptList.querySelectorAll<HTMLButtonElement>('.prompt-edit, .prompt-delete').forEach((button) => { button.disabled = busy })
  promptList.querySelectorAll<HTMLButtonElement>('.prompt-send').forEach((button) => {
    button.disabled = busy || !chat.value
    button.title = chat.value ? button.getAttribute('aria-label') ?? '' : 'Choose an open chat first'
  })
}

/** Lowercases and strips accents so “ca kiem thu” matches “ca kiểm thử”. */
const fold = (value: string): string => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').toLowerCase()

/** True when every word typed in the search box appears in the prompt name or text. */
function matchesSearch(prompt: PromptTemplate): boolean {
  const words = fold(search.value).split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const haystack = fold(prompt.name + ' ' + prompt.text)
  return words.every((word) => haystack.includes(word))
}

/** Redraws the prompt list, grouped into samples and personal prompts. */
function renderPrompts(): void {
  /** Builds one titled section with a row per prompt. */
  const group = (title: string, entries: readonly PromptTemplate[]): HTMLElement => h(
    'section', { className: 'prompt-group' },
    h('h3', { textContent: title }),
    ...entries.map((prompt) => {
      const editTitle = 'Edit ' + prompt.name
      const edit = h('button', { type: 'button', className: 'icon-btn prompt-edit', title: editTitle }, icon('pencil', 15))
      edit.setAttribute('aria-label', editTitle)
      edit.addEventListener('click', () => editPrompt(prompt))
      const deleteTitle = 'Delete ' + prompt.name
      const remove = h('button', { type: 'button', className: 'icon-btn prompt-delete', title: deleteTitle }, icon('trash-2', 15))
      remove.setAttribute('aria-label', deleteTitle)
      remove.addEventListener('click', () => void confirmDelete(prompt, remove))
      const send = h('button', { type: 'button', className: 'icon-btn prompt-send' }, icon('send', 15))
      send.setAttribute('aria-label', 'Send ' + prompt.name + ' to chat')
      send.addEventListener('click', () => void sendPrompt(prompt, send))
      return h('div', { className: 'prompt-row' },
        h('span', { className: 'prompt-name', textContent: prompt.name, title: prompt.text }),
        h('span', { className: 'prompt-actions' }, edit, remove, send)
      )
    })
  )
  promptList.replaceChildren()
  const personal = personalPrompts(saved).filter(matchesSearch)
  if (personal.length) promptList.append(group('Saved prompts', personal))
  const samples = promptSamples(saved).filter(matchesSearch)
  if (samples.length) promptList.append(group('Samples', samples))
  if (!personal.length && !samples.length) {
    promptList.append(h('p', { textContent: search.value.trim() ? 'No prompts match your search.' : 'No saved prompts.' }))
  }
  updateButtons()
}

/** Asks for confirmation, then deletes the prompt. */
async function confirmDelete(prompt: PromptTemplate, trigger: HTMLButtonElement): Promise<void> {
  await openSmallDialog({
    title: 'Delete prompt?',
    mark: 'trash-2',
    danger: true,
    text: 'Remove “' + prompt.name + '” from the prompt library?',
    ok: 'Delete',
    run: async () => {
      promptRevision++
      saving = true
      updateButtons()
      try {
        saved = await deletePromptTemplate(prompt)
        if (editing?.name === prompt.name && editing.sample === prompt.sample) {
          editing = undefined
          setForm(false)
        }
        status.textContent = 'Prompt deleted.'
        renderPrompts()
        return null
      } catch (error) {
        return 'Could not delete: ' + errorText(error)
      } finally {
        saving = false
        updateButtons()
      }
    }
  })
  if (!overlay.hidden) (trigger.isConnected ? trigger : newBtn).focus()
}

/** Fills the chat dropdown with open chats, those in the focused workspace first. */
function setTargets(agents: AgentTarget[]): void {
  chats = agents.filter((agent) => agent.kind === 'chat')
  const localChats = chats.filter((agent) => agent.inFocus).sort((a, b) => b.updatedAt - a.updatedAt)
  chat.replaceChildren(
    h('option', { value: '', textContent: chats.length ? 'Choose an open chat…' : 'No open Orca chat' }),
    ...chats.map((agent) => h('option', { value: agent.id, textContent: agentLabel(agent) }))
  )
  if (localChats.length) {
    chat.value = localChats[0].id
    if (localChats.length > 1 && !status.textContent) status.textContent = 'Most recently active chat selected.'
  }
  updateButtons()
}

/** Closes the library and restores focus; ignored while busy so a running send or save is not cut off. */
function close(restoreFocus = true): void {
  if (sending || saving) return
  opening++
  overlay.hidden = true
  if (restoreFocus) from?.focus()
  from = null
  onSent = null
}

/** Fills variables and sends the prompt to the chosen chat. */
async function sendPrompt(prompt: PromptTemplate, trigger: HTMLButtonElement): Promise<void> {
  const targetId = chat.value
  if (sending || saving || !targetId) return
  let sent = false
  sending = true
  updateButtons()
  try {
    for (;;) {
      const filled = await fillPromptVariables(prompt.text, 'Send prompt', true)
      if (!filled) return
      status.textContent = 'Sending…'
      const result = await orca.plugin.request('lev.ask', { targetId, prompt: filled.text })
      if (!result.accepted) throw new Error('The chat did not accept the prompt.')
      if (!filled.next) {
        sent = true
        break
      }
      status.textContent = 'Prompt sent. Enter the next values.'
    }
  } catch (error) {
    status.textContent = 'Could not send: ' + errorText(error)
    return
  } finally {
    sending = false
    updateButtons()
    if (!sent) trigger.focus({ preventScroll: true })
  }
  onSent?.(prompt.name)
  close(false)
}

/** Opens the library; `sent` is called with the prompt name after a successful send. */
export function openPromptLibrary(trigger: HTMLButtonElement, sent: (name: string) => void): void {
  from = trigger
  onSent = sent
  overlay.hidden = false
  status.textContent = ''
  setForm(false)
  search.value = ''
  setTargets([])
  chat.options[0].text = 'Looking for open chats…'
  renderPrompts()
  search.focus()
  const id = ++opening
  const revision = promptRevision
  void loadPromptTemplates().then((entries) => {
    if (id !== opening || revision !== promptRevision) return
    saved = entries
    renderPrompts()
  }, (error: unknown) => {
    if (id === opening) status.textContent = 'Could not load prompts: ' + errorText(error)
  })
  void orca.plugin.request('lev.agents', undefined).then(({ agents, chatError }) => {
    if (id !== opening) return
    setTargets(agents)
    if (chatError) status.textContent = 'Could not list open chats: ' + chatError
  }, (error: unknown) => {
    if (id !== opening) return
    setTargets([])
    status.textContent = 'Could not list open chats: ' + errorText(error)
  })
}

/** Lists the {{variables}} found in the form text. */
function showVariables(): void {
  const variables = promptVariables(text.value)
  variableSummary.hidden = !variables.length
  variableSummary.replaceChildren(
    h('span', { textContent: variables.length === 1 ? '1 variable' : variables.length + ' variables' }),
    ...variables.map((key) => h('code', { textContent: '<' + key + '>' }))
  )
}

/** Opens the form to edit `prompt`, or to add a new one when omitted. */
function editPrompt(prompt?: PromptTemplate): void {
  editing = prompt
  formTitle.textContent = prompt ? 'Edit prompt' : 'Add prompt'
  name.value = prompt?.name ?? ''
  text.value = prompt?.text ?? ''
  showVariables()
  setForm(true)
  status.textContent = ''
  name.focus()
}

text.addEventListener('input', showVariables)
search.addEventListener('input', renderPrompts)
search.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && search.value) {
    event.preventDefault()
    event.stopPropagation()
    search.value = ''
    renderPrompts()
  }
})
newBtn.addEventListener('click', () => editPrompt())
cancelBtn.addEventListener('click', () => {
  setForm(false)
  newBtn.focus()
})
form.addEventListener('submit', async (event) => {
  event.preventDefault()
  if (saving || sending) return
  promptRevision++
  saving = true
  updateButtons()
  try {
    saved = await savePromptTemplate(name.value, text.value, editing)
    setForm(false)
    status.textContent = 'Prompt saved.'
    renderPrompts()
  } catch (error) {
    status.textContent = 'Could not save: ' + errorText(error)
  } finally {
    saving = false
    updateButtons()
    ;(form.hidden ? newBtn : name).focus()
  }
})
chat.addEventListener('change', updateButtons)
closeBtn.addEventListener('click', () => close())
dialog.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    event.preventDefault()
    close()
  }
})
overlay.addEventListener('click', (event) => {
  if (event.target === overlay) close()
})
