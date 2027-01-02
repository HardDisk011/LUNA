import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Highlighter, Trash2, X } from 'lucide-react'

import {
  annotationsFor,
  createAnnotation,
  loadAnnotations,
  saveAnnotations,
  type Annotation,
  type AnnotationColor,
  type AnnotationRect,
} from '../lib/annotations'

import { useI18n } from '../lib/i18n'
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
const pdfWorkerSrc = workerSrc

interface PdfViewerProps {
  source: Blob
  page: number
  query: string
  file?: string
}

const COLORS: AnnotationColor[] = ['yellow', 'green', 'pink', 'blue']

interface PendingSelection {
  quote: string
  rects: AnnotationRect[]
}

export function PdfViewer({ source, page, query, file }: PdfViewerProps) {
  const { t } = useI18n()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const textRef = useRef<HTMLDivElement>(null)
  const pageRef = useRef<HTMLDivElement>(null)
  const [current, setCurrent] = useState(page)
  const [pages, setPages] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [annotations, setAnnotations] = useState<Annotation[]>(() => loadAnnotations())
  const [pending, setPending] = useState<PendingSelection | null>(null)
  const [color, setColor] = useState<AnnotationColor>('yellow')
  const [noteDraft, setNoteDraft] = useState('')
  const [panelOpen, setPanelOpen] = useState(false)

  useEffect(() => {
    setCurrent(page)
    setPending(null)
  }, [page, source])

  useEffect(() => {
    setCurrent((value) => Math.min(value, pages || value))
  }, [pages])

  const fileAnnotations = useMemo(
    () => (file ? annotationsFor(annotations, file) : []),
    [annotations, file],
  )
  const pageAnnotations = useMemo(
    () => fileAnnotations.filter((annotation) => annotation.page === current),
    [fileAnnotations, current],
  )

  useEffect(() => {
    let alive = true
    let renderTask: { cancel: () => void; promise: Promise<void> } | null = null
    void (async () => {
      try {
        const pdfjs = await import('pdfjs-dist')
        pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerSrc
        const document = await pdfjs.getDocument({ data: await source.arrayBuffer() }).promise
        if (!alive) return
        setPages(document.numPages)
        const safePage = Math.min(Math.max(1, current), document.numPages)
        const pdfPage = await document.getPage(safePage)
        const viewport = pdfPage.getViewport({ scale: 1.2 })
        const canvas = canvasRef.current
        if (!canvas) return
        canvas.width = viewport.width
        canvas.height = viewport.height
        const context = canvas.getContext('2d')
        if (!context) return
        renderTask = pdfPage.render({ canvas, canvasContext: context, viewport })
        await renderTask.promise

        const textLayer = textRef.current
        if (textLayer) {
          textLayer.innerHTML = ''
          textLayer.style.width = `${viewport.width}px`
          textLayer.style.height = `${viewport.height}px`
          const textContent = await pdfPage.getTextContent()
          const TextLayerClass = (
            pdfjs as unknown as {
              TextLayer?: new (args: {
                textContentSource: typeof textContent
                container: HTMLElement
                viewport: typeof viewport
              }) => { render: () => Promise<void> }
            }
          ).TextLayer
          const render = (
            pdfjs as unknown as {
              renderTextLayer?: (args: {
                textContentSource: typeof textContent
                container: HTMLElement
                viewport: typeof viewport
                textDivs: HTMLElement[]
              }) => { promise: Promise<void> }
            }
          ).renderTextLayer
          if (TextLayerClass) {
            await new TextLayerClass({ textContentSource: textContent, container: textLayer, viewport }).render()
          } else if (render) {
            await render({
              textContentSource: textContent,
              container: textLayer,
              viewport,
              textDivs: [],
            }).promise
          } else {
            textContent.items.forEach((item) => {
              if (!('str' in item)) return
              const div = globalThis.document.createElement('span')
              div.textContent = String(item.str)
              textLayer.appendChild(div)
              textLayer.appendChild(globalThis.document.createTextNode(' '))
            })
          }
          highlight(textLayer, query)
        }
      } catch (caught) {
        if (alive) setError((caught as Error).message || t('pdf.openError'))
      }
    })()
    return () => {
      alive = false
      renderTask?.cancel()
    }
  }, [source, current, query])

  const captureSelection = () => {
    const selection = window.getSelection()
    const page = pageRef.current
    if (!selection || selection.isCollapsed || !page || !selection.rangeCount) {
      setPending(null)
      return
    }
    const quote = selection.toString().replace(/\s+/g, ' ').trim()
    if (quote.length < 2) {
      setPending(null)
      return
    }
    const pageRect = page.getBoundingClientRect()
    const rects: AnnotationRect[] = []
    for (let index = 0; index < selection.rangeCount; index += 1) {
      const range = selection.getRangeAt(index)
      for (const rect of Array.from(range.getClientRects())) {
        if (rect.width < 2 || rect.height < 2) continue
        rects.push({
          x: (rect.left - pageRect.left) / pageRect.width,
          y: (rect.top - pageRect.top) / pageRect.height,
          w: rect.width / pageRect.width,
          h: rect.height / pageRect.height,
        })
      }
    }
    if (!rects.length) {
      setPending(null)
      return
    }
    setPending({ quote: quote.slice(0, 400), rects })
    setNoteDraft('')
  }

  const persist = (next: Annotation[]) => {
    setAnnotations(next)
    saveAnnotations(next)
  }

  const savePending = () => {
    if (!file || !pending) return
    const annotation = createAnnotation({
      file,
      page: current,
      quote: pending.quote,
      note: noteDraft.trim() || undefined,
      color,
      rects: pending.rects,
    })
    persist([...annotations, annotation])
    setPending(null)
    setNoteDraft('')
    window.getSelection()?.removeAllRanges()
  }

  const remove = (id: string) => {
    persist(annotations.filter((annotation) => annotation.id !== id))
  }

  if (error) return <pre className="artifact-error">{error}</pre>

  return (
    <div className="pdf-viewer">
      <div className="pdf-toolbar">
        <button type="button" className="icon-button" disabled={current <= 1} onClick={() => setCurrent((v) => v - 1)}>
          <ChevronLeft size={14} />
        </button>
        <span>
          Pag. {current}
          {pages ? ` / ${pages}` : ''}
        </span>
        <button type="button" className="icon-button" disabled={pages ? current >= pages : false} onClick={() => setCurrent((v) => v + 1)}>
          <ChevronRight size={14} />
        </button>
        {file && (
          <button
            type="button"
            className={`ghost-button${panelOpen ? ' ghost-button--active' : ''}`}
            onClick={() => setPanelOpen((value) => !value)}
            title="Evidenziazioni e note"
          >
            <Highlighter size={14} /> {fileAnnotations.length}
          </button>
        )}
      </div>

      {panelOpen && file && (
        <div className="annotation-panel">
          <div className="annotation-panel-head">
            <strong>Evidenziazioni</strong>
            <button type="button" className="icon-button" onClick={() => setPanelOpen(false)} aria-label={t('pdf.close')}>
              <X size={13} />
            </button>
          </div>
          {fileAnnotations.length === 0 ? (
            <p className="settings-hint">Seleziona del testo nel PDF per evidenziarlo.</p>
          ) : (
            <div className="annotation-list">
              {fileAnnotations.map((annotation) => (
                <div key={annotation.id} className={`annotation-item annotation-item--${annotation.color}`}>
                  <button type="button" className="annotation-jump" onClick={() => setCurrent(annotation.page)}>
                    <span>pag. {annotation.page}</span>
                    <p>{annotation.quote}</p>
                    {annotation.note && <small>{annotation.note}</small>}
                  </button>
                  <button type="button" className="icon-button" onClick={() => remove(annotation.id)} aria-label={t('pdf.delete')}>
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="pdf-stage">
        <div className="pdf-page" ref={pageRef}>
          <canvas ref={canvasRef} />
          <div ref={textRef} className="pdf-text-layer" onMouseUp={captureSelection} />
          <div className="pdf-annotations">
            {pageAnnotations.map((annotation) =>
              annotation.rects.map((rect, index) => (
                <span
                  key={`${annotation.id}-${index}`}
                  className={`pdf-annotation pdf-annotation--${annotation.color}`}
                  style={{
                    left: `${rect.x * 100}%`,
                    top: `${rect.y * 100}%`,
                    width: `${rect.w * 100}%`,
                    height: `${rect.h * 100}%`,
                  }}
                  title={annotation.note ?? annotation.quote}
                />
              )),
            )}
          </div>
        </div>
      </div>

      {pending && (
        <div className="annotation-editor">
          <p className="annotation-quote">“{pending.quote.slice(0, 140)}”</p>
          <div className="annotation-editor-row">
            <div className="annotation-colors">
              {COLORS.map((value) => (
                <button
                  key={value}
                  type="button"
                  className={`annotation-color annotation-color--${value}${color === value ? ' annotation-color--active' : ''}`}
                  onClick={() => setColor(value)}
                  aria-label={`Colore ${value}`}
                />
              ))}
            </div>
            <input
              value={noteDraft}
              onChange={(event) => setNoteDraft(event.target.value)}
              placeholder="Nota (opzionale)"
              onKeyDown={(event) => {
                if (event.key === 'Enter') savePending()
                if (event.key === 'Escape') setPending(null)
              }}
            />
            <button type="button" className="primary-button" onClick={savePending}>
              Evidenzia
            </button>
            <button type="button" className="ghost-button" onClick={() => setPending(null)}>
              Annulla
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

function highlight(container: HTMLElement, source: string) {
  const text = source.replace(/\[pag\. \d+\]\s*/gi, '').trim()
  const words = text.split(/\s+/).filter((word) => word.length > 4).slice(0, 8)
  if (!words.length) return
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT)
  const nodes: Text[] = []
  while (walker.nextNode()) nodes.push(walker.currentNode as Text)
  for (const node of nodes) {
    const value = node.nodeValue ?? ''
    const lower = value.toLowerCase()
    const word = words.find((candidate) => lower.includes(candidate.toLowerCase()))
    if (!word) continue
    const index = lower.indexOf(word.toLowerCase())
    if (index < 0) continue
    const range = document.createRange()
    range.setStart(node, index)
    range.setEnd(node, Math.min(value.length, index + word.length))
    const mark = document.createElement('mark')
    mark.className = 'pdf-highlight'
    range.surroundContents(mark)
  }
}
