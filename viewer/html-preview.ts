const previewPolicy = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none'"

/** Parse in an inert template before passing the static document to a sandboxed iframe. */
export function buildHtmlPreview(source: string): string {
  const template = document.createElement('template')
  template.innerHTML = source
  for (const element of template.content.querySelectorAll(
    'script, link, base, meta, iframe, frame, frameset, object, embed, form, template, svg, math, audio, video'
  )) element.remove()
  for (const element of template.content.querySelectorAll('*')) {
    for (const attr of [...element.attributes]) {
      if (attr.name.startsWith('on') || ['href', 'ping', 'srcset', 'poster', 'background', 'action', 'formaction', 'autofocus', 'is'].includes(attr.name)) {
        element.removeAttribute(attr.name)
      }
    }
    const src = element.getAttribute('src')
    if (src !== null && (element.localName !== 'img' || !/^data:image\/(?:png|jpe?g|gif|webp|avif|bmp|x-icon|vnd\.microsoft\.icon);/i.test(src))) {
      element.removeAttribute('src')
    }
  }
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${previewPolicy}"><style>
  body { margin: 1rem; font: 15px/1.5 system-ui, sans-serif; overflow-wrap: anywhere; }
  img { max-width: 100%; height: auto; }
  </style></head><body>${template.innerHTML}</body></html>`
}
