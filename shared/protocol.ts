// The panel <-> worker contract, declared once: panel/main.ts and worker/main.ts both read it.
export {}

export type CurrentRoot =
  | { root: { id: string; name: string; path: string }; reason?: undefined }
  | { root: null; reason: 'none' | 'remote' }

declare module 'orca' {
  interface PluginRequests {
    /** The workspace focused in Orca: the only one the viewer lists or reads. */
    'lev.current': {
      output: CurrentRoot
    }
    /** One page of the files under the focused workspace (relative paths, `/` separated). */
    'lev.list': {
      input: { rootId: string; offset?: number }
      output: { files: Array<{ path: string; size: number }>; total: number; truncated: boolean; next: number | null }
    }
    /** One chunk of a file's raw bytes, base64 encoded. */
    'lev.read': {
      input: { rootId: string; path: string; offset: number }
      output: { size: number; offset: number; data: string }
    }
  }
}
