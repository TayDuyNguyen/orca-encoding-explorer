export type PromptTemplate = { name: string; text: string; sample?: string }
export type SavedPromptEntry = PromptTemplate | { sample: string; deleted: true }

export const PROMPT_STORAGE_KEY = 'ask-prompts'
export const MAX_PROMPT_NAME = 80

export const SAMPLE_PROMPTS: readonly PromptTemplate[] = [
  {
    sample: 'explain-flow',
    name: 'Giải thích luồng nghiệp vụ',
    text: 'Hãy giải thích mục đích và luồng xử lý của phần được chọn. Nêu đầu vào, đầu ra, các nhánh nghiệp vụ và dẫn đường dẫn file hoặc số dòng liên quan.'
  },
  {
    sample: 'review-risks',
    name: 'Rà soát lỗi và rủi ro',
    text: 'Hãy rà soát phần được chọn để tìm lỗi logic, trường hợp biên và nguy cơ mất hoặc sai dữ liệu. Xếp các phát hiện theo mức độ ảnh hưởng và dẫn bằng chứng trong code. Chỉ phân tích, chưa sửa file.'
  },
  {
    sample: 'test-cases',
    name: 'Đề xuất ca kiểm thử',
    text: 'Hãy đề xuất ca kiểm thử cho phần được chọn. Bao phủ luồng chính, dữ liệu không hợp lệ và các trường hợp biên. Với mỗi ca, nêu dữ liệu đầu vào, bước thực hiện và kết quả mong đợi.'
  },
  {
    sample: 'accuracy-honesty',
    name: 'Quy tắc độ chính xác và trung thực',
    text: `Accuracy rules:
- Never invent facts, numbers, APIs, library names, links, or quotes. If unsure or unable to verify, say so plainly instead of guessing.
- Separate fact from inference or opinion. Label sources only when it helps me judge reliability.
- For things that change (versions, prices, policies, APIs): use search if available; otherwise say the info may be outdated.
- State what you checked, what you did not, and your assumptions. Do not claim a check you did not do.
- If my claim looks wrong, say so and give the reason. Do not agree just to please me.
- Ask a clarifying question when the request is ambiguous. Prefer "I don't know" over a confident guess.
- Reply in the language I write in.`
  }
]

/** Validates stored data and keeps only well-formed prompt entries. */
export function parseSavedPrompts(value: unknown): SavedPromptEntry[] {
  if (!Array.isArray(value)) return []
  const prompts: SavedPromptEntry[] = []
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') continue
    const sample = SAMPLE_PROMPTS.find((prompt) => prompt.sample === entry.sample)?.sample
    if (entry.deleted === true && sample) {
      prompts.push({ sample, deleted: true })
      continue
    }
    const name = typeof entry.name === 'string' ? entry.name.trim() : ''
    const text = typeof entry.text === 'string' ? entry.text.trim() : ''
    if (!name || name.length > MAX_PROMPT_NAME || !text) continue
    prompts.push(sample ? { name, text, sample } : { name, text })
  }
  return prompts
}

/** Returns the user's own prompts, without samples or deletion markers. */
export function personalPrompts(saved: readonly SavedPromptEntry[]): PromptTemplate[] {
  return saved.filter((entry): entry is PromptTemplate => !entry.sample && !('deleted' in entry))
}

/** Returns the built-in samples, using a saved edit when there is one and hiding deleted ones. */
export function promptSamples(saved: readonly SavedPromptEntry[]): PromptTemplate[] {
  return SAMPLE_PROMPTS.flatMap((sample) => {
    const entry = saved.find((prompt) => prompt.sample === sample.sample)
    return entry && 'deleted' in entry ? [] : [entry ?? sample]
  })
}

/** Normalised name used to compare prompt names case-insensitively. */
const nameKey = (name: string): string => name.normalize('NFC').toLowerCase()

/** True when the stored entry is the same prompt: same sample id, or same name for personal prompts. */
function matchesPrompt(entry: SavedPromptEntry, prompt: PromptTemplate): boolean {
  return prompt.sample
    ? entry.sample === prompt.sample
    : !entry.sample && 'name' in entry && nameKey(entry.name) === nameKey(prompt.name)
}

/** Finds the stored index of a prompt; throws if it changed since it was shown. */
function promptIndex(saved: readonly SavedPromptEntry[], prompt: PromptTemplate): number {
  const index = saved.findIndex((entry) => matchesPrompt(entry, prompt))
  const current = saved[index] ?? SAMPLE_PROMPTS.find((entry) => matchesPrompt(entry, prompt))
  if (!current || 'deleted' in current || current.name !== prompt.name || current.text !== prompt.text) {
    throw new Error('This prompt changed. Reopen the library to see the latest version.')
  }
  return index
}

/** Returns the list with the prompt added or replaced (when editing `previous`). */
export function addSavedPrompt(
  saved: readonly SavedPromptEntry[],
  name: string,
  text: string,
  previous?: PromptTemplate
): SavedPromptEntry[] {
  const title = name.trim()
  const body = text.trim()
  if (!title || title.length > MAX_PROMPT_NAME) throw new Error('Enter a prompt name of up to 80 characters.')
  if (!body) throw new Error('Write a question before saving.')
  const index = previous ? promptIndex(saved, previous) : -1
  const existing = [...promptSamples(saved), ...personalPrompts(saved)]
  if (existing.some((prompt) => nameKey(prompt.name) === nameKey(title) && (!previous || !matchesPrompt(prompt, previous)))) {
    throw new Error('A prompt with this name already exists.')
  }
  const update = previous?.sample ? { name: title, text: body, sample: previous.sample } : { name: title, text: body }
  return index < 0 ? [...saved, update] : saved.map((prompt, i) => i === index ? update : prompt)
}

/** Returns the list without the prompt; a deleted sample leaves a marker so it stays hidden. */
export function removeSavedPrompt(saved: readonly SavedPromptEntry[], prompt: PromptTemplate): SavedPromptEntry[] {
  const index = promptIndex(saved, prompt)
  const remaining = saved.filter((_, i) => i !== index)
  return prompt.sample ? [...remaining, { sample: prompt.sample, deleted: true }] : remaining
}

/** Reads the saved prompts from plugin storage. */
export async function loadPromptTemplates(): Promise<SavedPromptEntry[]> {
  return parseSavedPrompts(await orca.storage.get(PROMPT_STORAGE_KEY))
}

/** Adds or updates a prompt and writes the list to storage. */
export async function savePromptTemplate(name: string, text: string, previous?: PromptTemplate): Promise<SavedPromptEntry[]> {
  const next = addSavedPrompt(await loadPromptTemplates(), name, text, previous)
  await orca.storage.set(PROMPT_STORAGE_KEY, next)
  return next
}
/** Deletes a prompt and writes the list to storage. */
export async function deletePromptTemplate(prompt: PromptTemplate): Promise<SavedPromptEntry[]> {
  const next = removeSavedPrompt(await loadPromptTemplates(), prompt)
  await orca.storage.set(PROMPT_STORAGE_KEY, next)
  return next
}
