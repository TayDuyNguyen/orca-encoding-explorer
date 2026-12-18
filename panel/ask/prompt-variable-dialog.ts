
import { promptVariables, substitutePromptVariables } from './prompt-variables'

const style = document.createElement('style')
style.textContent = `
.prompt-variable-dialog { padding: 0; max-height: calc(100vh - 32px); }
.prompt-variable-dialog:not([open]) { display: none; }
.prompt-variable-dialog::backdrop { background: rgba(0, 0, 0, .45); }
.prompt-variable-dialog footer { flex-wrap: wrap; }
.prompt-variable-dialog form { display: flex; flex-direction: column; min-height: 0; }
.prompt-variable-dialog label { display: grid; gap: 4px; min-width: 0; }
.prompt-variable-dialog label span { overflow-wrap: anywhere; font-size: 12px; }
.prompt-variable-dialog textarea { box-sizing: border-box; width: 100%; min-height: 32px; padding: 6px 8px; resize: vertical;
  font: inherit; color: inherit; background: var(--orca-background, #1e1e1e); border: 1px solid var(--orca-input, #444); border-radius: 5px; }
.prompt-variable-dialog textarea:focus-visible { outline: 2px solid var(--orca-ring, #007fd4); outline-offset: -1px; }
`
document.head.append(style)

type FilledPrompt = { text: string; next: boolean }

/** Asks for a value for each variable in the template; resolves null when cancelled. */
export function fillPromptVariables(template: string, action: string, allowNext = false): Promise<FilledPrompt | null> {
  const keys = promptVariables(template)
  if (!keys.length) return Promise.resolve({ text: template, next: false })

  const dialog = document.createElement('dialog')
  dialog.className = 'dialog prompt-variable-dialog'
  dialog.setAttribute('aria-label', 'Fill prompt variables')
  const title = document.createElement('h2')
  title.textContent = 'Fill prompt variables'
  const form = document.createElement('form')
  form.autocomplete = 'off'
  const body = document.createElement('div')
  body.className = 'body'
  const fields = new Map<string, HTMLTextAreaElement>()
  for (const key of keys) {
    const label = document.createElement('label')
    const caption = document.createElement('span')
    caption.textContent = '<' + key + '>'
    const input = document.createElement('textarea')
    input.rows = 1
    input.required = true
    input.spellcheck = false
    label.append(caption, input)
    fields.set(key, input)
    body.append(label)
  }
  const footer = document.createElement('footer')
  const cancel = document.createElement('button')
  cancel.type = 'button'
  cancel.textContent = 'Cancel'
  const submit = document.createElement('button')
  submit.type = 'submit'
  submit.className = 'primary'
  submit.textContent = action
  submit.disabled = true
  const next = document.createElement('button')
  next.type = 'submit'
  next.textContent = 'Send & next'
  next.disabled = true
  footer.append(cancel, submit)
  if (allowNext) footer.append(next)
  form.append(body, footer)
  dialog.append(title, form)

  /** True when every field has a non-blank value. */
  const complete = (): boolean => [...fields.values()].every((field) => field.value.trim().length > 0)
  let filled: FilledPrompt | null = null
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => {
      dialog.remove()
      resolve(filled)
    }, { once: true })
    cancel.addEventListener('click', () => dialog.close())
    form.addEventListener('input', () => {
      const disabled = !complete()
      submit.disabled = disabled
      next.disabled = disabled
    })
    form.addEventListener('submit', (event) => {
      event.preventDefault()
      if (!complete()) return
      const values = new Map([...fields].map(([key, field]) => [key, field.value.trim()]))
      filled = { text: substitutePromptVariables(template, values), next: allowNext && event.submitter === next }
      dialog.close()
    })
    document.body.append(dialog)
    dialog.showModal()
    fields.get(keys[0])?.focus()
  })
}
