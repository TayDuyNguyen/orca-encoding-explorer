import { assert, test } from 'orca/testing'
import { addSavedPrompt, parseSavedPrompts, personalPrompts, promptSamples, removeSavedPrompt, SAMPLE_PROMPTS } from './prompt-library'

test('saved prompts round-trip separately from built-in samples', () => {
  const saved = parseSavedPrompts([{ name: '  Kiểm tra dữ liệu  ', text: 'Xem đầu vào.' }, null, { name: 'incomplete' }])
  const next = addSavedPrompt(saved, 'So sánh', ' So sánh hai file. ')
  assert.equal(SAMPLE_PROMPTS.length, 3)
  assert.deepEqual(parseSavedPrompts(JSON.parse(JSON.stringify(next))), [
    { name: 'Kiểm tra dữ liệu', text: 'Xem đầu vào.' },
    { name: 'So sánh', text: 'So sánh hai file.' }
  ])
  assert.equal(saved.length, 1)
})

test('saving a duplicate prompt name preserves the original question', () => {
  const saved = [{ name: 'Kiểm tra', text: 'Original question' }]
  assert.throws(() => addSavedPrompt(saved, ' KIỂM TRA ', 'Replacement'), /already exists/)
  assert.throws(() => addSavedPrompt(saved, SAMPLE_PROMPTS[0].name, 'Replacement'), /already exists/)
  assert.deepEqual(saved, [{ name: 'Kiểm tra', text: 'Original question' }])
})

test('editing saved and sample prompts updates their entries without adding duplicates', () => {
  const original = { name: 'Đọc dữ liệu', text: 'Old text' }
  const edited = addSavedPrompt([original], 'Dữ liệu', 'New text', original)
  assert.deepEqual(edited, [{ name: 'Dữ liệu', text: 'New text' }])
  const sample = SAMPLE_PROMPTS[0]
  const changed = addSavedPrompt(edited, sample.name, 'My version', sample)
  assert.equal(promptSamples(parseSavedPrompts(changed))[0].text, 'My version')
  assert.equal(promptSamples(changed).length, 3)
  assert.throws(() => addSavedPrompt(changed, 'Stale edit', 'Old draft', sample), /prompt changed/)
  assert.throws(() => addSavedPrompt(changed, 'Dữ liệu', 'Name conflict', promptSamples(changed)[0]), /already exists/)
})

test('deleting a saved or sample prompt excludes it after reopening', () => {
  const personal = { name: 'Đọc dữ liệu', text: 'Saved by the user' }
  const sample = SAMPLE_PROMPTS[0]
  const withOverride = addSavedPrompt([personal], sample.name, 'Edited sample', sample)
  const withoutPersonal = removeSavedPrompt(withOverride, personal)
  assert.deepEqual(personalPrompts(withoutPersonal), [])
  const withoutSample = removeSavedPrompt(withoutPersonal, promptSamples(withoutPersonal)[0])
  const reloaded = parseSavedPrompts(JSON.parse(JSON.stringify(withoutSample)))
  assert.deepEqual(reloaded, [{ sample: sample.sample, deleted: true }])
  assert.deepEqual(promptSamples(reloaded), SAMPLE_PROMPTS.slice(1))
  assert.throws(() => removeSavedPrompt(reloaded, sample), /prompt changed/)
  const addedAgain = addSavedPrompt(reloaded, sample.name, 'Fresh custom prompt')
  assert.equal(personalPrompts(addedAgain)[0].text, 'Fresh custom prompt')
})
