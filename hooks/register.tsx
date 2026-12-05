import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { Task } from '../types'

const PANE = 'progress'
const BAR_CELLS = 10
const MARKS = { completed: '✓', in_progress: '▸', pending: '○' } as const

const list = atom({ plugin: 'progress', key: 'list' } as const, [], { shape: 'progress-1' })

function bar(done: number, total: number): string {
  const filled = Math.floor((done / total) * BAR_CELLS)
  return `${'▰'.repeat(filled)}${'▱'.repeat(BAR_CELLS - filled)} ${done}/${total}`
}

const doneIn = (tasks: Task[]) => tasks.filter(t => t.status === 'completed').length

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'progress', description: 'Show the progress of the current task list in a pane', immediate: true })
    return next(e)
  })

  on('command.run', { command: 'progress' }, async $ => {
    const opened = await $.ui.open({ id: PANE, title: 'Progress' })
    const text = opened.isPlaced ? 'Progress pane opened.' : `The pane could not open: ${opened.reason}`
    return { text, isTextDisplayOnly: true as const }
  })

  on('tool.call', { tool: 'TodoWrite' }, async ($, e, next) => {
    const ran = await next(e)
    if (e.agentId === undefined && ran.deny === undefined && !ran.isError) {
      await update($, list, () =>
        e.todos.map((t, i) => ({ id: String(i + 1), text: t.content, active: t.activeForm, status: t.status })),
      )
    }
    return ran
  })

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
  })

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
  })

  on('session.end', async ($, e, next) => {
    if (e.reason === 'clear' || e.reason === 'resume') await update($, list, () => [])
    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const tasks = await read($, list)
    const done = doneIn(tasks)
    if (done === tasks.length || e.props.hasSurvey) return next(e)
    const now = tasks.find(t => t.status === 'in_progress')
    const { Text } = $.ui.resolve(e)
    return (
      <Text dimColor wrap="truncate-end">
        {bar(done, tasks.length)}
        {now ? ` · ${now.active}` : ''} · /progress
      </Text>
    )
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    const tasks = await read($, list)
    if (!tasks.length) return <Text dimColor>No tasks yet. They show here when Claude plans work.</Text>
    return (
      <Box flexDirection="column">
        <Text bold>{bar(doneIn(tasks), tasks.length)}</Text>
        {tasks.map(t => (
          <Text color={t.status === 'in_progress' ? 'warning' : undefined} dimColor={t.status === 'completed'}>
            {MARKS[t.status]} {t.status === 'in_progress' ? t.active : t.text}
          </Text>
        ))}
      </Box>
    )
  })
}
