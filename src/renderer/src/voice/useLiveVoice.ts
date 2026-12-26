import { useCallback, useEffect, useRef, useState } from 'react'
import { IDLE_END_MS } from '@shared/liveVoice'
import { cleanTranscript, type VoiceSettings } from '@shared/voice'
import { LiveListener } from './liveListener'
import { loadModel, transcribe } from './whisperClient'

/** Off; waiting for you; hearing you; turning it into text or the agent working; or speaking. */
export type LivePhase = 'off' | 'listening' | 'hearing' | 'thinking' | 'speaking'

/** Shortest speech worth transcribing (a cough isn't a request). */
const MIN_SAMPLES = 16_000 * 0.35

/**
 * Voice mode (Stage 38): listens all the time, hears when you've finished,
 * turns what you said into text on this Mac and hands it to `onText`;
 * `say` reads something aloud, and stops if you start talking.
 */
export function useLiveVoice(settings: VoiceSettings, modelReady: boolean, onText: (text: string) => void) {
  const [phase, setPhase] = useState<LivePhase>('off')
  const [error, setError] = useState<string | null>(null)
  const listener = useRef(new LiveListener())
  const busy = useRef(false)
  const lastActivity = useRef(Date.now())
  const onTextRef = useRef(onText)
  onTextRef.current = onText
  const phaseRef = useRef<LivePhase>('off')
  const set = (p: LivePhase): void => {
    phaseRef.current = p
    setPhase(p)
  }

  const stop = useCallback(() => {
    listener.current.stop()
    window.speechSynthesis.cancel()
    busy.current = false
    set('off')
  }, [])

  const start = useCallback(async () => {
    setError(null)
    if (!modelReady) {
      setError('Download the speech model first (Settings → Voice).')
      return
    }
    if (phaseRef.current !== 'off') return
    loadModel(settings.model, setError)
    lastActivity.current = Date.now()
    try {
      await listener.current.start({
        onSpeechStart: () => {
          lastActivity.current = Date.now()
          // Talking over it stops it.
          if (phaseRef.current === 'speaking') {
            window.speechSynthesis.cancel()
            listener.current.setPlaying(false)
          }
          if (!busy.current) set('hearing')
        },
        onUtterance: (audio) => {
          lastActivity.current = Date.now()
          if (audio.length < MIN_SAMPLES || busy.current) {
            if (!busy.current) set('listening')
            return
          }
          busy.current = true
          set('thinking')
          void transcribe(settings.model, audio)
            .then((raw) => {
              const text = cleanTranscript(raw)
              if (text) onTextRef.current(text)
            })
            .catch((err) => setError(`Couldn’t transcribe: ${(err as Error).message}`))
            .finally(() => {
              busy.current = false
              if (phaseRef.current === 'thinking') set('listening')
            })
        }
      })
      set('listening')
    } catch (err) {
      const name = (err as Error).name
      setError(name === 'NotAllowedError' ? 'Clippy can’t use the microphone. Allow it in System Settings → Privacy & Security → Microphone.' : `The microphone couldn’t start: ${(err as Error).message}`)
      stop()
    }
  }, [modelReady, settings.model, stop])

  /** Read this aloud (it stops if you talk over it). */
  const say = useCallback(
    (text: string) => {
      if (phaseRef.current === 'off' || !text.trim()) return
      window.speechSynthesis.cancel()
      const u = new SpeechSynthesisUtterance(text)
      const voice = settings.voiceName ? window.speechSynthesis.getVoices().find((v) => v.name === settings.voiceName) : undefined
      if (voice) u.voice = voice
      u.rate = settings.rate
      const done = (): void => {
        listener.current.setPlaying(false)
        lastActivity.current = Date.now()
        if (phaseRef.current === 'speaking') set('listening')
      }
      u.onstart = () => {
        listener.current.setPlaying(true)
        set('speaking')
      }
      u.onend = done
      u.onerror = done
      window.speechSynthesis.speak(u)
    },
    [settings.voiceName, settings.rate]
  )

  /** The agent is working (keeps voice mode from ending while it does). */
  const working = useCallback((on: boolean) => {
    lastActivity.current = Date.now()
    if (on && phaseRef.current === 'listening') set('thinking')
    if (!on && phaseRef.current === 'thinking' && !busy.current) set('listening')
  }, [])

  // Ends by itself after a few minutes with nothing said or happening.
  useEffect(() => {
    if (phase === 'off') return
    const t = setInterval(() => {
      if (phaseRef.current === 'listening' && Date.now() - lastActivity.current > IDLE_END_MS) stop()
    }, 5000)
    return () => clearInterval(t)
  }, [phase, stop])

  useEffect(() => () => listener.current.stop(), [])

  return { phase, error, start, stop, say, working, clearError: () => setError(null) }
}
