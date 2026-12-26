// Voice (Stage 26): push-to-talk transcribed on the Mac with Whisper, and
// answers read aloud with the Mac's own voices. Kept free of Electron and the
// DOM so it can be unit-tested and used by the UI.

/** A speech model the app can download: a Whisper model in ONNX form, from Hugging Face. */
export interface VoiceModel {
  id: 'base.en' | 'base'
  name: string
  /** The Hugging Face repository. */
  repo: string
  /** Files to download, relative to the repository. */
  files: string[]
  /** Precision of each part, as Transformers.js names them. */
  dtype: { encoder_model: string; decoder_model_merged: string }
  /** Whisper's language setting: English-only models take none. */
  multilingual: boolean
  approxMB: number
}

const COMMON = ['config.json', 'generation_config.json', 'preprocessor_config.json', 'tokenizer.json', 'tokenizer_config.json']
const ONNX = ['onnx/encoder_model.onnx', 'onnx/decoder_model_merged_q4.onnx']

export const VOICE_MODELS: readonly VoiceModel[] = [
  {
    id: 'base.en',
    name: 'English',
    repo: 'onnx-community/whisper-base.en',
    files: [...COMMON, ...ONNX],
    dtype: { encoder_model: 'fp32', decoder_model_merged: 'q4' },
    multilingual: false,
    approxMB: 210
  },
  {
    id: 'base',
    name: 'Many languages',
    repo: 'onnx-community/whisper-base',
    files: [...COMMON, ...ONNX],
    dtype: { encoder_model: 'fp32', decoder_model_merged: 'q4' },
    multilingual: true,
    approxMB: 210
  }
]

export function voiceModel(id: unknown): VoiceModel {
  return VOICE_MODELS.find((m) => m.id === id) ?? VOICE_MODELS[0]!
}

/** The scheme the window loads downloaded model files from (served by the main process, never from the web). */
export const MODEL_SCHEME = 'clippy-model'

/** Keys you can hold in the window to talk. */
export const HOLD_KEYS: readonly { code: string; name: string }[] = [
  { code: 'AltRight', name: 'Right Option' },
  { code: 'MetaRight', name: 'Right Command' },
  { code: 'ControlRight', name: 'Right Control' },
  { code: 'F5', name: 'F5' },
  { code: '', name: 'None (use the mic button)' }
]

export interface VoiceSettings {
  model: VoiceModel['id']
  /** Send what you said straight away, instead of leaving it in the box to check. */
  sendImmediately: boolean
  /** Read every answer aloud when it finishes. */
  readAloud: boolean
  /** The key to hold in the window ("" for none). */
  holdKey: string
  /** A shortcut that starts and stops talking from any app ("" for none). */
  shortcut: string
  /** The voice for reading aloud (a speechSynthesis voice name), or null for the Mac's default. */
  voiceName: string | null
  /** Speaking rate, 0.5 to 2. */
  rate: number
}

export const DEFAULT_VOICE: VoiceSettings = {
  model: 'base.en',
  sendImmediately: false,
  readAloud: false,
  holdKey: 'AltRight',
  shortcut: '',
  voiceName: null,
  rate: 1
}

export function parseVoiceSettings(raw: unknown): VoiceSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const rate = typeof r.rate === 'number' && Number.isFinite(r.rate) ? Math.min(2, Math.max(0.5, r.rate)) : 1
  return {
    model: voiceModel(r.model).id,
    sendImmediately: r.sendImmediately === true,
    readAloud: r.readAloud === true,
    holdKey: typeof r.holdKey === 'string' && HOLD_KEYS.some((k) => k.code === r.holdKey) ? r.holdKey : DEFAULT_VOICE.holdKey,
    shortcut: typeof r.shortcut === 'string' && r.shortcut.length <= 60 ? r.shortcut : '',
    voiceName: typeof r.voiceName === 'string' && r.voiceName.length <= 120 ? r.voiceName : null,
    rate
  }
}

/** Where the model is: not downloaded, downloading (0 to 1), or ready. */
export type ModelStatus = { state: 'missing' } | { state: 'downloading'; progress: number } | { state: 'ready' } | { state: 'error'; message: string }

/**
 * An answer as it should be read aloud: Markdown marks removed, code blocks
 * and tables summarised rather than read symbol by symbol, links read as
 * their text.
 */
export function speakableText(markdown: string): string {
  let t = markdown.replace(/\r\n/g, '\n')
  // Fenced code blocks, including charts.
  t = t.replace(/```([\w+-]*)[^\n]*\n([\s\S]*?)```/g, (_m, lang: string, body: string) => {
    if (lang === 'chart') return '\n(There’s a chart here.)\n'
    const lines = body.replace(/\n$/, '').split('\n').length
    return `\n(There’s ${lang ? `a ${lang} code block` : 'a code block'} here, ${lines} line${lines === 1 ? '' : 's'} long.)\n`
  })
  // Tables: a header row followed by a |---| row, then rows.
  t = t.replace(/(^\|.*\|[ \t]*\n)(^\|[\s:|-]+\|[ \t]*\n)((?:^\|.*\|[ \t]*\n?)*)/gm, (_m, _h, _s, rows: string) => {
    const n = rows.split('\n').filter((l) => l.trim()).length
    return `(There’s a table here with ${n} row${n === 1 ? '' : 's'}.)\n`
  })
  t = t
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*(\d+)\.\s+/gm, '$1. ')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(^|[\s(])[*_]([^*_\n]+)[*_](?=[\s).,!?:;]|$)/g, '$1$2')
    .replace(/~~(.+?)~~/g, '$1')
    .replace(/^\s*[-*_]{3,}\s*$/gm, '')
    .replace(/https?:\/\/\S+/g, 'a link')
  return t.replace(/\n{3,}/g, '\n\n').trim()
}

/** Whisper's output tidied: no leading space, and nothing for silence (Whisper writes "[BLANK_AUDIO]" or similar). */
export function cleanTranscript(text: string): string {
  const t = text.replace(/\[(BLANK_AUDIO|MUSIC|NOISE|SILENCE)[^\]]*\]|\((silence|music|noise)\)/gi, '').replace(/\s+/g, ' ').trim()
  return /^[.\s…]*$/.test(t) ? '' : t
}
