import type { Activity, Pace, Task } from '../types'

const SECONDS_PER_MINUTE = 60
const MINUTES_PER_HOUR = 60
const MS = 1000
const UNFINISHED_CAP = 0.95
const STEEPNESS = 1.6
const LONG_QUANTILE = 0.8
const SWEEP_CELLS = 6
const SWEEP_PER_SECOND = 3
const LIST_CAP = 0.99
const SHORTEST: Pace = { ms: 20_000, steps: 3 }
const MIN_CELLS = 10
const MAX_CELLS = 30
const TEXT_ROOM = 50

export const FIRST_PACE: Pace = { ms: 90_000, steps: 8 }
export const MARKS = { completed: '✓', in_progress: '▸', pending: '○' } as const

export const doneIn = (tasks: Task[]): number => tasks.filter(t => t.status === 'completed').length

const two = (n: number) => String(n).padStart(2, '0')

export function duration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / MS))
  const minutes = Math.floor(total / SECONDS_PER_MINUTE)
  if (minutes === 0) return `${total}s`
  if (minutes < MINUTES_PER_HOUR) return `${minutes}m ${two(total % SECONDS_PER_MINUTE)}s`
  return `${Math.floor(minutes / MINUTES_PER_HOUR)}h ${two(minutes % MINUTES_PER_HOUR)}m`
}

const textAt = (call: object, key: string): string => {
  const value = (call as Record<string, unknown>)[key]
  return typeof value === 'string' ? value : ''
}

export function stepLabel(call: { tool: string }): string {
  const name = call.tool.split('__').at(-1) ?? call.tool
  const file = textAt(call, 'file_path').split('/').at(-1)
  const detail = (textAt(call, 'description') || file || '').split('\n')[0]
  return detail ? `${name}: ${detail}` : name
}

function quantile(values: number[], share: number): number {
  const sorted = [...values].sort((a, b) => a - b)
  const at = (sorted.length - 1) * share
  const low = sorted[Math.floor(at)]!
  return low + (sorted[Math.ceil(at)]! - low) * (at - Math.floor(at))
}

export function paceOf(history: Pace[]): Pace {
  if (!history.length) return FIRST_PACE
  return {
    ms: Math.max(SHORTEST.ms, quantile(history.map(h => h.ms), LONG_QUANTILE)),
    steps: Math.max(SHORTEST.steps, quantile(history.map(h => h.steps), LONG_QUANTILE)),
  }
}

const spentOf = (ms: number, steps: number, pace: Pace): number => (Math.max(0, ms) / pace.ms + steps / pace.steps) / 2

export const isPastUsual = (ms: number, steps: number, pace: Pace): boolean => spentOf(ms, steps, pace) > 1

export const estimate = (ms: number, steps: number, pace: Pace): number =>
  Math.min(UNFINISHED_CAP, 1 - Math.exp(-STEEPNESS * spentOf(ms, steps, pace)))

function ratioOf(now: Activity, tasks: Task[]): number | undefined {
  if (!tasks.length) {
    if (now.status === 'done') return 1
    const ms = now.seenAt - now.startedAt
    if (now.status === 'working' && isPastUsual(ms, now.count, now.pace)) return undefined
    return estimate(ms, now.count, now.pace)
  }
  const done = doneIn(tasks)
  if (done === tasks.length && now.status === 'done') return 1
  const running = tasks.filter(t => t.status === 'in_progress').length
  return Math.min(LIST_CAP, (done + running / 2) / tasks.length)
}

const stepsText = (count: number): string => (count === 1 ? '1 step' : `${count} steps`)

const countFigure = (count: number, none: string): string => (count ? stepsText(count) : none)

export type Reading = { ratio: number | undefined; figure: string; detail: string }

export function reading(now: Activity, tasks: Task[]): Reading {
  const ratio = ratioOf(now, tasks)
  const ms = now.seenAt - now.startedAt
  const spent = duration(ms)
  const doing = tasks.find(t => t.status === 'in_progress')?.active ?? now.steps.at(-1) ?? 'Thinking'
  if (ratio === undefined) return { ratio, figure: countFigure(now.count, 'Working'), detail: `Longer than usual · ${spent} · ${doing}` }
  if (!tasks.length && now.status === 'stopped' && isPastUsual(ms, now.count, now.pace)) {
    return { ratio, figure: countFigure(now.count, '—'), detail: `Stopped after ${spent}` }
  }
  const isGuess = !tasks.length && now.status !== 'done'
  const percent = `${isGuess ? '~' : ''}${Math.floor(ratio * 100)}%`
  const figure = tasks.length ? `${percent} · ${doneIn(tasks)}/${tasks.length}` : percent
  if (now.status === 'idle') return { ratio, figure, detail: 'Waiting for the next request' }
  if (now.status === 'working') return { ratio, figure, detail: `${doing} · ${spent}` }
  const verb = now.status === 'stopped' ? 'Stopped after' : ratio === 1 ? 'Done in' : 'Ended after'
  return { ratio, figure, detail: [`${verb} ${spent}`, now.count ? stepsText(now.count) : ''].filter(Boolean).join(' · ') }
}

export function bar(ratio: number | undefined, columns: number, ms = 0): { lead: string; filled: string; track: string } {
  const cells = Math.max(MIN_CELLS, Math.min(MAX_CELLS, columns - TEXT_ROOM))
  const sweep = Math.min(SWEEP_CELLS, cells)
  const stops = Math.ceil((cells - sweep) / SWEEP_PER_SECOND) + 1
  const lead = ratio === undefined ? Math.min(cells - sweep, (Math.floor(ms / MS) % stops) * SWEEP_PER_SECOND) : 0
  const full = ratio === undefined ? sweep : Math.floor(ratio * cells)
  return { lead: '━'.repeat(lead), filled: '━'.repeat(full), track: '━'.repeat(cells - lead - full) }
}
