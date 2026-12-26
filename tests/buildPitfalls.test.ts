// The build's ES-module shim finds import statements with a pattern that a
// string ending in the word "import" also matches ("… to import", or
// '… data import'), which cuts the bundle short. Stage 45 hit this.

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n)
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : []
  })
}

describe('main-process code', () => {
  it('has no string ending in the word "import"', () => {
    const bad: string[] = []
    for (const f of [...files(join(__dirname, '..', 'src', 'main')), ...files(join(__dirname, '..', 'src', 'shared'))]) {
      readFileSync(f, 'utf8')
        .split('\n')
        .forEach((line, i) => {
          if (/^\s*(\/\/|\*|\/\*)/.test(line)) return
          if (/\bimport['"`]/.test(line)) bad.push(`${f}:${i + 1}`)
        })
    }
    expect(bad).toEqual([])
  })
})
