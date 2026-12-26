// Records from the microphone and turns it into what Whisper reads: 16 kHz
// mono samples (Stage 26). The audio stays in memory and is never saved.

export const SAMPLE_RATE = 16_000
/** Longest recording: Whisper reads 30-second pieces, so this is 4 of them. */
export const MAX_SECONDS = 120

export class Recorder {
  private stream: MediaStream | null = null
  private recorder: MediaRecorder | null = null
  private chunks: Blob[] = []
  private timer: ReturnType<typeof setTimeout> | null = null

  get recording(): boolean {
    return this.recorder?.state === 'recording'
  }

  /** Start recording. `onLimit` is called if it runs for MAX_SECONDS. */
  async start(onLimit: () => void): Promise<void> {
    if (this.recording) return
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } })
    this.chunks = []
    this.recorder = new MediaRecorder(this.stream)
    this.recorder.ondataavailable = (e) => e.data.size && this.chunks.push(e.data)
    this.recorder.start(250)
    this.timer = setTimeout(onLimit, MAX_SECONDS * 1000)
  }

  /** Stop, and return the recording as 16 kHz mono samples (empty if nothing was recorded). */
  async stop(): Promise<Float32Array> {
    const rec = this.recorder
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    if (!rec) return new Float32Array()
    await new Promise<void>((resolve) => {
      rec.onstop = () => resolve()
      if (rec.state !== 'inactive') rec.stop()
      else resolve()
    })
    this.stream?.getTracks().forEach((t) => t.stop())
    this.stream = null
    this.recorder = null
    const blob = new Blob(this.chunks, { type: rec.mimeType })
    this.chunks = []
    if (!blob.size) return new Float32Array()
    return toMono16k(await blob.arrayBuffer())
  }

  /** Stop without transcribing. */
  cancel(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    if (this.recorder && this.recorder.state !== 'inactive') this.recorder.stop()
    this.stream?.getTracks().forEach((t) => t.stop())
    this.stream = null
    this.recorder = null
    this.chunks = []
  }
}

/** Decode compressed audio and resample it to 16 kHz mono. */
export async function toMono16k(data: ArrayBuffer): Promise<Float32Array> {
  const ctx = new AudioContext()
  try {
    const decoded = await ctx.decodeAudioData(data)
    const frames = Math.ceil(decoded.duration * SAMPLE_RATE)
    if (!frames) return new Float32Array()
    const offline = new OfflineAudioContext(1, frames, SAMPLE_RATE)
    const src = offline.createBufferSource()
    src.buffer = decoded
    src.connect(offline.destination)
    src.start()
    const rendered = await offline.startRendering()
    return rendered.getChannelData(0)
  } finally {
    void ctx.close()
  }
}
