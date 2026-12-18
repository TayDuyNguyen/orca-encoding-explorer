import { escapeHtml } from '../highlight/highlight'
import { Marked } from './vendor/marked'

const markdown = new Marked({
  gfm: true,
  renderer: {
    html({ text }) {
      return escapeHtml(text)
    },
    image({ text }) {
      // Keep the preview offline. The alt text also works for images inside links.
      return escapeHtml(text)
    },
    link({ href, tokens }) {
      const label = this.parser.parseInline(tokens)
      // Only explicit web links can be sent to Orca's external browser handler.
      if (!/^https?:\/\//i.test(href)) return label
      const url = URL.canParse(href) ? new URL(href) : null
      if (!url || url.username || url.password) return label
      const destination = escapeHtml(url.href).replace(/"/g, '&quot;')
      return `<a href="${destination}">${label}</a>`
    }
  }
})

/** Renders Markdown to HTML synchronously; raw HTML and images are escaped, only plain http(s) links stay clickable. */
export function renderMarkdown(text: string): string {
  return markdown.parse(text, { async: false })
}
