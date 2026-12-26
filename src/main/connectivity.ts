// Are we online (Stage 31)? A quick check that the Anthropic API answers,
// often while offline and now and then while online. Kept free of Electron
// (the check is passed in) so it can be tested.

export interface NetworkState {
  online: boolean
  /** When it last changed (ms), or null at the start. */
  since: number | null
}

export const ONLINE_EVERY_MS = 60_000
export const OFFLINE_EVERY_MS = 5_000

export class Connectivity {
  private state: NetworkState = { online: true, since: null }
  private timer: ReturnType<typeof setTimeout> | null = null
  private checking: Promise<boolean> | null = null

  constructor(
    private readonly probe: () => Promise<boolean>,
    private readonly onChange: (s: NetworkState) => void,
    private readonly now: () => number = Date.now
  ) {}

  get current(): NetworkState {
    return this.state
  }

  /** Check now (once at a time). */
  check(): Promise<boolean> {
    this.checking ??= this.probe()
      .catch(() => false)
      .then((online) => {
        this.checking = null
        if (online !== this.state.online) {
          this.state = { online, since: this.now() }
          this.onChange(this.state)
        }
        this.schedule()
        return online
      })
    return this.checking
  }

  private schedule(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.check(), this.state.online ? ONLINE_EVERY_MS : OFFLINE_EVERY_MS)
    ;(this.timer as { unref?: () => void }).unref?.()
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
  }
}
