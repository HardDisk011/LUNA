import { Download } from 'lucide-react'

import type { RequestSnapshot } from '../lib/types'
import { Modal } from './Modal'

interface InspectorProps {
  snapshot: RequestSnapshot | null
  onExport: (format: 'csv' | 'json') => void
  onClose: () => void
}

export function Inspector({ snapshot, onExport, onClose }: InspectorProps) {
  return (
    <Modal
      title="Inspector ultima richiesta"
      subtitle="Cosa ha ricevuto il modello nell'ultimo invio."
      onClose={onClose}
      wide
    >
      {!snapshot ? (
        <div className="empty-state">
          <p>Invia un messaggio per ispezionare la richiesta.</p>
        </div>
      ) : (
        <>
        <div className="inspector-summary">
          Ultima richiesta · {snapshot.messages.length} messaggi · {snapshot.estimatedTokens} token stimati
        </div>
        <div className="inspector-grid">
          <div className="inspector-metrics">
            <div>
              <span>Token stimati</span>
              <strong>{snapshot.estimatedTokens}</strong>
            </div>
            <div>
              <span>Messaggi in contesto</span>
              <strong>{snapshot.messages.length}</strong>
            </div>
            <div>
              <span>Messaggi rimossi</span>
              <strong>{snapshot.trimmed}</strong>
            </div>
            <div>
              <span>Immagini</span>
              <strong>{snapshot.messages.reduce((sum, item) => sum + item.images, 0)}</strong>
            </div>
          </div>
          <div className="inspector-block">
            <h4>System prompt</h4>
            <pre>{snapshot.system}</pre>
          </div>
          <div className="inspector-block">
            <h4>Anchor del contesto</h4>
            <pre>{snapshot.reference || 'Nessun documento allegato.'}</pre>
          </div>
          <div className="inspector-block">
            <h4>Cronologia inviata</h4>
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
          <Download size={14} /> Esporta CSV
        </button>
        <button type="button" className="ghost-button" onClick={() => onExport('json')}>
          <Download size={14} /> Esporta JSON
        </button>
      </div>
    </Modal>
  )
}
