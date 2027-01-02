import { useState } from 'react'
import { HardDrive, Trash2 } from 'lucide-react'

import { useI18n } from '../lib/i18n'
import type { OllamaModel } from '../lib/ollama'
import { Modal } from './Modal'

interface ModelManagerProps {
  models: OllamaModel[]
  activeModel: string
  onDelete: (name: string) => void
  onClose: () => void
}

export function formatSize(bytes: number): string {
  if (!bytes) return '—'
  const gb = bytes / 1024 ** 3
  return gb >= 1 ? `${gb.toFixed(1)} GB` : `${(bytes / 1024 ** 2).toFixed(0)} MB`
}

export function ModelManager({ models, activeModel, onDelete, onClose }: ModelManagerProps) {
  const [confirming, setConfirming] = useState<string | null>(null)
  const { t } = useI18n()
  const total = models.reduce((sum, model) => sum + model.size, 0)
  const max = Math.max(...models.map((model) => model.size), 1)

  return (
    <Modal
      title={t('modelManager.title')}
      subtitle={t('modelManager.subtitle')}
      onClose={onClose}
      wide
    >
      <div className="storage-summary">
        <HardDrive size={20} />
        <div>
          <strong>{formatSize(total)}</strong>
          <span>{t('modelManager.occupied', { count: models.length })}</span>
        </div>
      </div>

      <div className="model-manager-list">
        {models.map((model) => (
          <div key={model.name} className="model-manager-row">
            <div className="model-manager-head">
              <div>
                <strong>{model.name}</strong>
                {model.name === activeModel && <span className="tag tag--ready">{t('modelManager.active')}</span>}
              </div>
              <span className="muted">{formatSize(model.size)}</span>
            </div>
            <div className="model-manager-track">
              <div style={{ width: `${Math.max(3, (model.size / max) * 100)}%` }} />
            </div>
            <div className="model-manager-actions">
              <small>{new Date(model.modified).toLocaleDateString('it-IT')}</small>
              {confirming === model.name ? (
                <div className="confirm-inline">
                  <button
                    type="button"
                    className="danger-button"
                    disabled={model.name === activeModel}
                    onClick={() => {
                      onDelete(model.name)
                      setConfirming(null)
                    }}
                  >
                    {t('modelManager.confirmRemoval')}
                  </button>
                  <button type="button" className="text-button" onClick={() => setConfirming(null)}>
                    {t('modelManager.cancel')}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="text-button"
                  disabled={model.name === activeModel}
                  title={model.name === activeModel ? t('modelManager.cannotRemoveActive') : t('modelManager.removeModel')}
                  onClick={() => setConfirming(model.name)}
                >
                  <Trash2 size={13} /> {t('modelManager.remove')}
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </Modal>
  )
}
