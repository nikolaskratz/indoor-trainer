import { useState, useSyncExternalStore } from 'react'
import type { RideSession } from '../domain/ride.ts'
import { formatDuration, type Workout } from '../domain/workout.ts'
import { activeRide } from '../lib/activeRide.ts'
import { accessStore, changeRideAhead, sessionStore } from '../lib/cloud.ts'
import { useStore } from '../lib/store.ts'
import { Button, Card } from './ui.tsx'

const EXAMPLES = ['5 min cool-down, then end', 'Add 20 min of mixed Z2', 'Make the rest a bit easier']

/**
 * During a ride: describe what should come next and the rest of the workout changes in
 * place. What has been ridden stays; the change counts from the moment it was asked,
 * and the ride carries on while the answer is on its way. Only for the ride, not the
 * saved workout.
 */
export function RideChangeCard({ session }: { session: RideSession }) {
  const view = useSyncExternalStore(session.subscribe, session.getView)
  const account = useStore(sessionStore)
  const access = useStore(accessStore)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** The last change: what was asked, the server's note, and the workout before it for the undo. */
  const [done, setDone] = useState<{ change: string; note: string; previous: Workout } | null>(null)

  const riding = view.status === 'running' || view.status === 'paused' || view.status === 'autopaused'
  if (!account || access === 'none' || session.workout.test === 'ramp' || !riding) return null

  const apply = async () => {
    const change = text.trim()
    if (!change || busy) return
    setBusy(true)
    setError(null)
    const previous = session.workout
    try {
      const result = await changeRideAhead(previous, session.getView().positionS, change, session.profile)
      // The ride may have ended, or been changed otherwise, while the answer was on its way.
      if (activeRide.get() !== session || session.workout !== previous || session.getView().status === 'finished') return
      session.replaceWorkout(result.workout)
      setDone({ change, note: result.note, previous })
      setText('')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const undo = () => {
    if (!done) return
    session.replaceWorkout(done.previous)
    setDone(null)
  }

  return (
    <Card title="Change what's coming up">
      <div className="space-y-3">
        {done && (
          <p className="flex flex-wrap items-center gap-3 text-sm" data-testid="ride-change-done">
            <span>
              Changed: "{done.change}". {done.note} {formatDuration(view.totalS - view.positionS)} to go.
            </span>
            <Button kind="quiet" onClick={undo} disabled={busy}>
              Undo
            </Button>
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void apply()
            }}
            maxLength={1500}
            placeholder="e.g. 5 min cool-down, then end"
            aria-label="What's coming up"
            className="min-w-0 flex-1 rounded border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-900"
          />
          <Button onClick={() => void apply()} disabled={busy || !text.trim()}>
            {busy ? 'Changing… keep riding' : 'Change'}
          </Button>
        </div>
        <div className="flex flex-wrap gap-2">
          {EXAMPLES.map((example) => (
            <button
              key={example}
              type="button"
              onClick={() => setText(example)}
              className="rounded-full border border-stone-300 px-3 py-1 text-xs text-stone-700 hover:bg-stone-50 dark:border-stone-700 dark:text-stone-300 dark:hover:bg-stone-800"
            >
              {example}
            </button>
          ))}
        </div>
        {error && <p className="text-sm text-red-700 dark:text-red-400">{error}</p>}
        <p className="text-xs text-stone-500">
          What you have ridden stays as it is; the change counts from the moment you send it. It applies to this ride
          only, the saved workout stays as it is.
        </p>
      </div>
    </Card>
  )
}
