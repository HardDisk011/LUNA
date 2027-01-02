import { useState } from 'react'
import { Check, Copy, X } from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

import { copyText } from '../lib/clipboard'
import { useI18n } from '../lib/i18n'
import type { Artifact, ContextFile } from '../lib/types'
import { MermaidBlock } from './Markdown'
import { PdfViewer } from './PdfViewer'

interface ArtifactsProps {
  artifacts: Artifact[]
  initialIndex: number
  files: ContextFile[]
  onClose: () => void
}

export function Artifacts({ artifacts, initialIndex, files, onClose }: ArtifactsProps) {
  const [index, setIndex] = useState(Math.min(initialIndex, artifacts.length - 1))
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { t } = useI18n()
  const artifact = artifacts[index]
  const pdfSource = artifact?.kind === 'pdf' ? files.find((file) => file.name === artifact.file)?.source : undefined
  if (!artifact) return null

  const copy = async () => {
    await copyText(artifact.content)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1400)
  }

  return (
    <aside className="artifact-panel" aria-label={t('artifacts.title')}>
      <div className="artifact-panel-head">
        <div>
          <span className="section-label">// ARTIFACT</span>
          <h3>{artifact.kind === 'code' ? artifact.language?.toUpperCase() ?? t('artifacts.code') : artifact.kind.toUpperCase()}</h3>
        </div>
        <button type="button" className="icon-button" onClick={onClose} aria-label={t('artifacts.close')}>
          <X size={16} />
        </button>
      </div>

      {artifacts.length > 1 && (
        <div className="artifact-tabs">
          {artifacts.map((item, position) => (
            <button
              key={position}
              type="button"
              className={position === index ? 'artifact-tab artifact-tab--active' : 'artifact-tab'}
              onClick={() => {
                setIndex(position)
                setError(null)
              }}
            >
              {item.kind === 'code' ? item.language?.toUpperCase() ?? t('artifacts.code') : item.kind.toUpperCase()}
            </button>
          ))}
        </div>
      )}

      <div className="artifact-content">
        {artifact.kind === 'code' && <pre className="artifact-code">{artifact.content}</pre>}
        {artifact.kind === 'source' && <pre>{artifact.content}</pre>}
        {artifact.kind === 'pdf' && (
          pdfSource ? (
            <PdfViewer source={pdfSource} page={artifact.page ?? 1} query={artifact.content} file={artifact.file} />
          ) : (
            <div className="pdf-missing">
              <p>{t('artifacts.pdfMissing')}</p>
              <pre>{artifact.content}</pre>
            </div>
          )
        )}
        {artifact.kind === 'mermaid' && (
          <div className="artifact-diagram">
            <MermaidBlock code={artifact.content} />
          </div>
        )}
        {artifact.kind === 'table' && (
          <div className="message-markdown">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{artifact.content}</ReactMarkdown>
          </div>
        )}
        {error && (
          <div className="artifact-error">
            <pre>{error}</pre>
          </div>
        )}
      </div>

      <div className="artifact-panel-actions">
        <button type="button" className="ghost-button" onClick={() => void copy()}>
          {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? t('common.copied') : t('common.copy')}
        </button>
      </div>
    </aside>
  )
}
