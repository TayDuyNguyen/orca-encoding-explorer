// The generated Orca typings only declare a subset of Node's trusted-worker APIs.
declare module 'node:vm' {
  export function createContext<T extends object>(object: T, options?: {
    codeGeneration?: { strings?: boolean; wasm?: boolean }
  }): T
  export class Script {
    constructor(source: string)
    runInContext(context: object, options?: { timeout?: number }): unknown
  }
}

declare module 'node:fs/promises' {
  export function writeFile(path: string, data: string | Uint8Array, options: { flag: 'wx'; mode?: number }): Promise<void>
}
