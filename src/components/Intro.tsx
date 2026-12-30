import { useI18n } from '../lib/i18n'
import { isNativeMobile, isSelfhostedEdition } from '../lib/platform'

interface IntroProps {
  onDone: () => void
}

export function Intro({ onDone }: IntroProps) {
  const { t } = useI18n()
  const native = isNativeMobile()
  const selfhosted = isSelfhostedEdition()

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
          {selfhosted ? (
            <>
              <p>{t('intro.selfhosted')}</p>
              <p className="intro-muted">{t('intro.selfhostedMuted')}</p>
            </>
          ) : native ? (
            <>
              <p>{t('intro.native')}</p>
              <p className="intro-muted">{t('intro.nativeMuted')}</p>
            </>
          ) : (
            <>
              <p>{t('intro.local')}</p>
              <p className="intro-muted">{t('intro.localMuted')}</p>
            </>
          )}
        </div>

        <div className="intro-actions">
          <button type="button" className="primary-button" onClick={onDone}>
            {t('intro.enter')}
          </button>
        </div>
      </div>
    </section>
  )
}
