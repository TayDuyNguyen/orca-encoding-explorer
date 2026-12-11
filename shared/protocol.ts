// The panel <-> worker contract, declared once: panel/main.ts and worker/main.ts both read it.
export {}

export type CurrentRoot =
  | { root: { id: string; name: string; path: string }; reason?: undefined }
  | { root: null; reason: 'none' | 'remote' }

/** A folder opened by typing its path; `file` is set when the path named one file in it. */
export type OpenedRoot = { root: { id: string; name: string; path: string }; file: string | null }

/** An AI agent running in a terminal of the focused workspace: where "Ask AI" can send a question. */
export type AgentTarget = { terminalId: string; title: string; agent: string; state: 'working' | 'blocked' | 'waiting' | 'done' }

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
    /** AI agents in terminals of the focused workspace, idle ones first. */
    'lev.agents': {
      output: { agents: AgentTarget[] }
    }
    /** Types a prompt into one of those agents and presses Enter, then shows its pane. */
    'lev.ask': {
      input: { terminalId: string; prompt: string }
      output: { accepted: boolean; focused: boolean }
    }
    /** One chunk of a file's raw bytes, base64 encoded. */
    'lev.read': {
      input: { rootId: string; path: string; offset: number }
      output: { size: number; offset: number; data: string }
    }
  }
}
