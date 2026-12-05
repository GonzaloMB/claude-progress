import type { Activity, Pace, Task } from '../types'

const SECONDS_PER_MINUTE = 60
const MINUTES_PER_HOUR = 60
const MS = 1000
const ESTIMATE_CAP = 0.95
const STEEPNESS = 1.6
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

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2
}

export function paceOf(history: Pace[]): Pace {
  if (!history.length) return FIRST_PACE
  return {
    ms: Math.max(SHORTEST.ms, median(history.map(h => h.ms))),
    steps: Math.max(SHORTEST.steps, median(history.map(h => h.steps))),
  }
}

export function estimate(ms: number, steps: number, pace: Pace): number {
  const spent = (Math.max(0, ms) / pace.ms + steps / pace.steps) / 2
  return Math.min(ESTIMATE_CAP, 1 - Math.exp(-STEEPNESS * spent))
}

function ratioOf(now: Activity, tasks: Task[]): number {
  if (!tasks.length) return now.status === 'done' ? 1 : estimate(now.seenAt - now.startedAt, now.count, now.pace)
  const done = doneIn(tasks)
  if (done === tasks.length && now.status === 'done') return 1
  const running = tasks.filter(t => t.status === 'in_progress').length
  return Math.min(LIST_CAP, (done + running / 2) / tasks.length)
}

export type Reading = { ratio: number; figure: string; detail: string }

export function reading(now: Activity, tasks: Task[]): Reading {
  const ratio = ratioOf(now, tasks)
  const isGuess = !tasks.length && now.status !== 'done'
  const percent = `${isGuess ? '~' : ''}${Math.floor(ratio * 100)}%`
  const figure = tasks.length ? `${percent} · ${doneIn(tasks)}/${tasks.length}` : percent
  if (now.status === 'idle') return { ratio, figure, detail: 'Waiting for the next request' }
  const spent = duration(now.seenAt - now.startedAt)
  if (now.status === 'working') {
    const doing = tasks.find(t => t.status === 'in_progress')?.active ?? now.steps.at(-1) ?? 'Thinking'
    return { ratio, figure, detail: `${doing} · ${spent}` }
  }
  const verb = now.status === 'stopped' ? 'Stopped after' : ratio === 1 ? 'Done in' : 'Ended after'
  const steps = now.count === 0 ? '' : now.count === 1 ? '1 step' : `${now.count} steps`
  return { ratio, figure, detail: [`${verb} ${spent}`, steps].filter(Boolean).join(' · ') }
}

export function bar(ratio: number, columns: number): { filled: string; track: string } {
  const cells = Math.max(MIN_CELLS, Math.min(MAX_CELLS, columns - TEXT_ROOM))
  const full = Math.floor(ratio * cells)
  return { filled: '━'.repeat(full), track: '━'.repeat(cells - full) }
}
