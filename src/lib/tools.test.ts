import { describe, expect, it } from 'vitest'

import {
  buildToolContext,
  convertUnits,
  evaluateExpression,
  inferDirectToolRuns,
  sampleFunction,
  shouldPlanTools,
} from './tools'

describe('evaluateExpression', () => {
  it('respects operator precedence', () => {
    expect(evaluateExpression('2 + 3 * 4')).toBe(14)
    expect(evaluateExpression('(2 + 3) ^ 2')).toBe(25)
  })

  it('supports functions and constants', () => {
    expect(evaluateExpression('sqrt(16) + sin(0)')).toBeCloseTo(4)
    expect(evaluateExpression('2 * pi')).toBeCloseTo(Math.PI * 2)
  })

  it('rejects malformed input', () => {
    expect(() => evaluateExpression('2 +')).toThrow()
    expect(() => evaluateExpression('window.alert(1)')).toThrow()
  })
})

describe('unit conversion', () => {
  it('converts kilometers to meters', () => {
    const result = convertUnits(1.5, 'km', 'm')
    expect(result.result).toBeCloseTo(1500)
  })

  it('handles temperatures', () => {
    expect(convertUnits(0, "c", "f").result).toBeCloseTo(32)
    expect(convertUnits(100, "c", "k").result).toBeCloseTo(373.15)
  })
})

describe('plotting helpers', () => {
  it('samples a function across a range', () => {
    const points = sampleFunction('x^2', -2, 2, 5)
    expect(points.length).toBe(6)
    expect(points[0].y).toBeCloseTo(4)
    expect(points[5].x).toBeCloseTo(2)
  })

  it('detects direct plot requests', () => {
    const runs = inferDirectToolRuns('traccia il grafico di y = x^2')
    expect(runs).toHaveLength(1)
    expect(runs[0].name).toBe('plot_function')
    expect(runs[0].points?.length).toBeGreaterThan(1)
  })

  it('falls back to a standard space-time graph', () => {
    const runs = inferDirectToolRuns('fammi un grafico spazio tempo')
    expect(runs).toHaveLength(1)
    expect(runs[0].name).toBe('plot_function')
    expect(runs[0].meta?.xLabel).toBe('tempo (s)')
    expect(runs[0].points?.length).toBeGreaterThan(1)
  })

  it('builds model context from runs', () => {
    const [run] = inferDirectToolRuns('traccia il grafico di y = x^2')
    const context = buildToolContext([run])
    expect(context).toContain('plot_function')
    expect(context).toContain('x^2')
  })
})

describe('shouldPlanTools', () => {
  it('flags math and web requests', () => {
    expect(shouldPlanTools('calcola la derivata di x^2')).toBe(true)
    expect(shouldPlanTools('https://example.com')).toBe(true)
    expect(shouldPlanTools('ciao, come stai?')).toBe(false)
  })
})
