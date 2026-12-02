import { describe, expect, it } from 'vitest'
import { BUILTIN_WORKOUTS } from './builtin.ts'
import { flatten, powerAt, segmentAt, splitAt, totalDuration, type Block } from './workout.ts'

const step = (durationS: number, power: number, extra: object = {}): Block => ({ type: 'step', kind: 'steady', durationS, power, ...extra })

/** Target and step kind for every second, the way the player sees the workout. */
const timeline = (blocks: Block[]) => {
  const segments = flatten(blocks)
  const out: { kind: string; power: number }[] = []
  for (let t = 0; t < totalDuration(segments); t++) {
    const s = segmentAt(segments, t)!
    out.push({ kind: s.kind, power: powerAt(s, t + 0.5) })
  }
  return out
}

/** Same steps second by second; a cut ramp may differ by its rounding (0.1 % of FTP). */
const same = (a: ReturnType<typeof timeline>, b: ReturnType<typeof timeline>, what: string) => {
  expect(a.length, what).toBe(b.length)
  const off = a.findIndex((x, i) => x.kind !== b[i].kind || Math.abs(x.power - b[i].power) > 0.001)
  expect(off, `${what}: differs at second ${off}`).toBe(-1)
}

describe('splitAt', () => {
  it('keeps the timeline of every built-in workout, wherever it is cut', () => {
    for (const w of BUILTIN_WORKOUTS) {
      const whole = timeline(w.blocks)
      for (let t = 0; t <= whole.length; t += 7) {
        const { before, after } = splitAt(w.blocks, t)
        expect(totalDuration(flatten(before)), `${w.name} at ${t}`).toBe(t)
        same(timeline([...before, ...after]), whole, `${w.name} cut at ${t}`)
        same(timeline(after), whole.slice(t), `${w.name} rest from ${t}`)
      }
    }
  })

  it('cuts a ramp at its value at that moment', () => {
    const { before, after } = splitAt([{ type: 'step', kind: 'warmup', durationS: 100, power: 0.4, powerEnd: 0.8 }], 25)
    expect(before).toEqual([{ type: 'step', kind: 'warmup', durationS: 25, power: 0.4, powerEnd: 0.5 }])
    expect(after).toEqual([{ type: 'step', kind: 'warmup', durationS: 75, power: 0.5, powerEnd: 0.8 }])
  })

  it('splits a repeat into the runs done, the cut run and the runs to come', () => {
    const intervals: Block = { type: 'repeat', count: 4, blocks: [step(30, 1.2), step(30, 0.5)] }
    const { before, after } = splitAt([step(60, 0.6), intervals, step(60, 0.5)], 60 + 2 * 60 + 40)
    expect(before).toEqual([step(60, 0.6), { type: 'repeat', count: 2, blocks: [step(30, 1.2), step(30, 0.5)] }, step(30, 1.2), step(10, 0.5)])
    // one run is left after the cut one: written out without a repeat
    expect(after).toEqual([step(20, 0.5), step(30, 1.2), step(30, 0.5), step(60, 0.5)])
  })

  it('cuts at a step boundary without splitting a step', () => {
    const { before, after } = splitAt([step(60, 0.6), step(60, 0.9)], 60)
    expect(before).toEqual([step(60, 0.6)])
    expect(after).toEqual([step(60, 0.9)])
  })
})
