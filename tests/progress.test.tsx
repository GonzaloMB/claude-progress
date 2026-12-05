import { expect, test } from 'claude-code/testing'
import type { On } from 'claude-code'
import type { Engine } from 'claude-code/testing'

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
  on('command.register', () => ({ value: { command: 'progress' } }))
  on('ui.open', () => ({ value: opened }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  on('tool.call', (_, e) => {
    if (failing?.tool === e.tool) return failing.how === 'deny' ? { deny: 'refused' } : { result: {}, isError: true as const, text: 'boom' }
    if (e.tool === 'TaskCreate') return { result: { task: { id: taskId, subject: e.subject } }, text: '' }
    if (e.tool === 'TaskUpdate') return { result: { success: updated, taskId: e.taskId, updatedFields: [] }, text: '' }
    return { result: { oldTodos: [], newTodos: [] }, text: '' }
  })
}

const bandText = async ($: Engine, hasSurvey = false) => {
  const band = await $.ui.mount({ ...BAND, props: { ...BAND.props, hasSurvey }, surface: 'terminal' })
  const text = (await band.find({ type: 'Text' }))?.text
  await band.unmount()
  return text
}

const paneTexts = async ($: Engine) => {
  const pane = await $.ui.mount({ ...PANE, surface: 'terminal' })
  const texts = (await pane.findAll({ type: 'Text' })).map(t => t.text)
  await pane.unmount()
  return texts
}

const NO_TASKS = 'No tasks yet. They show here when Claude plans work.'

const SURFACES = ['terminal', 'desktop', 'vscode', 'mobile'] as const

test('a TodoWrite list shows as a bar and the step running now', async ($, on) => {
  engine(on)
  await $.session.start(SESSION)
  await $.tool.call({ tool: 'TodoWrite', todos: [...TODOS] })

  expect(await bandText($)).toBe('▰▰▰▱▱▱▱▱▱▱ 1/3 · Writing the fix · /progress')
})

test('the bar never reads full while work remains', async ($, on) => {
  engine(on)
  await $.session.start(SESSION)
  const todos = Array.from({ length: 20 }, (_, i) => ({ content: `Step ${i}`, status: i < 19 ? ('completed' as const) : ('pending' as const), activeForm: `Doing ${i}` }))
  await $.tool.call({ tool: 'TodoWrite', todos })
  expect(await bandText($)).toBe('▰▰▰▰▰▰▰▰▰▱ 19/20 · /progress')
})

test('the band draws on every surface', async ($, on) => {
  engine(on)
  await $.session.start(SESSION)
  await $.tool.call({ tool: 'TodoWrite', todos: [...TODOS] })
  for (const surface of SURFACES) {
    const band = await $.ui.mount({ ...BAND, surface })
    expect((await band.find({ type: 'Text' }))?.text).toBe('▰▰▰▱▱▱▱▱▱▱ 1/3 · Writing the fix · /progress')
    await band.unmount()
  }
})

test('the pane lists every task with its state, on every surface', async ($, on) => {
  engine(on)
  await $.session.start(SESSION)
  await $.tool.call({ tool: 'TodoWrite', todos: [...TODOS] })

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect((await ui.find({ type: 'Text', text: /Read the code/ }))?.text).toBe('✓ Read the code')
    expect((await ui.find({ type: 'Text', text: /Writing the fix/ }))?.text).toBe('▸ Writing the fix')
    expect((await ui.find({ type: 'Text', text: /Run the tests/ }))?.text).toBe('○ Run the tests')
    await ui.unmount()
  }
})

test('no band while there is no list, once everything is done, or over a survey', async ($, on) => {
  engine(on)
  await $.session.start(SESSION)
  expect(await bandText($)).toBeUndefined()

  await $.tool.call({ tool: 'TodoWrite', todos: [...TODOS] })
  expect(await bandText($, true)).toBeUndefined()

  await $.tool.call({ tool: 'TodoWrite', todos: TODOS.map(t => ({ ...t, status: 'completed' as const })) })
  expect(await bandText($)).toBeUndefined()
})

test('TaskCreate and TaskUpdate follow tasks one at a time, by the id the tool answered', async ($, on) => {
  engine(on, { taskId: '7' })
  await $.session.start(SESSION)
  await $.tool.call({ tool: 'TaskCreate', subject: 'Ship it', description: 'Merge the branch', activeForm: 'Shipping it' })
  await $.tool.call({ tool: 'TaskUpdate', taskId: '7', status: 'in_progress' })
  expect(await bandText($)).toBe('▱▱▱▱▱▱▱▱▱▱ 0/1 · Shipping it · /progress')

  await $.tool.call({ tool: 'TaskUpdate', taskId: '7', status: 'completed' })
  expect(await paneTexts($)).toContain('✓ Ship it')

  await $.tool.call({ tool: 'TaskUpdate', taskId: '7', status: 'deleted' })
  expect(await paneTexts($)).toEqual([NO_TASKS])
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
  engine(on, { taskId: '4' })
  await $.session.start(SESSION)
  await $.tool.call({ tool: 'TaskCreate', subject: 'Plain task', description: 'x' })
  await $.tool.call({ tool: 'TaskUpdate', taskId: '4', status: 'in_progress' })
  expect(await bandText($)).toBe('▱▱▱▱▱▱▱▱▱▱ 0/1 · Plain task · /progress')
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
