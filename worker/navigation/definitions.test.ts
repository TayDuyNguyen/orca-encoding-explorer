import { assert, test } from 'orca/testing'
import { declares, definitionPatterns, findDefinitions, familyOf, isIdentifier, type Source } from './definitions'

const has = (name: string, line: string, ignoreCase = false): boolean => declares(line, definitionPatterns(name, ignoreCase))

test('define: declarations are found in common languages', () => {
  assert.ok(has('save', 'public function save(Request $r): Response'))
  assert.ok(has('save', '    private static function save($x)'))
  assert.ok(has('save', 'def save(self, x):'))
  assert.ok(has('save', 'export async function save(x) {'))
  assert.ok(has('save', 'const save = async (x) => {'))
  assert.ok(has('save', '  save(x) {'))
  assert.ok(has('save', '  async save(x: number): Promise<void> {'))
  assert.ok(has('save', 'func (s *Store) save(x int) error {'))
  assert.ok(has('save', 'fn save(x: i32) -> bool {'))
  assert.ok(has('Save', 'public static Task<bool> Save(int x)'))
  assert.ok(has('Save', 'int Save(int x)'))
  assert.ok(has('Save', 'Private Sub save()', true))
  assert.ok(has('User', 'class User extends Model'))
  assert.ok(has('MAX', 'const MAX = 5'))
  assert.ok(has('save', 'save: function (x) {'))
})

test('define: calls and comments are not declarations', () => {
  assert.equal(has('save', '    $this->save($x);'), false)
  assert.equal(has('save', '    return save(x)'), false)
  assert.equal(has('save', '    await save(x)'), false)
  assert.equal(has('save', '    const out = save(x);'), false)
  assert.equal(has('save', '// function save() is old'), false)
  assert.equal(has('save', '    new save(x)'), false)
  assert.equal(has('save', 'if (save(x)) {'), false)
  assert.equal(has('saveAll', 'function save() {}'), false)
})

test('define: names are identifiers only, and a family groups the languages that share names', () => {
  assert.ok(isIdentifier('save_1'))
  assert.ok(isIdentifier('$x'))
  assert.equal(isIdentifier('a b'), false)
  assert.equal(isIdentifier('a.*'), false)
  assert.equal(isIdentifier('-e'), false)
  assert.ok(familyOf('a/b.tsx').includes('js'))
  assert.deepEqual(familyOf('x.zzz'), ['zzz'])
  assert.deepEqual(familyOf('Makefile'), [])
})

test('define: git grep results are ranked, own file first, and found without git too', async () => {
  const out = ['app/b.php:10:    public function save()', 'app/a.php:3:    $this->save();', 'lib/c.php:7:function save($x)', 'app/a.php:40:    public function save($y)'].join('\n')
  const src: Source = {
    git: async (args) => (args[0] === 'rev-parse' ? 'true\n' : out),
    files: async () => [],
    read: async () => null
  }
  const r = await findDefinitions(src, 'save', 'app/a.php')
  assert.deepEqual(r.definitions.map((d) => `${d.path}:${d.line}`), ['app/a.php:40', 'app/b.php:10', 'lib/c.php:7'])
  const plain: Source = {
    git: async () => 'false\n',
    files: async () => ['one.py', 'two.py', 'note.txt'],
    read: async (p) => (p === 'two.py' ? 'x = 1\ndef save(a):\n    pass\nsave(2)\n' : 'nothing')
  }
  const q = await findDefinitions(plain, 'save', 'one.py')
  assert.deepEqual(q.definitions.map((d) => `${d.path}:${d.line}`), ['two.py:2'])
})

test('define: a namespace segment is not a declaration', () => {
  assert.equal(has('Modules', 'namespace Modules\\CustomerManagement\\App\\Exceptions;'), false)
  assert.equal(has('Modules', 'use Modules\\Foo\\Bar;'), false)
  assert.ok(has('Bar', 'class Bar extends Foo'))
})
