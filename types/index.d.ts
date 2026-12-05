export type Task = { id: string; text: string; active: string; status: 'pending' | 'in_progress' | 'completed' }

export type Pace = { ms: number; steps: number }

export type Activity = {
  status: 'idle' | 'working' | 'done' | 'stopped'
  isShown: boolean
  startedAt: number
  seenAt: number
  count: number
  steps: string[]
  pace: Pace
}

declare module 'claude-code' {
  interface PluginState {
    progress: { list: Shaped<Task[]>; activity: Shaped<Activity>; hidden: Shaped<boolean> }
  }
}
