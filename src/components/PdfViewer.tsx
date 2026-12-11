import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'

import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
const pdfWorkerSrc = workerSrc

interface PdfViewerProps {
  source: Blob
  page: number
  query: string
}

export function PdfViewer({ source, page, query }: PdfViewerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const textRef = useRef<HTMLDivElement>(null)
  const [current, setCurrent] = useState(page)
  const [pages, setPages] = useState(0)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setCurrent(page)
  }, [page, source])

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
        if (alive) setError((caught as Error).message || 'Impossibile aprire il PDF.')
      }
    })()
    return () => {
      alive = false
      renderTask?.cancel()
    }
  }, [source, current, query])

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
      </div>
      <div className="pdf-stage">
        <div className="pdf-page">
          <canvas ref={canvasRef} />
          <div ref={textRef} className="pdf-text-layer" />
        </div>
      </div>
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
