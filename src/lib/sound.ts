type SoundName = 'boot' | 'send' | 'reply' | 'error'

let context: AudioContext | null = null

function getContext(): AudioContext | null {
  if (context) return context
  const AudioContextClass =
    window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!AudioContextClass) return null
  context = new AudioContextClass()
  return context
}

function tone(frequency: number, start: number, duration: number, gain: number) {
  const audio = getContext()
  if (!audio) return
  const oscillator = audio.createOscillator()
  const volume = audio.createGain()
  oscillator.type = 'sine'
  oscillator.frequency.value = frequency
  volume.gain.setValueAtTime(0.0001, audio.currentTime + start)
  volume.gain.exponentialRampToValueAtTime(gain, audio.currentTime + start + 0.015)
  volume.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + start + duration)
  oscillator.connect(volume).connect(audio.destination)
  oscillator.start(audio.currentTime + start)
  oscillator.stop(audio.currentTime + start + duration + 0.02)
}

export function playSound(name: SoundName): void {
  if (localStorage.getItem('luna-sound') === 'off') return
  try {
    if (name === 'boot') {
      tone(392, 0, 0.18, 0.035)
      tone(523, 0.12, 0.22, 0.035)
      tone(659, 0.26, 0.3, 0.03)
    } else if (name === 'send') {
      tone(660, 0, 0.08, 0.025)
    } else if (name === 'reply') {
      tone(784, 0, 0.12, 0.022)
      tone(988, 0.08, 0.14, 0.018)
    } else {
      tone(220, 0, 0.16, 0.03)
      tone(180, 0.12, 0.2, 0.025)
    }
  } catch {
    return
  }
}
