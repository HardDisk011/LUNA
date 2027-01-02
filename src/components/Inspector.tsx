import { Download } from 'lucide-react'

import { useI18n } from '../lib/i18n'

import type { RequestSnapshot } from '../lib/types'
import { Modal } from './Modal'

interface InspectorProps {
  snapshot: RequestSnapshot | null
  onExport: (format: 'csv' | 'json') => void
  onClose: () => void
}

export function Inspector({ snapshot, onExport, onClose }: InspectorProps) {
  const { t } = useI18n()
  return (
    <Modal
      title={t('inspector.title')}
      subtitle={t('inspector.subtitle')}
      onClose={onClose}
      wide
    >
      {!snapshot ? (
        <div className="empty-state">
          <p>{t('inspector.empty')}</p>
        </div>
      ) : (
        <>
        <div className="inspector-summary">
          {t('inspector.summary', { messages: snapshot.messages.length, tokens: snapshot.estimatedTokens })}
        </div>
        <div className="inspector-grid">
          <div className="inspector-metrics">
            <div>
              <span>{t('inspector.estimatedTokens')}</span>
              <strong>{snapshot.estimatedTokens}</strong>
            </div>
            <div>
              <span>{t('inspector.contextMessages')}</span>
              <strong>{snapshot.messages.length}</strong>
            </div>
            <div>
              <span>{t('inspector.removedMessages')}</span>
              <strong>{snapshot.trimmed}</strong>
            </div>
            <div>
              <span>{t('inspector.images')}</span>
              <strong>{snapshot.messages.reduce((sum, item) => sum + item.images, 0)}</strong>
            </div>
          </div>
          <div className="inspector-block">
            <h4>{t('inspector.systemPrompt')}</h4>
            <pre>{snapshot.system}</pre>
          </div>
          <div className="inspector-block">
            <h4>{t('inspector.contextAnchor')}</h4>
            <pre>{snapshot.reference || t('inspector.noDocument')}</pre>
          </div>
          <div className="inspector-block">
            <h4>{t('inspector.historySent')}</h4>
            <pre>
              {snapshot.messages
                .map(
                  (message, index) =>
                    `${index + 1}. [${message.role}] ${message.content.slice(0, 180)}${message.content.length > 180 ? '…' : ''}`,
                )
                .join('\n')}
            </pre>
          </div>
        </div>
        </>
      )}

      <div className="modal-actions">
        <button type="button" className="ghost-button" onClick={() => onExport('csv')}>
          <Download size={14} /> {t('inspector.exportCsv')}
        </button>
        <button type="button" className="ghost-button" onClick={() => onExport('json')}>
          <Download size={14} /> {t('inspector.exportJson')}
        </button>
      </div>
    </Modal>
  )
}
