import { useMemo, useRef, useState } from 'react'
import { CheckCircle2, ShieldAlert, ShieldCheck, Sparkles, XCircle } from 'lucide-react'

import { useI18n } from '../lib/i18n'
import type { ChatSettings } from '../lib/settings'
import type { ChatMessage } from '../lib/types'
import { critiqueAnswer, verifyCitations, type VerificationReport } from '../lib/verify'
import { Modal } from './Modal'

interface VerifyProps {
  message: ChatMessage
  model: string
  settings: ChatSettings
  onClose: () => void
}

const VERDICT = {
  ok: { icon: CheckCircle2, className: 'verdict--ok' },
  dubbio: { icon: ShieldAlert, className: 'verdict--warn' },
  errato: { icon: XCircle, className: 'verdict--bad' },
} as const

export function Verify({ message, model, settings, onClose }: VerifyProps) {
  const { t } = useI18n()
  const check = useMemo(() => message.citationCheck ?? verifyCitations(message.content, message.sources), [message])
  const [report, setReport] = useState<VerificationReport | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  const run = async () => {
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setLoading(true)
    setError(null)
    try {
      const result = await critiqueAnswer({
        model,
        settings,
        answer: message.content,
        sources: message.sources ?? [],
        signal: controller.signal,
      })
      setReport(result)
    } catch (caught) {
      const failure = caught as Error
      if (failure.name !== 'AbortError') setError(failure.message || 'Verifica non riuscita.')
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null
        setLoading(false)
      }
    }
  }

  const VerdictIcon = report ? VERDICT[report.verdetto].icon : ShieldCheck

  return (
    <Modal
      title={t('verify.title')}
      subtitle={t('verify.subtitle')}
      onClose={() => {
        abortRef.current?.abort()
        onClose()
      }}
    >
      <div className={`verify-citations${check.missing.length ? ' verify-citations--warn' : ''}`}>
        <VerdictIcon size={18} />
        <div>
          <strong>
            {t('verify.citations')}: {check.valid}/{check.total || 0} {t('chat.citationsOk')}
          </strong>
          <p>
            {check.total === 0 ? t('verify.noCitations') : check.note}
          </p>
        </div>
      </div>

      {check.knownPages.length > 0 && (
        <p className="settings-hint">
          {t('verify.citations')} · pagg. {check.knownPages.join(', ')}
        </p>
      )}

      {message.sources && message.sources.length > 0 && (
        <div className="verify-sources">
          {message.sources.map((source, index) => (
            <div key={`${source.label}-${index}`} className="verify-source">
              <strong>{source.label}</strong>
              <p>{source.text.slice(0, 240)}</p>
            </div>
          ))}
        </div>
      )}

      {error && <div className="chat-error">{error}</div>}

      {report && (
        <div className={`verify-report ${VERDICT[report.verdetto].className}`}>
          <div className="verify-verdict">
            {(() => {
              const Icon = VERDICT[report.verdetto].icon
              return <Icon size={18} />
            })()}
            <strong>
              {t('verify.verdict')}: {report.verdetto}
            </strong>
          </div>
          {report.sintesi && <p>{report.sintesi}</p>}
          {report.problemi.length > 0 && (
            <div className="verify-list">
              <h4>{t('verify.problems')}</h4>
              <ul>
                {report.problemi.map((item, index) => (
                  <li key={index}>{item}</li>
                ))}
              </ul>
            </div>
          )}
          {report.correzioni.length > 0 && (
            <div className="verify-list">
              <h4>{t('verify.fixes')}</h4>
              <ul>
                {report.correzioni.map((item, index) => (
                  <li key={index}>{item}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      <div className="modal-actions">
        <button type="button" className="ghost-button" onClick={onClose}>
          {t('verify.close')}
        </button>
        <button type="button" className="primary-button" disabled={loading} onClick={() => void run()}>
          <Sparkles size={14} /> {loading ? t('verify.running') : t('verify.run')}
        </button>
      </div>
    </Modal>
  )
}
