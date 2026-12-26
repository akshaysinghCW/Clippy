// Watches the folders of tasks that start when files appear or change
// (Stage 22), and tells the runner about each file that counts. Kept free of
// Electron so it can be tested on a real folder.

import { realpathSync, statSync, watch, type FSWatcher } from 'node:fs'
import { isAbsolute, join, relative, sep } from 'node:path'
import { fileCounts } from '@shared/triggers'
import type { StoredTask } from './taskStore'

export interface WatcherDeps {
  /** A file that counts appeared or changed: its path relative to the task's folder. */
  onFile(taskId: string, triggerFolder: string, path: string): void
  onError?(taskId: string, message: string): void
}

interface Watching {
  key: string
  watcher: FSWatcher
}

export class TriggerWatcher {
  private readonly watching = new Map<string, Watching>()
  /** What each file looked like when it last counted, so a change that doesn't change it (only its tags, say) doesn't. */
  private readonly seen = new Map<string, string>()

  constructor(private readonly deps: WatcherDeps) {}

  /** Watch the folders of tasks that start on file changes (and aren't paused); stop watching the rest. */
  update(tasks: StoredTask[]): void {
    const wanted = new Set<string>()
    for (const task of tasks) {
      const t = task.trigger
      if (t?.kind !== 'files' || task.paused) continue
      wanted.add(task.id)
      let root: string
      try {
        root = realpathSync.native(task.folder)
      } catch {
        this.stop(task.id)
        continue
      }
      const dir = join(root, t.folder)
      const rel = relative(root, dir)
      if (rel.startsWith('..') || isAbsolute(rel)) {
        this.stop(task.id)
        continue
      }
      const key = JSON.stringify([dir, t.patterns, t.folder])
      if (this.watching.get(task.id)?.key === key) continue
      this.stop(task.id)
      try {
        const watcher = watch(dir, { recursive: true }, (_event, name) => {
          if (!name) return
          const inDir = String(name).split(sep).join('/')
          if (!fileCounts(inDir, t.patterns)) return
          const abs = join(dir, String(name))
          let stamp: string
          try {
            const st = statSync(abs)
            if (!st.isFile()) return
            stamp = `${st.mtimeMs}:${st.size}`
          } catch {
            return // removed again, or not readable
          }
          const seenKey = `${task.id}\0${abs}`
          if (this.seen.get(seenKey) === stamp) return
          if (this.seen.size > 20_000) this.seen.clear()
          this.seen.set(seenKey, stamp)
          this.deps.onFile(task.id, t.folder, relative(root, abs).split(sep).join('/'))
        })
        watcher.on('error', (err) => {
          this.deps.onError?.(task.id, err.message)
          this.stop(task.id)
        })
        this.watching.set(task.id, { key, watcher })
      } catch (err) {
        // The folder isn't there yet: the next update tries again.
        this.deps.onError?.(task.id, (err as Error).message)
      }
    }
    for (const id of [...this.watching.keys()]) if (!wanted.has(id)) this.stop(id)
  }

  /** Task ids being watched. */
  get watched(): string[] {
    return [...this.watching.keys()]
  }

  private stop(taskId: string): void {
    this.watching.get(taskId)?.watcher.close()
    this.watching.delete(taskId)
  }

  close(): void {
    for (const id of [...this.watching.keys()]) this.stop(id)
  }
}
