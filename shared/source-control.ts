export interface GitChange {
  path: string
  oldPath: string | null
  index: string
  worktree: string
  conflict: boolean
}

export interface SourceStatus {
  repository: string
  branch: string | null
  upstream: string | null
  ahead: number
  behind: number
  unborn: boolean
  changes: GitChange[]
  remotes: string[]
  pushRemote: string | null
  pushRef: string | null
  commits: Array<{ hash: string; subject: string }>
}

export type SourceDiff =
  | { path: string; side: 'staged' | 'unstaged' }
  | { commit: string }

export type SourceAction =
  | { kind: 'stage' | 'unstage'; path?: string }
  | { kind: 'commit'; message: string }
  | { kind: 'push'; remote: string; ref: string }

export const isStaged = (change: GitChange): boolean => !change.conflict && change.index !== ' '
export const isUnstaged = (change: GitChange): boolean => change.conflict || change.worktree !== ' '
