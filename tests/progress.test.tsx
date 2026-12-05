import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'
import type { Engine } from 'claude-code/testing'

import { FIRST_PACE, bar, estimate, paceOf } from '../hooks/format'

const BAND = {
  plugin: 'progress',
  component: 'AbovePrompt',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 20, bodyColumns: 100, scroll: { offset: 0, bodyRows: 20 }, view: {} },
} as const

const PANE = {
  plugin: 'progress',
  component: 'Pane',
  requestId: 'progress',
  props: { title: 'Progress', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 20 }, view: {} },
} as const

const SESSION = { cwd: '/', surface: 'terminal', isInteractive: true } as const

const TODOS = [
  { content: 'Read the code', status: 'completed', activeForm: 'Reading the code' },
  { content: 'Write the fix', status: 'in_progress', activeForm: 'Writing the fix' },
  { content: 'Run the tests', status: 'pending', activeForm: 'Running the tests' },
] as const

type Answers = {
  taskId?: string
  updated?: boolean
  opened?: { isPlaced: true } | { isPlaced: false; reason: string }
  failing?: { tool: string; how: 'error' | 'deny' }
}

function engine(on: On, { taskId = '1', updated = true, opened = { isPlaced: true }, failing }: Answers = {}) {
  const stored = new Map<string, unknown>()
  on('store.get', (_, e) => ({ value: stored.get(e.key) }))
  on('store.set', (_, e) => {
    stored.set(e.key, e.value)
    return { value: undefined }
  })
  on('command.register', () => ({ value: { command: 'progress' } }))
  on('ui.open', () => ({ value: opened }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: '' }))
  on('tool.call', (_, e) => {
    if (failing?.tool === e.tool) return failing.how === 'deny' ? { deny: 'refused' } : { result: {}, isError: true as const, text: 'boom' }
    if (e.tool === 'TaskCreate') return { result: { task: { id: taskId, subject: e.subject } }, text: '' }
    if (e.tool === 'TaskUpdate') return { result: { success: updated, taskId: e.taskId, updatedFields: [] }, text: '' }
    return { result: { oldTodos: [], newTodos: [] }, text: '' }
  })
  return stored
}

const bandText = async ($: Engine, hasSurvey = false, surface: (typeof SURFACES)[number] = 'terminal') => {
  const band = await $.ui.mount({ ...BAND, props: { ...BAND.props, hasSurvey }, surface })
  const texts = (await band.findAll({ type: 'Text' })).map(t => t.text)
  await band.unmount()
  return texts.length ? texts.slice(2).join(' | ') : undefined
}

const filledCells = async ($: Engine) => {
  const band = await $.ui.mount({ ...BAND, surface: 'terminal' })
  const cells = (await band.find({ type: 'Text' }))?.text.length ?? 0
  await band.unmount()
  return cells
}

const start = ($: Engine) => $.turn.start({ text: 'go', turnId: 't1' })
const end = ($: Engine, reason: 'answer' | 'aborted' | 'error' | 'refusal' = 'answer') =>
  $.turn.complete({ answer: '', durationMs: 1, isAborted: reason === 'aborted', turnId: 't1', reason } as never)

const paneTexts = async ($: Engine) => {
  const pane = await $.ui.mount({ ...PANE, surface: 'terminal' })
  const texts = (await pane.findAll({ type: 'Text' })).map(t => t.text)
  await pane.unmount()
  return texts
}

const NO_TASKS = 'Nothing yet. Send a prompt and its progress shows here.'

const SURFACES = ['terminal', 'desktop', 'vscode', 'mobile'] as const

test('a task list gives a real percentage and the step running now, on every surface that has the band', async ($, on) => {
  mock.clock(on)
  engine(on)
  await $.session.start(SESSION)
  await start($)
  await $.tool.call({ tool: 'TodoWrite', todos: [...TODOS] })
  for (const surface of ['terminal', 'desktop', 'mobile'] as const) {
    expect(await bandText($, false, surface)).toBe('50% · 1/3 | Writing the fix · 0s')
  }
})

test('the bar never reads full while work remains', async ($, on) => {
  mock.clock(on)
  engine(on)
  await $.session.start(SESSION)
  await start($)
  const todos = Array.from({ length: 200 }, (_, i) => ({ content: `Step ${i}`, status: i < 199 ? ('completed' as const) : ('pending' as const), activeForm: `Doing ${i}` }))
  await $.tool.call({ tool: 'TodoWrite', todos })
  expect(await bandText($)).toMatch(/^99% · 199\/200/)
  expect(await filledCells($)).toBe(29)
})

test('the pane lists every task with its state, on every surface', async ($, on) => {
  engine(on)
  await $.session.start(SESSION)
  await $.tool.call({ tool: 'TodoWrite', todos: [...TODOS] })

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect((await ui.find({ type: 'Text', text: /Read the code/ }))?.text).toBe('✓ Read the code')
    expect((await ui.find({ type: 'Text', text: /^▸ Writing the fix/ }))?.text).toBe('▸ Writing the fix')
    expect((await ui.find({ type: 'Text', text: /Run the tests/ }))?.text).toBe('○ Run the tests')
    await ui.unmount()
  }
})

test('without a list the bar is an estimate that only grows, fills at the end and then leaves', async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  engine(on)
  await $.session.start(SESSION)
  expect(await bandText($)).toBeUndefined()

  await start($)
  expect(await bandText($)).toBe('~0% | Thinking · 0s')
  await $.tool.call({ tool: 'Bash', command: 'ls', description: 'List files' })
  const afterStep = await filledCells($)
  expect(afterStep).toBeGreaterThan(0)
  await clock.advance(45_000)
  expect(await filledCells($)).toBeGreaterThan(afterStep)
  expect(await bandText($)).toMatch(/^~\d+% \| Bash: List files · 45s$/)
  expect(await bandText($, true)).toBeUndefined()

  await end($)
  expect(await bandText($)).toBe('100% | Done in 45s · 1 step')
  expect(await filledCells($)).toBe(30)
  await clock.advance(8_000)
  expect(await bandText($)).toBeUndefined()
})

test('a turn that is interrupted, fails or is refused says so and does not claim to be finished', async ($, on) => {
  const clock = mock.clock(on)
  const stored = engine(on)
  await $.session.start(SESSION)
  for (const reason of ['aborted', 'error', 'refusal'] as const) {
    await start($)
    await $.tool.call({ tool: 'Bash', command: 'ls', description: 'List files' })
    await clock.advance(5_000)
    await end($, reason)
    expect(await bandText($)).toMatch(/^~\d+% \| Stopped after 5s · 1 step$/)
  }
  expect(stored.get('history')).toBeUndefined()
})

test('a bar that was turned off stays off after the session state is wiped', async ($, on) => {
  mock.clock(on)
  const stored = engine(on)
  stored.set('hidden', true)
  await start($)
  expect(await bandText($)).toBeUndefined()
})

test('finished turns that did work are remembered to pace the next estimate', async ($, on) => {
  const clock = mock.clock(on)
  const stored = engine(on)
  await $.session.start(SESSION)
  await start($)
  await end($)
  expect(await bandText($)).toBe('100% | Done in 0s')
  expect(stored.get('history')).toBeUndefined()
  await start($)
  await $.tool.call({ tool: 'Bash', command: 'ls' })
  await clock.advance(30_000)
  await end($)
  expect(stored.get('history')).toEqual([{ ms: 30_000, steps: 1 }])
})

test('the estimate follows the usual pace and never reaches the end by itself', () => {
  expect(paceOf([])).toEqual(FIRST_PACE)
  expect(paceOf([{ ms: 1_000, steps: 1 }])).toEqual({ ms: 20_000, steps: 3 })
  expect(paceOf([{ ms: 40_000, steps: 4 }, { ms: 60_000, steps: 6 }, { ms: 900_000, steps: 90 }])).toEqual({ ms: 60_000, steps: 6 })
  expect(estimate(0, 0, FIRST_PACE)).toBe(0)
  expect(estimate(90_000, 8, FIRST_PACE)).toBeGreaterThan(0.7)
  expect(estimate(10_000_000, 900, FIRST_PACE)).toBe(0.95)
  expect(bar(0.5, 100)).toEqual({ filled: '━'.repeat(15), track: '━'.repeat(15) })
  expect(bar(1, 40).filled).toHaveLength(10)
})

test('/progress off hides the bar and /progress on brings it back', async ($, on) => {
  mock.clock(on)
  engine(on)
  await $.session.start(SESSION)
  await start($)
  const command = { command: 'progress', origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 120 } } as const

  await $.command.run({ ...command, args: 'off' })
  expect(await bandText($)).toBeUndefined()

  await $.command.run({ ...command, args: 'on' })
  expect(await bandText($)).toBe('~0% | Thinking · 0s')
})

test('TaskCreate and TaskUpdate follow tasks one at a time, by the id the tool answered', async ($, on) => {
  mock.clock(on)
  engine(on, { taskId: '7' })
  await $.session.start(SESSION)
  await start($)
  await $.tool.call({ tool: 'TaskCreate', subject: 'Ship it', description: 'Merge the branch', activeForm: 'Shipping it' })
  await $.tool.call({ tool: 'TaskUpdate', taskId: '7', status: 'in_progress' })
  expect(await bandText($)).toBe('50% · 0/1 | Shipping it · 0s')

  await $.tool.call({ tool: 'TaskUpdate', taskId: '7', status: 'completed' })
  expect(await paneTexts($)).toContain('✓ Ship it')

  await $.tool.call({ tool: 'TaskUpdate', taskId: '7', status: 'deleted' })
  expect((await paneTexts($)).some(t => /Ship it/.test(t))).toBe(false)
})

test('TaskUpdate carries a new subject and a new running label over', async ($, on) => {
  engine(on, { taskId: '3' })
  await $.session.start(SESSION)
  await $.tool.call({ tool: 'TaskCreate', subject: 'Old name', description: 'x' })
  await $.tool.call({ tool: 'TaskUpdate', taskId: '3', subject: 'New name', activeForm: 'Doing the new thing', status: 'in_progress' })

  expect(await paneTexts($)).toContain('▸ Doing the new thing')
  await $.tool.call({ tool: 'TaskUpdate', taskId: '3', status: 'pending' })
  expect(await paneTexts($)).toContain('○ New name')
})

test('an update the tool refused changes nothing', async ($, on) => {
  engine(on, { taskId: '1', updated: false })
  await $.session.start(SESSION)
  await $.tool.call({ tool: 'TaskCreate', subject: 'Stay put', description: 'x' })
  await $.tool.call({ tool: 'TaskUpdate', taskId: '1', status: 'completed' })

  expect(await paneTexts($)).toContain('○ Stay put')
})

test('a task without a running label shows its subject while it runs', async ($, on) => {
  mock.clock(on)
  engine(on, { taskId: '4' })
  await $.session.start(SESSION)
  await start($)
  await $.tool.call({ tool: 'TaskCreate', subject: 'Plain task', description: 'x' })
  await $.tool.call({ tool: 'TaskUpdate', taskId: '4', status: 'in_progress' })
  expect(await bandText($)).toBe('50% · 0/1 | Plain task · 0s')
})

test('a subagent\'s TaskCreate and TaskUpdate still count: they write the session list', async ($, on) => {
  engine(on, { taskId: '9' })
  await $.session.start(SESSION)
  await $.tool.call({ tool: 'TaskCreate', subject: 'From a subagent', description: 'x', agentId: 'sub-1' })
  await $.tool.call({ tool: 'TaskUpdate', taskId: '9', status: 'completed', agentId: 'sub-1' })
  expect(await paneTexts($)).toContain('✓ From a subagent')
})

test('a TaskCreate the tool failed on is never added', async ($, on) => {
  engine(on, { failing: { tool: 'TaskCreate', how: 'error' } })
  await $.session.start(SESSION)
  await $.tool.call({ tool: 'TaskCreate', subject: 'Never added', description: 'x' })
  expect(await paneTexts($)).toEqual([NO_TASKS])
})

test('a TaskCreate that was refused is never added', async ($, on) => {
  engine(on, { failing: { tool: 'TaskCreate', how: 'deny' } })
  await $.session.start(SESSION)
  await $.tool.call({ tool: 'TaskCreate', subject: 'Never added', description: 'x' })
  expect(await paneTexts($)).toEqual([NO_TASKS])
})

test('a TaskUpdate the tool failed on or refused changes nothing', async ($, on) => {
  engine(on, { failing: { tool: 'TaskUpdate', how: 'error' } })
  await $.session.start(SESSION)
  await $.tool.call({ tool: 'TodoWrite', todos: [...TODOS] })
  await $.tool.call({ tool: 'TaskUpdate', taskId: '3', status: 'completed' })
  expect(await paneTexts($)).toContain('○ Run the tests')
})

test('a TaskUpdate that was refused changes nothing', async ($, on) => {
  engine(on, { failing: { tool: 'TaskUpdate', how: 'deny' } })
  await $.session.start(SESSION)
  await $.tool.call({ tool: 'TodoWrite', todos: [...TODOS] })
  await $.tool.call({ tool: 'TaskUpdate', taskId: '3', status: 'completed' })
  expect(await paneTexts($)).toContain('○ Run the tests')
})

test('a call that failed leaves the list alone', async ($, on) => {
  on('command.register', () => ({ value: { command: 'progress' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('tool.call', () => ({ result: {}, isError: true as const, text: 'boom' }))
  await $.session.start(SESSION)
  await $.tool.call({ tool: 'TodoWrite', todos: [...TODOS] })

  expect(await paneTexts($)).toEqual([NO_TASKS])
})

test('a subagent keeps its own TodoWrite list out of the session list', async ($, on) => {
  engine(on)
  await $.session.start(SESSION)
  await $.tool.call({ tool: 'TodoWrite', todos: [...TODOS] })
  await $.tool.call({ tool: 'TodoWrite', todos: [{ content: 'Private step', status: 'pending', activeForm: 'Stepping' }], agentId: 'sub-1' })

  const texts = await paneTexts($)
  expect(texts).toContain('○ Run the tests')
  expect(texts.some(t => /Private step/.test(t))).toBe(false)
})

test('a /clear and a resume start with no tasks, other endings keep them', async ($, on) => {
  engine(on)
  await $.session.start(SESSION)

  for (const [reason, kept] of [['clear', false], ['resume', false], ['logout', true]] as const) {
    await $.tool.call({ tool: 'TodoWrite', todos: [...TODOS] })
    await $.session.end({ reason, sessionId: 's1', resume: { id: 's1' } })
    expect((await paneTexts($)).length > 1).toBe(kept)
  }
})

test('/progress is registered to run at once, even while Claude is working', async ($, on) => {
  const registered: { name: string; immediate?: true }[] = []
  on('store.get', () => ({ value: undefined }))
  on('command.register', (_, e) => {
    registered.push({ name: e.name, immediate: e.immediate })
    return { value: { command: e.name } }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start(SESSION)
  expect(registered).toEqual([{ name: 'progress', immediate: true }])
})

test('/progress opens the pane, and says so when it could not', async ($, on) => {
  engine(on)
  await $.session.start(SESSION)
  const command = { command: 'progress', args: '', origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 120 } } as const
  expect((await $.command.run(command)).text).toBe('Progress pane opened.')
})

test('/progress reports a pane that has no room', async ($, on) => {
  engine(on, { opened: { isPlaced: false, reason: 'the terminal is too narrow' } })
  await $.session.start(SESSION)
  const command = { command: 'progress', args: '', origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 80 } } as const
  expect((await $.command.run(command)).text).toBe('The pane could not open: the terminal is too narrow')
})

test('a list an earlier version stored is declined', async ($, on) => {
  on('state.get', () => ({ value: { value: [{ text: 'old' }], version: 1 } }))

  expect(await paneTexts($)).toEqual([NO_TASKS])
})
