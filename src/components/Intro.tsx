import { isNativeMobile } from '../lib/platform'

interface IntroProps {
  onDone: () => void
}

export function Intro({ onDone }: IntroProps) {
  const native = isNativeMobile()

  return (
    <section className="intro" aria-label="Introduzione L.U.N.A.">
      <div className="intro-frame">
        <div className="intro-brand">
          <div className="intro-mark">L</div>
          <div>
            <p className="intro-kicker">L.U.N.A. SYSTEM</p>
            <h1>L.U.N.A.</h1>
            <p className="intro-sub">Learning Unified Neural Assistant</p>
          </div>
        </div>

        <div className="intro-copy">
          {native ? (
            <>
              <p>Assistente di studio sul tuo dispositivo Android, con il modello AI che preferisci.</p>
              <p className="intro-muted">
                Modalità BYOK · sessioni e note salvate sul dispositivo · configura Base URL, chiave API e modello nelle Impostazioni
              </p>
            </>
          ) : (
            <>
              <p>Assistente di studio locale. I tuoi documenti restano sul tuo computer.</p>
              <p className="intro-muted">Backend Python · Ollama locale · sessioni salvate nel browser</p>
            </>
          )}
        </div>

        <div className="intro-actions">
          <button type="button" className="primary-button" onClick={onDone}>
            Entra
          </button>
        </div>
      </div>
    </section>
  )
}
