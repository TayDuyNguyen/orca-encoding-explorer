// Builds shared/material.ts from the npm package material-icon-theme (MIT): its manifest
// dist/material-icons.json (VS Code icon theme) and icons/*.svg.
// Usage: npm pack material-icon-theme && tar xzf material-icon-theme-*.tgz
//        node scripts/material-gen.mjs package shared/material.ts worker/icons/material-svgs.ts
// The SVGs go to the worker: an html panel has a size limit, so the panel asks for the icons it shows.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
const [pkg, out, svgOut] = process.argv.slice(2)
const m = JSON.parse(readFileSync(join(pkg, 'dist/material-icons.json'), 'utf8'))
const version = JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf8')).version
const svgs = {}
for (const [name, def] of Object.entries(m.iconDefinitions)) {
  const file = join(pkg, 'dist', def.iconPath)
  svgs[name] = readFileSync(file, 'utf8')
    .replace(/<\?xml[^>]*\?>/g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\s+/g, ' ')
    .replace(/> </g, '><')
    .trim()
}
const lower = (o) => Object.fromEntries(Object.entries(o ?? {}).map(([k, v]) => [k.toLowerCase(), v]))
const data = {
  file: m.file,
  folder: m.folder,
  root: m.rootFolder,
  ext: lower(m.fileExtensions),
  names: lower(m.fileNames),
  langs: m.languageIds,
  folders: lower(m.folderNames),
  light: { ext: lower(m.light.fileExtensions), names: lower(m.light.fileNames), folders: lower(m.light.folderNames) }
}
writeFileSync(
  out,
  `// Generated from Material Icon Theme ${version} (https://github.com/material-extensions/vscode-material-icon-theme),
// MIT License, Copyright (c) 2025 Material Extensions. See THIRD_PARTY_NOTICES.md. Do not edit by hand:
// regenerate with scripts/material-gen.mjs. Bundled, so no network at run time.
// MATERIAL: the theme's own lookup tables (keys lower-cased); open folders use "<icon>-open".

export const MATERIAL = ${JSON.stringify(data)} as {
  file: string
  folder: string
  root: string
  ext: Record<string, string>
  names: Record<string, string>
  langs: Record<string, string>
  folders: Record<string, string>
  light: { ext: Record<string, string>; names: Record<string, string>; folders: Record<string, string> }
}
`
)
writeFileSync(
  svgOut,
  `// Generated from Material Icon Theme ${version}, MIT License, Copyright (c) 2025 Material Extensions.
// See THIRD_PARTY_NOTICES.md. Do not edit by hand: regenerate with scripts/material-gen.mjs.

export const MATERIAL_SVGS: Record<string, string> = ${JSON.stringify(svgs)}
`
)
console.log('icons', Object.keys(svgs).length, 'ext', Object.keys(data.ext).length, 'names', Object.keys(data.names).length, 'folders', Object.keys(data.folders).length)
