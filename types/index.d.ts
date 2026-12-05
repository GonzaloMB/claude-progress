export type Task = { id: string; text: string; active: string; status: 'pending' | 'in_progress' | 'completed' }

declare module 'claude-code' {
  interface PluginState {
    progress: { list: Shaped<Task[]> }
  }
}
