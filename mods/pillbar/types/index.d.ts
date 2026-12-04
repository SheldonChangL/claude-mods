export type Bytes = { used: number; total: number }

/** One reading of the machine, from bin/sysprobe.mjs. */
export type SysSample = { cpu: number; mem: Bytes; disk: Bytes; at: number }

/** One rate-limit window as the engine reports it. */
export type Window = { kind: string; percentUsed: number; resetsAt?: string }

/** The live context window: its size, and its fill once a response reported one. */
export type Context = { tokens?: number; window: number; percent?: number }

/** Why the system meters have no reading. */
export type ProbeStatus = 'starting' | 'live' | 'failed'

/** One cleanup candidate the disk scan found (hooks/scan-script.ts). */
export type Finding = {
  /** safe: rebuilds itself; check: the person decides. */
  tier: 'safe' | 'check'
  kb: number
  /** Picks the cleanup command: rm, cargo, npm, go, pip, brew, docker, ollama, avd. */
  kind: string
  path: string
  note: string
}

/** The disk scan behind the disk capsule: read only, nothing is deleted. */
export type DiskScan = {
  status: 'idle' | 'running' | 'done' | 'failed'
  items: Finding[]
  home: string
  totalKb: number
  freeKb: number
  finishedAt: number
  error: string
}

/**
 * One rewritten version of the draft (hooks/refine.tsx). A says the same as the draft;
 * B goes deeper along one axis, and `added` lists each thing it asks for on top.
 */
export type Choice = { kind: 'A' | 'B'; label: string; text: string; axis: string; added: string[] }

/** The Refine dialog: the draft, and the two versions once the model answers. */
export type RefineView = {
  phase: 'loading' | 'ready' | 'error'
  model: string
  original: string
  options: Choice[]
  error: string
  /** A version left out because it lost a file name, command or number of the draft. */
  note: string
}

declare module 'claude-code' {
  interface PluginState {
    pillbar: {
      sys: SysSample | null
      probe: ProbeStatus
      windows: Window[]
      context: Context | null
      isHidden: boolean
      diskScan: DiskScan
      refineView: Shaped<RefineView>
      /** Whether the Refine capsule shows in the row (`/refine on|off`). */
      refineOn: boolean
      /** True from a press of Refine until its dialog closes. */
      refineBusy: boolean
    }
  }
}
