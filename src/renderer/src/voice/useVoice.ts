import { useCallback, useEffect, useRef, useState } from 'react'
import { cleanTranscript, speakableText, type VoiceSettings } from '@shared/voice'
import { Recorder, SAMPLE_RATE } from './recorder'
import { loadModel, transcribe } from './whisperClient'

export type VoicePhase = 'idle' | 'recording' | 'transcribing'

/** Shortest recording worth transcribing (a tap of the key isn't speech). */
const MIN_SECONDS = 0.4

/**
 * Push-to-talk (Stage 26): record, then transcribe on this Mac in a worker.
 * `onText` gets what was said (nothing for silence).
 */
export function useVoice(settings: VoiceSettings, modelReady: boolean, onText: (text: string) => void) {
  const [phase, setPhase] = useState<VoicePhase>('idle')
  const [error, setError] = useState<string | null>(null)
  const recorder = useRef(new Recorder())
  const onTextRef = useRef(onText)
  onTextRef.current = onText

  // Load the model ahead of time, so the first transcription is quick.
  useEffect(() => {
    if (modelReady) loadModel(settings.model, setError)
  }, [modelReady, settings.model])

  const stop = useCallback(async (): Promise<void> => {
    if (!recorder.current.recording) return
    setPhase('transcribing')
    try {
      const audio = await recorder.current.stop()
      if (audio.length < MIN_SECONDS * SAMPLE_RATE) {
        setPhase('idle')
        return
      }
      const text = cleanTranscript(await transcribe(settings.model, audio))
      if (text) onTextRef.current(text)
      else setError('Nothing was heard. Hold the key while you speak, a little closer to the microphone.')
    } catch (err) {
      setError(`Couldn’t transcribe: ${(err as Error).message}`)
    } finally {
      setPhase('idle')
    }
  }, [settings.model])

  const start = useCallback(async (): Promise<void> => {
    setError(null)
    if (!modelReady) {
      setError('Download the speech model first (Settings → Voice).')
      return
    }
    if (recorder.current.recording) return
    try {
      await recorder.current.start(() => void stop())
      setPhase('recording')
    } catch (err) {
      const name = (err as Error).name
      setError(
        name === 'NotAllowedError'
          ? 'Clippy can’t use the microphone. Allow it in System Settings → Privacy & Security → Microphone.'
          : `The microphone couldn’t start: ${(err as Error).message}`
      )
      setPhase('idle')
    }
  }, [modelReady, stop])

  const toggle = useCallback(() => (recorder.current.recording ? stop() : start()), [start, stop])

  /** Stop without transcribing (the hold key was used with another key, say). */
  const cancel = useCallback(() => {
    recorder.current.cancel()
    setPhase('idle')
  }, [])

  return { phase, error, start, stop, toggle, cancel, clearError: () => setError(null) }
}

/** Reading answers aloud with the Mac's voices (Stage 26). */
export function useSpeech(settings: VoiceSettings) {
  const [speaking, setSpeaking] = useState<string | null>(null)

  const stop = useCallback(() => {
    window.speechSynthesis.cancel()
    setSpeaking(null)
  }, [])

  const speak = useCallback(
    (key: string, markdown: string) => {
      window.speechSynthesis.cancel()
      const text = speakableText(markdown)
      if (!text) return
      const u = new SpeechSynthesisUtterance(text)
      const voice = settings.voiceName ? window.speechSynthesis.getVoices().find((v) => v.name === settings.voiceName) : undefined
      if (voice) u.voice = voice
      u.rate = settings.rate
      u.onend = () => setSpeaking((k) => (k === key ? null : k))
      u.onerror = () => setSpeaking((k) => (k === key ? null : k))
      setSpeaking(key)
      window.speechSynthesis.speak(u)
    },
    [settings.voiceName, settings.rate]
  )

  useEffect(() => () => window.speechSynthesis.cancel(), [])
  return { speaking, speak, stop }
}
