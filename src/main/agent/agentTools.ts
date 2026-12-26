// The tools folder: where sandboxed commands install packages, so installs
// work inside the sandbox (npm's and pip's usual folders are outside it) and
// last between runs. Kept free of Electron so it can be unit-tested.
//
// The CLI removes npm_config_* / NPM_CONFIG_* variables from the commands it
// runs, so npm can't be pointed here through the environment. Instead the
// folder's bin/ comes first on PATH and holds small `npm` and `npx` wrappers
// that call the real ones with this folder's npmrc. NODE_PATH and pip's
// PYTHONUSERBASE do reach commands, so those are set directly.

import { accessSync, constants, mkdirSync, realpathSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'

export interface ToolPaths {
  root: string
  /** Wrappers, first on PATH. */
  bin: string
  npmGlobal: string
  npmCache: string
  npmrc: string
  pythonUser: string
  pipCache: string
}

export function toolPaths(root: string): ToolPaths {
  return {
    root,
    bin: join(root, 'bin'),
    npmGlobal: join(root, 'npm-global'),
    npmCache: join(root, 'npm-cache'),
    npmrc: join(root, 'npmrc'),
    pythonUser: join(root, 'python'),
    pipCache: join(root, 'pip-cache')
  }
}

/** PATH for the agent: the wrappers, then installed tools' bins, then the user's PATH. */
export function toolsPath(paths: ToolPaths, basePath: string | undefined): string {
  return [paths.bin, join(paths.npmGlobal, 'bin'), join(paths.pythonUser, 'bin'), basePath].filter(Boolean).join(delimiter)
}

/** Find an executable on PATH, skipping `skipDir` (our own wrappers). */
export function findOnPath(name: string, pathVar: string | undefined, skipDir?: string): string | null {
  for (const dir of (pathVar ?? '').split(delimiter)) {
    if (!dir || dir === skipDir) continue
    const candidate = join(dir, name)
    try {
      accessSync(candidate, constants.X_OK)
      return realpathSync.native(candidate)
    } catch {
      // Not here.
    }
  }
  return null
}

/** Quote a string for a POSIX shell. */
export function shellQuote(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`
}

export function wrapperScript(realBinary: string, npmrc: string): string {
  return [
    '#!/bin/sh',
    '# Written by the app: runs npm with the app tools folder for global installs and its cache.',
    `exec ${shellQuote(realBinary)} --userconfig ${shellQuote(npmrc)} "$@"`,
    ''
  ].join('\n')
}

/**
 * Create the tools folder, its npmrc, and npm/npx wrappers for the npm found
 * on `pathVar`. Safe to call before every run.
 */
export function ensureToolsDir(paths: ToolPaths, pathVar: string | undefined): void {
  for (const dir of [paths.bin, paths.npmGlobal, join(paths.npmGlobal, 'lib', 'node_modules'), paths.npmCache, paths.pythonUser, paths.pipCache]) {
    mkdirSync(dir, { recursive: true })
  }
  writeFileSync(paths.npmrc, `prefix=${paths.npmGlobal}\ncache=${paths.npmCache}\nfund=false\nupdate-notifier=false\n`)
  for (const name of ['npm', 'npx']) {
    const real = findOnPath(name, pathVar, paths.bin)
    if (real) writeFileSync(join(paths.bin, name), wrapperScript(real, paths.npmrc), { mode: 0o755 })
  }
}
