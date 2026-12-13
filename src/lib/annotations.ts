export type AnnotationColor = 'yellow' | 'green' | 'pink' | 'blue'

export interface AnnotationRect {
  x: number
  y: number
  w: number
  h: number
}

export interface Annotation {
  id: string
  file: string
  page: number
  quote: string
  note?: string
  color: AnnotationColor
  rects: AnnotationRect[]
  createdAt: number
}

const KEY = 'luna-annotations-v1'

const sanitizeRect = (value: unknown): AnnotationRect | null => {
  if (!value || typeof value !== 'object') return null
  const rect = value as Partial<AnnotationRect>
  if (
    typeof rect.x !== 'number' ||
    typeof rect.y !== 'number' ||
    typeof rect.w !== 'number' ||
    typeof rect.h !== 'number'
  )
    return null
  return { x: rect.x, y: rect.y, w: rect.w, h: rect.h }
}

const normalize = (value: unknown): Annotation | null => {
  if (!value || typeof value !== 'object') return null
  const item = value as Partial<Annotation>
  if (typeof item.id !== 'string' || typeof item.file !== 'string' || typeof item.page !== 'number') return null
  return {
    id: item.id,
    file: item.file,
    page: item.page,
    quote: typeof item.quote === 'string' ? item.quote : '',
    note: typeof item.note === 'string' ? item.note : undefined,
    color: (['yellow', 'green', 'pink', 'blue'] as AnnotationColor[]).includes(item.color as AnnotationColor)
      ? (item.color as AnnotationColor)
      : 'yellow',
    rects: Array.isArray(item.rects)
      ? item.rects.map(sanitizeRect).filter((rect): rect is AnnotationRect => Boolean(rect))
      : [],
    createdAt: typeof item.createdAt === 'number' ? item.createdAt : Date.now(),
  }
}

export function loadAnnotations(): Annotation[] {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed)
      ? parsed.map(normalize).filter((item): item is Annotation => Boolean(item))
      : []
  } catch {
    return []
  }
}

export function saveAnnotations(annotations: Annotation[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(annotations.slice(0, 2000)))
  } catch {
    return
  }
}

export function annotationsFor(annotations: Annotation[], file: string, page?: number): Annotation[] {
  return annotations
    .filter((item) => item.file === file && (page === undefined || item.page === page))
    .sort((a, b) => a.page - b.page || a.createdAt - b.createdAt)
}

export function createAnnotation(input: Omit<Annotation, 'id' | 'createdAt'>): Annotation {
  return {
    ...input,
    id: globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    createdAt: Date.now(),
  }
}
