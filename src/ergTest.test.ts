import { describe, expect, it } from 'vitest'
import { describeFloor, evaluateErgStep, evaluateFloorStage, toleranceFor, type PowerPoint } from './ergTest.ts'

/** Four readings a second for 20 s; power moves from `from` to `to` with a 2 s time constant. */
function ramp(from: number, to: number, startMs = 0, seconds = 20): PowerPoint[] {
  const out: PowerPoint[] = []
  for (let ms = 0; ms <= seconds * 1000; ms += 250) {
    out.push({ t: startMs + ms, powerW: to + (from - to) * Math.exp(-ms / 2000) })
  }
  return out
}

describe('ERG step judgement', () => {
  it('uses 10 W or 8 %, whichever is larger', () => {
    expect(toleranceFor(100)).toBe(10)
    expect(toleranceFor(300)).toBe(24)
  })

  it('passes when power settles on the target', () => {
    const r = evaluateErgStep(ramp(120, 180), 180, 0, 20000)
    expect(r.pass).toBe(true)
    expect(r.meanW).toBe(180)
    expect(r.settleS).toBeGreaterThan(1)
    expect(r.settleS).toBeLessThan(8)
  })

  it('finds the settle time with one reading a second and uneven timing', () => {
    // As reported by a real trainer: readings 980 to 1010 ms apart.
    const samples: PowerPoint[] = []
    let t = 0
    for (let i = 0; i < 21; i++) {
      samples.push({ t, powerW: 180 + (120 - 180) * Math.exp(-t / 2000) + (i % 2 ? 3 : -3) })
      t += i % 3 === 0 ? 980 : 1010
    }
    const r = evaluateErgStep(samples, 180, 0, 20000)
    expect(r.pass).toBe(true)
    expect(r.settleS).not.toBeNull()
    expect(r.settleS).toBeLessThan(6)
  })

  it('fails when the trainer ignores the target', () => {
    const r = evaluateErgStep(ramp(120, 120), 180, 0, 20000)
    expect(r.pass).toBe(false)
    expect(r.settleS).toBeNull()
    expect(r.reason).toBe('held 120 W instead of 180 W')
  })

  it('says so when the rider is not pedalling', () => {
    const r = evaluateErgStep(ramp(0, 0), 150, 0, 20000)
    expect(r.pass).toBe(false)
    expect(r.reason).toContain('pedalling')
  })

  it('fails without readings and ignores readings outside the step', () => {
    expect(evaluateErgStep([], 150, 0, 20000).reason).toBe('no power readings')
    const r = evaluateErgStep(ramp(150, 150, 50000), 150, 0, 20000)
    expect(r.meanW).toBeNull()
  })
})

describe('minimum resistance test', () => {
  /** One reading a second for `seconds`, starting at `from` ms. */
  const readings = (from: number, seconds: number, powerW: number, cadenceRpm: number | null) =>
    Array.from({ length: seconds }, (_, i) => ({ t: from + i * 1000, powerW, cadenceRpm }))

  it('reads the power and cadence at the end of a stage', () => {
    const samples = [...readings(0, 10, 160, 60), ...readings(10_000, 10, 95, 72)]
    const stage = evaluateFloorStage(samples, 40, 70, 0, 20_000)
    expect(stage).toEqual({ askedRpm: 70, cadenceRpm: 72, powerW: 95, aboveTarget: true })
  })

  it('counts a stage that reached the low target as no minimum', () => {
    const stage = evaluateFloorStage(readings(0, 20, 44, 100), 40, 100, 0, 20_000)
    expect(stage.aboveTarget).toBe(false)
  })

  it('says which targets force a low cadence', () => {
    const stages = [
      { askedRpm: 70, cadenceRpm: 71, powerW: 62, aboveTarget: true },
      { askedRpm: 85, cadenceRpm: 86, powerW: 92, aboveTarget: true },
      { askedRpm: 100, cadenceRpm: 99, powerW: 125, aboveTarget: true },
    ]
    const text = describeFloor(stages, 40)
    expect(text).toContain('cannot go below 62 W at 71 rpm, 92 W at 86 rpm, 125 W at 99 rpm')
    expect(text).toContain('Targets under about 62 W force a cadence below 71 rpm')
  })

  it('says when low targets are fine, and when nothing was measured', () => {
    const fine = [70, 85, 100].map((rpm) => ({ askedRpm: rpm, cadenceRpm: rpm, powerW: 41, aboveTarget: false }))
    expect(describeFloor(fine, 40)).toBe('The trainer went down to 40 W even at 100 rpm: low targets work in this gear.')
    expect(describeFloor([{ askedRpm: 70, cadenceRpm: null, powerW: null, aboveTarget: false }], 40)).toContain('were you pedalling')
  })
})
