interface SpeechResult {
  isFinal: boolean
  0: { transcript: string }
}

interface Recognizer {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((event: { resultIndex: number; results: ArrayLike<SpeechResult> }) => void) | null
  onerror: ((event: { error: string }) => void) | null
  onend: (() => void) | null
  start(): void
  stop(): void
}

type RecognizerConstructor = new () => Recognizer

const speechWindow = window as Window & {
  SpeechRecognition?: RecognizerConstructor
  webkitSpeechRecognition?: RecognizerConstructor
}

export const dictationSupported = () =>
  Boolean(speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition)

export const speechSupported = () => typeof window !== 'undefined' && 'speechSynthesis' in window

export function speak(text: string, enabled: boolean): void {
  if (!enabled || !speechSupported()) return
  window.speechSynthesis.cancel()
  const plain = text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\|/g, ' ')
    .replace(/[#*_>]/g, '')
    .slice(0, 600)
  const utterance = new SpeechSynthesisUtterance(plain)
  utterance.lang = 'it-IT'
  utterance.rate = 1.02
  const voice = window.speechSynthesis.getVoices().find((item) => item.lang.startsWith('it'))
  if (voice) utterance.voice = voice
  window.speechSynthesis.speak(utterance)
}

export function stopSpeaking(): void {
  if (speechSupported()) window.speechSynthesis.cancel()
}

export function startDictation(
  onText: (text: string) => void,
  onError: (message: string) => void,
  onEnd: () => void,
): { stop: () => void } {
  const Constructor = speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition

  if (!Constructor) {
    onError('Dettatura non disponibile in questo browser.')
    onEnd()
    return { stop: () => {} }
  }

  const recognizer = new Constructor()
  recognizer.lang = 'it-IT'
  recognizer.continuous = false
  recognizer.interimResults = true
  recognizer.onresult = (event) => {
    let text = ''
    for (let index = event.resultIndex; index < event.results.length; index += 1) {
      text += event.results[index][0].transcript
    }
    onText(text.trim())
  }
  recognizer.onerror = (event) => {
    onError(event.error === 'not-allowed' ? 'Permesso microfono negato.' : 'Dettatura interrotta.')
  }
  recognizer.onend = onEnd
  try {
    recognizer.start()
  } catch {
    onError('Impossibile avviare la dettatura.')
    onEnd()
  }
  return { stop: () => recognizer.stop() }
}
