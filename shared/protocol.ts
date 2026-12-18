import type { GitStatus } from './git-status'
import type { SourceAction, SourceDiff, SourceStatus } from './source-control'
import type { MrBranches, MrCommit, MrDiff, MrRange, MrSummary } from './merge-request'

/** One place a name is declared, for Ctrl+click "go to definition". */
export type DefinitionHit = { path: string; line: number; text: string }
// The panel <-> worker contract, declared once: panel/main.ts and worker/main.ts both read it.
export {}

export type CurrentRoot =
  | { root: { id: string; name: string; path: string }; reason?: undefined }
  | { root: null; reason: 'none' | 'remote' }

/** A folder opened by typing its path; `file` is set when the path named one file in it. */
export type OpenedRoot = { root: { id: string; name: string; path: string }; file: string | null }

/**
 * Where "Ask AI" can send a question: one of Orca's built-in chats (`chat:<session id>`) or an AI
 * agent running in a terminal of the focused workspace (`term:<terminal id>`).
 */
export type AgentTarget = {
  id: string
  kind: 'chat' | 'terminal'
  title: string
  agent: string
  workspace: string
  state: 'working' | 'blocked' | 'waiting' | 'done'
  /** True when it belongs to the workspace focused in Orca. */
  inFocus: boolean
  updatedAt: number
}

declare module 'orca' {
  interface PluginRequests {
    /** The workspace focused in Orca: the only one the viewer lists or reads. */
    'lev.current': {
      output: CurrentRoot
    }
    /** Opens a local folder (or the folder of a file) by absolute path, for this session. */
    'lev.open': {
      input: { path: string }
      output: OpenedRoot
    }
    /** One page of the files under a root (focused workspace or opened folder) (relative paths, `/` separated). */
    'lev.list': {
      input: { rootId: string; offset?: number }
      output: { files: Array<{ path: string; size: number }>; total: number; truncated: boolean; next: number | null }
    }
    /** Shows the system's "choose a folder" dialog; `path` is null when it was cancelled. */
    'lev.pickFolder': {
      input: { start: string }
      output: { path: string | null }
    }
    /** Folders and files in the folder a typed path points into, for the path box's suggestions. */
    'lev.complete': {
      input: { path: string }
      output: { dir: string; entries: Array<{ name: string; kind: 'dir' | 'file' }> }
    }
    /** Puts text on the system clipboard (the panel frame may not use the Clipboard API). */
    /** Git state of the root folder: branch and changed / untracked / ignored paths. */
    'lev.git': {
      input: { rootId: string }
      output: GitStatus
    }
    'lev.sourceStatus': {
      input: { rootId: string }
      output: SourceStatus
    }
    'lev.sourceDiff': {
      input: { rootId: string; selection: SourceDiff }
      output: { text: string; truncated: boolean }
    }
    'lev.sourceAction': {
      input: { rootId: string; branch: string | null; action: SourceAction }
      output: { completed: true }
    }
    /**
     * Tree operations: create, rename, move, duplicate, move to the Recycle Bin, reveal.
     * `path` is the entry (or, for newFile / newFolder, the folder to create in; "" = root).
     * Move uses a root-relative destination folder ("" = root). Returns the created or relocated path.
     */
    'lev.fs': {
      input: { rootId: string; op: 'newFile' | 'newFolder' | 'rename' | 'move' | 'duplicate' | 'delete' | 'reveal'; path: string; name?: string; destination?: string }
      output: { path: string | null }
    }
    /** SVG sources of Material Icon Theme icons, by icon name (unknown names are left out). */
    'lev.icons': {
      input: { names: string[] }
      output: { svgs: Record<string, string> }
    }
    'lev.copy': {
      input: { text: string }
      output: { copied: boolean }
    }
    /** Built-in chats and agent terminals, those of the focused workspace first. */
    'lev.agents': {
      output: { agents: AgentTarget[] }
    }
    /** Sends a prompt to one of them (Enter is pressed for the user), then shows it. */
    'lev.ask': {
      input: { targetId: string; prompt: string }
      output: { accepted: boolean; focused: boolean }
    }
    /** One folder of the tree ('' = the root), every entry included, loaded when it is opened. */
    'lev.dir': {
      input: { rootId: string; path: string }
      output: { entries: Array<{ name: string; kind: 'dir' | 'file'; size: number }>; truncated: boolean }
    }
    /** Filesystem revisions for the active folder and the file being viewed, if any. */
    'lev.changes': {
      input: { rootId: string; path: string | null }
      output: { tree: string; file: string | null }
    }
    /** Opens the viewed file in the native Orca editor. */
    'lev.edit': {
      input: { rootId: string; path: string }
      output: { opened: true }
    }
    /** Where a function, class or constant is declared (text search in files of the same language). */
    'lev.define': {
      input: { rootId: string; name: string; path: string | null }
      output: { definitions: DefinitionHit[]; truncated: boolean }
    }
    /** Branches to compare with, for the merge request preview. */
    'lev.mrBranches': {
      input: { rootId: string }
      output: MrBranches
    }
    /** Files the checked-out branch changes against `target`, like a merge request's Changes tab. */
    'lev.mr': {
      input: { rootId: string; target: string; includeLocal: boolean; range?: MrRange | null }
      output: MrSummary
    }
    /** The commits of the branch that the target does not have, newest first. */
    'lev.mrCommits': {
      input: { rootId: string; target: string }
      output: { commits: MrCommit[]; truncated: boolean }
    }
    /** The unified diff of one file of that preview. */
    'lev.mrDiff': {
      input: { rootId: string; target: string; includeLocal: boolean; path: string; oldPath: string | null; status: string; full?: boolean; range?: MrRange | null }
      output: MrDiff
    }
    /** One chunk of a file's raw bytes, base64 encoded. */
    'lev.read': {
      input: { rootId: string; path: string; offset: number }
      output: { size: number; offset: number; data: string; revision: string }
    }
  }
}
