/**
 * Encoding Explorer: the shared view (toolbar, virtualized lines, search, Convert dialog).
 * Used by the sidebar panel (panel/main.ts), which passes it raw bytes through `showFile`.
 *
 * Read-only by construction: it only renders bytes it is given and never writes them back, so the
 * original file keeps its bytes and encoding. The Convert dialog writes
 * a converted copy only through `orca.files.saveAs`, to a new file the person picks after a click.
 * Everything runs inside Orca's sandboxed frame, which has no network access.
 */
import {
  ENCODINGS,
  decode,
  detectEncoding,
  encodingLabel,
  hexOf,
  lineByteRanges,
  splitLines,
  type Detection,
  type EncodingId,
  type LineEnding
} from './encoding/encoding'
import {
  LANGUAGES,
  languageForFileType,
  lineStates,
  renderLine,
  tokenizeLine,
  type Language,
  type Mark
} from './highlight/highlight'
import { findMatches, type Match, type SearchOptions, parseLineTarget } from './search'
import { renderMarkdown } from './markdown/markdown'
import { buildHtmlPreview } from './html-preview'
import { createTablePreview } from './spreadsheet/table-view'
import { findMarkdownMatches } from './markdown/markdown-search'
import { HEX_PAGE_BYTES, dataUrl, hexDump, imageFormat, imageMime } from './binary'
import { icon, type IconName } from '../shared/icons'
import type { BlameLine } from '../shared/source-control'
import { EOL_MODES, TARGETS, convertText, targetLabel, type ConvertResult, type EolMode, type TargetId } from './encoding/convert'

const LINE_HEIGHT = 20
const OVERSCAN = 30
// The source view virtualizes its lines. A preview puts the whole document in the DOM.
const MAX_PREVIEW_BYTES = 1024 * 1024
const MAX_HTML_PREVIEW_BYTES = 8 * 1024 * 1024
const MAX_TABLE_PREVIEW_BYTES = 8 * 1024 * 1024

// ---------------------------------------------------------------------------------------------
// Styles: colors come from Orca's --orca-* variables; syntax colors switch on html.light/.dark.
// ---------------------------------------------------------------------------------------------
const style = document.createElement('style')
style.textContent = `
:root { color-scheme: dark; }
html.light { color-scheme: light; }
html, body { margin: 0; height: 100%; }
/* One quiet scrollbar style for the explorer, Git, search, dialogs and viewer. */
* { scrollbar-width: thin; scrollbar-color: color-mix(in srgb, var(--orca-muted-foreground, #999) 44%, transparent) transparent; }
*::-webkit-scrollbar { width: 9px; height: 9px; }
*::-webkit-scrollbar-track { background: transparent; }
*::-webkit-scrollbar-thumb { background: color-mix(in srgb, var(--orca-muted-foreground, #999) 38%, transparent); border: 2px solid transparent; border-radius: 999px; background-clip: padding-box; }
*::-webkit-scrollbar-thumb:hover { background: color-mix(in srgb, var(--orca-muted-foreground, #999) 62%, transparent); border: 2px solid transparent; background-clip: padding-box; }
*::-webkit-scrollbar-corner { background: transparent; }
body {
  background: var(--orca-background, #1e1e1e);
  color: var(--orca-foreground, #e6e6e6);
  font: 12px var(--orca-font-sans, system-ui, sans-serif);
  overflow: hidden;
}
.lev { display: flex; flex-direction: column; height: 100%; min-height: 0; }
.bar {
  display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px;
  padding: 6px 8px; border-bottom: 1px solid var(--orca-border, #333);
  background: var(--orca-card, #252526);
}
.bar label.pick { display: inline-flex; align-items: center; gap: 5px; color: var(--orca-muted-foreground, #aaa); }
.bar .sep { width: 1px; height: 18px; background: var(--orca-border, #3a3a3a); }
select, input, button {
  font: inherit; color: var(--orca-foreground, #e6e6e6);
  background: var(--orca-background, #1e1e1e);
  border: 1px solid var(--orca-input, #3f3f46); border-radius: 6px; height: 28px;
  transition: border-color .12s, background-color .12s, box-shadow .12s;
}
select { padding: 0 6px; cursor: pointer; }
input { padding: 0 8px; width: 200px; }
input::placeholder { color: var(--orca-muted-foreground, #888); opacity: .8; }
button { padding: 0 10px; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 6px; }
select:hover, input:hover, button:hover { border-color: color-mix(in srgb, var(--orca-foreground, #fff) 28%, var(--orca-input, #3f3f46)); }
button[aria-pressed="true"] { background: color-mix(in srgb, var(--orca-primary, #3b82f6) 22%, transparent);
  border-color: var(--orca-primary, #3b82f6); color: var(--orca-foreground, #fff); }
select:focus-visible, input:focus-visible, button:focus-visible { outline: none; border-color: var(--orca-ring, #3b82f6);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--orca-ring, #3b82f6) 30%, transparent); }
button:disabled { opacity: .5; cursor: not-allowed; }
.ico { flex: 0 0 auto; display: block; }
/* Icon-only buttons: borderless until hovered. */
.icon-btn { width: 28px; padding: 0; border-color: transparent; background: none; color: var(--orca-muted-foreground, #bbb); }
.icon-btn:hover { background: color-mix(in srgb, var(--orca-foreground, #fff) 9%, transparent); border-color: transparent;
  color: var(--orca-foreground, #fff); }
.icon-btn.small { width: 22px; height: 22px; border-radius: 5px; }
.ghost-btn { border-color: transparent; background: none; color: var(--orca-muted-foreground, #bbb); padding: 0 8px 0 6px; }
.ghost-btn:hover { background: color-mix(in srgb, var(--orca-foreground, #fff) 9%, transparent); border-color: transparent;
  color: var(--orca-foreground, #fff); }
/* An input with an icon inside on the left. */
.field { position: relative; display: flex; align-items: center; flex: 1 1 auto; min-width: 0; }
.field > input { width: 100%; padding-left: 28px; }
.field > .lead { position: absolute; left: 9px; pointer-events: none; color: var(--orca-muted-foreground, #888); }
.field:focus-within > .lead { color: var(--orca-ring, #3b82f6); }
.ro {
  display: inline-flex; align-items: center; gap: 5px; height: 22px;
  padding: 0 9px; border-radius: 999px; font-weight: 600; font-size: 11px;
  background: color-mix(in srgb, #22c55e 14%, transparent); color: #4ade80;
}
html.light .ro { color: #15803d; }
.search { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 4px; max-width: 100%; margin-left: auto; }
.search .field { flex: 1 1 160px; }
.search .field.goto-field { flex: 0 1 120px; }
.search-actions { display: inline-flex; align-items: center; gap: 4px; }
.search .tog { width: 28px; padding: 0; }
.goto[aria-invalid="true"] { border-color: var(--orca-destructive, #c33); }
.count { min-width: 56px; text-align: right; color: var(--orca-muted-foreground, #aaa); font-variant-numeric: tabular-nums; font-size: 11px; }
.notice {
  display: flex; align-items: center; gap: 8px;
  padding: 6px 10px; font-size: 12px;
  background: color-mix(in srgb, #f59e0b 14%, transparent);
  border-bottom: 1px solid color-mix(in srgb, #f59e0b 35%, transparent);
}
.notice[hidden] { display: none; }
.view {
  flex: 1; overflow: auto; position: relative;
  font: 13px/${LINE_HEIGHT}px var(--orca-font-mono, ui-monospace, Consolas, monospace);
  scroll-padding-left: calc(var(--gutter) + 8px);
  tab-size: 4;
}
.inner { position: relative; }
.row { position: absolute; left: 0; right: 0; height: ${LINE_HEIGHT}px; display: flex; white-space: pre; }
/* Line highlights, strongest last: lines with a search hit, the line of the current hit, the selected
   (jumped-to or clicked) line. The gutter carries a colored bar so the line stands out while scrolling. */
.row.hit-line .code { background: rgba(234, 179, 8, .10); }
.row.hit-line .ln { color: #eab308; box-shadow: inset 3px 0 0 rgba(234, 179, 8, .55); }
.row.cur-line .code { background: rgba(249, 115, 22, .20); box-shadow: inset 0 1px 0 rgba(249, 115, 22, .45), inset 0 -1px 0 rgba(249, 115, 22, .45); }
.row.cur-line .ln { color: #fb923c; font-weight: 700; box-shadow: inset 3px 0 0 #f97316; background: color-mix(in srgb, #f97316 16%, var(--orca-background, #1e1e1e)); }
.row.selected .code { background: rgba(56, 189, 248, .20); box-shadow: inset 0 1px 0 rgba(56, 189, 248, .55), inset 0 -1px 0 rgba(56, 189, 248, .55); }
.row.selected .ln { color: #7dd3fc; font-weight: 700; box-shadow: inset 3px 0 0 #38bdf8; background: color-mix(in srgb, #38bdf8 18%, var(--orca-background, #1e1e1e)); }
/* A short pulse on the line just jumped to; a negative delay keeps it in step across re-renders. */
@keyframes lev-flash { from { background-color: rgba(250, 204, 21, .55); } to { background-color: transparent; } }
.row.flash::after { content: ''; position: absolute; inset: 0; pointer-events: none; animation: lev-flash 1.2s ease-out var(--flash-delay, 0ms) forwards; }
html.light .row.hit-line .code { background: rgba(234, 179, 8, .14); }
html.light .row.hit-line .ln { color: #a16207; box-shadow: inset 3px 0 0 #eab308; }
html.light .row.cur-line .code { background: rgba(249, 115, 22, .16); }
html.light .row.cur-line .ln { color: #c2410c; }
html.light .row.selected .code { background: rgba(14, 165, 233, .16); box-shadow: inset 0 1px 0 rgba(14, 165, 233, .5), inset 0 -1px 0 rgba(14, 165, 233, .5); }
html.light .row.selected .ln { color: #0369a1; }
/* Overview ruler on the right: where the hits (yellow), current hit (orange) and selected line (blue) are. */
.view-wrap { flex: 1; min-height: 0; position: relative; display: flex; }
.view-wrap .view { flex: 1; }
.view-wrap > [hidden], .bar [hidden], .bar label[hidden], .status > [hidden] { display: none; }
.markdown-mode { display: inline-flex; gap: 2px; }
.markdown-mode button { padding-inline: 8px; }
.markdown-pane { flex: 1; min-width: 0; overflow: auto; }
.html-preview { flex: 1; min-width: 0; width: 100%; border: 0; background: white; color-scheme: light; }
.binary-mode { display: inline-flex; gap: 2px; }
.binary-mode button { padding-inline: 8px; }
.binary-pane { flex: 1; min-width: 0; overflow: auto; outline: none; }
.binary-pane > [hidden] { display: none; }
.binary-image { box-sizing: border-box; min-height: 100%; display: flex; align-items: center; justify-content: center; padding: 16px; }
.binary-image img {
  max-width: 100%; max-height: calc(100vh - 140px); object-fit: contain; cursor: zoom-in; image-rendering: auto;
  background: repeating-conic-gradient(rgba(128, 128, 128, .22) 0 25%, transparent 0 50%) 0 0 / 16px 16px;
  box-shadow: 0 0 0 1px var(--orca-border, #333);
}
.binary-image.actual { display: block; }
.binary-image.actual img { max-width: none; max-height: none; cursor: zoom-out; }
.hexdump { padding: 8px 12px 16px; }
.hexdump pre {
  margin: 0; font: 13px/${LINE_HEIGHT}px var(--orca-font-mono, ui-monospace, Consolas, monospace);
  white-space: pre; user-select: text;
}
.hexdump .more { margin-top: 10px; }
.binary-note { padding: 4px 0 8px; color: var(--orca-muted-foreground, #aaa); }
.markdown-body {
  box-sizing: border-box; max-width: 78ch; margin-inline: auto;
  padding: clamp(14px, 4vw, 36px); font-size: 14px; line-height: 1.65; overflow-wrap: anywhere;
  --md-surface: color-mix(in srgb, currentColor 7%, transparent);
  --md-border: var(--orca-border, #666);
  --md-link: #82baff;
}
html.light .markdown-body { --md-link: #0759ac; }
.markdown-body > :first-child { margin-top: 0; }
.markdown-body h1, .markdown-body h2, .markdown-body h3,
.markdown-body h4, .markdown-body h5, .markdown-body h6 { margin: 1.5em 0 .45em; line-height: 1.25; }
.markdown-body h1 { font-size: 1.9em; }
.markdown-body h2 { font-size: 1.5em; }
.markdown-body h3 { font-size: 1.25em; }
.markdown-body h4, .markdown-body h5, .markdown-body h6 { font-size: 1em; }
.markdown-body h1, .markdown-body h2 { padding-bottom: .35em; border-bottom: 1px solid var(--md-border); }
.markdown-body p, .markdown-body ul, .markdown-body ol,
.markdown-body blockquote, .markdown-body pre, .markdown-body table { margin-block: 0 1em; }
.markdown-body ul, .markdown-body ol { padding-inline-start: 1.6em; }
.markdown-body li > ul, .markdown-body li > ol { margin-block: .2em; }
.markdown-body li + li { margin-top: .2em; }
.markdown-body a { color: var(--md-link); text-underline-offset: .16em; }
.markdown-body blockquote { margin-inline: 0; padding: .35em .9em; border-inline-start: 3px solid var(--md-border); }
.markdown-body blockquote > :last-child { margin-bottom: 0; }
.markdown-body code { font: .92em var(--orca-font-mono, ui-monospace, Consolas, monospace); }
.markdown-body :not(pre) > code { padding: .14em .35em; border-radius: 4px; background: var(--md-surface); }
.markdown-body pre { overflow: auto; padding: 11px 14px; border: 1px solid var(--md-border); border-radius: 6px; background: var(--md-surface); }
.markdown-body table { border-collapse: collapse; }
.markdown-body th, .markdown-body td { border: 1px solid var(--md-border); padding: .35em .65em; }
.markdown-body th, .markdown-body tr:nth-child(even) { background: var(--md-surface); }
.markdown-body hr { border: 0; border-top: 1px solid var(--md-border); margin-block: 1.5em; }
.markdown-body input[type="checkbox"] { width: auto; height: auto; margin: 0 .3em 0 0; vertical-align: middle; }
.ruler { position: absolute; top: 0; right: 0; bottom: 0; width: 8px; pointer-events: none; z-index: 3; }
.ruler i { position: absolute; left: 1px; right: 1px; height: 3px; border-radius: 1px; background: #eab308; opacity: .85; }
.ruler i.cur { background: #f97316; height: 4px; opacity: 1; left: 0; right: 0; }
.ruler i.sel { background: #38bdf8; height: 4px; opacity: 1; left: 0; right: 0; }
.ln {
  position: sticky; left: 0; z-index: 1; flex: 0 0 var(--gutter); box-sizing: border-box;
  padding-right: 10px; text-align: right; cursor: pointer; user-select: none;
  color: var(--orca-muted-foreground, #858585); background: var(--orca-background, #1e1e1e);
  border-right: 1px solid var(--orca-border, #333);
}
.ln:hover { color: var(--orca-foreground, #e6e6e6); }
.code { padding-left: 10px; flex: 1; }
.jump .code { cursor: pointer; }
.status {
  display: flex; flex-wrap: wrap; gap: 4px 14px; padding: 4px 10px;
  border-top: 1px solid var(--orca-border, #333); background: var(--orca-card, #252526);
  color: var(--orca-muted-foreground, #aaa); font-variant-numeric: tabular-nums;
}
.status .hex { font-family: var(--orca-font-mono, ui-monospace, monospace); color: var(--orca-foreground, #e6e6e6); white-space: pre-wrap; word-break: break-all; flex-basis: 100%; }
.status .hex:empty { display: none; }
mark.hit { background: rgba(234, 179, 8, .45); color: inherit; border-radius: 2px; box-shadow: 0 0 0 1px rgba(234, 179, 8, .6); }
mark.hit.current { background: #f97316; color: #fff; box-shadow: 0 0 0 2px rgba(249, 115, 22, .45); }
mark.hit.current * { color: inherit !important; }
html.light mark.hit { background: rgba(250, 204, 21, .55); }
::highlight(markdown-match) { background-color: rgba(234, 179, 8, .45); }
::highlight(markdown-current) { background-color: #f97316; color: #1e1e1e; }
.t-kw { color: #569cd6; } .t-type { color: #4ec9b0; } .t-str { color: #ce9178; }
.t-com { color: #6a9955; font-style: italic; } .t-num { color: #b5cea8; }
.t-sec { color: #c586c0; font-weight: 600; } .t-key { color: #9cdcfe; } .t-op { color: #d4d4d4; }
html.light .t-kw { color: #0000c0; } html.light .t-type { color: #267f99; } html.light .t-str { color: #a31515; }
html.light .t-com { color: #008000; } html.light .t-num { color: #098658; }
html.light .t-sec { color: #af00db; } html.light .t-key { color: #001080; } html.light .t-op { color: #333; }
.empty { padding: 24px; color: var(--orca-muted-foreground, #aaa); }
.convert-btn { font-weight: 500; }
.ctx-menu {
  position: fixed; z-index: 20; min-width: 180px; padding: 4px; display: grid;
  background: var(--orca-popover, #252526); color: var(--orca-popover-foreground, #e6e6e6);
  border: 1px solid var(--orca-border, #444); border-radius: 6px; box-shadow: 0 8px 24px rgba(0, 0, 0, .4);
}
.ctx-menu[hidden] { display: none; }
.ctx-menu button { height: 28px; border: 0; border-radius: 5px; background: none; justify-content: flex-start; padding: 0 10px; gap: 8px; }
.ctx-menu button:hover, .ctx-menu button:focus-visible { background: var(--orca-accent, #094771); color: var(--orca-accent-foreground, #fff); outline: none; }
.ctx-menu .hint { padding: 4px 10px 6px; font-size: 11px; color: var(--orca-muted-foreground, #aaa);
  border-bottom: 1px solid var(--orca-border, #3a3a3a); margin-bottom: 4px; }
.ctx-menu .ai { color: #c4b5fd; } html.light .ctx-menu .ai { color: #7c3aed; }
.ctx-menu button:hover .ai, .ctx-menu button:focus-visible .ai { color: inherit; }
.overlay {
  position: fixed; inset: 0; z-index: 10; display: flex; align-items: flex-start; justify-content: center;
  padding-top: 48px; background: rgba(0, 0, 0, .45);
}
.overlay[hidden] { display: none; }
.dialog {
  width: min(640px, calc(100vw - 32px)); max-height: calc(100vh - 80px); display: flex; flex-direction: column;
  background: var(--orca-popover, #252526); color: var(--orca-popover-foreground, #e6e6e6);
  border: 1px solid var(--orca-border, #444); border-radius: var(--orca-radius, 8px);
  box-shadow: 0 12px 40px rgba(0, 0, 0, .4);
}
.dialog h2 { display: flex; align-items: center; gap: 8px; margin: 0; padding: 14px 16px; font-size: 14px;
  border-bottom: 1px solid var(--orca-border, #444); }
.dialog .body { padding: 12px 16px; overflow: auto; display: grid; gap: 10px; }
.dialog .grid { display: grid; grid-template-columns: 120px 1fr; gap: 8px 12px; align-items: center; }
.dialog .grid > span { color: var(--orca-muted-foreground, #aaa); }
.dialog select { width: 100%; }
.dialog .summary { font-variant-numeric: tabular-nums; }
.dialog .ok { color: #22c55e; } html.light .dialog .ok { color: #15803d; }
.dialog .warn {
  padding: 6px 8px; border-radius: 4px;
  background: color-mix(in srgb, #eab308 16%, transparent); border: 1px solid color-mix(in srgb, #eab308 45%, transparent);
}
.dialog .error {
  padding: 6px 8px; border-radius: 4px;
  background: color-mix(in srgb, var(--orca-destructive, #c33) 18%, transparent);
  border: 1px solid color-mix(in srgb, var(--orca-destructive, #c33) 50%, transparent);
}
.dialog ul { margin: 4px 0 0; padding: 0; list-style: none; max-height: 140px; overflow: auto;
  font-family: var(--orca-font-mono, ui-monospace, monospace); }
.dialog li button { border: 0; background: none; height: auto; padding: 1px 0; text-align: left; width: 100%; }
.dialog li button:hover { text-decoration: underline; }
.dialog .note { color: var(--orca-muted-foreground, #aaa); font-size: 11px; }
.dialog footer { display: flex; justify-content: flex-end; align-items: center; gap: 8px; padding: 10px 16px;
  border-top: 1px solid var(--orca-border, #444); }
.dialog footer .result { margin-right: auto; color: var(--orca-muted-foreground, #aaa); }
.dialog footer button { height: 32px; padding: 0 14px; }
.primary { background: var(--orca-primary, #2563eb); color: var(--orca-primary-foreground, #fff); border-color: transparent; font-weight: 600; }
.primary:hover:not(:disabled) { filter: brightness(1.1); border-color: transparent; }
.primary:disabled { opacity: .5; cursor: not-allowed; }
/* Inline Git blame: a dim annotation after the code, brighter and clickable on the chosen line. */
.blame-btn { gap: 5px; }
.row .blame-inline {
  flex: 0 0 auto; align-self: center; margin-left: 2ch; padding: 0 6px; cursor: pointer;
  font: 11px var(--orca-font-sans, system-ui, sans-serif); color: var(--orca-muted-foreground, #8a8a8a);
  opacity: .72; white-space: pre; border-radius: 4px;
}
.row .blame-inline:hover { opacity: 1; background: color-mix(in srgb, var(--orca-foreground, #fff) 10%, transparent); color: var(--orca-foreground, #e6e6e6); }
.row.selected .blame-inline, .row.cur-line .blame-inline { opacity: .95; color: var(--orca-foreground, #cfe8ff); }
.blame-popup {
  position: fixed; z-index: 40; max-width: 420px; min-width: 240px;
  background: var(--orca-card, #252526); color: var(--orca-foreground, #e6e6e6);
  border: 1px solid var(--orca-border, #444); border-radius: 8px; padding: 10px 12px;
  box-shadow: 0 10px 30px rgba(0, 0, 0, .45); font-size: 12px;
}
.blame-popup[hidden] { display: none; }
.blame-popup .subject { font-weight: 600; margin-bottom: 4px; white-space: normal; }
.blame-popup .meta { color: var(--orca-muted-foreground, #aaa); margin: 2px 0; white-space: normal; word-break: break-word; }
.blame-popup .meta code { font-family: var(--orca-font-mono, ui-monospace, monospace); }
.blame-popup .acts { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.blame-popup .acts button { height: 26px; padding: 0 8px; font-size: 11px; }
.blame-modal {
  position: fixed; inset: 0; z-index: 50; display: flex; align-items: center; justify-content: center;
  background: rgba(0, 0, 0, .45); padding: 24px;
}
.blame-modal[hidden] { display: none; }
.blame-modal-box {
  display: flex; flex-direction: column; min-height: 0; width: min(900px, 100%); max-height: 100%;
  background: var(--orca-card, #252526); border: 1px solid var(--orca-border, #444); border-radius: 10px;
  box-shadow: 0 20px 60px rgba(0, 0, 0, .5); overflow: hidden;
}
.blame-modal-head { display: flex; align-items: center; gap: 8px; padding: 10px 12px; border-bottom: 1px solid var(--orca-border, #444); }
.blame-modal-head .blame-modal-title { font-weight: 600; flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.blame-modal pre {
  margin: 0; flex: 1; min-height: 0; overflow: auto; padding: 10px 12px;
  font: 12px/1.5 var(--orca-font-mono, ui-monospace, Consolas, monospace); white-space: pre;
}
.blame-modal .add { color: #4ade80; } .blame-modal .del { color: #f87171; } .blame-modal .hunk { color: #38bdf8; }
`
document.head.append(style)

// ---------------------------------------------------------------------------------------------
// DOM
// ---------------------------------------------------------------------------------------------
const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> & { className?: string } = {},
  ...children: Array<Node | string>
): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag)
  Object.assign(node, props)
  node.append(...children)
  return node
}

const encSelect = el('select', { title: 'Display encoding (the file is never re-encoded)' })
const langSelect = el('select', { title: 'Syntax highlighting' })
const query = el('input', { type: 'search', placeholder: 'Find in file', ariaLabel: 'Find in file', title: 'Find in file (Ctrl+F)', spellcheck: false })
/** Creates an icon toggle button (aria-pressed) that re-runs the search when clicked. */
const toggle = (name: IconName, title: string): HTMLButtonElement => {
  const b = el('button', { type: 'button', className: 'tog', title }, icon(name, 16))
  b.setAttribute('aria-label', title)
  b.setAttribute('aria-pressed', 'false')
  b.addEventListener('click', () => {
    b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') === 'true' ? 'false' : 'true')
    runSearch()
  })
  return b
}
const lineInput = el('input', {
  type: 'text',
  className: 'goto',
  inputMode: 'numeric',
  placeholder: 'Go to line',
  ariaLabel: 'Go to line',
  title: 'Go to line (Ctrl+G): 120, -1 = last line, +10 / -10 = relative to the selected line',
  spellcheck: false
})
const caseBtn = toggle('case-sensitive', 'Match case')
const wordBtn = toggle('whole-word', 'Whole word')
const regexBtn = toggle('regex', 'Regular expression')
const count = el('span', { className: 'count', role: 'status' })
const prevBtn = el('button', { type: 'button', className: 'icon-btn', title: 'Previous match (Shift+Enter)' }, icon('arrow-up', 15))
const nextBtn = el('button', { type: 'button', className: 'icon-btn', title: 'Next match (Enter / F3)' }, icon('arrow-down', 15))
const notice = el('div', { className: 'notice', hidden: true })
const inner = el('div', { className: 'inner' })
const view = el('div', { className: 'view', tabIndex: 0 }, inner)
const ruler = el('div', { className: 'ruler', ariaHidden: 'true' })
const markdownBody = el('article', { className: 'markdown-body' })
const markdownPane = el('div', {
  className: 'markdown-pane', hidden: true, tabIndex: 0, role: 'region', ariaLabel: 'Markdown preview'
}, markdownBody)
const htmlPreview = el('iframe', { className: 'html-preview', hidden: true, title: 'HTML preview' })
htmlPreview.setAttribute('sandbox', '')
htmlPreview.referrerPolicy = 'no-referrer'
const tablePreview = createTablePreview()
const binaryImg = el('img', { alt: '' })
const binaryImage = el('div', { className: 'binary-image', title: 'Click to switch between fit and actual size' }, binaryImg)
const hexNote = el('div', { className: 'binary-note' })
const hexPre = el('pre')
const hexMore = el('button', { type: 'button', className: 'more' })
const hexBox = el('div', { className: 'hexdump' }, hexNote, hexPre, hexMore)
const binaryPane = el('div', {
  className: 'binary-pane', hidden: true, tabIndex: 0, role: 'region', ariaLabel: 'File contents'
}, binaryImage, hexBox)
const viewWrap = el('div', { className: 'view-wrap' }, view, ruler, markdownPane, htmlPreview, binaryPane, tablePreview.element)
const imageBtn = el('button', { type: 'button', ariaPressed: 'true' }, 'Image')
const hexBtn = el('button', { type: 'button', ariaPressed: 'false' }, 'Hex')
const binaryMode = el('div', {
  className: 'binary-mode', hidden: true, role: 'group', ariaLabel: 'Binary view'
}, imageBtn, hexBtn)
const previewBtn = el('button', { type: 'button', ariaPressed: 'false' }, 'Preview')
const sourceBtn = el('button', { type: 'button', ariaPressed: 'true' }, 'Source')
const markdownMode = el('div', {
  className: 'markdown-mode', hidden: true, role: 'group', ariaLabel: 'Markdown view'
}, previewBtn, sourceBtn)
const langPick = el('label', { className: 'pick', title: 'Highlight' }, icon('braces', 15), langSelect)
const encPick = el('label', { className: 'pick', title: 'Encoding' }, icon('binary', 15), encSelect)
const status = el('div', { className: 'status' })
const hex = el('div', { className: 'hex' })
const convertBtn = el('button', {
  type: 'button',
  className: 'convert-btn',
  title: 'Convert the whole file to another encoding and save it as a new file (Ctrl+Shift+E)'
})
convertBtn.append(icon('replace', 14), 'Convert…')
/** Toggles inline Git blame; `blameAllBtn` (hidden until blame is on) extends it to every line. */
const blameBtn = el('button', {
  type: 'button',
  className: 'tog blame-btn',
  hidden: true,
  title: 'Inline Git blame: who last changed the selected line (Ctrl+Shift+B)'
}, icon('history', 15), 'Blame')
blameBtn.setAttribute('aria-pressed', 'false')
blameBtn.setAttribute('aria-label', 'Toggle inline Git blame')
const blameAllBtn = el('button', {
  type: 'button', className: 'tog', hidden: true, title: 'Blame every line, not just the selected one'
}, icon('list-collapse', 16))
blameAllBtn.setAttribute('aria-pressed', 'false')
blameAllBtn.setAttribute('aria-label', 'Blame every line')
/** An input with an icon drawn inside it on the left. */
const field = (name: IconName, input: HTMLInputElement, className = ''): HTMLLabelElement => {
  const f = el('label', { className: `field${className ? ` ${className}` : ''}` })
  f.append(icon(name, 14, 'lead'), input)
  return f
}
const searchBar = el(
  'div', { className: 'search', hidden: true }, field('text-cursor-input', lineInput, 'goto-field'),
  field('search', query), el('div', { className: 'search-actions' }, caseBtn, wordBtn, regexBtn, count, prevBtn, nextBtn)
)

/** Fills a select with options grouped under <optgroup> labels (Unicode, Japanese, Chinese, ...). */
function fillGrouped(select: HTMLSelectElement, items: ReadonlyArray<{ id: string; label: string; group: string }>): void {
  const groups = new Map<string, HTMLOptGroupElement>()
  for (const item of items) {
    let group = groups.get(item.group)
    if (!group) {
      group = el('optgroup', { label: item.group })
      groups.set(item.group, group)
      select.append(group)
    }
    group.append(el('option', { value: item.id, textContent: item.label }))
  }
}

fillGrouped(encSelect, ENCODINGS)
encSelect.prepend(el('option', { value: 'auto', textContent: 'Auto' }))
// prepend() does not move the selection: without this the select stays on UTF-8, the first
// option it had, and every Shift-JIS file opens as mojibake.
encSelect.value = 'auto'
langSelect.append(el('option', { value: 'auto', textContent: 'Auto' }))
fillGrouped(langSelect, LANGUAGES)

// Blame popup (commit details for one line) and the diff/history modal it can open.
const blamePopup = el('div', { className: 'blame-popup', hidden: true, role: 'dialog', ariaLabel: 'Blame details' })
const blameModalTitle = el('div', { className: 'blame-modal-title' })
const blameModalPre = el('pre', { tabIndex: 0 })
const blameModalClose = el('button', { type: 'button', className: 'icon-btn', title: 'Close (Esc)', ariaLabel: 'Close' }, icon('x', 16))
const blameModal = el(
  'div', { className: 'blame-modal', hidden: true, role: 'dialog', ariaLabel: 'Git history' },
  el('div', { className: 'blame-modal-box' },
    el('div', { className: 'blame-modal-head' }, blameModalTitle, blameModalClose),
    blameModalPre)
)

/** The whole viewer; the host page places it. */
export const viewerRoot = el(
    'div',
    { className: 'lev' },
    el(
      'div',
      { className: 'bar' },
      el('span', { className: 'ro', title: 'This viewer never writes to the file' }, icon('lock', 12), 'Read-only'),
      encPick,
      markdownMode,
      binaryMode,
      langPick,
      convertBtn,
      blameBtn,
      blameAllBtn,
      searchBar
    ),
    notice,
    viewWrap,
    status,
    blamePopup,
    blameModal
  )

// ---------------------------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------------------------
type ViewState = {
  bytes: Uint8Array
  fileType: string | undefined
  detection: Detection
  encoding: EncodingId
  language: Language
  text: string
  lines: string[]
  eol: LineEnding
  invalid: number
  states: Uint8Array
  matches: Match[]
  previewMatches: Range[]
  searchTruncated: boolean
  current: number
  selected: number | null
  byteRanges: Array<[number, number]> | null
  markdown: boolean
  html: boolean
  table: boolean
  tableLoaded: boolean
  previewFailed: boolean
}

let state: ViewState | null = null

// ---------------------------------------------------------------------------------------------
// Git blame
// ---------------------------------------------------------------------------------------------
type BlameData = { lines: BlameLine[]; webBase: string | null }
/** The host (panel) supplies blame for the current file and the text behind the popup's actions. */
export type BlameProviders = {
  blame: () => Promise<BlameData>
  commit: (hash: string) => Promise<string>
  history: (line: number) => Promise<string>
}
let blameProviders: BlameProviders | null = null
let blameData: BlameData | null = null
let blameError: string | null = null
let blameToken = 0

/** Wires the blame data source; null (no folder open) turns blame off and hides its button. */
export function setBlameProviders(providers: BlameProviders | null): void {
  blameProviders = providers
  blameBtn.hidden = !providers
  if (!providers) {
    blameBtn.setAttribute('aria-pressed', 'false')
    blameAllBtn.hidden = true
    blameData = null
    blameError = null
    blameToken++
    closeBlamePopup()
  }
}

/** Short, human relative time from a Unix-seconds timestamp ("3 days ago"). */
function relTime(sec: number): string {
  const diff = Math.max(0, Date.now() / 1000 - sec)
  const steps: Array<[number, string]> = [
    [31557600, 'year'], [2629800, 'month'], [604800, 'week'], [86400, 'day'], [3600, 'hour'], [60, 'minute']
  ]
  for (const [span, label] of steps) {
    if (diff >= span) {
      const n = Math.floor(diff / span)
      return `${n} ${label}${n === 1 ? '' : 's'} ago`
    }
  }
  return 'just now'
}

/** The inline annotation text for one line. */
function blameLabel(b: BlameLine): string {
  return b.uncommitted ? 'You · Uncommitted changes' : `${b.author || 'Unknown'} · ${relTime(b.time)}`
}

/** Minimal HTML escaping for text baked into row strings. */
const esc = (s: string): string =>
  s.replace(/[&<>"]/g, (c) => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : '&quot;'))

/** Fetches blame for the current file while the Blame toggle is on, guarding against stale results. */
async function loadBlame(): Promise<void> {
  if (!blameProviders || !pressed(blameBtn)) return
  const token = ++blameToken
  blameData = null
  blameError = null
  try {
    const data = await blameProviders.blame()
    if (token !== blameToken) return
    blameData = data
  } catch (err) {
    if (token !== blameToken) return
    blameError = err instanceof Error ? err.message : String(err)
  }
  if (pressed(blameBtn)) {
    render()
    updateStatus()
  }
}

blameBtn.addEventListener('click', () => {
  const on = !pressed(blameBtn)
  blameBtn.setAttribute('aria-pressed', String(on))
  blameAllBtn.hidden = !on
  closeBlamePopup()
  if (on) void loadBlame()
  else {
    blameData = null
    blameError = null
    blameToken++
    render()
    updateStatus()
  }
})
blameAllBtn.addEventListener('click', () => {
  blameAllBtn.setAttribute('aria-pressed', String(!pressed(blameAllBtn)))
  render()
})

/** Closes the per-line blame details popup. */
function closeBlamePopup(): void {
  blamePopup.hidden = true
  blamePopup.replaceChildren()
}

/** Shows a scrollable text modal (a commit's diff, or a line's history). */
function showBlameModal(title: string, text: string): void {
  blameModalTitle.textContent = title
  // Colorize unified-diff lines so adds/removes/hunks stand out.
  blameModalPre.replaceChildren(
    ...text.split('\n').map((line, i, all) => {
      const cls = /^\+(?!\+\+)/.test(line) ? 'add' : /^-(?!--)/.test(line) ? 'del' : /^@@/.test(line) ? 'hunk' : ''
      const span = el('span', cls ? { className: cls } : {}, line + (i < all.length - 1 ? '\n' : ''))
      return span
    })
  )
  blameModal.hidden = false
  blameModalPre.focus()
}
blameModalClose.addEventListener('click', () => { blameModal.hidden = true })
blameModal.addEventListener('click', (e) => { if (e.target === blameModal) blameModal.hidden = true })

/** Opens the details popup for one blamed line, anchored under the clicked annotation. */
function openBlamePopup(b: BlameLine, line: number, anchor: HTMLElement): void {
  closeBlamePopup()
  const short = b.hash.slice(0, 8)
  if (b.uncommitted) {
    blamePopup.append(
      el('div', { className: 'subject', textContent: 'Uncommitted changes' }),
      el('div', { className: 'meta', textContent: 'This line has not been committed yet.' })
    )
  } else {
    const when = b.time ? new Date(b.time * 1000).toLocaleString() : ''
    blamePopup.append(
      el('div', { className: 'subject', textContent: b.summary || '(no commit message)' }),
      el('div', { className: 'meta', textContent: `${b.author}${b.email ? ` <${b.email}>` : ''}` }),
      el('div', { className: 'meta', textContent: when }),
      (() => { const m = el('div', { className: 'meta' }); m.append('commit ', el('code', { textContent: short })); return m })()
    )
    const acts = el('div', { className: 'acts' })
    const copyHash = el('button', { type: 'button', title: 'Copy the full commit hash' }, icon('copy', 14), 'Copy hash')
    copyHash.addEventListener('click', () => void copyText(b.hash).then(() => { copyHash.lastChild!.textContent = 'Copied' }))
    const viewCommit = el('button', { type: 'button', title: 'Show this commit' }, icon('git-branch', 14), 'View commit')
    viewCommit.addEventListener('click', () => {
      if (!blameProviders) return
      viewCommit.disabled = true
      blameProviders.commit(b.hash)
        .then((text) => showBlameModal(`Commit ${short} — ${b.summary}`, text || '(no changes)'))
        .catch((err) => showBlameModal(`Commit ${short}`, String(err instanceof Error ? err.message : err)))
        .finally(() => { viewCommit.disabled = false })
      closeBlamePopup()
    })
    const lineHist = el('button', { type: 'button', title: 'History of this line' }, icon('clock', 14), 'Line history')
    lineHist.addEventListener('click', () => {
      if (!blameProviders) return
      lineHist.disabled = true
      blameProviders.history(line + 1)
        .then((text) => showBlameModal(`History of line ${line + 1}`, text || '(no history)'))
        .catch((err) => showBlameModal(`History of line ${line + 1}`, String(err instanceof Error ? err.message : err)))
        .finally(() => { lineHist.disabled = false })
      closeBlamePopup()
    })
    acts.append(copyHash, viewCommit, lineHist)
    if (blameData?.webBase) {
      const link = `${blameData.webBase}${b.hash}`
      const copyLink = el('button', { type: 'button', title: link }, icon('link', 14), 'Copy link')
      copyLink.addEventListener('click', () => void copyText(link).then(() => { copyLink.lastChild!.textContent = 'Copied' }))
      acts.append(copyLink)
    }
    blamePopup.append(acts)
  }
  // Position under the annotation, kept inside the viewport.
  blamePopup.hidden = false
  const rect = anchor.getBoundingClientRect()
  const pop = blamePopup.getBoundingClientRect()
  let left = rect.left
  if (left + pop.width > window.innerWidth - 8) left = Math.max(8, window.innerWidth - 8 - pop.width)
  let top = rect.bottom + 4
  if (top + pop.height > window.innerHeight - 8) top = Math.max(8, rect.top - 4 - pop.height)
  blamePopup.style.left = `${left}px`
  blamePopup.style.top = `${top}px`
}

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return
  if (!blameModal.hidden) blameModal.hidden = true
  else if (!blamePopup.hidden) closeBlamePopup()
})
document.addEventListener('click', (e) => {
  const t = e.target as HTMLElement
  if (!blamePopup.hidden && !blamePopup.contains(t) && !t.closest('.blame-inline')) closeBlamePopup()
}, true)

/** True when blame annotations should be drawn, with data ready. */
const blameShown = (): boolean => pressed(blameBtn) && blameData !== null

/** True when a toggle button is switched on. */
const pressed = (b: HTMLButtonElement): boolean => b.getAttribute('aria-pressed') === 'true'
/** Reads the case / whole word / regex toggles into search options. */
const searchOptions = (): SearchOptions => ({
  caseSensitive: pressed(caseBtn),
  wholeWord: pressed(wordBtn),
  regex: pressed(regexBtn)
})

/** Display columns of a line: tabs to the next stop of 4, CJK and full-width forms count 2. */
function columns(line: string): number {
  let cols = 0
  for (const ch of line) {
    const c = ch.codePointAt(0) ?? 0
    if (c === 9) cols += 4 - (cols % 4)
    else if (c >= 0x1100 && !(c >= 0xff61 && c <= 0xff9f)) cols += 2
    else cols += 1
  }
  return cols
}

/** Human readable size: B, KB or MB. */
function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(2)} MB`
}

// ---------------------------------------------------------------------------------------------
// Load / decode
// ---------------------------------------------------------------------------------------------
/** File bytes from the host document, whichever form it arrived in. */
function bytesOf(content: { kind: 'text'; text: string } | { kind: 'bytes'; bytes: ArrayBuffer }): Uint8Array {
  // The manifest asks for bytes; a text document can only come from an older host, so fall back.
  return content.kind === 'bytes' ? new Uint8Array(content.bytes) : new TextEncoder().encode(content.text)
}

/** Starts showing a new file: detects the encoding and language (unless the user picked them), resets the view state, then decodes. */
function load(bytes: Uint8Array, fileType: string | undefined, preview: boolean): void {
  const detection = detectEncoding(bytes)
  const encoding = encSelect.value === 'auto' ? detection.encoding : (encSelect.value as EncodingId)
  const language = langSelect.value === 'auto' ? languageForFileType(fileType) : (langSelect.value as Language)
  const previousSelected = state?.selected ?? null
  state = {
    bytes,
    fileType,
    detection,
    encoding,
    language,
    text: '',
    lines: [],
    eol: 'None',
    invalid: 0,
    states: new Uint8Array(0),
    matches: [],
    previewMatches: [],
    searchTruncated: false,
    current: -1,
    selected: previousSelected,
    byteRanges: null,
    markdown: languageForFileType(fileType) === 'markdown',
    html: /^(?:html?|xhtml)$/i.test(fileType ?? ''),
    table: /^(?:csv|tsv|tab|psv)$/i.test(fileType ?? ''),
    tableLoaded: false,
    previewFailed: false
  }
  encSelect.options[0].textContent = `Auto (${encodingLabel(detection.encoding)})`
  langSelect.options[0].textContent = `Auto (${LANGUAGES.find((l) => l.id === languageForFileType(fileType))?.label})`
  redecode(preview)
}

/** Decodes the bytes again with the current encoding and rebuilds lines, sizes, search and status. Called after a new file or an encoding change. */
function redecode(preview = previewOpen()): void {
  if (!state) return
  const decoded = decode(state.bytes, state.encoding)
  const { lines, eol } = splitLines(decoded.text)
  state.text = decoded.text
  state.lines = lines
  state.eol = eol
  state.invalid = decoded.invalid
  state.byteRanges = null
  state.previewFailed = false
  markdownBody.replaceChildren()
  htmlPreview.removeAttribute('srcdoc')
  tablePreview.clear()
  state.tableLoaded = false
  if (state.selected !== null && state.selected >= lines.length) state.selected = null
  state.states = lineStates(lines, state.language)
  let maxCols = 0
  for (const line of lines) maxCols = Math.max(maxCols, columns(line))
  const digits = String(lines.length).length
  view.style.setProperty('--gutter', `${digits + 3}ch`)
  inner.style.height = `${lines.length * LINE_HEIGHT}px`
  inner.style.minWidth = `calc(${digits + 3}ch + ${maxCols}ch + 24px)`
  setPreview(preview)
  runSearch(false)
  updateNotice()
  updateStatus()
  if (!overlay.hidden) recompute()
}

/** Recomputes the per-line highlight states after a language change and redraws. */
function rehighlight(): void {
  if (!state) return
  state.states = lineStates(state.lines, state.language)
  render()
}

function previewOpen(): boolean {
  return !markdownPane.hidden || !htmlPreview.hidden || !tablePreview.element.hidden
}

/** Builds a document preview when it is first opened. */
function setPreview(active: boolean): void {
  const available = state && ((state.markdown && state.bytes.length <= MAX_PREVIEW_BYTES) ||
    (state.html && state.bytes.length <= MAX_HTML_PREVIEW_BYTES) ||
    (state.table && state.bytes.length <= MAX_TABLE_PREVIEW_BYTES))
  if (state && active && available) {
    try {
      if (state.html && !htmlPreview.hasAttribute('srcdoc')) htmlPreview.srcdoc = buildHtmlPreview(state.text)
      if (state.table && !state.tableLoaded) {
        state.tableLoaded = true
        const type = state.fileType?.toLowerCase()
        const delimiter = type === 'tsv' || type === 'tab' ? '\t' : type === 'psv' ? '|' : undefined
        void tablePreview.load({ text: state.text, delimiter })
      }
      if (state.markdown && markdownBody.childNodes.length === 0) {
        markdownBody.innerHTML = renderMarkdown(state.text) || '<p class="empty">Empty file</p>'
      }
      state.previewFailed = false
    } catch {
      state.previewFailed = true
    }
  }
  const visible = Boolean(active && available && !state?.previewFailed)
  markdownMode.hidden = !available
  markdownMode.setAttribute('aria-label', state?.table ? 'Table view' : state?.html ? 'HTML view' : 'Markdown view')
  previewBtn.textContent = state?.table ? 'Table' : 'Preview'
  previewBtn.setAttribute('aria-pressed', String(visible))
  sourceBtn.setAttribute('aria-pressed', String(!visible))
  markdownPane.hidden = !visible || !state?.markdown
  htmlPreview.hidden = !visible || !state?.html
  tablePreview.element.hidden = !visible || !state?.table
  view.hidden = ruler.hidden = langPick.hidden = hex.hidden = visible
  searchBar.hidden = !state || !htmlPreview.hidden || !tablePreview.element.hidden
}

previewBtn.addEventListener('click', () => {
  if (previewOpen()) return
  setPreview(true)
  runSearch()
  updateNotice()
})
sourceBtn.addEventListener('click', () => {
  if (!previewOpen()) return
  setPreview(false)
  runSearch()
})
markdownBody.addEventListener('click', (event) => {
  const link = event.target instanceof Element ? event.target.closest('a') : null
  if (!link) return
  event.preventDefault()
  void orca.shell?.openExternal(link.href).catch(() => {})
})

// ---------------------------------------------------------------------------------------------
// Render (virtualized: only the rows in view exist in the DOM)
// ---------------------------------------------------------------------------------------------
let frame = 0
/** Coalesces render requests into one per animation frame. */
const scheduleRender = (): void => {
  if (!frame) frame = requestAnimationFrame(() => ((frame = 0), render()))
}

/** Index of the first match on or after `line`. */
function firstMatchAtOrAfter(matches: readonly Match[], line: number): number {
  let lo = 0
  let hi = matches.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (matches[mid].line < line) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** Draws only the visible rows (plus overscan) as absolutely positioned divs, with highlight tokens, search marks and the selected / flashing line. */
function render(): void {
  if (!state || view.hidden) return
  const { lines, matches, current, language, states, selected } = state
  if (lines.length === 1 && lines[0] === '') {
    inner.innerHTML = '<div class="empty">Empty file</div>'
    return
  }
  const first = Math.max(0, Math.floor(view.scrollTop / LINE_HEIGHT) - OVERSCAN)
  const last = Math.min(lines.length, Math.ceil((view.scrollTop + view.clientHeight) / LINE_HEIGHT) + OVERSCAN)
  let mi = firstMatchAtOrAfter(matches, first)
  const curLine = current >= 0 ? matches[current].line : -1
  const flashAge = performance.now() - flash.at
  const flashing = flash.line >= 0 && flashAge < FLASH_MS
  const blameOn = blameShown()
  const blameEvery = blameOn && pressed(blameAllBtn)
  let html = ''
  for (let i = first; i < last; i++) {
    const marks: Mark[] = []
    const hasHit = mi < matches.length && matches[mi].line === i
    while (mi < matches.length && matches[mi].line === i) {
      marks.push({ start: matches[mi].start, end: matches[mi].end, current: mi === current })
      mi++
    }
    const tokens = tokenizeLine(lines[i], language, states[i])
    const bl = blameOn && (blameEvery || selected === i) ? blameData!.lines[i] : undefined
    html +=
      `<div class="row${hasHit ? ' hit-line' : ''}${curLine === i ? ' cur-line' : ''}${selected === i ? ' selected' : ''}` +
      `${flashing && flash.line === i ? ' flash' : ''}" style="top:${i * LINE_HEIGHT}px` +
      `${flashing && flash.line === i ? `;--flash-delay:-${Math.round(flashAge)}ms` : ''}" data-line="${i}">` +
      `<span class="ln">${i + 1}</span><span class="code">${renderLine(lines[i], tokens, marks)}</span>` +
      `${bl ? `<span class="blame-inline" data-bl="${i}" title="Click for commit details">${esc(blameLabel(bl))}</span>` : ''}</div>`
  }
  inner.innerHTML = html
  drawRuler()
}

// ---------------------------------------------------------------------------------------------
// Jump pulse and overview ruler
// ---------------------------------------------------------------------------------------------
const FLASH_MS = 1200
const flash = { line: -1, at: 0 }

/** Pulse a line once (after a jump, or when stepping to the next hit). */
function pulse(line: number): void {
  flash.line = line
  flash.at = performance.now()
}

/** At most this many ticks: a big file with many hits still draws quickly. */
const MAX_TICKS = 2000
let rulerKey = ''

/** Draws the overview ruler beside the scrollbar with ticks for matches, the current match and the marked line. Skipped when nothing changed or the file fits in the view. */
function drawRuler(): void {
  if (!state) return
  const { lines, matches, current, selected } = state
  const n = Math.max(1, lines.length)
  const key = `${n}|${matches.length}|${current}|${selected}|${view.clientHeight}`
  if (key === rulerKey) return
  rulerKey = key
  // Only a file taller than the view needs a map of where things are.
  if (n * LINE_HEIGHT <= view.clientHeight) {
    ruler.replaceChildren()
    return
  }
  const height = view.clientHeight
  const ticks: string[] = []
  const seen = new Set<number>()
  const step = Math.max(1, Math.ceil(matches.length / MAX_TICKS))
  for (let k = 0; k < matches.length; k += step) {
    const y = Math.floor((matches[k].line / n) * (height - 3))
    if (seen.has(y)) continue
    seen.add(y)
    ticks.push(`<i style="top:${y}px"></i>`)
  }
  if (current >= 0) ticks.push(`<i class="cur" style="top:${Math.floor((matches[current].line / n) * (height - 4))}px"></i>`)
  if (selected !== null) ticks.push(`<i class="sel" style="top:${Math.floor((selected / n) * (height - 4))}px"></i>`)
  ruler.innerHTML = ticks.join('')
}

view.addEventListener('scroll', scheduleRender, { passive: true })
new ResizeObserver(scheduleRender).observe(view)

// ---------------------------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------------------------
let searchTimer: ReturnType<typeof setTimeout> | undefined

/** Runs the search in the source or the Markdown preview, resets the current hit and then reveals it. `reveal` false keeps the scroll position. */
function runSearch(reveal = true): void {
  clearTimeout(searchTimer)
  searchTimer = undefined
  if (!state) return
  const options = searchOptions()
  const result = markdownPane.hidden
    ? { mode: 'source' as const, ...findMatches(state.lines, query.value, options) }
    : { mode: 'preview' as const, ...findMarkdownMatches(markdownBody, query.value, options) }
  state.matches = result.mode === 'source' ? result.matches : []
  state.previewMatches = result.mode === 'preview' ? result.matches : []
  state.searchTruncated = result.truncated
  state.current = -1
  clearPreviewHighlights()
  if (state.previewMatches.length > 0 && globalThis.CSS?.highlights) {
    CSS.highlights.set('markdown-match', new Highlight(...state.previewMatches))
  }
  if (result.error) {
    count.textContent = 'invalid regex'
    count.title = result.error
  } else {
    count.title = ''
    if (state.previewMatches.length > 0) {
      state.current = 0
    } else if (state.matches.length > 0) {
      // Start from the first match at or below the top of the view.
      const top = Math.floor(view.scrollTop / LINE_HEIGHT)
      const idx = firstMatchAtOrAfter(state.matches, top)
      state.current = idx < state.matches.length ? idx : 0
    }
    updateCount()
  }
  if (!markdownPane.hidden || (reveal && state.current >= 0)) revealCurrent(reveal)
  else render()
}

/** Removes the match highlights from the Markdown preview. */
function clearPreviewHighlights(): void {
  globalThis.CSS?.highlights?.delete('markdown-match')
  globalThis.CSS?.highlights?.delete('markdown-current')
}

/** Updates the "n/total" counter next to the search box ("+" when the match list was truncated). */
function updateCount(): void {
  if (!state) return
  const n = state.matches.length + state.previewMatches.length
  if (query.value === '') count.textContent = ''
  else if (n === 0) count.textContent = 'No results'
  else count.textContent = `${state.current + 1}/${n}${state.searchTruncated ? '+' : ''}`
}

/** Moves to the next (+1) or previous (-1) match, wrapping around. If a search is still pending it runs it first. */
function step(delta: number): void {
  if (searchTimer !== undefined) {
    runSearch()
    return
  }
  if (!state) return
  const n = state.matches.length + state.previewMatches.length
  if (n === 0) return
  state.current = (state.current + delta + n) % n
  if (markdownPane.hidden) pulse(state.matches[state.current].line)
  updateCount()
  revealCurrent()
}

/** Scrolls the current match into view and highlights it, in the preview or in the source. `scroll` false only updates the highlight. */
function revealCurrent(scroll = true): void {
  if (!state || state.current < 0) return
  if (!markdownPane.hidden) {
    const range = state.previewMatches[state.current]
    if (globalThis.CSS?.highlights) {
      const highlight = new Highlight(range)
      highlight.priority = 1
      CSS.highlights.set('markdown-current', highlight)
    }
    if (scroll) {
      const pre = range.startContainer.parentElement?.closest('pre')
      const bounds = range.getBoundingClientRect()
      if (pre) {
        const box = pre.getBoundingClientRect()
        if (bounds.left < box.left || bounds.right > box.left + pre.clientWidth) {
          pre.scrollLeft += bounds.left - box.left - pre.clientWidth / 3
        }
      }
      const pane = markdownPane.getBoundingClientRect()
      if (bounds.top < pane.top || bounds.bottom > pane.top + markdownPane.clientHeight) {
        markdownPane.scrollTop += bounds.top - pane.top - markdownPane.clientHeight / 3
      }
    }
    return
  }
  const m = state.matches[state.current]
  const top = m.line * LINE_HEIGHT
  if (top < view.scrollTop || top + LINE_HEIGHT > view.scrollTop + view.clientHeight) {
    view.scrollTop = Math.max(0, top - view.clientHeight / 3)
  }
  render()
  inner.querySelector('mark.current')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

query.addEventListener('input', () => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => runSearch(), 150)
})
query.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault()
    step(e.shiftKey ? -1 : 1)
  } else if (e.key === 'Escape') {
    const visiblePane = markdownPane.hidden ? view : markdownPane
    visiblePane.focus()
  }
})
lineInput.addEventListener('input', () => lineInput.removeAttribute('aria-invalid'))
lineInput.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    e.preventDefault()
    e.stopPropagation()
    lineInput.removeAttribute('aria-invalid')
    const visiblePane = markdownPane.hidden ? view : markdownPane
    visiblePane.focus()
  } else if (e.key === 'Enter') {
    e.preventDefault()
    if (!state) return
    const index = parseLineTarget(lineInput.value, state.lines.length, state.selected)
    if (index === null) {
      lineInput.setAttribute('aria-invalid', 'true')
      return
    }
    lineInput.removeAttribute('aria-invalid')
    jumpToLine(index)
    view.focus()
  }
})
prevBtn.addEventListener('click', () => step(-1))
nextBtn.addEventListener('click', () => step(1))

document.addEventListener('keydown', (e) => {
  const mod = e.ctrlKey || e.metaKey
  if (!overlay.hidden) {
    if (e.key === 'Escape') {
      e.preventDefault()
      closeDialog()
    }
    return
  }
  if (!state) return
  if (mod && e.shiftKey && e.key.toLowerCase() === 'e') {
    e.preventDefault()
    openDialog()
  } else if (mod && e.shiftKey && e.key.toLowerCase() === 'b') {
    if (blameBtn.hidden) return
    e.preventDefault()
    blameBtn.click()
  } else if (mod && !e.shiftKey && e.key.toLowerCase() === 'g') {
    e.preventDefault()
    lineInput.focus()
    lineInput.select()
  } else if (mod && e.key.toLowerCase() === 'f') {
    e.preventDefault()
    query.focus()
    query.select()
  } else if (e.key === 'F3') {
    e.preventDefault()
    step(e.shiftKey ? -1 : 1)
  }
})

// ---------------------------------------------------------------------------------------------
// Raw bytes of a line: click its number
// ---------------------------------------------------------------------------------------------
inner.addEventListener('click', (e) => {
  const target = e.target as HTMLElement
  const blameSpan = target.closest<HTMLElement>('.blame-inline')
  if (blameSpan && blameData) {
    e.stopPropagation()
    const i = Number(blameSpan.dataset.bl)
    const entry = blameData.lines[i]
    if (entry) openBlamePopup(entry, i, blameSpan)
    return
  }
  if (!state || !target.classList.contains('ln')) return
  const line = Number(target.parentElement?.dataset.line)
  state.selected = state.selected === line ? null : line
  render()
  updateStatus()
})

// ---------------------------------------------------------------------------------------------
// Right-click: ask an AI agent about the selected text, or the line under the pointer
// ---------------------------------------------------------------------------------------------
/** What the user pointed at: 0-based inclusive line range and its exact text. */
export type CodeContext = {
  startLine: number
  endLine: number
  text: string
  /** True when the text is a selection; false when it is the whole line under the pointer. */
  selection: boolean
  fileName: string | null
  encoding: string
  language: string
}

let askHandler: ((context: CodeContext) => void) | null = null

// ---------------------------------------------------------------------------------------------
// Ctrl/Cmd+click on a name: the host looks up where it is declared (go to definition)
// ---------------------------------------------------------------------------------------------
export type DefineRequest = { name: string; line: number; x: number; y: number }
let defineHandler: ((request: DefineRequest) => void) | null = null
/** Registers the handler for Ctrl/Cmd+click on a name; null removes it. */
export function onDefine(handler: ((request: DefineRequest) => void) | null): void {
  defineHandler = handler
}
/** 0-based line to show next to the clicked one, e.g. after a jump (clamped to the file). */
export function goToLine(index: number): void {
  if (state) jumpToLine(Math.max(0, Math.min(state.lines.length - 1, index)))
}
/** The line the user is on: the marked one, else the first line in view. */
export function currentLine(): number {
  if (!state) return 0
  return state.selected ?? Math.max(0, Math.floor(view.scrollTop / LINE_HEIGHT))
}
/** The offset in the line's text that a click landed on. */
function offsetInCode(code: HTMLElement, x: number, y: number): number | null {
  const doc = document as Document & {
    caretRangeFromPoint?: (x: number, y: number) => Range | null
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null
  }
  let node: Node | null = null
  let offset = 0
  const range = doc.caretRangeFromPoint?.(x, y)
  if (range) {
    node = range.startContainer
    offset = range.startOffset
  } else {
    const pos = doc.caretPositionFromPoint?.(x, y)
    if (pos) {
      node = pos.offsetNode
      offset = pos.offset
    }
  }
  if (!node || !code.contains(node)) return null
  const before = document.createRange()
  before.selectNodeContents(code)
  before.setEnd(node, offset)
  return before.toString().length
}
view.addEventListener('click', (e) => {
  if (!(e.ctrlKey || e.metaKey) || !defineHandler || !state) return
  const code = (e.target as HTMLElement).closest<HTMLElement>('.code')
  const row = code && rowOf(code)
  if (!code || !row) return
  const line = Number(row.dataset.line)
  const at = offsetInCode(code, e.clientX, e.clientY)
  if (at === null) return
  const text = state.lines[line] ?? ''
  for (const m of text.matchAll(/[A-Za-z_$][\w$]*/g)) {
    if (m.index! <= at && at <= m.index! + m[0].length) {
      e.preventDefault()
      window.getSelection()?.removeAllRanges()
      defineHandler({ name: m[0], line, x: e.clientX, y: e.clientY })
      return
    }
  }
})
// While Ctrl is held the code shows a pointer, so it is clear that a click will jump.
const setJumpCursor = (on: boolean): void => {
  view.classList.toggle('jump', on)
}
window.addEventListener('keydown', (e) => (e.key === 'Control' || e.key === 'Meta') && setJumpCursor(true))
window.addEventListener('keyup', (e) => (e.key === 'Control' || e.key === 'Meta') && setJumpCursor(false))
window.addEventListener('blur', () => setJumpCursor(false))
/** Writes text to the clipboard; the host page can replace it (sandboxed frames refuse the API). */
let copyText: (text: string) => Promise<void> = (text) => navigator.clipboard.writeText(text)
/** Replaces the clipboard writer, for hosts where the frame cannot use the clipboard API. */
export function setClipboardWriter(writer: (text: string) => Promise<void>): void {
  copyText = writer
}
/** Lets the host page offer "Ask AI…" in the right-click menu; null removes the entry. */
export function onAsk(handler: ((context: CodeContext) => void) | null): void {
  askHandler = handler
}

/** Offset of a DOM boundary inside a row's code text (marks and tokens are only wrappers). */
function codeOffset(code: Element, node: Node, offset: number): number {
  const range = document.createRange()
  range.setStart(code, 0)
  range.setEnd(node, offset)
  return range.toString().length
}

/** The viewer row that contains `node`, or null when it is outside the code area. */
function rowOf(node: Node | null): HTMLElement | null {
  const elNode = node instanceof Element ? node : node?.parentElement ?? null
  const row = elNode?.closest('.row') as HTMLElement | null
  return row && inner.contains(row) ? row : null
}

/** The current selection mapped back to the decoded lines, or null when nothing is selected here. */
function selectionContext(): { startLine: number; endLine: number; text: string } | null {
  const sel = window.getSelection()
  if (!state || !sel || sel.rangeCount === 0 || sel.isCollapsed) return null
  const range = sel.getRangeAt(0)
  const startRow = rowOf(range.startContainer)
  const endRow = rowOf(range.endContainer)
  if (!startRow || !endRow) return null
  const startCode = startRow.querySelector('.code')
  const endCode = endRow.querySelector('.code')
  const a = Number(startRow.dataset.line)
  const b = Number(endRow.dataset.line)
  const startCol = startCode?.contains(range.startContainer) ? codeOffset(startCode, range.startContainer, range.startOffset) : 0
  const endCol = endCode?.contains(range.endContainer)
    ? codeOffset(endCode, range.endContainer, range.endOffset)
    : state.lines[b].length
  const parts = state.lines.slice(a, b + 1)
  if (parts.length === 0) return null
  parts[parts.length - 1] = parts[parts.length - 1].slice(0, endCol)
  parts[0] = parts[0].slice(startCol)
  const text = parts.join('\n')
  return text.trim() ? { startLine: a, endLine: b, text } : null
}

const askItem = el('button', { type: 'button' }, icon('sparkles', 15, 'ai'), 'Ask AI…')
const copyItem = el('button', { type: 'button' }, icon('copy', 15), 'Copy')
const menuHint = el('div', { className: 'hint' })
const ctxMenu = el('div', { className: 'ctx-menu', hidden: true }, menuHint, askItem, copyItem)
ctxMenu.setAttribute('role', 'menu')
document.body.append(ctxMenu)
let pending: CodeContext | null = null

/** Hides the right-click menu. */
function closeMenu(): void {
  ctxMenu.hidden = true
}

view.addEventListener('contextmenu', (e) => {
  if (!state) return
  const picked = selectionContext()
  let context: { startLine: number; endLine: number; text: string } | null = picked
  if (!context) {
    const row = rowOf(e.target as Node)
    if (!row) return
    const line = Number(row.dataset.line)
    context = { startLine: line, endLine: line, text: state.lines[line] }
    state.selected = line
    render()
    updateStatus()
  }
  e.preventDefault()
  pending = {
    ...context,
    selection: picked !== null,
    fileName: currentName,
    encoding: encodingLabel(state.encoding),
    language: state.language
  }
  menuHint.textContent =
    context.startLine === context.endLine ? `Line ${context.startLine + 1}` : `Lines ${context.startLine + 1}–${context.endLine + 1}`
  askItem.hidden = askHandler === null
  ctxMenu.hidden = false
  // Keep the menu inside the window.
  const { innerWidth, innerHeight } = window
  const rect = ctxMenu.getBoundingClientRect()
  ctxMenu.style.left = `${Math.min(e.clientX, innerWidth - rect.width - 4)}px`
  ctxMenu.style.top = `${Math.min(e.clientY, innerHeight - rect.height - 4)}px`
  ;(askItem.hidden ? copyItem : askItem).focus()
})
askItem.addEventListener('click', () => {
  closeMenu()
  if (pending && askHandler) askHandler(pending)
})
copyItem.addEventListener('click', () => {
  closeMenu()
  if (pending) void copyText(pending.text).catch(() => undefined)
})
document.addEventListener('mousedown', (e) => {
  if (!ctxMenu.hidden && !ctxMenu.contains(e.target as Node)) closeMenu()
})
ctxMenu.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    e.preventDefault()
    closeMenu()
    view.focus()
  }
})
view.addEventListener('scroll', closeMenu, { passive: true })

// ---------------------------------------------------------------------------------------------
// Status + notices
// ---------------------------------------------------------------------------------------------
/** Shows the warning line above the text (preview failed, large Markdown file, undecodable characters, uncertain detection), or hides it. */
function updateNotice(): void {
  if (!state) return
  const { invalid, encoding, detection } = state
  const parts: string[] = []
  if (state.previewFailed) parts.push(`Could not render the ${state.html ? 'HTML' : 'Markdown'} preview. Showing source.`)
  if (state.markdown && state.bytes.length > MAX_PREVIEW_BYTES) {
    parts.push('Markdown files over 1 MiB open in Source view.')
  }
  if (state.html && state.bytes.length > MAX_HTML_PREVIEW_BYTES) {
    parts.push('HTML files over 8 MiB open in Source view.')
  }
  if (state.table && state.bytes.length > MAX_TABLE_PREVIEW_BYTES) {
    parts.push('Delimited files over 8 MiB open in Source view.')
  }
  if (invalid > 0) {
    parts.push(`${invalid} character(s) cannot be decoded as ${encodingLabel(encoding)} and show as �. Try another encoding.`)
  }
  if (encSelect.value === 'auto' && detection.confidence === 'low') {
    parts.push('Encoding detection is uncertain for this file.')
  }
  notice.textContent = parts.join(' ')
  notice.hidden = parts.length === 0
}

/** Rebuilds the status line: detected and shown encoding, line count, EOL, size and the raw bytes of the marked line. */
function updateStatus(): void {
  if (!state) return
  const { detection, lines, eol, bytes, invalid, selected } = state
  const items = [
    `Detected: ${encodingLabel(detection.encoding)} (${detection.reason}, ${detection.confidence})`,
    detection.bom ? 'BOM' : '',
    detection.cp932Extensions > 0 ? `CP932-only chars: ${detection.cp932Extensions}` : '',
    `Shown as: ${encodingLabel(state.encoding)}`,
    `${lines.length.toLocaleString()} lines`,
    `EOL: ${eol}`,
    formatBytes(bytes.length),
    invalid > 0 ? `Invalid: ${invalid}` : '',
    pressed(blameBtn) && blameError ? `Blame unavailable: ${blameError}` : ''
  ].filter(Boolean)
  status.replaceChildren(...items.map((t) => el('span', { textContent: t })), hex)
  if (selected !== null) {
    state.byteRanges ??= lineByteRanges(bytes, state.encoding)
    const range = state.byteRanges[selected]
    hex.textContent = range
      ? `Line ${selected + 1} · bytes ${range[0]}–${range[1]} (${range[1] - range[0]} B): ${hexOf(bytes, range[0], range[1])}`
      : ''
  } else {
    hex.textContent = ''
  }
}

encSelect.addEventListener('change', () => {
  if (!state) return
  state.encoding = encSelect.value === 'auto' ? state.detection.encoding : (encSelect.value as EncodingId)
  redecode()
})
langSelect.addEventListener('change', () => {
  if (!state) return
  state.language = langSelect.value === 'auto' ? languageForFileType(state.fileType) : (langSelect.value as Language)
  rehighlight()
})

// ---------------------------------------------------------------------------------------------
// Whole-file conversion. The open file is never written: the converted bytes go to a NEW file
// through Orca's save dialog (`orca.files.saveAs`, which only runs on a click).
// ---------------------------------------------------------------------------------------------
const targetSelect = el('select', { title: 'Encoding of the new file' })
fillGrouped(targetSelect, TARGETS)
const eolSelect = el('select', { title: 'Line endings of the new file' })
for (const m of EOL_MODES) eolSelect.append(el('option', { value: m.id, textContent: m.label }))
const fromLabel = el('strong')
const summary = el('div', { className: 'summary' })
const findings = el('div', { className: 'findings' })
const replaceBox = el('input', { type: 'checkbox' })
const replaceRow = el('label', {}, replaceBox, ' Write them as "?" and save anyway')
const saveBtn = el('button', { type: 'button', className: 'primary', textContent: 'Save as new file…' })
const closeBtn = el('button', { type: 'button', textContent: 'Close' })
const saveResult = el('span', { className: 'result' })
const dialog = el(
  'div',
  { className: 'dialog' },
  el('h2', { textContent: 'Convert whole file' }),
  el(
    'div',
    { className: 'body' },
    el(
      'div',
      { className: 'grid' },
      el('span', { textContent: 'From' }),
      fromLabel,
      el('span', { textContent: 'To' }),
      targetSelect,
      el('span', { textContent: 'Line endings' }),
      eolSelect
    ),
    summary,
    findings,
    el('p', {
      className: 'note',
      textContent:
        'The open file is never modified. "From" is the encoding the viewer shows now; change it in the ' +
        'Encoding menu if the text looks wrong before converting. The copy is saved where you choose.'
    })
  ),
  el('footer', {}, saveResult, closeBtn, saveBtn)
)
dialog.setAttribute('role', 'dialog')
dialog.setAttribute('aria-modal', 'true')
dialog.setAttribute('aria-label', 'Convert whole file')
const overlay = el('div', { className: 'overlay', hidden: true }, dialog)
document.body.append(overlay)

let lastResult: ConvertResult | null = null
let chosenTarget: TargetId | null = null

/** Creates a div with the given class for a message block in the convert dialog. */
const block = (className: string, ...children: Array<Node | string>): HTMLDivElement =>
  el('div', { className }, ...children)

/** Marks and scrolls to a 0-based line, switching back to the source view if the preview was open. */
function jumpToLine(index: number): void {
  if (!state) return
  const wasPreview = previewOpen()
  if (wasPreview) setPreview(false)
  closeDialog()
  state.selected = index
  pulse(index)
  view.scrollTop = Math.max(0, index * LINE_HEIGHT - view.clientHeight / 3)
  if (wasPreview) runSearch(false)
  else render()
  updateStatus()
}

/** Re-converts the file for the chosen target and line endings and updates the dialog: summary, read-back check, unmappable characters, warnings and the Save button. */
function recompute(): void {
  if (!state) return
  const target = targetSelect.value as TargetId
  const eol = eolSelect.value as EolMode
  const result = convertText(state.text, target, eol)
  lastResult = result
  saveResult.textContent = ''
  fromLabel.textContent = `${encodingLabel(state.encoding)}${encSelect.value === 'auto' ? ' (auto-detected)' : ''}`

  const identical =
    result.bytes.length === state.bytes.length && result.bytes.every((b, i) => b === state!.bytes[i])
  summary.replaceChildren(
    `${result.lines.toLocaleString()} lines · ${formatBytes(state.bytes.length)} → ${formatBytes(result.bytes.length)} · `,
    result.roundTrip
      ? el('span', { className: 'ok', textContent: 'Read-back check: OK' })
      : el('span', { textContent: 'Read-back check: differs (see below)' }),
    identical ? ' · same bytes as the original file' : ''
  )

  const items: HTMLElement[] = []
  if (state.invalid > 0) {
    items.push(
      block(
        'error',
        `${state.invalid} character(s) could not be decoded from the source and show as �. ` +
          'They would be written as � (or ?). Pick the right source Encoding first.'
      )
    )
  }
  if (result.unmappableTotal > 0) {
    const list = el('ul')
    for (const u of result.unmappable) {
      const code = `U+${u.codePoint.toString(16).toUpperCase().padStart(4, '0')}`
      const btn = el('button', {
        type: 'button',
        title: 'Show this line',
        textContent: `Line ${u.line}, col ${u.column}:  ${u.char}  ${code}`
      })
      btn.addEventListener('click', () => jumpToLine(u.line - 1))
      list.append(el('li', {}, btn))
    }
    const more = result.unmappableTotal > result.unmappable.length
      ? ` (first ${result.unmappable.length} listed)`
      : ''
    items.push(
      block(
        'warn',
        `${result.unmappableTotal} character(s) cannot be written in ${targetLabel(target)}${more}:`,
        list,
        replaceRow
      )
    )
  }
  const legacyIdeFile = state.language === 'basic' || state.language === 'ini'
  if (legacyIdeFile && target !== 'cp932' && target !== 'shift_jis') {
    items.push(
      block(
        'warn',
        'Legacy Windows IDEs usually read .frm / .bas / .cls / .vbp files as CP932 (Shift-JIS). A copy in ' +
          `${targetLabel(target)} may show garbled Japanese if it is opened there.`
      )
    )
  }
  findings.replaceChildren(...items)

  const canSave = Boolean(orca.files?.saveAs)
  saveBtn.disabled = !canSave || (result.unmappableTotal > 0 && !replaceBox.checked)
  saveBtn.title = canSave ? '' : 'Saving needs the Orca desktop app'
}

/** Opens the convert dialog with the last chosen target (UTF-8 at first). */
function openDialog(): void {
  if (!state) return
  if (chosenTarget === null) chosenTarget = 'utf-8' // UTF-8 is the default target
  targetSelect.value = chosenTarget
  replaceBox.checked = false
  overlay.hidden = false
  recompute()
  targetSelect.focus()
}

/** Closes the convert dialog and returns focus to the visible pane. */
function closeDialog(): void {
  overlay.hidden = true
  const visiblePane = view.hidden ? markdownPane : view
  visiblePane.focus()
}

targetSelect.addEventListener('change', () => {
  chosenTarget = targetSelect.value as TargetId
  replaceBox.checked = false
  recompute()
})
eolSelect.addEventListener('change', recompute)
replaceBox.addEventListener('change', recompute)
convertBtn.addEventListener('click', openDialog)
closeBtn.addEventListener('click', closeDialog)
overlay.addEventListener('click', (e) => {
  if (e.target === overlay) closeDialog()
})

saveBtn.addEventListener('click', async () => {
  const files = orca.files
  if (!state || !lastResult || !files) return
  const target = targetSelect.value as TargetId
  const ext = (state.fileType ?? '').replace(/^\./, '').toLowerCase() || 'txt'
  const bytes = lastResult.bytes
  saveBtn.disabled = true
  saveResult.textContent = 'Choose where to save…'
  try {
    const { status: outcome } = await files.saveAs({
      suggestedName: currentName
        ? `${currentName.replace(/\.[^.]+$/, '')}.${target}.${ext}`
        : `converted-${target}.${ext}`,
      mimeType: 'application/octet-stream',
      data: bytes
    })
    saveResult.textContent =
      outcome === 'saved' ? `Saved: ${targetLabel(target)}, ${formatBytes(bytes.length)}.` : 'Cancelled.'
  } catch (err) {
    saveResult.textContent = `Save failed: ${err instanceof Error ? err.message : String(err)}`
  } finally {
    saveBtn.disabled = false
  }
})

// ---------------------------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------------------------
let currentName: string | null = null

export type ViewerPosition = {
  mode: 'source' | 'preview' | 'binary'
  top: number
  left: number
  selected: number | null
}

export function captureViewerPosition(): ViewerPosition {
  const mode = !binaryPane.hidden ? 'binary' : previewOpen() ? 'preview' : 'source'
  const pane = !tablePreview.element.hidden ? tablePreview.scroll : mode === 'binary' ? binaryPane : mode === 'preview' ? markdownPane : view
  return { mode, top: pane.scrollTop, left: pane.scrollLeft, selected: state?.selected ?? null }
}

export function restoreViewerPosition(position: ViewerPosition): void {
  if (binaryIsWorkbook) setHex(position.mode === 'binary')
  if (state) {
    const preview = position.mode === 'preview'
    if (preview !== previewOpen()) {
      setPreview(preview)
      runSearch(false)
    }
    state.selected = position.selected !== null && position.selected < state.lines.length ? position.selected : null
  }
  const pane = !tablePreview.element.hidden ? tablePreview.scroll : !binaryPane.hidden ? binaryPane : !markdownPane.hidden ? markdownPane : view
  pane.scrollTop = position.top
  pane.scrollLeft = position.left
  render()
}

/** Shows a file's raw bytes. `name` (file name only) is used for the converted copy's name. */
export function showFile(bytes: Uint8Array, fileType: string | undefined, name?: string, preserveView = false): void {
  leaveBinary()
  const sameFile = name !== undefined && name === currentName
  currentName = name ?? null
  const preview = !preserveView || !state || previewOpen()
  const previewScroll = markdownPane.scrollTop
  if (!sameFile) {
    if (state) state.selected = null
    view.scrollTop = 0
    view.scrollLeft = 0
    markdownPane.scrollTop = 0
    closeBlamePopup()
  }
  load(bytes, fileType, preview)
  if (preserveView) markdownPane.scrollTop = previewScroll
  // Blame belongs to the file's committed lines; refetch whenever the shown content changes.
  if (pressed(blameBtn)) {
    blameData = null
    blameError = null
    void loadBlame()
  }
}

/** Replaces the lines with a one-line message (loading, errors). */
export function showMessage(text: string): void {
  leaveBinary()
  state = null
  clearPreviewHighlights()
  markdownBody.replaceChildren()
  htmlPreview.removeAttribute('srcdoc')
  tablePreview.clear()
  setPreview(false)
  inner.style.height = ''
  inner.style.minWidth = ''
  inner.replaceChildren(el('div', { className: 'empty', textContent: text }))
  status.replaceChildren()
  notice.hidden = true
  count.textContent = ''
}

// ---------------------------------------------------------------------------------------------
// Binary files: images are drawn, everything else (and any image on request) is a hex dump.
// ---------------------------------------------------------------------------------------------
let binaryBytes: Uint8Array | null = null
let binaryShown = 0
let preferHex = false
let binaryIsWorkbook = false
let binaryTableLoaded = false

/** Puts the text controls back after a binary file. */
function leaveBinary(): void {
  if (binaryPane.hidden && binaryMode.hidden) return
  binaryBytes = null
  binaryIsWorkbook = binaryTableLoaded = false
  tablePreview.element.hidden = true
  tablePreview.clear()
  binaryImg.removeAttribute('src')
  hexPre.textContent = ''
  binaryPane.hidden = binaryMode.hidden = true
  encPick.hidden = convertBtn.hidden = false
}

/** Adds the next page of the hex dump and updates the "Show next" button and note. */
function appendHex(): void {
  if (!binaryBytes) return
  const end = Math.min(binaryBytes.length, binaryShown + HEX_PAGE_BYTES)
  const rows = hexDump(binaryBytes, binaryShown, end)
  hexPre.append(binaryShown > 0 && rows ? `\n${rows}` : rows)
  binaryShown = end
  const left = binaryBytes.length - binaryShown
  hexMore.hidden = left <= 0
  hexMore.textContent = `Show next ${formatBytes(Math.min(left, HEX_PAGE_BYTES))} (${formatBytes(left)} left)`
  hexNote.textContent = binaryBytes.length === 0
    ? 'Empty file.'
    : `Showing ${formatBytes(binaryShown)} of ${formatBytes(binaryBytes.length)}.`
}

/** Switches between the image and the hex dump; a file that is not an image always shows hex. */
function setHex(hex: boolean): void {
  const hasImage = binaryImg.hasAttribute('src')
  const showHex = hex || (!hasImage && !binaryIsWorkbook)
  imageBtn.setAttribute('aria-pressed', String(!showHex))
  hexBtn.setAttribute('aria-pressed', String(showHex))
  binaryImage.hidden = showHex || binaryIsWorkbook
  hexBox.hidden = !showHex
  binaryPane.hidden = binaryIsWorkbook && !showHex
  tablePreview.element.hidden = !binaryIsWorkbook || showHex
  if (binaryIsWorkbook && !showHex && !binaryTableLoaded && binaryBytes) {
    binaryTableLoaded = true
    void tablePreview.load({ bytes: binaryBytes })
  }
  if (showHex && binaryShown === 0) appendHex()
}

/**
 * Shows a file that has no text encoding: an image as a picture (with a Hex toggle), anything
 * else as a hex dump, paged so a large file stays responsive.
 */
export function showBinary(bytes: Uint8Array, name: string, preserveView = false): void {
  const sameFile = preserveView && name === currentName
  const previousModeIsHex = !binaryPane.hidden
  const scroll = binaryPane.scrollTop
  state = null
  clearPreviewHighlights()
  currentName = name
  markdownBody.replaceChildren()
  inner.replaceChildren()
  notice.hidden = true
  count.textContent = ''
  view.hidden = ruler.hidden = markdownPane.hidden = htmlPreview.hidden = markdownMode.hidden = true
  htmlPreview.removeAttribute('srcdoc')
  tablePreview.clear()
  binaryTableLoaded = false
  langPick.hidden = searchBar.hidden = encPick.hidden = convertBtn.hidden = true
  binaryPane.hidden = false
  binaryBytes = bytes
  binaryShown = 0
  hexPre.textContent = ''
  binaryImage.classList.remove('actual')
  const mime = imageMime(bytes)
  const workbook = /\.(?:xlsx|xlsm)$/i.test(name)
  binaryIsWorkbook = workbook && bytes.length <= MAX_TABLE_PREVIEW_BYTES
  binaryMode.hidden = !mime && !binaryIsWorkbook
  binaryMode.setAttribute('aria-label', binaryIsWorkbook ? 'Workbook view' : 'Binary view')
  imageBtn.textContent = binaryIsWorkbook ? 'Table' : 'Image'
  const items = [workbook ? 'Excel workbook' : mime ? `${imageFormat(mime)} image` : 'Binary file', formatBytes(bytes.length)]
  if (workbook && !binaryIsWorkbook) items.push('Workbook preview is limited to 8 MiB')
  const size = el('span')
  status.replaceChildren(...items.map((t) => el('span', { textContent: t })), size)
  if (mime) {
    binaryImg.alt = name
    binaryImg.onload = () => {
      size.textContent = `${binaryImg.naturalWidth} × ${binaryImg.naturalHeight} px`
    }
    binaryImg.onerror = () => {
      // Recognized header, but the image itself is damaged or a variant Chromium cannot draw.
      binaryImg.removeAttribute('src')
      binaryMode.hidden = true
      size.textContent = 'Cannot be drawn: showing bytes'
      setHex(true)
    }
    binaryImg.src = dataUrl(bytes, mime)
  } else {
    binaryImg.removeAttribute('src')
  }
  setHex(binaryIsWorkbook ? sameFile && previousModeIsHex : preferHex)
  binaryPane.scrollTop = sameFile ? scroll : 0
}

imageBtn.addEventListener('click', () => {
  preferHex = false
  setHex(false)
})
hexBtn.addEventListener('click', () => {
  preferHex = true
  setHex(true)
})
hexMore.addEventListener('click', appendHex)
binaryImage.addEventListener('click', () => binaryImage.classList.toggle('actual'))
