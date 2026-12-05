import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, Timer } from 'claude-code'

import type { Activity, Pace, Task } from '../types'
import { FIRST_PACE, MARKS, bar, paceOf, reading, stepLabel } from './format'

const PANE = 'progress'
const HIDDEN_KEY = 'hidden'
const HISTORY_KEY = 'history-main-loop'
const TICK_MS = 1000
const LINGER_MS = 8000
const KEPT_STEPS = 12
const KEPT_TURNS = 20
const NOTHING = 'Nothing yet. Send a prompt and its progress shows here.'
const IDLE: Activity = { status: 'idle', isShown: false, startedAt: 0, seenAt: 0, count: 0, steps: [], pace: FIRST_PACE }
const TONES = { idle: 'claude', working: 'claude', done: 'success', stopped: 'warning' } as const

const list = atom({ plugin: 'progress', key: 'list' } as const, [], { shape: 'progress-1' })
const activity = atom({ plugin: 'progress', key: 'activity' } as const, IDLE, { shape: 'progress-activity-2' })
const isHidden = atom({ plugin: 'progress', key: 'hidden' } as const, false, { shape: 'progress-hidden-1' })

type Engine = Pick<EngineInterface, 'clock' | 'state' | 'store'>

let ticker: Timer | undefined
let linger: Timer | undefined

const withStep = (a: Activity, label: string): Activity => ({ ...a, count: a.count + 1, steps: [...a.steps, label].slice(-KEPT_STEPS) })

function stopTimers() {
  ticker?.cancel()
  linger?.cancel()
  ticker = undefined
  linger = undefined
}

async function turnsBefore($: Engine): Promise<Pace[]> {
  const stored = await $.store.get(HISTORY_KEY)
  return Array.isArray(stored) ? (stored as Pace[]) : []
}

async function recallHidden($: Engine) {
  const stored = await $.store.get(HIDDEN_KEY)
  await update($, isHidden, () => stored === true)
}

async function beat($: Engine) {
  const now = await $.clock.now()
  await update($, activity, a => (a.status === 'working' ? { ...a, seenAt: now } : a))
}

async function begin($: Engine) {
  stopTimers()
  await recallHidden($)
  const now = await $.clock.now()
  const pace = paceOf(await turnsBefore($))
  await update($, list, tasks => (tasks.every(t => t.status === 'completed') ? [] : tasks))
  await update($, activity, () => ({ ...IDLE, status: 'working' as const, isShown: true, startedAt: now, seenAt: now, pace }))
  ticker = $.clock.every(TICK_MS, () => void beat($))
}

async function finish($: Engine, isAnswered: boolean) {
  stopTimers()
  const now = await $.clock.now()
  const ran = await update($, activity, a => ({ ...a, status: isAnswered ? ('done' as const) : ('stopped' as const), seenAt: now }))
  if (isAnswered && ran.count > 0) {
    const turn = { ms: ran.seenAt - ran.startedAt, steps: ran.count }
    await $.store.set(HISTORY_KEY, [...(await turnsBefore($)), turn].slice(-KEPT_TURNS))
  }
  linger = $.clock.after(LINGER_MS, () => void update($, activity, a => (a.status === 'working' ? a : { ...a, isShown: false })))
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'progress',
      description: 'Show the progress pane, or hide and show the bar above the prompt',
      argumentHint: '[on|off]',
      immediate: true,
    })
    await recallHidden($)
    return next(e)
  })

  on('command.run', { command: 'progress' }, async ($, e) => {
    const word = e.args.trim()
    if (word === 'on' || word === 'off') {
      const hide = word === 'off'
      await $.store.set(HIDDEN_KEY, hide)
      await update($, isHidden, () => hide)
      return { text: hide ? 'Progress bar hidden. /progress on brings it back.' : 'Progress bar on. It shows while Claude works.', isTextDisplayOnly: true as const }
    }
    const opened = await $.ui.open({ id: PANE, title: 'Progress' })
    const text = opened.isPlaced ? 'Progress pane opened.' : `The pane could not open: ${opened.reason}`
    return { text, isTextDisplayOnly: true as const }
  })

  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) await begin($)
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    if (e.agentId === undefined) await finish($, e.reason === 'answer')
    return next(e)
  })

  on('tool.call', async ($, e, next) => {
    if (e.agentId === undefined) {
      const label = stepLabel(e)
      await update($, activity, a => (a.status === 'working' ? withStep(a, label) : a))
    }
    return next(e)
  }).catch(($, e, next) => next(e))

  on('tool.call', { tool: 'TodoWrite' }, async ($, e, next) => {
    const ran = await next(e)
    if (e.agentId === undefined && ran.deny === undefined && !ran.isError) {
      await update($, list, () =>
        e.todos.map((t, i) => ({ id: String(i + 1), text: t.content, active: t.activeForm, status: t.status })),
      )
    }
    return ran
  }).catch(($, e, next) => next(e))

  on('tool.call', { tool: 'TaskCreate' }, async ($, e, next) => {
    const ran = await next(e)
    if (ran.deny === undefined && !ran.isError) {
      const { id } = ran.result.task
      await update($, list, tasks => [
        ...tasks,
        { id, text: e.subject, active: e.activeForm ?? e.subject, status: 'pending' as const },
      ])
    }
    return ran
  }).catch(($, e, next) => next(e))

  on('tool.call', { tool: 'TaskUpdate' }, async ($, e, next) => {
    const ran = await next(e)
    if (ran.deny === undefined && !ran.isError && ran.result.success) {
      const { taskId, subject, activeForm, status } = e
      await update($, list, tasks =>
        status === 'deleted'
          ? tasks.filter(t => t.id !== taskId)
          : tasks.map(t =>
              t.id === taskId ? { ...t, text: subject ?? t.text, active: activeForm ?? t.active, status: status ?? t.status } : t,
            ),
      )
    }
    return ran
  }).catch(($, e, next) => next(e))

  on('session.end', async ($, e, next) => {
    stopTimers()
    if (e.reason === 'clear' || e.reason === 'resume') {
      await update($, list, () => [])
      await update($, activity, () => IDLE)
    }
    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const below = await next(e)
    if (e.props.hasSurvey || (await read($, isHidden))) return below
    const now = await read($, activity)
    if (!now.isShown) return below
    const { ratio, figure, detail } = reading(now, await read($, list))
    const { lead, filled, track } = bar(ratio, e.props.bodyColumns, now.seenAt - now.startedAt)
    const { Box, Text } = $.ui.resolve(e)
    return (
      <Box flexDirection="column">
        <Box gap={2}>
          <Box flexShrink={0}>
            {lead ? <Text dimColor>{lead}</Text> : null}
            <Text color={TONES[now.status]}>{filled}</Text>
            <Text dimColor>{track}</Text>
          </Box>
          <Box flexShrink={0}>
            <Text bold>{figure}</Text>
          </Box>
          <Text dimColor wrap="truncate-end">{detail}</Text>
        </Box>
        {below}
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    const now = await read($, activity)
    const tasks: Task[] = await read($, list)
    if (!tasks.length && !now.steps.length) return <Text dimColor>{NOTHING}</Text>
    const { figure, detail } = reading(now, tasks)
    return (
      <Box flexDirection="column">
        <Text bold>{`${figure} · ${detail}`}</Text>
        {tasks.map(t => (
          <Text color={t.status === 'in_progress' ? 'warning' : undefined} dimColor={t.status === 'completed'}>
            {MARKS[t.status]} {t.status === 'in_progress' ? t.active : t.text}
          </Text>
        ))}
        {!tasks.length &&
          now.steps.map((step, i) => {
            const isRunning = now.status === 'working' && i === now.steps.length - 1
            return (
              <Text color={isRunning ? 'warning' : undefined} dimColor={!isRunning} wrap="truncate-end">
                {isRunning ? MARKS.in_progress : MARKS.completed} {step}
              </Text>
            )
          })}
      </Box>
    )
  })
}
