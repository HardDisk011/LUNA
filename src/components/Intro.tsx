interface IntroProps {
  onDone: () => void
}

export function Intro({ onDone }: IntroProps) {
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
          <p>Assistente di studio locale. I tuoi documenti restano sul tuo computer.</p>
          <p className="intro-muted">Backend Python · Ollama locale · sessioni salvate nel browser</p>
        </div>

        <div className="intro-actions">
          <button type="button" className="primary-button" onClick={onDone}>
            Entra
          </button>
          <span className="intro-hint">Premi Invio per continuare</span>
        </div>
      </div>
    </section>
  )
}
