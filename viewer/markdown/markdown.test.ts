import { assert, test } from 'orca/testing'
import { renderMarkdown } from './markdown'

test('Markdown preview renders Vietnamese text, nested lists, tables, tasks and code', () => {
  const html = renderMarkdown([
    '# Ghi chú', '', '**Đậm** và *nghiêng*', '',
    '> Trích dẫn', '', '- Bước 1', '  - Bước con', '', '- [x] Xong', '',
    '| Cột A | Cột B |', '| --- | --- |', '| Một | Hai |', '',
    '```js', 'a < b', '```'
  ].join('\n'))
  assert.match(html, /<h1>Ghi chú<\/h1>/)
  assert.match(html, /<strong>Đậm<\/strong> và <em>nghiêng<\/em>/)
  assert.match(html, /<blockquote>/)
  assert.match(html, /Bước 1(?:<\/p>)?\s*<ul>\s*<li>Bước con<\/li>/)
  assert.match(html, /<input[^>]*disabled[^>]*>/)
  assert.match(html, /<th>Cột A<\/th>/)
  assert.match(html, /<pre><code class="language-js">a &lt; b/)
})

test('Markdown preview escapes raw markup and only activates explicit web links', () => {
  const html = renderMarkdown([
    '<script>alert(1)</script>', '',
    'Nội dung <img src=x onerror=alert(1)>.',
    '![Mô tả](https://example.com/image.png)',
    '[danger](javascript:alert%281%29) [local](file:///test) [relative](README.md)',
    '[external **link**](https://example.com/?x=1&y=2)'
  ].join('\n'))
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/)
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/)
  assert.match(html, /Mô tả/)
  assert.match(html, /danger local relative/)
  assert.match(html, /<a href="https:\/\/example\.com\/\?x=1&amp;y=2">external <strong>link<\/strong><\/a>/)
  assert.equal((html.match(/<a /g) ?? []).length, 1)
  assert.ok(!/<(?:script|img)\b/.test(html))
})
