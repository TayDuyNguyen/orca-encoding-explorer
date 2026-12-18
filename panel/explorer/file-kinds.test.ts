import { assert, test } from 'orca/testing'
import { fileIconName, fileKind, folderIconName, isBinaryName } from './file-kinds'

test('file kinds: by extension, by whole name, case-insensitive', () => {
  assert.equal(fileKind('Form1.FRM'), 'vb')
  assert.equal(fileKind('app.ts'), 'code')
  assert.equal(fileKind('index.blade.php'), 'code')
  assert.equal(fileKind('schema.sql'), 'data')
  assert.equal(fileKind('.env.local'), 'config')
  assert.equal(fileKind('Dockerfile'), 'config')
  assert.equal(fileKind('composer.lock'), 'lock')
  assert.equal(fileKind('report.xlsx'), 'sheet')
  assert.equal(fileKind('noext'), 'plain')
})

test('binary names: images, archives and executables, but not SVG or CSV', () => {
  for (const name of ['logo.png', 'a.zip', 'tool.exe', 'Form1.frx', 'doc.pdf', 'book.xlsx']) assert.ok(isBinaryName(name), name)
  for (const name of ['icon.svg', 'data.csv', 'Form1.frm', 'README']) assert.ok(!isBinaryName(name), name)
})

test('material icons: files by whole name, then longest extension, light variants, VB6', () => {
  const cases: Array<[string, string]> = [
    ['main.ts', 'typescript'],
    ['index.d.ts', 'typescript-def'],
    ['package.json', 'nodejs'],
    ['package-lock.json', 'nodejs'],
    ['tsconfig.json', 'tsconfig'],
    ['README.md', 'readme'],
    ['notes.MD', 'markdown'],
    ['index.blade.php', 'laravel'],
    ['Model.php', 'php'],
    ['.gitignore', 'git'],
    ['astro.config.mjs', 'astro-config'],
    ['report.xlsx', 'table'],
    ['frmADataTorikomi.frm', 'visualstudio'],
    ['Class1.CLS', 'visualstudio'],
    ['unknown.zzz', 'file']
  ]
  for (const [name, icon] of cases) assert.equal(fileIconName(name), icon, name)
  assert.equal(fileIconName('settings.toml', true), 'toml_light')
  assert.equal(fileIconName('settings.toml', false), 'toml')
})

test('material icons: folders by name, open variant, root', () => {
  assert.equal(folderIconName('src', false), 'folder-src')
  assert.equal(folderIconName('SRC', true), 'folder-src-open')
  assert.equal(folderIconName('node_modules', false), 'folder-node')
  assert.equal(folderIconName('something-else', false), 'folder')
  assert.equal(folderIconName('something-else', true), 'folder-open')
  assert.equal(folderIconName('ETC', true, false, true), 'folder-root-open')
  assert.equal(folderIconName('jinja', true, true), 'folder-jinja-open_light')
})
