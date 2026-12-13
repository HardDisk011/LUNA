export const MAX_CHARS = 120000

export const isImageFile = (file: File) => file.type.startsWith('image/')

export const isSupportedFile = (file: File) =>
  /\.(pdf|txt|md|csv|json|js|ts|tsx|jsx|html|css|py|java|cpp|c|xml|yml|yaml)$/i.test(file.name) ||
  file.type.startsWith('text/')

export async function extractImage(file: File): Promise<{ name: string; base64: string }> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height))
  const width = Math.max(1, Math.round(bitmap.width * scale))
  const height = Math.max(1, Math.round(bitmap.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas non disponibile.')
  context.drawImage(bitmap, 0, 0, width, height)
  bitmap.close()
  return {
    name: file.name,
    base64: canvas.toDataURL('image/jpeg', 0.85).split(',')[1] ?? '',
  }
}

async function ocrCanvas(canvas: HTMLCanvasElement, langs = 'ita+eng'): Promise<string | null> {
  try {
    const mod = (await import('tesseract.js')) as typeof import('tesseract.js')
    const result = await mod.recognize(canvas, langs, { logger: () => undefined })
    return result?.data?.text?.trim() || null
  } catch {
    return null
  }
}

export async function ocrDataUrl(dataUrl: string, langs = 'ita+eng'): Promise<string> {
  try {
    const mod = (await import('tesseract.js')) as typeof import('tesseract.js')
    const result = await mod.recognize(dataUrl, langs, { logger: () => undefined })
    return result?.data?.text?.trim() || ''
  } catch {
    return ''
  }
}

export async function extractFile(file: File): Promise<{ name: string; text: string; source?: Blob }> {
  if (file.name.toLowerCase().endsWith('.pdf') || file.type === 'application/pdf') {
    const pdfjs = await import('pdfjs-dist')
    const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default
    const data = await file.arrayBuffer()
    const document = await pdfjs.getDocument({ data }).promise
    const pages: string[] = []
    try {
      for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
        const page = await document.getPage(pageNumber)
        const content = await page.getTextContent()
        let text = content.items
          .map((item) => ('str' in item ? String(item.str) : ''))
          .join(' ')
          .replace(/[ \t]+/g, ' ')
          .trim()

        if (text.length < 30) {
          try {
            const viewport = page.getViewport({ scale: 1.6 })
            const canvas = (globalThis.document as Document).createElement('canvas')
            canvas.width = Math.ceil(viewport.width)
            canvas.height = Math.ceil(viewport.height)
            const ctx = canvas.getContext('2d')
            if (ctx) {
              await page.render({ canvas, canvasContext: ctx, viewport } as any).promise
              const ocr = await ocrCanvas(canvas)
              if (ocr) text = ocr
            }
          } catch {
            /* keep extracted text */
          }
        }

        if (!text) text = '[nessun testo estraibile]'
        pages.push(`[pag. ${pageNumber}] ${text}`)
      }
    } finally {
      await document.cleanup()
    }
    return { name: file.name, text: pages.join('\n\n').slice(0, MAX_CHARS), source: file }
  }

  return { name: file.name, text: (await file.text()).slice(0, MAX_CHARS) }
}
