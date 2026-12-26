// Listens all the time while voice mode is on (Stage 38): the microphone at
// 16 kHz, its loudness fed to the endpointer, and each piece of speech (with
// a little of what came just before it, so the first word isn't cut) handed
// on to be transcribed. The audio stays in memory and is never saved.

import { Endpointer, rms } from '@shared/liveVoice'

const RATE = 16_000
const FRAME = 1024
/** Kept from before speech starts. */
const PRE_ROLL_MS = 400

export interface ListenerHandlers {
  onSpeechStart(): void
  onUtterance(audio: Float32Array): void
  onLevel?(level: number, threshold: number): void
}

export class LiveListener {
  private ctx: AudioContext | null = null
  private stream: MediaStream | null = null
  private node: ScriptProcessorNode | null = null
  private readonly endpointer = new Endpointer()
  private preRoll: Float32Array[] = []
  private speech: Float32Array[] | null = null
  /** Time in the audio itself (ms), from samples counted: callbacks can arrive in bursts, so the clock can't be used. */
  private audioMs = 0

  get listening(): boolean {
    return this.ctx !== null
  }

  async start(h: ListenerHandlers): Promise<void> {
    if (this.ctx) return
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
    const ctx = new AudioContext({ sampleRate: RATE })
    const source = ctx.createMediaStreamSource(this.stream)
    // ScriptProcessor is old but needs no separate module (which the content security policy would have to allow).
    const node = ctx.createScriptProcessor(FRAME, 1, 1)
    const keep = Math.ceil((PRE_ROLL_MS / 1000) * RATE / FRAME)
    node.onaudioprocess = (e) => {
      const samples = new Float32Array(e.inputBuffer.getChannelData(0))
      const level = rms(samples)
      this.audioMs += (samples.length / RATE) * 1000
      const events = this.endpointer.feed({ rms: level, at: this.audioMs })
      h.onLevel?.(level, this.endpointer.threshold())
      if (this.speech) this.speech.push(samples)
      else {
        this.preRoll.push(samples)
        if (this.preRoll.length > keep) this.preRoll.shift()
      }
      for (const ev of events) {
        if (ev.kind === 'start') {
          this.speech = [...this.preRoll]
          this.preRoll = []
          h.onSpeechStart()
        } else if (this.speech) {
          const parts = this.speech
          this.speech = null
          const total = parts.reduce((n, p) => n + p.length, 0)
          const audio = new Float32Array(total)
          let at = 0
          for (const p of parts) {
            audio.set(p, at)
            at += p.length
          }
          h.onUtterance(audio)
        }
      }
    }
    source.connect(node)
    // A ScriptProcessor only runs when connected onward; its output is silence.
    node.connect(ctx.destination)
    this.ctx = ctx
    this.node = node
  }

  /** The Mac starts or stops speaking (it's heard through the speakers). */
  setPlaying(on: boolean): void {
    this.endpointer.setPlaying(on, this.audioMs)
  }

  stop(): void {
    this.node?.disconnect()
    this.node = null
    this.stream?.getTracks().forEach((t) => t.stop())
    this.stream = null
    void this.ctx?.close()
    this.ctx = null
    this.preRoll = []
    this.speech = null
    this.endpointer.reset()
  }
}
