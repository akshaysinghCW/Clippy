import { describe, expect, it } from 'vitest'
import { Endpointer, parseVoiceAnswer, rms, spokenSummary, voiceApprovable, type EndpointEvent } from '../src/shared/liveVoice'

/** Feed levels, one 50 ms frame each, from a start time. */
function feed(e: Endpointer, levels: number[], from = 0): EndpointEvent[] {
  return levels.flatMap((rmsLevel, i) => e.feed({ rms: rmsLevel, at: from + i * 50 }))
}
const quiet = (n: number): number[] => Array(n).fill(0.004)
const loud = (n: number, level = 0.1): number[] => Array(n).fill(level)

describe('noticing speech', () => {
  it('hears speech start after a moment, and end after a pause', () => {
    const e = new Endpointer()
    expect(feed(e, quiet(20))).toEqual([])
    const ev = feed(e, [...loud(3), ...quiet(2), ...loud(10), ...quiet(20)], 1000)
    expect(ev.map((x) => x.kind)).toEqual(['start', 'end'])
    expect(ev[0]).toEqual({ kind: 'start', at: 1250 })
    expect((ev[1] as { durationMs: number }).durationMs).toBe(500)
  })

  it('ignores a click or a cough, and a slowly louder room', () => {
    const e = new Endpointer()
    expect(feed(e, [...quiet(10), ...loud(2), ...quiet(10)])).toEqual([])
    // The background rises gently (a fan): it's learnt, not taken for speech.
    const rising = Array.from({ length: 200 }, (_, i) => 0.004 + i * 0.00005)
    expect(feed(e, rising, 5000)).toEqual([])
  })

  it('needs louder speech to interrupt while the Mac is speaking', () => {
    const e = new Endpointer()
    feed(e, quiet(20))
    e.setPlaying(true, 1000)
    // Its own voice through the speakers, at a steady level: not an interruption.
    expect(feed(e, loud(40, 0.02), 1000)).toEqual([])
    expect(e.threshold()).toBeGreaterThan(0.02)
    // Someone talking over it, clearly louder: an interruption.
    expect(feed(e, loud(6, 0.15), 3000).map((x) => x.kind)).toEqual(['start'])
    e.setPlaying(false)
  })

  it('cuts off very long speech, and measures loudness', () => {
    const e = new Endpointer({ ratio: 3, minLevel: 0.01, startMs: 100, endMs: 500, maxMs: 1000 })
    feed(e, quiet(5))
    // Speech that goes on starts a new piece after the cut.
    expect(feed(e, loud(40), 1000).map((x) => x.kind)).toEqual(['start', 'too-long', 'start'])
    expect(rms(new Float32Array([0.5, -0.5]))).toBeCloseTo(0.5)
    expect(rms(new Float32Array())).toBe(0)
  })
})

describe('answering by voice', () => {
  it('understands short yes and no answers only', () => {
    expect(parseVoiceAnswer('Yes.')).toBe('approve')
    expect(parseVoiceAnswer('yeah go ahead')).toBe('approve')
    expect(parseVoiceAnswer('No, not now')).toBe('reject')
    expect(parseVoiceAnswer("don't")).toBe('reject')
    expect(parseVoiceAnswer('yes but first can you also check the other folder please')).toBeNull()
    expect(parseVoiceAnswer('summarise the files')).toBeNull()
  })

  it('only for steps that read or draft', () => {
    expect(voiceApprovable('Read')).toBe(true)
    expect(voiceApprovable('mcp__email__mail_draft')).toBe(true)
    for (const t of ['Write', 'Edit', 'Bash', 'mcp__email__mail_send', 'mcp__computer__click', 'WebFetch', 'mcp__github__create_issue', 'ExitPlanMode']) {
      expect(voiceApprovable(t)).toBe(false)
    }
  })

  it('reads aloud only the short summary, never code or tables', () => {
    expect(spokenSummary('There are **three** files here.\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```js\nx()\n```')).toBe('There are three files here.')
    expect(spokenSummary('```js\nx()\n```\n\nI changed `app.js`.')).toBe('I changed app.js.')
    const long = 'This is a sentence that goes on. '.repeat(30)
    expect(spokenSummary(long).length).toBeLessThanOrEqual(400)
    expect(spokenSummary(long).endsWith('.')).toBe(true)
  })
})
