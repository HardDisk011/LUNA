import { useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { ArrowRight, Cpu, Radio, ShieldCheck, Sparkles } from 'lucide-react'

import { Reactor } from './Reactor'

interface IntroProps {
  online: boolean
  model: string
  onComplete: () => void
}

const STEPS = [
  { label: 'Inizializzazione interfaccia', detail: 'Caricamento moduli L.U.N.A.', icon: Cpu },
  { label: 'Verifica collegamento locale', detail: 'Handshake con Ollama', icon: Radio },
  { label: 'Sincronizzazione persona', detail: 'Profilo di studio personale', icon: Sparkles },
  { label: 'Allineamento modello', detail: 'Contesto e memoria di sessione', icon: ShieldCheck },
  { label: 'Sistema pronto', detail: 'Sistema pronto per iniziare', icon: ArrowRight },
]

export function Intro({ online, model, onComplete }: IntroProps) {
  const [step, setStep] = useState(0)
  const [skipRequested, setSkipRequested] = useState(false)

  useEffect(() => {
    if (step >= STEPS.length - 1) {
      const timer = window.setTimeout(onComplete, 1800)
      return () => window.clearTimeout(timer)
    }
    const timer = window.setTimeout(() => setStep((current) => current + 1), 2300)
    return () => window.clearTimeout(timer)
  }, [step, onComplete])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSkipRequested(true)
        onComplete()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onComplete])

  const hour = new Date().getHours()
  const greeting = hour < 12 ? 'Buongiorno' : hour < 18 ? 'Buon pomeriggio' : 'Buonasera'

  return (
    <motion.section
      className="intro-screen"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.6 }}
    >
      <div className="intro-grid" />
      <div className="intro-scan" />
      <button type="button" className="intro-skip" onClick={onComplete}>
        Salta <kbd>ESC</kbd>
      </button>

      <div className="intro-content">
        <Reactor active={!skipRequested} />

        <motion.div
          className="intro-brand"
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.4, duration: 0.8 }}
        >
          <span className="intro-kicker">LEARNING UNIFIED NEURAL ASSISTANT</span>
          <h1>L.U.N.A.</h1>
          <p>{greeting}</p>
        </motion.div>

        <div className="intro-boot">
          {STEPS.map((item, index) => {
            const Icon = item.icon
            const state = index < step ? 'done' : index === step ? 'active' : 'idle'
            return (
              <motion.div
                key={item.label}
                className={`boot-line boot-line--${state}`}
                initial={{ opacity: 0, x: -12 }}
                animate={{ opacity: index <= step ? 1 : 0.25, x: 0 }}
                transition={{ delay: 0.2 + index * 0.12 }}
              >
                <Icon size={14} />
                <span>{item.label}</span>
                <small>{state === 'done' ? 'ok' : state === 'active' ? item.detail : '…'}</small>
              </motion.div>
            )
          })}
        </div>

        <motion.div
          className="intro-status"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.9 }}
        >
          <span className={`status-dot ${online ? 'status-dot--live' : ''}`} />
          {online ? `Ollama attivo · ${model}` : 'Ollama non raggiungibile · avvia il server locale'}
        </motion.div>
      </div>

      <div className="intro-footer">
        <span>SESSIONE LOCALE · NESSUN DATO INVIATO</span>
        <span>L.U.N.A. v2.0</span>
      </div>
    </motion.section>
  )
}
