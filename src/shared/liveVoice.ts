// Live voice (Stage 38): talking with the agent back and forth without holding
// a key. This holds the parts that are plain logic: noticing when you start
// and stop speaking, what counts as a spoken yes or no, which approvals a
// voice may answer, and what is read aloud. Kept free of the DOM so it can be
// unit-tested.

import { speakableText } from './voice'

/** One step of audio's loudness (root mean square of its samples, 0 to 1), and when. */
export interface Frame {
  rms: number
  at: number
}

export type EndpointEvent = { kind: 'start'; at: number } | { kind: 'end'; at: number; durationMs: number } | { kind: 'too-long'; at: number }

export interface EndpointerOptions {
  /** Speech is this much louder than the room's background noise. */
  ratio: number
  /** Never treat anything quieter than this as speech. */
  minLevel: number
  /** Loud for at least this long before it counts as speech (short enough for a quick "yes"). */
  startMs: number
  /** Quiet for this long after speech: you've finished. */
  endMs: number
  /** An utterance can't be longer than this (Whisper reads 30-second pieces). */
  maxMs: number
}

export const ENDPOINT_DEFAULTS: EndpointerOptions = { ratio: 3, minLevel: 0.012, startMs: 120, endMs: 800, maxMs: 28_000 }

/**
 * Notices the start and end of speech from loudness alone, against a
 * background level it keeps learning while nobody speaks. While the Mac is
 * speaking (its voice comes out of the speakers, which the microphone hears),
 * the bar is raised to what it hears then, so only someone talking over it
 * counts.
 */
export class Endpointer {
  private floor: number | null = null
  private echo = 0
  private loudSince: number | null = null
  private quietSince: number | null = null
  private speechStart: number | null = null
  private playing = false
  private playingSince = 0

  constructor(private readonly o: EndpointerOptions = ENDPOINT_DEFAULTS) {}

  get inSpeech(): boolean {
    return this.speechStart !== null
  }

  /** The Mac starts or stops speaking. */
  setPlaying(on: boolean, at = 0): void {
    if (on && !this.playing) this.playingSince = at
    this.playing = on
    if (!on) this.echo = 0
  }

  /** The level that counts as speech now. */
  threshold(): number {
    const base = Math.max(this.o.minLevel, (this.floor ?? this.o.minLevel) * this.o.ratio)
    return this.playing ? Math.max(base, this.echo * 2) : base
  }

  feed(f: Frame): EndpointEvent[] {
    const out: EndpointEvent[] = []
    // The background: learnt from quiet moments, slowly, and never while speech goes on.
    if (this.floor === null) this.floor = f.rms
    if (this.playing && !this.inSpeech) {
      // Its own voice: learn how loud it is (its peaks, slowly forgotten). In the first half-second, only learn.
      if (this.playingSince === 0) this.playingSince = f.at
      if (f.at - this.playingSince < 500) {
        this.echo = Math.max(this.echo, f.rms)
        this.loudSince = null
        return out
      }
    }
    const loud = f.rms >= this.threshold()
    if (this.playing && !this.inSpeech && !loud) this.echo = Math.max(this.echo * 0.99, f.rms)
    if (!this.inSpeech && !loud) this.floor = this.floor * 0.98 + f.rms * 0.02
    if (!this.inSpeech) {
      if (loud) {
        this.loudSince ??= f.at
        if (f.at - this.loudSince >= this.o.startMs) {
          this.speechStart = this.loudSince
          this.quietSince = null
          out.push({ kind: 'start', at: this.loudSince })
        }
      } else this.loudSince = null
      return out
    }
    if (f.at - this.speechStart! >= this.o.maxMs) {
      out.push({ kind: 'too-long', at: f.at })
      this.reset()
      return out
    }
    // Ending: a little quieter than starting, so trailing words aren't cut.
    if (f.rms < this.threshold() * 0.7) {
      this.quietSince ??= f.at
      if (f.at - this.quietSince >= this.o.endMs) {
        out.push({ kind: 'end', at: f.at, durationMs: this.quietSince - this.speechStart! })
        this.reset()
      }
    } else this.quietSince = null
    return out
  }

  /** Forget the speech in progress (keeps what it learnt about the room). */
  reset(): void {
    this.loudSince = null
    this.quietSince = null
    this.speechStart = null
  }
}

/** The loudness of some samples (root mean square). */
export function rms(samples: Float32Array): number {
  let sum = 0
  for (let i = 0; i < samples.length; i++) sum += samples[i]! * samples[i]!
  return samples.length ? Math.sqrt(sum / samples.length) : 0
}

// ——— Answering approvals by voice ———

const YES = /^(yes|yeah|yep|yup|sure|ok|okay|approve|approved|go ahead|do it|allow it|that's fine|fine)\b/i
const NO = /^(no|nope|don't|do not|reject|stop|cancel|deny|not now)\b/i

/** A spoken answer to an approval: "yes, go ahead" → approve; "no" → reject; anything else → null. */
export function parseVoiceAnswer(text: string): 'approve' | 'reject' | null {
  const t = text.toLowerCase().replace(/[.,!?;:]/g, ' ').replace(/\s+/g, ' ').trim()
  if (!t || t.split(' ').length > 6) return null
  if (NO.test(t)) return 'reject'
  if (YES.test(t)) return 'approve'
  return null
}

/** Steps that only read, or write drafts, and so may be approved by voice. Everything else needs a click. */
const VOICE_OK = new Set([
  'Read',
  'Glob',
  'Grep',
  'mcp__email__mail_search',
  'mcp__email__mail_read',
  'mcp__email__calendar_events',
  'mcp__email__calendar_free_time',
  'mcp__email__mail_draft',
  'mcp__computer__screenshot'
])

export function voiceApprovable(tool: string): boolean {
  return VOICE_OK.has(tool)
}

// ——— What's read aloud ———

/** The note added to a spoken message, so the reply starts with something short to say aloud. */
export const VOICE_INSTRUCTION =
  '<voice-mode>The user said this aloud and will hear the start of your reply read out. Begin your final reply with one or two short, plain spoken sentences ' +
  'that answer or say what you did, as its own first paragraph, with no Markdown, code, lists or tables in it. Put any details after it; they are shown, not read.</voice-mode>'

/** What's read aloud of an answer: its first paragraph, as speakable text, kept short. */
export function spokenSummary(markdown: string, maxChars = 400): string {
  const first = markdown.trim().split(/\n\s*\n/).find((p) => p.trim() && !/^(```|\||#)/.test(p.trim())) ?? ''
  const t = speakableText(first)
  if (t.length <= maxChars) return t
  const cut = t.slice(0, maxChars)
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '))
  return end > 80 ? cut.slice(0, end + 1) : `${cut.trimEnd()}…`
}

/** Voice mode ends by itself after this long with nothing said or happening. */
export const IDLE_END_MS = 3 * 60_000
