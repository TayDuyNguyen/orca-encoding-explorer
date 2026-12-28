# Encoding Explorer for Orca

**Read Japanese text in Orca, from supplier CSVs to mixed-encoding source trees.**

Encoding Explorer detects CP932, Shift-JIS, EUC-JP and Unicode from the file's bytes. Search decoded
text across a workspace, jump to the matching line, and preview a UTF-8 conversion before saving a
new copy. The reader keeps the original file intact.

![Encoding Explorer showing Python source and a search through Japanese bookstore inventory in Orca](images/cover.png)

[Tiếng Việt](README.vi.md)

## What you can do

- **Read and convert.** Choose from 45 encodings, highlight more than 60 languages, preview Markdown and images, or inspect binary files in hex. Check line endings and characters the target encoding cannot represent before saving.
- **Browse and find.** Navigate local folders with the path bar, Quick Open, recent files and favorites. Search decoded text with regex, case, whole-word, path and encoding filters.
- **Review Git changes.** Stage and commit, inspect branches and commit history, view inline blame, manage stashes, resolve conflicts, and preview a merge request.
- **Ask AI with context.** Send selected code or file paths to an Orca chat or terminal agent. Save prompts with variables in the Prompt Library.

## Install

In Orca, open **Settings → Plugins → Add plugin → From a Git URL** and paste:

```text
https://github.com/TayDuyNguyen/orca-encoding-explorer.git
```

Review the permissions, then open **Encoding Explorer** from Orca's right sidebar.

## Screenshots

Captured in Orca with fictional bookstore inventory, Python and CSV files.

| Workspace search | Encoding conversion |
| --- | --- |
| [![Japanese text search and CP932 result preview](images/search.png)](images/search.png) | [![CP932 to UTF-8 preview with a successful read-back check](images/convert.png)](images/convert.png) |
| **Git stash diff** | **Python viewer and inline blame** |
| [![Stash list and Python diff](images/stash.png)](images/stash.png) | [![Python syntax highlighting and Git blame](images/reader.png)](images/reader.png) |

## Use

1. Open the **Encoding Explorer** panel (file icon in Orca's right sidebar).
   The **Files**, **Search**, **Git**, and **Prompts** controls follow the Orca theme. The workspace
   toolbar stays available while viewing a file or a Git diff. **Prompts** opens the prompt library.
2. The panel starts on the **workspace focused in Orca** and follows it. To browse **any local folder**, click **📂** to pick it in the system folder dialog, or type or paste its path in the top box and press Enter (quotes and `file://` links are fine; a path to one file opens that file). `⌂` goes back to following Orca while keeping the current Files, Search, Git, or MR view. While typing, a list suggests the folders and files inside (↑/↓, Enter or Tab to pick; a folder goes one level deeper, a file opens).
3. Files show as a **folder tree** of the folder in the path box (folders first, file counts and sizes on the right; click or →/← to open and close, ⊟ collapses all; going back from a file reveals it). Type in the filter (name or folder, several words allowed) and click a file. Matching folders are suggested under the filter; picking one narrows the list to it.
   The tree, search results and open file refresh automatically when files on disk change. `← Files` or `Alt+←` goes back; `↻` reads the file again on demand.
4. **History (one for the whole plugin):** folders you opened appear as chips under the path box, searches you used as chips under the filter; click to reuse, `×` forgets one, **Clear** forgets all. With an empty filter, **Recent files** from every folder are listed first (a file from another folder switches to it). Each chip row scrolls horizontally when it fills up. Use the chevron on **Recent files** to show or hide the list. The plugin keeps up to 10 folders, 10 searches, and 10 files in local storage.
   **Recent files** starts collapsed when the panel loads; click its heading to expand it. Mouse Back and Forward buttons move through recently opened files, Files, Search, Git, MR, and the Git sub-tabs in the current folder.
5. **Search** finds decoded text across the indexed workspace, including Shift-JIS and CP932.
   The recent folder chips remain above Files, Search and Git, so you can switch the selected folder without reopening the file tree.
   Use case, whole-word, regex, path, and detected-encoding filters. Open a result to jump to its line.
   **Quick Open** (`Ctrl/Cmd+P` inside the panel) searches file names and paths. Content search stops at
   200 results and skips binary files and files over 2 MiB.
6. **Git** includes **Changes**, **Branches**, **History**, **Stash**, and **MR Preview**.
   Select a branch to view its commit graph with branch and tag labels, or open a commit or stash to read its diff. History shows every changed file on one scrollable page; the searchable picker beside History jumps to a file, and patches load as you scroll.
   In **Changes** and **Staged changes**, click a file name to open Orca's colored diff tab.
   Use **Source** for the editable file or **Panel** for a numbered patch inside Encoding Explorer.
   In **Merge conflicts**, click a file name to open it in Orca's editor with its usual syntax colors;
   use **Resolve** to choose changes one block at a time inside Encoding Explorer.
   **Discard all** confirms the affected unstaged changes, including any untracked files it will delete.
   Staged changes and unresolved merge conflicts are kept.
   Use the star in a file's toolbar to keep it under **Favorites** in Files.

| Action | How |
|---|---|
| Edit the viewed file | Click **Edit in Orca** (pencil next to reload) to bring the file's editor tab into view in the same Orca window. Markdown opens in Source. The file must belong to a local Orca workspace. |
| Change the display encoding | **Encoding** menu (`Auto (…)` is the detected one) |
| Find an option in a menu | Open a select menu and type in its search box; Enter chooses the first match, Esc closes it. |
| Read Markdown | Markdown files up to 1 MiB open in **Preview**. **Find in file** searches and highlights the rendered text in **Preview** or the Markdown syntax and text in **Source**. **Go to line** opens the requested line in Source. Images display their alt text. |
| View images and binary files | PNG, JPEG, GIF, WebP, BMP, ICO and AVIF open as a picture (recognized from their bytes, so a missing or wrong extension is fine). Click it to switch between fit and actual size; **Hex** shows the bytes. Any other binary file opens as a hex dump (offset, bytes, ASCII), 64 KiB at a time with **Show next**. |
| Ask AI about code | Select text (or just point at a line), **right-click → Ask AI…**, type the question, Enter. It goes to the **Orca chat** you pick (the open chat of the focused workspace is preselected, sent with `orca agent send`, queued if the chat is busy) or to an AI agent in an Orca terminal, and that workspace or pane is shown. The code goes already decoded, with the file path, lines and encoding. Plain shells are never targeted; with nothing open, Enter copies the prompt |
| Ask AI about files or folders | Right-click a tree item and choose **Ask AI…**. Use Ctrl/Cmd+click, Shift+click, or **Add to selection** to combine items before opening the menu. The dialog previews the selected paths. |
| Reuse a prompt | In **Ask AI**, pick a sample or saved prompt from **Choose a prompt…**. To save the current question, click **Save prompt…** and give it a name. Right-click the question box or press Shift+F10 to insert a prompt at the cursor. Prompts are stored locally by the plugin. Use **Prompts** on the toolbar to add, edit, delete, or send a saved prompt. The library starts with the most recently active chat in the focused workspace selected. Add variables like `<WORKTREE_PATH>` to a prompt. The editor lists them, and a dialog asks for their values before sending or copying. In the library, **Send & next** sends the prompt and opens a fresh form for the next set of values. |
| Go to a line | Use **Go to line** or `Ctrl+G`, enter `120`, `120:5`, `-1` (last line), or `+10` / `-10` (relative to the selected line), then press Enter. |
| Change highlighting | **Highlight** menu: 60+ languages, picked automatically from the file name |
| Search | Use **Find in file** or `Ctrl/Cmd+F`. Press `Enter`/`F3` for the next result or `Shift+Enter`/`Shift+F3` for the previous result. `Aa` matches case, `W` matches whole words, and `.*` enables regex. |
| Raw bytes of a line | Click its line number: offset and hex appear at the bottom |
| Manage files in the tree | **Right-click** a file or folder: **New file… / New folder…** (in that folder), **Copy name / path / relative path**, **Reveal in File Explorer**, **Rename…** (`F2`), **Duplicate** (`name copy.ext`), **Delete** (`Del`, asks first, goes to the **Recycle Bin**). Right-click empty space for the root folder. `Shift+Alt+C` copies the path of the focused row |
| Delete selected items | Select files or folders with Ctrl/Cmd+click or Shift+click. Press `Del` or right-click a selected item and choose **Delete selected items…**, then confirm the move to the Recycle Bin. |
| Move a file or folder | Drag it onto a folder row or the root header in the tree. You can also right-click it and choose **Move to Folder…**. The destination stays within the open folder and must be on the same volume. |
| Reference a path in chat | Drag a file or folder toward the Orca chat composer to share its full path as text where the client accepts text drops. **Copy path** from the right-click menu also works with paste. |
| Go to definition | **Ctrl/Cmd+click** a function, method, class or constant name in the viewer. One declaration: the viewer jumps to it (opening the file if needed). Several: a list shows file, line and the declaring line (↑/↓, Enter or click). **Alt+←** goes back through the jumps, and to the file list when none are left. It is a text search over files of the same language family (PHP, JS/TS, Python, Java/Kotlin, C#, VB, Go, Rust, C/C++, Ruby…), using `git grep` inside a repository, so it needs no language server; names declared in dynamic ways can be missed. |
| Preview a merge request | In a git folder, click the **merge request icon** at the right of the tree header. Pick the **target branch** (the usual one, like `origin/main`, is preselected) and the panel lists every file your checked-out branch changes against it, with `+/−` counts, like the **Changes** tab of a GitLab merge request. Click a file to open its diff (old and new line numbers, added lines green, removed red); the first files open by themselves when there are only a few. **Include local uncommitted changes** shows what you have not committed yet (tagged `local`, new untracked files included); turn it off to see only what is committed. The summary also shows the commits ahead of the target and how many are not pushed. The filter narrows the list. **Right-click a file** in the list for **Ask AI…** (the path goes to the agent, like in the tree), **Open file** and **Copy path**. **Right-click in a diff** (on a selection, or on the line under the pointer) for **Ask AI…**: the agent gets the changed lines with their `+`/`-`, the file path and the branch they are compared with. |
| Convert the whole file | **Convert…** or `Ctrl/Cmd+Shift+E` → pick target encoding and line endings → **Save as new file…** |

## Encodings

| Group | Encodings |
|---|---|
| Unicode | UTF-8 · UTF-16 LE/BE · UTF-32 LE/BE |
| Japanese | Shift-JIS (strict) · CP932 · EUC-JP · ISO-2022-JP |
| Chinese | GBK · GB18030 · Big5 (HKSCS) |
| Korean | EUC-KR (CP949) |
| Western | Windows-1252 · ISO-8859-1 (strict) · ISO-8859-15 · US-ASCII · Mac Roman |
| DOS | CP437 · IBM866 |
| European | Windows-1250 · Windows-1257 · ISO-8859-2/3/4/10/13/14/16 |
| Cyrillic | Windows-1251 · KOI8-R · KOI8-U · ISO-8859-5 · IBM866 · Mac Cyrillic |
| Other | Greek (1253, 8859-7) · Turkish (1254) · Hebrew (1255, 8859-8, 8859-8-I) · Arabic (1256, 8859-6) · Thai (874) · Vietnamese (1258) · x-user-defined |

All of them can be chosen in the **Encoding** menu and as a **Convert** target. Auto-detection covers
Unicode (BOMs included) and the Japanese encodings, and falls back to **UTF-8** when nothing fits
better; for the others pick the encoding by hand. **Convert** proposes UTF-8 as the target.

## Highlighting

Picked from the file suffix or name (`Dockerfile`, `Makefile`, `Gemfile`…), or by hand:

| Group | Languages |
|---|---|
| Web | HTML (Vue, Svelte, Razor, JSP, ASP) · XML/SVG · CSS · SCSS/Sass/Less · JavaScript · TypeScript · JSON · PHP · GraphQL |
| C family | C · C++ · C# · Java · Kotlin · Scala · Go · Rust · Swift · Dart · Objective-C · Groovy/Gradle · Zig |
| Scripting | Python · Ruby · Perl · Lua · Shell/Bash · PowerShell · Batch · VBScript/VBA/VB.NET · Tcl · AWK · Vim script |
| Functional | Haskell · F# · OCaml · Elixir · Erlang · Clojure/Lisp/Scheme · Julia · R · MATLAB · Nim · Crystal |
| Legacy | Basic (`.frm .bas .cls`) · Pascal/Delphi · COBOL · Fortran · Assembly · ABAP · RPG/CL · JCL |
| Data / Config | SQL · INI/properties · YAML · TOML · Dockerfile · Makefile/CMake · Terraform/HCL · Protocol Buffers · nginx/Apache · Log · CSV |
| Documents | Markdown · LaTeX · reStructuredText · Diff/Patch |

Block comments, multi-line strings, open tags and code fences carry over lines.

## Encoding detection

1. BOM (`EF BB BF`, `FF FE`, `FE FF`).
2. UTF-16 without BOM: at least 30% zero bytes in odd (or even) positions.
3. ASCII only, then strict UTF-8 (overlong forms and surrogates rejected).
4. Otherwise Shift-JIS and EUC-JP are scanned side by side: a structural error rules one out; if both
   are valid, the share of hiragana, katakana and kanji decides, and a tie goes to Shift-JIS.
   CP932-only bytes (lead `0x87`, `0xED–0xEE`, `0xF0–0xFC`, e.g. `①`, `髙`) report **CP932**.

Choosing **Shift-JIS (strict)** by hand replaces CP932-only characters with `�` and counts them, so you
can tell whether a file is plain JIS X 0208.

## Convert

Targets: every encoding in the menu, plus UTF-8 with BOM; line endings
kept, CRLF or LF. The dialog shows sizes, a read-back check, and every character the target cannot hold
(line, column, `U+XXXX`; click to jump). Saving such a file needs an explicit "write them as `?`".
Converting a `.frm/.bas/.cls/.vbp` away from CP932/Shift-JIS shows a warning, because legacy Windows IDEs
usually read them as CP932 only.

The encoders are built by inverting the browser's own decoders (for CP932 the IBM rows
`0xFA–0xFC` preferred, as Windows does), so decoding then encoding a CP932 file gives back the same bytes.

## Safety

- **The viewer is read-only.** Reading uses only `readdir`, `stat`, `realpath`, `open('r')` and `read`,
  and there are no network calls. Converted copies are written only through Orca's Save dialog, to a
  new file you pick.
- **File operations start from the tree's menu or keyboard shortcuts** and follow
  strict rules (`worker/files/file-ops.ts`, tested): the parent folder must resolve inside the root, an entry
  is addressed as that folder + its own name (a link is renamed or deleted itself, never its target),
  direct duplication of links is refused, names are one safe segment (no `\ / : * ? " < > |`, no `..`, no Windows reserved names), **nothing
  is overwritten** (create, rename and duplicate refuse an existing target), and **delete moves to the
  Recycle Bin** after a confirmation, so it can be restored. There is no permanent delete. Delete is
  Windows-only for now.
- **Two kinds of root only.** The focused **local** Orca workspace (checked on every call; SSH workspaces are refused), or a local folder you typed yourself. Typed paths must be absolute. Reads then go by root id, never by path.
- **Everything is shown, like Orca's explorer:** hidden files and folders (`.env`, `.git`, `.claude`, ...) and dependency folders (`node_modules`, `vendor`) are in the tree and can be read. The tree loads each folder when you open it, so there is no file limit.
- **Refused:** absolute paths, `..`, a single file that links outside the workspace, files over 64 MiB. Linked folders (symlinks, junctions) are followed for reading, even when their target is outside the workspace; file operations inside such a target are still refused.
- **Source Control.** Click the branch icon in the Git tree header. Select a file to review its diff, use **+** or **−** to stage or unstage it, enter a commit message, then use **Commit** and **Push**. **Stage all** and **Unstage all** apply to the whole repository, including when Explorer is open to a subfolder. Use **Publish branch** to set an upstream on the first push.
- **Git status, read-only.** When the root is inside a git work tree, the worker runs `git --no-optional-locks status --porcelain=v1 -z --ignored=matching -- .` (no shell, so it never touches `.git/index`) every 10 s while the panel is visible. Changed files are colored like VS Code (M modified, A added, R renamed, D deleted, U untracked, C conflict), folders holding changes get a colored dot, ignored paths are dimmed, and the tree header shows the branch and the number of changes. No git, or not a repository: the tree is simply uncolored.
- **Merge request preview, read-only.** It runs `git diff`, `merge-base`, `rev-list`, `for-each-ref` and `ls-files` only (no shell, `--no-optional-locks`). The target must be a branch git itself listed, and a file path is passed literally and refused if absolute or containing `..`. Diffs over 2 MB or 4,000 lines per file are cut.
- **Binary files** (images, executables, archives, Office files, ...) are listed dimmed with a `binary` tag. Opening one (or any file with NUL bytes outside UTF-16) shows it as a picture when it is an image, otherwise as a hex dump. Images are drawn from a `data:` URL built in the panel; nothing is uploaded. Binary files have no text encoding, so they cannot be searched or converted.
- Source text and raw HTML in Markdown are escaped before display (covered by tests).

**Access:** `trusted-worker` + `workspace:read` + `storage:own` (history, stored locally) + `agent:read` and `terminal:send` (Ask AI: list agents, type the question into one) + `workspace:write` (to show the agent's pane or open the viewed file in Orca). Orca asks you to approve this on install.

## Limits

- The search index (the filter) skips `.git`, `node_modules`, `vendor`, `bower_components` and `__pycache__`, and stops at 200,000 files; the tree has no such limit (10,000 entries per folder at most).
- Lines are virtualized, so a mouse selection copies only the lines on screen.
- Orca 1.4.304 passes raw bytes to custom editors only for files it treats as binary, which is why this
  is a panel and not an editor that opens from the Explorer.

## Project layout

```
orca-plugin.json         manifest: worker/main.ts (worker) and panel/main.ts (panel)
worker/                  runs in Orca's worker process
  main.ts                  entry: registers every request the panel can make
  files/file-ops.ts        create, rename, move, duplicate, delete (strict rules)
  git/merge-request.ts     merge request preview: branches, changed files, diffs (read-only git)
  navigation/definitions.ts  go to definition: where a name is declared
  icons/material-svgs.ts   generated by scripts/material-gen.mjs
panel/                   the sidebar panel (HTML frame)
  main.ts                  entry: file list, search, history, opens the viewer
  explorer/                tree, tree menu, names, file icons, recent files, path suggestions
  ask/                     Ask AI dialog, prompt builder and prompt library
  merge-request/view.ts    merge request preview screen
  definition/picker.ts     list shown when a name has several declarations
viewer/                  the read-only file viewer (decoding, highlighting, search)
  file-viewer.ts           the viewer itself
  encoding/                encoding detection and conversion
  highlight/               tokenizer and the 60+ language definitions
  markdown/                Markdown preview, with the vendored marked
  binary.ts, search.ts     hex/image view and in-file search
shared/                  used by both sides: protocol.ts (panel <-> worker contract), git-status.ts,
                         merge-request.ts (types and diff parser), icons.ts, material.ts
scripts/                 maintenance scripts
```

Each `*.test.ts` sits next to the file it tests.

## Develop

```sh
orca plugin types .       # writes .orca/types for tsc
orca plugin test .        # encoding, conversion, Markdown, search, file kinds, worker
orca plugin validate .
orca plugin dev load .    # then --approve <fingerprint> as Orca prints it
orca plugin open local.encoding-explorer --panel encoding-explorer
```

## License

File and folder icons: [Material Icon Theme](https://github.com/material-extensions/vscode-material-icon-theme) (MIT); UI icons: [Lucide](https://lucide.dev) (ISC). Both bundled offline — see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

[MIT](LICENSE)
