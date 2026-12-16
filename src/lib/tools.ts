import { apiBase, authHeaders } from './desktop'
import { completeOnce, type OllamaTool } from './ollama'
import type { ChatSettings } from './settings'

export type ToolName =
  | 'calculator'
  | 'plot_function'
  | 'convert_units'
  | 'physics_constant'
  | 'web_fetch'
  | 'web_search'

export interface PlotPoint {
  x: number
  y: number
}

export interface ToolRun {
  id: string
  name: ToolName
  args: Record<string, unknown>
  status: 'ok' | 'error'
  summary: string
  result?: string
  expression?: string
  points?: PlotPoint[]
  url?: string
  meta?: Record<string, unknown>
}

const FUNCTIONS: Record<string, (...args: number[]) => number> = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  atan2: Math.atan2,
  sinh: Math.sinh,
  cosh: Math.cosh,
  tanh: Math.tanh,
  sqrt: Math.sqrt,
  cbrt: Math.cbrt,
  exp: Math.exp,
  log: Math.log10,
  log2: Math.log2,
  ln: Math.log,
  abs: Math.abs,
  floor: Math.floor,
  ceil: Math.ceil,
  round: Math.round,
  sign: Math.sign,
  min: Math.min,
  max: Math.max,
  pow: Math.pow,
  hypot: Math.hypot,
  deg: (value) => (value * 180) / Math.PI,
  rad: (value) => (value * Math.PI) / 180,
  sind: (value) => Math.sin((value * Math.PI) / 180),
  cosd: (value) => Math.cos((value * Math.PI) / 180),
  tand: (value) => Math.tan((value * Math.PI) / 180),
}

export const CONSTANTS: Record<string, number> = {
  pi: Math.PI,
  PI: Math.PI,
  tau: Math.PI * 2,
  e: Math.E,
  g: 9.80665,
  c: 299792458,
  h: 6.62607015e-34,
  hbar: 1.054571817e-34,
  kB: 1.380649e-23,
  NA: 6.02214076e23,
  R: 8.314462618,
  G: 6.6743e-11,
  eps0: 8.8541878128e-12,
  mu0: 1.25663706212e-6,
  me: 9.1093837015e-31,
  mp: 1.67262192369e-27,
  qe: 1.602176634e-19,
}

type Token =
  | { type: 'num'; value: number }
  | { type: 'ident'; value: string }
  | { type: 'op'; value: string }
  | { type: 'lparen' }
  | { type: 'rparen' }
  | { type: 'comma' }

function tokenize(input: string): Token[] {
  const tokens: Token[] = []
  let index = 0
  while (index < input.length) {
    const char = input[index]
    if (/\s/.test(char)) {
      index += 1
      continue
    }
    if (/[0-9.]/.test(char)) {
      let text = ''
      while (index < input.length && /[0-9.]/.test(input[index])) text += input[index++]
      if (input[index] === 'e' || input[index] === 'E') {
        const next = input[index + 1]
        const after = input[index + 2]
        if (/[0-9]/.test(next ?? '') || ((next === '+' || next === '-') && /[0-9]/.test(after ?? ''))) {
          text += input[index++]
          if (input[index] === '+' || input[index] === '-') text += input[index++]
          while (index < input.length && /[0-9]/.test(input[index])) text += input[index++]
        }
      }
      const value = Number(text)
      if (!Number.isFinite(value)) throw new Error(`Numero non valido: ${text}`)
      tokens.push({ type: 'num', value })
      continue
    }
    if (/[A-Za-z_]/.test(char)) {
      let text = ''
      while (index < input.length && /[A-Za-z0-9_]/.test(input[index])) text += input[index++]
      tokens.push({ type: 'ident', value: text })
      continue
    }
    if ('+-*/^%'.includes(char)) {
      tokens.push({ type: 'op', value: char })
      index += 1
      continue
    }
    if (char === '(') {
      tokens.push({ type: 'lparen' })
      index += 1
      continue
    }
    if (char === ')') {
      tokens.push({ type: 'rparen' })
      index += 1
      continue
    }
    if (char === ',') {
      tokens.push({ type: 'comma' })
      index += 1
      continue
    }
    throw new Error(`Carattere non ammesso: ${char}`)
  }
  return tokens
}

const startsPrimary = (token: Token | undefined) =>
  token?.type === 'num' || token?.type === 'ident' || token?.type === 'lparen'

class Parser {
  private position = 0

  constructor(
    private tokens: Token[],
    private scope: Record<string, number>,
  ) {}

  private peek(): Token | undefined {
    return this.tokens[this.position]
  }

  private next(): Token | undefined {
    return this.tokens[this.position++]
  }

  parse(): number {
    if (!this.tokens.length) throw new Error('Espressione vuota')
    const value = this.expression()
    if (this.position < this.tokens.length) throw new Error('Espressione non valida')
    return value
  }

  private expression(): number {
    let value = this.term()
    while (true) {
      const token = this.peek()
      if (token?.type === 'op' && (token.value === '+' || token.value === '-')) {
        this.next()
        const right = this.term()
        value = token.value === '+' ? value + right : value - right
      } else break
    }
    return value
  }

  private term(): number {
    let value = this.unary()
    while (true) {
      const token = this.peek()
      if (token?.type === 'op' && (token.value === '*' || token.value === '/' || token.value === '%')) {
        this.next()
        const right = this.unary()
        if (token.value === '*') value *= right
        else if (token.value === '/') value /= right
        else value %= right
      } else if (startsPrimary(token)) {
        value *= this.unary()
      } else break
    }
    return value
  }

  private unary(): number {
    const token = this.peek()
    if (token?.type === 'op' && (token.value === '+' || token.value === '-')) {
      this.next()
      const value = this.unary()
      return token.value === '-' ? -value : value
    }
    return this.power()
  }

  private power(): number {
    const base = this.primary()
    const token = this.peek()
    if (token?.type === 'op' && token.value === '^') {
      this.next()
      return base ** this.unary()
    }
    return base
  }

  private primary(): number {
    const token = this.next()
    if (!token) throw new Error('Espressione incompleta')
    if (token.type === 'num') return token.value
    if (token.type === 'lparen') {
      const value = this.expression()
      const close = this.next()
      if (close?.type !== 'rparen') throw new Error('Parentesi non bilanciate')
      return value
    }
    if (token.type === 'ident') {
      const name = token.value
      const args: number[] = []
      if (this.peek()?.type === 'lparen') {
        this.next()
        if (this.peek()?.type !== 'rparen') {
          while (true) {
            args.push(this.expression())
            if (this.peek()?.type === 'comma') {
              this.next()
              continue
            }
            break
          }
        }
        const close = this.next()
        if (close?.type !== 'rparen') throw new Error('Parentesi non bilanciate')
      }
      if (args.length && FUNCTIONS[name]) return FUNCTIONS[name](...args)
      if (FUNCTIONS[name] && !args.length) return FUNCTIONS[name]()
      if (name in this.scope) return this.scope[name]
      if (name in CONSTANTS) return CONSTANTS[name]
      throw new Error(`Simbolo sconosciuto: ${name}`)
    }
    throw new Error('Espressione non valida')
  }
}

export function evaluateExpression(expression: string, scope: Record<string, number> = {}): number {
  const normalized = expression.replace(/\s+/g, ' ').trim()
  const value = new Parser(tokenize(normalized), scope).parse()
  if (Number.isNaN(value)) throw new Error('Risultato non valido')
  return value
}

export function formatNumber(value: number, digits = 6): string {
  if (!Number.isFinite(value)) return value > 0 ? '∞' : value < 0 ? '−∞' : 'non definito'
  if (value !== 0 && (Math.abs(value) >= 1e7 || Math.abs(value) < 1e-4)) return value.toExponential(4)
  const rounded = Number(value.toFixed(digits))
  return String(rounded)
}

export function sampleFunction(
  expression: string,
  min = -10,
  max = 10,
  steps = 240,
): PlotPoint[] {
  if (max <= min) throw new Error('Intervallo non valido')
  const points: PlotPoint[] = []
  for (let index = 0; index <= steps; index += 1) {
    const x = min + ((max - min) * index) / steps
    try {
      const y = evaluateExpression(expression, { x })
      if (Number.isFinite(y) && Math.abs(y) < 1e12) points.push({ x, y })
    } catch {
      // skip undefined points
    }
  }
  return points
}

interface UnitInfo {
  dimension: string
  factor: number
}

const UNITS: Record<string, UnitInfo> = {
  m: { dimension: 'lunghezza', factor: 1 },
  km: { dimension: 'lunghezza', factor: 1000 },
  cm: { dimension: 'lunghezza', factor: 0.01 },
  mm: { dimension: 'lunghezza', factor: 0.001 },
  um: { dimension: 'lunghezza', factor: 1e-6 },
  nm: { dimension: 'lunghezza', factor: 1e-9 },
  mi: { dimension: 'lunghezza', factor: 1609.344 },
  ft: { dimension: 'lunghezza', factor: 0.3048 },
  in: { dimension: 'lunghezza', factor: 0.0254 },
  yd: { dimension: 'lunghezza', factor: 0.9144 },
  kg: { dimension: 'massa', factor: 1 },
  g: { dimension: 'massa', factor: 0.001 },
  mg: { dimension: 'massa', factor: 1e-6 },
  lb: { dimension: 'massa', factor: 0.45359237 },
  oz: { dimension: 'massa', factor: 0.028349523125 },
  t: { dimension: 'massa', factor: 1000 },
  s: { dimension: 'tempo', factor: 1 },
  ms: { dimension: 'tempo', factor: 0.001 },
  min: { dimension: 'tempo', factor: 60 },
  h: { dimension: 'tempo', factor: 3600 },
  day: { dimension: 'tempo', factor: 86400 },
  'm/s': { dimension: 'velocità', factor: 1 },
  'km/h': { dimension: 'velocità', factor: 1000 / 3600 },
  mph: { dimension: 'velocità', factor: 0.44704 },
  kn: { dimension: 'velocità', factor: 0.514444 },
  J: { dimension: 'energia', factor: 1 },
  kJ: { dimension: 'energia', factor: 1000 },
  cal: { dimension: 'energia', factor: 4.184 },
  kcal: { dimension: 'energia', factor: 4184 },
  Wh: { dimension: 'energia', factor: 3600 },
  kWh: { dimension: 'energia', factor: 3.6e6 },
  eV: { dimension: 'energia', factor: 1.602176634e-19 },
  N: { dimension: 'forza', factor: 1 },
  kN: { dimension: 'forza', factor: 1000 },
  dyn: { dimension: 'forza', factor: 1e-5 },
  Pa: { dimension: 'pressione', factor: 1 },
  kPa: { dimension: 'pressione', factor: 1000 },
  bar: { dimension: 'pressione', factor: 1e5 },
  atm: { dimension: 'pressione', factor: 101325 },
  L: { dimension: 'volume', factor: 0.001 },
  mL: { dimension: 'volume', factor: 1e-6 },
  'm3': { dimension: 'volume', factor: 1 },
  'm^3': { dimension: 'volume', factor: 1 },
  gal: { dimension: 'volume', factor: 0.00378541 },
  W: { dimension: 'potenza', factor: 1 },
  kW: { dimension: 'potenza', factor: 1000 },
  hp: { dimension: 'potenza', factor: 745.699872 },
}

const TEMPERATURE = new Set(['c', 'f', 'k'])

export interface Conversion {
  value: number
  from: string
  to: string
  result: number
  dimension: string
}

export function convertUnits(value: number, from: string, to: string): Conversion {
  const source = from.trim()
  const target = to.trim()
  if (TEMPERATURE.has(source.toLowerCase()) && TEMPERATURE.has(target.toLowerCase())) {
    const toKelvin = (input: number, unit: string) =>
      unit === 'c' ? input + 273.15 : unit === 'f' ? ((input - 32) * 5) / 9 + 273.15 : input
    const fromKelvin = (input: number, unit: string) =>
      unit === 'c' ? input - 273.15 : unit === 'f' ? ((input - 273.15) * 9) / 5 + 32 : input
    const kelvin = toKelvin(value, source.toLowerCase())
    return {
      value,
      from: source,
      to: target,
      result: fromKelvin(kelvin, target.toLowerCase()),
      dimension: 'temperatura',
    }
  }
  const sourceUnit = UNITS[source]
  const targetUnit = UNITS[target]
  if (!sourceUnit || !targetUnit) throw new Error(`Unità non supportata: ${!sourceUnit ? source : target}`)
  if (sourceUnit.dimension !== targetUnit.dimension)
    throw new Error(`Non posso convertire ${source} in ${target}`)
  return {
    value,
    from: source,
    to: target,
    result: (value * sourceUnit.factor) / targetUnit.factor,
    dimension: sourceUnit.dimension,
  }
}

export interface PhysicalConstant {
  name: string
  symbol: string
  value: number
  unit: string
  description: string
}

export const PHYSICAL_CONSTANTS: PhysicalConstant[] = [
  { name: 'gravità', symbol: 'g', value: 9.80665, unit: 'm/s²', description: 'Accelerazione di gravità terrestre' },
  { name: 'velocità della luce', symbol: 'c', value: 299792458, unit: 'm/s', description: 'Velocità della luce nel vuoto' },
  { name: 'costante di Planck', symbol: 'h', value: 6.62607015e-34, unit: 'J·s', description: 'Costante di Planck' },
  { name: 'Planck ridotta', symbol: 'ħ', value: 1.054571817e-34, unit: 'J·s', description: 'Costante di Planck ridotta' },
  { name: 'Boltzmann', symbol: 'k_B', value: 1.380649e-23, unit: 'J/K', description: 'Costante di Boltzmann' },
  { name: 'Avogadro', symbol: 'N_A', value: 6.02214076e23, unit: '1/mol', description: 'Numero di Avogadro' },
  { name: 'gas perfetti', symbol: 'R', value: 8.314462618, unit: 'J/(mol·K)', description: 'Costante dei gas' },
  { name: 'gravitazionale', symbol: 'G', value: 6.6743e-11, unit: 'm³/(kg·s²)', description: 'Costante di gravitazione universale' },
  { name: 'carica elementare', symbol: 'e', value: 1.602176634e-19, unit: 'C', description: 'Carica dell’elettrone' },
  { name: 'massa elettrone', symbol: 'm_e', value: 9.1093837015e-31, unit: 'kg', description: 'Massa a riposo dell’elettrone' },
  { name: 'massa protone', symbol: 'm_p', value: 1.67262192369e-27, unit: 'kg', description: 'Massa a riposo del protone' },
]

export function findConstant(query: string): PhysicalConstant | undefined {
  const needle = query.trim().toLowerCase()
  return PHYSICAL_CONSTANTS.find(
    (item) =>
      item.symbol.toLowerCase() === needle ||
      item.name.toLowerCase() === needle ||
      item.name.toLowerCase().includes(needle) ||
      item.description.toLowerCase().includes(needle),
  )
}

export const TOOL_DEFINITIONS: OllamaTool[] = [
  {
    type: 'function',
    function: {
      name: 'calculator',
      description:
        'Valuta un’espressione matematica o fisica. Supporta + - * / ^ %, parentesi, funzioni (sin, cos, tan, sqrt, log, ln, exp, abs…) e costanti (pi, e, g, c, h, kB, NA). Esempio: "9.81*2^2/2".',
      parameters: {
        type: 'object',
        properties: {
          expression: { type: 'string', description: 'Espressione da calcolare' },
        },
        required: ['expression'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'plot_function',
      description:
        'Genera i punti di un grafico per una funzione di x. Usalo quando serve una visualizzazione. Esempio: expression "sin(x)", x_min -6.28, x_max 6.28.',
      parameters: {
        type: 'object',
        properties: {
          expression: { type: 'string', description: 'Funzione in x, es. "x^2-2x+1"' },
          x_min: { type: 'number', description: 'Estremo sinistro (default -10)' },
          x_max: { type: 'number', description: 'Estremo destro (default 10)' },
        },
        required: ['expression'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'convert_units',
      description:
        'Converte unità di misura (lunghezza, massa, tempo, velocità, energia, forza, pressione, volume, potenza, temperatura).',
      parameters: {
        type: 'object',
        properties: {
          value: { type: 'number', description: 'Valore numerico' },
          from: { type: 'string', description: 'Unità di partenza, es. "km"' },
          to: { type: 'string', description: 'Unità di arrivo, es. "m"' },
        },
        required: ['value', 'from', 'to'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'physics_constant',
      description: 'Cerca il valore di una costante fisica (gravità, Planck, Boltzmann, Avogadro…).',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Nome o simbolo della costante' },
        },
        required: ['name'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'web_fetch',
      description: 'Scarica il testo di una pagina web a partire dal suo URL.',
      parameters: {
        type: 'object',
        properties: {
          url: { type: 'string', description: 'URL http/https completo' },
        },
        required: ['url'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'web_search',
      description: 'Cerca sul web e restituisce i risultati più rilevanti.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Parole chiave da cercare' },
        },
        required: ['query'],
      },
    },
  },
]

const newId = () =>
  globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`

const asString = (value: unknown) => (typeof value === 'string' ? value : '')
const asNumber = (value: unknown, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? value : typeof value === 'string' && value.trim() && Number.isFinite(Number(value)) ? Number(value) : fallback

async function backendJson(path: string, init?: RequestInit): Promise<Record<string, unknown>> {
  const headers = authHeaders(init?.headers)
  if (init?.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
  const response = await fetch(`${apiBase()}${path}`, { ...init, headers })
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>
  if (!response.ok) throw new Error(asString(data.error) || `Errore ${response.status}`)
  return data
}

export async function executeLocalTool(
  name: string,
  args: Record<string, unknown>,
): Promise<ToolRun> {
  const base: ToolRun = { id: newId(), name: name as ToolName, args, status: 'ok', summary: '' }
  try {
    switch (name) {
      case 'calculator': {
        const expression = asString(args.expression).trim()
        if (!expression) throw new Error('Espressione mancante')
        const value = evaluateExpression(expression)
        return {
          ...base,
          expression,
          result: formatNumber(value, 10),
          summary: `${expression} = ${formatNumber(value, 10)}`,
          meta: { value },
        }
      }
      case 'plot_function': {
        const expression = asString(args.expression).trim() || 'x'
        const xMin = asNumber(args.x_min, -10)
        const xMax = asNumber(args.x_max, 10)
        const points = sampleFunction(expression, xMin, xMax)
        if (points.length < 2) throw new Error('La funzione non produce punti validi nell’intervallo')
        const ys = points.map((point) => point.y)
        return {
          ...base,
          expression,
          points,
          result: `${points.length} punti`,
          summary: `Grafico di y = ${expression} su [${formatNumber(xMin, 3)}, ${formatNumber(xMax, 3)}]`,
          meta: { xMin, xMax, yMin: Math.min(...ys), yMax: Math.max(...ys) },
        }
      }
      case 'convert_units': {
        const value = asNumber(args.value, Number.NaN)
        if (!Number.isFinite(value)) throw new Error('Valore mancante')
        const conversion = convertUnits(value, asString(args.from), asString(args.to))
        return {
          ...base,
          result: formatNumber(conversion.result, 10),
          summary: `${formatNumber(value, 6)} ${conversion.from} = ${formatNumber(conversion.result, 10)} ${conversion.to}`,
          meta: { ...conversion },
        }
      }
      case 'physics_constant': {
        const found = findConstant(asString(args.name))
        if (!found) throw new Error('Costante non trovata')
        return {
          ...base,
          result: `${found.symbol} = ${formatNumber(found.value, 10)} ${found.unit}`,
          summary: `${found.name}: ${found.symbol} = ${formatNumber(found.value, 10)} ${found.unit}`,
          meta: { ...found },
        }
      }
      case 'web_fetch': {
        const url = asString(args.url)
        const data = await backendJson('/api/tools/fetch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url }),
        })
        const text = asString(data.text)
        return {
          ...base,
          url: asString(data.url) || url,
          result: text.slice(0, 6000),
          summary: `Letto ${asString(data.title) || url} · ${text.length} caratteri`,
          meta: { title: asString(data.title), truncated: Boolean(data.truncated) },
        }
      }
      case 'web_search': {
        const query = asString(args.query)
        const data = await backendJson(`/api/tools/search?q=${encodeURIComponent(query)}`)
        const results = Array.isArray(data.results) ? (data.results as { title: string; url: string; snippet: string }[]) : []
        return {
          ...base,
          result: results.map((item) => `${item.title} — ${item.url}\n${item.snippet}`).join('\n\n'),
          summary: results.length ? `${results.length} risultati per "${query}"` : `Nessun risultato per "${query}"`,
          meta: { results },
        }
      }
      default:
        throw new Error(`Strumento sconosciuto: ${name}`)
    }
  } catch (caught) {
    return { ...base, status: 'error', summary: (caught as Error).message || 'Errore dello strumento' }
  }
}

const MATH_HINT =
  /(calcola|risolvi|derivata|integrale|equazione|funzione|grafico|plot|traccia|disegna|velocit|acceleraz|forza|energia|massa|pendolo|probabilit|percentuale|area|volume|perimetro|sinistra|destra)/i
const EXPRESSION_HINT = /[\d)]\s*[+\-*/^]\s*[\d(]|=\s*[-+]?\d|sqrt\(|sin\(|cos\(|tan\(|log\(|ln\(/i
const URL_HINT = /https?:\/\/[^\s]+/i

export function shouldPlanTools(text: string): boolean {
  const value = text.trim()
  if (value.length < 3) return false
  return MATH_HINT.test(value) || EXPRESSION_HINT.test(value) || URL_HINT.test(value) || /cerca|cerca sul web|web/i.test(value)
}

export function buildToolsSystem(base: string): string {
  return [
    base,
    'STRUMENTI: hai a disposizione calcolatrice, grafici di funzioni, conversione unità, costanti fisiche, ricerca e lettura di pagine web. Usa uno strumento quando serve un calcolo esatto o un grafico; se il risultato è già disponibile, usalo per rispondere. Quando mostri un grafico descrivi brevemente cosa si vede.',
    'GRAFICI: se l’utente chiede un grafico (es. spazio-tempo, velocità-tempo, y = f(x)) chiama sempre plot_function. Se mancano dati o una formula, traccia un caso standard (es. moto rettilineo uniforme s = t) e spiega chiaramente l’ipotesi fatta. Non rifiutare la richiesta.',
  ].join('\n\n')
}

const PLOT_HINT = /(grafico|grafici|plot|traccia|tracciare|disegna|andamento|curva|diagramma)/i

function extractPlotExpression(text: string): string | null {
  const patterns = [
    /(?:grafico|plot|traccia|disegna|andamento|curva|diagramma)[^:=]*?(?:di|per|della|del)?\s*(?:y|s|v|x|f\(x\)|s\(t\)|v\(t\)|x\(t\))\s*=\s*([^\n;]+)/i,
    /(?:y|s\(t\)|v\(t\)|x\(t\)|f\(x\))\s*=\s*([^\n;]+)/i,
    /(?:grafico|plot|traccia|disegna)[^:=]*?(?:di|per)?\s*([a-zA-Z0-9xX()+\-*/^.\s]+)/i,
  ]
  for (const pattern of patterns) {
    const match = text.match(pattern)
    if (!match) continue
    const expression = match[1].replace(/[,.;]$/, '').trim()
    if (!expression || !/[xX]/.test(expression)) continue
    try {
      if (sampleFunction(expression, -10, 10, 20).length >= 2) return expression
    } catch {
      continue
    }
  }
  return null
}

interface ConceptPlot {
  expression: string
  summary: string
  xLabel: string
  yLabel: string
}

function inferConceptPlot(text: string): ConceptPlot | null {
  if (!PLOT_HINT.test(text)) return null
  const value = text.toLowerCase()
  if (/(spazio[\s-]?tempo|posizione[\s-]?tempo|diagramma orario|s\s*\(\s*t\s*\)|spostamento[^.]*tempo)/.test(value)) {
    return {
      expression: 'x',
      summary: 'Grafico spazio-tempo · moto rettilineo uniforme s = t (ipotesi v = 1 m/s)',
      xLabel: 'tempo (s)',
      yLabel: 'spazio (m)',
    }
  }
  if (/(velocit[aà][\s-]?tempo|accelerazione[\s-]?tempo|v\s*\(\s*t\s*\)|a\s*\(\s*t\s*\))/.test(value)) {
    return {
      expression: '1',
      summary: 'Grafico velocità-tempo · moto uniforme v = 1 m/s (ipotesi)',
      xLabel: 'tempo (s)',
      yLabel: 'velocità (m/s)',
    }
  }
  return null
}

function makePlotRun(
  expression: string,
  min: number,
  max: number,
  summary: string,
  xLabel = 'x',
  yLabel = 'y',
): ToolRun | null {
  let points: PlotPoint[]
  try {
    points = sampleFunction(expression, min, max)
  } catch {
    return null
  }
  if (points.length < 2) return null
  const ys = points.map((point) => point.y)
  return {
    id: newId(),
    name: 'plot_function',
    args: { expression },
    status: 'ok',
    summary,
    expression,
    points,
    meta: {
      xMin: points[0].x,
      xMax: points[points.length - 1].x,
      yMin: Math.min(...ys),
      yMax: Math.max(...ys),
      xLabel,
      yLabel,
    },
  }
}

export function inferDirectToolRuns(text: string): ToolRun[] {
  const expression = extractPlotExpression(text)
  const range = text.match(/(?:da|tra|from)\s*(-?\d+(?:\.\d+)?)[^.]*?(?:a|fino a|to|e)\s*(-?\d+(?:\.\d+)?)/i)
  const xMin = range ? Number(range[1]) : -10
  const xMax = range ? Number(range[2]) : 10

  if (expression) {
    const run = makePlotRun(expression, xMin, xMax, `Grafico di y = ${expression}`)
    if (run) return [run]
  }

  const concept = inferConceptPlot(text)
  if (concept) {
    const run = makePlotRun(
      concept.expression,
      xMin,
      xMax,
      concept.summary,
      concept.xLabel,
      concept.yLabel,
    )
    if (run) return [run]
  }

  return []
}

export async function planToolCalls(input: {
  model: string
  system: string
  messages: { role: 'user' | 'assistant'; content: string }[]
  settings: ChatSettings
  signal?: AbortSignal
}): Promise<ToolRun[]> {
  let response
  try {
    response = await completeOnce({
      model: input.model,
      system: buildToolsSystem(input.system),
      messages: input.messages,
      tools: TOOL_DEFINITIONS,
      options: {
        temperature: 0.15,
        num_ctx: input.settings.numCtx,
        keep_alive: input.settings.keepAlive,
        num_predict: 200,
      },
      signal: input.signal,
    })
  } catch {
    return []
  }
  if (!response.toolCalls.length) return []
  const runs: ToolRun[] = []
  for (const call of response.toolCalls.slice(0, 4)) {
    const raw = call.function.arguments
    let args: Record<string, unknown> = {}
    if (typeof raw === 'string') {
      try {
        args = JSON.parse(raw) as Record<string, unknown>
      } catch {
        args = {}
      }
    } else if (raw && typeof raw === 'object') {
      args = raw
    }
    if (!call.function.name) continue
    runs.push(await executeLocalTool(call.function.name, args))
  }
  return runs
}

const dedupeRuns = (runs: ToolRun[]): ToolRun[] => {
  const seen = new Set<string>()
  const result: ToolRun[] = []
  for (const run of runs) {
    const key = `${run.name}:${run.expression ?? run.url ?? run.summary}`
    if (seen.has(key)) continue
    seen.add(key)
    result.push(run)
  }
  return result
}

export async function collectToolRuns(text: string, input: {
  model: string
  system: string
  history: { role: 'user' | 'assistant'; content: string }[]
  settings: ChatSettings
  signal?: AbortSignal
  onStatus?: (status: string) => void
}): Promise<ToolRun[]> {
  const direct = inferDirectToolRuns(text)
  let planned: ToolRun[] = []
  if (shouldPlanTools(text)) {
    input.onStatus?.('Strumenti: analisi della richiesta…')
    planned = await planToolCalls({
      model: input.model,
      system: input.system,
      messages: input.history,
      settings: input.settings,
      signal: input.signal,
    })
  }
  return dedupeRuns([...direct, ...planned])
}

export function buildToolContext(runs: ToolRun[]): string {
  if (!runs.length) return ''
  const blocks = runs.map((run) => {
    const header = `[strumento: ${run.name}] ${run.status === 'error' ? 'ERRORE' : 'OK'}`
    const body = run.status === 'error' ? run.summary : run.result ?? run.summary
    return `${header}\n${run.summary}${body && body !== run.summary ? `\n${body}` : ''}`
  })
  return `Risultati degli strumenti (usali nella risposta, non inventare valori):\n\n${blocks.join('\n\n')}`
}
