export type Choice = { label: string; text: string }
export type Phase = 'loading' | 'ready' | 'error'
export type View = { phase: Phase; model: string; original: string; options: Choice[]; error: string }

declare module 'claude-code' {
  interface PluginState {
    'prompt-refiner': {
      view: Shaped<View>
    }
  }
}
