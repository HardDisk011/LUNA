import { useEffect, useMemo, useState } from 'react'
import { Code2, FileCode2, FileText, Table2 } from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import remarkBreaks from 'remark-breaks'
import remarkGfm from 'remark-gfm'

import { parseArtifacts } from '../lib/markdown'
import type { Artifact } from '../lib/types'

interface MarkdownProps {
  content: string
  onArtifact: (artifact: Artifact, index: number) => void
  onCitation?: (page: number) => void
}

let mermaidCounter = 0

export function MermaidBlock({ code }: { code: string }) {
  const [svg, setSvg] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    const id = `mermaid-${(mermaidCounter += 1)}`
    void import('mermaid')
      .then((module) => {
        const mermaid = module.default
        mermaid.initialize({ startOnLoad: false, theme: 'dark' })
        return mermaid.render(id, code)
      })
      .then((result) => {
        if (alive) setSvg(result.svg)
      })
      .catch((caught: Error) => {
        if (alive) setError(caught.message)
      })
    return () => {
      alive = false
    }
  }, [code])

  if (error) return <pre className="mermaid-error">{error}</pre>
  if (!svg) return <pre className="mermaid-loading">… diagramma</pre>
  return <div className="mermaid-block" dangerouslySetInnerHTML={{ __html: svg }} />
}

export function Markdown({ content, onArtifact, onCitation }: MarkdownProps) {
  const artifacts = useMemo(() => parseArtifacts(content), [content])
  const rendered = useMemo(
    () =>
      onCitation
        ? content.replace(/\[pag\.\s*(\d+)\]/gi, (match, page: string) => `[${match}](#luna-citation-${page})`)
        : content,
    [content, onCitation],
  )

  return (
    <div className="message-markdown">
      <div className="message-table-wrap">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkBreaks]}
        components={{
          code({ className, children }) {
            const language = /language-(\w+)/.exec(className ?? '')?.[1] ?? ''
            const value = String(children).replace(/\n$/, '')
            if (language === 'mermaid') return <MermaidBlock code={value} />
            return <code className={className}>{children}</code>
          },
          a({ href, children }) {
            const citation = href?.match(/^#luna-citation-(\d+)$/)
            if (citation && onCitation) {
              return (
                <button type="button" className="citation-link" onClick={() => onCitation(Number(citation[1]))}>
                  {children}
                </button>
              )
            }
            return (
              <a href={href} target="_blank" rel="noreferrer">
                {children}
              </a>
            )
          },
        }}
      >
        {rendered}
      </ReactMarkdown>
      </div>

      {artifacts.length > 0 && (
        <div className="artifact-buttons message-actions">
          {artifacts.map((artifact, index) => (
            <button
              key={`${artifact.kind}-${index}`}
              type="button"
              className="artifact-trigger"
              onClick={() => onArtifact(artifact, index)}
            >
              {artifact.kind === 'code' ? (
                <Code2 size={12} />
              ) : artifact.kind === 'table' ? (
                <Table2 size={12} />
              ) : artifact.kind === 'mermaid' ? (
                <FileCode2 size={12} />
              ) : (
                <FileText size={12} />
              )}
              {artifact.kind === 'code'
                ? `Codice ${artifact.language?.toUpperCase() ?? ''}`.trim()
                : artifact.kind === 'table'
                  ? 'Tabella'
                  : artifact.kind === 'mermaid'
                    ? 'Diagramma'
                    : 'Fonte'}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
