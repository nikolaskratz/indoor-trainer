// Judges whether the trainer held a target power during one step of the ERG test.

export interface PowerPoint {
  /** Milliseconds, same clock as the step boundaries. */
  t: number
  powerW: number
}

export interface ErgStepResult {
  targetW: number
  /** Mean power over the final part of the step; null when no readings arrived. */
  meanW: number | null
  /** Seconds from the step start until power first stayed within tolerance; null if never. */
  settleS: number | null
  toleranceW: number
  pass: boolean
  /** Why the step failed, in plain words. */
  reason?: string
}

/** Allowed deviation: 10 W or 8 % of the target, whichever is larger. */
export const toleranceFor = (targetW: number): number => Math.max(10, Math.round(targetW * 0.08))

export function evaluateErgStep(
  samples: PowerPoint[],
  targetW: number,
  startMs: number,
  endMs: number,
): ErgStepResult {
  const toleranceW = toleranceFor(targetW)
  const inStep = samples.filter((s) => s.t >= startMs && s.t <= endMs)
  if (inStep.length === 0) {
    return { targetW, meanW: null, settleS: null, toleranceW, pass: false, reason: 'no power readings' }
  }
  // Judge the second half of the step (at most the last 8 s), after the trainer had time to adjust.
  const windowMs = Math.min(8000, (endMs - startMs) / 2)
  const tail = inStep.filter((s) => s.t >= endMs - windowMs)
  const judged = tail.length > 0 ? tail : inStep
  const meanW = judged.reduce((sum, s) => sum + s.powerW, 0) / judged.length

  // Settle time: first reading from which a 3 s moving average stays within tolerance.
  let settleS: number | null = null
  const lastT = inStep[inStep.length - 1].t
  for (let i = 0; i < inStep.length; i++) {
    const from = inStep[i].t
    // Stop once less than a full window of readings is left. Trainers report about
    // once a second with some jitter, so allow half a second of slack.
    if (lastT - from < 2500) break
    const win = inStep.filter((s) => s.t >= from && s.t < from + 3000)
    if (win.length < 2) continue
    const avg = win.reduce((sum, s) => sum + s.powerW, 0) / win.length
    if (Math.abs(avg - targetW) <= toleranceW) {
      settleS = Math.round(((from - startMs) / 1000) * 10) / 10
      break
    }
  }

  const rounded = Math.round(meanW)
  if (meanW < 5) {
    return { targetW, meanW: rounded, settleS, toleranceW, pass: false, reason: 'no power: were you pedalling?' }
  }
  const pass = Math.abs(meanW - targetW) <= toleranceW
  return {
    targetW,
    meanW: rounded,
    settleS,
    toleranceW,
    pass,
    reason: pass ? undefined : `held ${rounded} W instead of ${targetW} W`,
  }
}

// The minimum resistance test: ERG cannot brake less than the trainer does with the brake
// off, and that minimum rises with flywheel speed. With a very low target set, the power
// measured at a given cadence is that minimum for the gear the rider is in.

export interface FloorPoint extends PowerPoint {
  cadenceRpm: number | null
}

export interface FloorStage {
  /** The cadence the rider was asked for. */
  askedRpm: number
  /** Mean cadence and power over the final part of the stage; null without readings. */
  cadenceRpm: number | null
  powerW: number | null
  /** True when the trainer stayed clearly above the low target: this is its minimum. */
  aboveTarget: boolean
}

export function evaluateFloorStage(
  samples: FloorPoint[],
  targetW: number,
  askedRpm: number,
  startMs: number,
  endMs: number,
): FloorStage {
  const windowMs = Math.min(8000, (endMs - startMs) / 2)
  const tail = samples.filter((s) => s.t >= endMs - windowMs && s.t <= endMs)
  const mean = (values: number[]) => (values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : null)
  const powerW = mean(tail.map((s) => s.powerW))
  const cadenceRpm = mean(tail.map((s) => s.cadenceRpm).filter((c): c is number => c !== null && c > 0))
  return { askedRpm, cadenceRpm, powerW, aboveTarget: powerW !== null && powerW > targetW + toleranceFor(targetW) }
}

/** One plain sentence on what a finished minimum resistance test means for riding ERG workouts. */
export function describeFloor(stages: FloorStage[], targetW: number): string {
  const measured = stages.filter((s) => s.powerW !== null && s.cadenceRpm !== null)
  if (measured.length === 0) return 'No power or cadence readings arrived: were you pedalling?'
  const above = measured.filter((s) => s.aboveTarget)
  if (above.length === 0) {
    const fastest = Math.max(...measured.map((s) => s.cadenceRpm!))
    return `The trainer went down to ${targetW} W even at ${fastest} rpm: low targets work in this gear.`
  }
  const parts = above.map((s) => `${s.powerW} W at ${s.cadenceRpm} rpm`)
  const slowest = above.reduce((a, b) => (b.powerW! < a.powerW! ? b : a))
  return (
    `In this gear the trainer cannot go below ${parts.join(', ')}. Targets under about ${slowest.powerW} W force a ` +
    `cadence below ${slowest.cadenceRpm} rpm; an easier gear (smaller chainring or bigger sprocket) lowers the minimum.`
  )
}
