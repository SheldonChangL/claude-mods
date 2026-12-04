import { describe, expect, test } from 'claude-code/testing'

import { capsuleLayout, capsuleSvg, capsuleWidth, refineCapsule, textPx } from '../hooks/capsule'
import { hardTokens, layoutLines, parseOptions } from '../hooks/refine'
import {
  cells,
  countdown,
  diskTone,
  freeGigabytes,
  gigabytes,
  lineSplitter,
  mergeWindows,
  meters,
  parseQuotaLine,
  parseSample,
  parseWindows,
  terminalLayout,
  tightCountdown,
} from '../hooks/model'

// The test runtime has timers; the hooks environment's lib does not declare them.
declare const setTimeout: (fn: () => void, ms: number) => unknown

const NOW = Date.UTC(2026, 9, 21, 1, 0, 0)
const GIB = 1024 ** 3
const SAMPLE = { cpu: 19, mem: { used: 18.3 * GIB, total: 24 * GIB }, disk: { used: 437e9, total: 494.38e9 }, at: NOW - 1000 }
const WINDOWS = [
  { kind: 'five_hour', percentUsed: 29, resetsAt: new Date(NOW + (4 * 60 + 4) * 60_000).toISOString() },
  { kind: 'seven_day', percentUsed: 41, resetsAt: new Date(NOW + (2 * 24 + 3) * 3_600_000).toISOString() },
]
const CONTEXT = { tokens: 84_000, window: 200_000, percent: 42 }
const INPUTS = { windows: WINDOWS, context: CONTEXT, sys: SAMPLE, probe: 'live' as const, now: NOW }

describe('model', () => {
  test('countdowns and sizes', () => {
    expect(countdown(NOW + 47 * 60_000, NOW)).toBe('47m')
    expect(countdown(NOW + 244 * 60_000, NOW)).toBe('4h 04m')
    expect(countdown(NOW + 51 * 3_600_000, NOW)).toBe('2d 3h')
    expect(countdown(NOW - 1, NOW)).toBe('')
    expect([tightCountdown('4h 04m'), tightCountdown('2d 3h'), tightCountdown('47m')]).toEqual(['4h04', '2d3h', '47m'])
    expect(gigabytes(18.3 * GIB, 24 * GIB)).toBe('18.3/24G')
    // Finder's figures for this Mac: 494.38 GB, about 57 GB free.
    expect(freeGigabytes(437e9, 494.38e9)).toBe('57G')
    expect(freeGigabytes(494.38e9 - 7.25e9, 494.38e9)).toBe('7.3G')
  })

  test('meters: values, details, compact details and the quota time marker', () => {
    const [fiveHour, week, ctx, cpu, mem, disk] = meters(INPUTS)
    expect(fiveHour).toMatchObject({ pct: 29, detail: '4h 04m', compact: '4h04', tone: 'calm' })
    // 4h04 of 5h left: 56 minutes, 18.7% of the window, gone.
    expect(Math.abs(fiveHour!.marker! - 56 / 300)).toBeLessThan(1e-3)
    expect(week).toMatchObject({ pct: 41, detail: '2d 3h', compact: '2d3h' })
    expect(Math.abs(week!.marker! - (1 - 51 / 168))).toBeLessThan(1e-3)
    expect(ctx).toMatchObject({ pct: 42, detail: '84k/200k', compact: '84k', marker: null })
    expect(cpu).toMatchObject({ pct: 19, detail: '', marker: null })
    expect(mem).toMatchObject({ detail: '18.3/24G', compact: '18.3G', tone: 'calm' })
    expect(disk).toMatchObject({ detail: '57G free', compact: '57G', tone: 'calm' })
    expect(Math.round(disk!.pct!)).toBe(88)
  })

  test('severity: amber at 75%, red at 90%; memory 85/95; disk by free space', () => {
    const tone = (pct: number) => meters({ ...INPUTS, windows: [{ kind: 'five_hour', percentUsed: pct }] })[0]!.tone
    expect([tone(74), tone(75), tone(90)]).toEqual(['calm', 'caution', 'critical'])
    const mem = (used: number) => meters({ ...INPUTS, sys: { ...SAMPLE, mem: { used, total: 100 } } })[4]!.tone
    expect([mem(76), mem(85), mem(95)]).toEqual(['calm', 'caution', 'critical'])
    expect([diskTone(57e9), diskTone(19e9), diskTone(9e9)]).toEqual(['calm', 'caution', 'critical'])
    expect(meters({ ...INPUTS, context: null })[2]).toMatchObject({ pct: null, tone: 'unknown' })
    expect(meters({ ...INPUTS, now: NOW + 60_000 }).slice(3).every(m => m.pct === null)).toBe(true)
    expect(meters({ ...INPUTS, now: NOW + 3 * 86_400_000 })[1]!.pct).toBeNull()
  })

  test('terminal: thin lines, the roomiest density that fits', () => {
    expect(cells(20, 8)).toEqual({ filled: '━━', track: '──────' })
    expect(cells(2, 3)).toEqual({ filled: '━', track: '──' })
    const ms = meters(INPUTS)
    for (const [columns, density] of [[200, 'wide'], [100, 'medium'], [60, 'narrow'], [30, 'tiny']] as const) {
      const band = terminalLayout(ms, columns)
      expect(band.density).toBe(density)
      if (density !== 'tiny') expect(band.width).toBeLessThanOrEqual(columns)
    }
  })

  test('stored windows: fresh readings win by kind, reset windows drop, junk is ignored', () => {
    const old = [{ kind: 'five_hour', percentUsed: 10, resetsAt: new Date(NOW - 1000).toISOString() }, WINDOWS[1]!]
    expect(mergeWindows(old, [], NOW)).toEqual([WINDOWS[1]])
    expect(mergeWindows(old, [WINDOWS[0]!], NOW)).toEqual(WINDOWS)
    expect(mergeWindows([WINDOWS[1]!], [{ ...WINDOWS[1]!, percentUsed: 50 }], NOW)[0]!.percentUsed).toBe(50)
    expect(parseWindows(JSON.parse(JSON.stringify(WINDOWS)))).toEqual(WINDOWS)
    expect(parseWindows([{ kind: 1 }, null, { kind: 'x', percentUsed: 'a' }])).toEqual([])
    expect(parseWindows('nope')).toEqual([])
  })

  test("feed quota lines (the JetDeck daemon's read) become windows; no reading yet is null", () => {
    const line = JSON.stringify({ type: 'quota', fiveHour: { percentUsed: 16, resetsAt: WINDOWS[0]!.resetsAt }, sevenDay: { percentUsed: 23, resetsAt: null }, scoped: [], state: 'ok', errorCode: null, fetchedAt: NOW })
    expect(parseQuotaLine(line)).toEqual([{ kind: 'five_hour', percentUsed: 16, resetsAt: WINDOWS[0]!.resetsAt }, { kind: 'seven_day', percentUsed: 23 }])
    expect(parseQuotaLine(JSON.stringify({ type: 'quota', fiveHour: null, sevenDay: null, state: 'error', errorCode: 'keychain-denied', fetchedAt: null }))).toBeNull()
    expect(parseQuotaLine(JSON.stringify({ type: 'sys', cpu: 1 }))).toBeNull()
    expect(parseQuotaLine('noise')).toBeNull()
    // A sys line is a sample; a quota or source line is not.
    expect(parseSample(JSON.stringify({ ...SAMPLE, type: 'sys', source: 'daemon' }))).toEqual(SAMPLE)
    expect(parseSample(JSON.stringify({ type: 'source', source: 'daemon', quota: true }))).toBeNull()
  })

  test('sampler lines split across pieces are joined; garbage is dropped', () => {
    const split = lineSplitter()
    const line = JSON.stringify(SAMPLE)
    expect(split(line.slice(0, 10))).toEqual([])
    expect(split(`${line.slice(10)}\nnoise\n`).map(parseSample)).toEqual([SAMPLE, null])
  })
})

describe('capsules', () => {
  test("the 5h capsule matches Codex's reference geometry (217 px)", () => {
    const [fiveHour] = meters(INPUTS)
    expect(textPx('29%', 12)).toBe(21.6)
    expect(capsuleWidth(fiveHour!, 'full')).toBe(217)
    const svg = capsuleSvg(fiveHour!, 'full')
    expect(svg).toContain('width="217" height="32"')
    expect(svg).toContain('>5h</text>')
    expect(svg).toContain('>29%</text>')
    expect(svg).toContain('>4h 04m</text>')
    // The bar fill (29% of 48), with no elapsed-time line across it.
    expect(svg).toContain('width="13.92" height="6" fill="#4ADE80"')
    expect(svg).not.toContain('class="marker"')
    expect(svg).toContain('@media (prefers-color-scheme:light)')
  })

  test('severity swaps the hue; no reading draws an em dash, escaped, dimmed', () => {
    const hot = meters({ ...INPUTS, windows: [{ ...WINDOWS[0]!, percentUsed: 93 }] })[0]!
    expect(capsuleSvg(hot, 'full')).toContain('stroke="#EF4444"')
    const none = meters({ ...INPUTS, context: null })[2]!
    const svg = capsuleSvg(none, 'medium')
    expect(svg).toContain('>&#8212;</text>')
    expect(svg).toContain('opacity=".6"')
    expect(svg).not.toContain('class="divider"')
  })

  test('compact keeps the quota bars, drops the system bars', () => {
    const [fiveHour, , , cpu] = meters(INPUTS)
    expect(capsuleSvg(fiveHour!, 'compact')).toContain('class="track"')
    expect(capsuleSvg(cpu!, 'compact')).not.toContain('class="track"')
    expect(capsuleSvg(fiveHour!, 'tiny')).not.toContain('class="track"')
  })

  test('one density for the row: full when wide, compact at the 765 px band, tiny below', () => {
    const ms = meters(INPUTS)
    expect(capsuleLayout(ms, 200).density).toBe('full')
    const shot = capsuleLayout(ms, 95)
    expect(shot.density).toBe('compact')
    expect(shot.width).toBeLessThanOrEqual(95 * 8)
    expect(shot.quota.map(c => c.key)).toEqual(['5h', 'week', 'ctx'])
    expect(shot.system.map(c => c.key)).toEqual(['cpu', 'mem', 'disk'])
    expect(capsuleLayout(ms, 70).density).toBe('tiny')
    expect(capsuleLayout(ms, 40)).toMatchObject({ density: 'tiny', isOverflowing: true })
  })

  test('the Refine capsule counts in the row width, so the row picks a density that holds it', () => {
    const ms = meters(INPUTS)
    const refine = refineCapsule(false)
    expect(refine.width).toBe(Math.ceil(10 + 16 + 6 + textPx('Refine', 12) + 10))
    expect(refine.svg).toContain('>Refine</text>')
    expect(refineCapsule(true).svg).toContain('opacity=".6"')
    for (const columns of [200, 120, 95, 80]) {
      const band = capsuleLayout(ms, columns, refine.width)
      expect(band.width - capsuleLayout(ms, columns).width).toBeLessThanOrEqual(refine.width + 8)
      if (!band.isOverflowing) expect(band.width).toBeLessThanOrEqual(columns * 8)
    }
  })
})

const BAND = (bodyColumns: number) =>
  ({
    component: 'AbovePrompt',
    props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns, scroll: { offset: 0, bodyRows: 10 }, view: {} },
  }) as const

/** `$.store` beneath the plugin, readable by the test. */
function stubStore(on: any, entries: Record<string, unknown>) {
  const store = new Map(Object.entries(entries))
  on('store.get', async (_$: unknown, e: any) => ({ value: store.get(e.key) }))
  on('store.set', async (_$: unknown, e: any) => {
    store.set(e.key, JSON.parse(JSON.stringify(e.value)))
    return { value: undefined }
  })
  return store
}

async function start(
  $: any,
  on: any,
  surface: string,
  {
    rateLimits = WINDOWS,
    stored,
    feed = [],
    scan = [],
  }: { rateLimits?: unknown[]; stored?: unknown; feed?: unknown[]; scan?: string[] } = {},
) {
  const store = stubStore(on, stored === undefined ? {} : { windows: stored })
  on('clock.now', async () => ({ value: NOW }))
  on('session.start', async () => ({ cwd: '/' }))
  // The engine's own band, drawn when the plugin passes.
  on('ui.render', { component: 'AbovePrompt' }, async ($: any, e: any) => {
    const { Box } = $.ui.resolve(e)
    return <Box key="engine-band" />
  })
  on('command.register', async (_$: unknown, e: any) => ({ value: { command: e.name } }))
  on('session.usage', async () => ({ value: { startedAt: NOW, context: { ...CONTEXT, breakdown: { gridRows: [] } }, rateLimits } }))
  on('process.spawn', async function* (_$: unknown, e: any) {
    // The disk scan runs its script through bash; everything else is the feed.
    if (e.argv[0] === '/bin/bash') {
      for (const text of scan) yield { stream: 'stdout', text }
      return { value: { code: 0, signal: null } }
    }
    for (const line of feed) yield { stream: 'stdout', text: `${JSON.stringify(line)}\n` }
    yield { stream: 'stdout', text: `${JSON.stringify(SAMPLE)}\n` }
    return { value: { code: 0, signal: null } }
  })
  await $.session.start({ cwd: '/', surface, isInteractive: true })
  // The sampler loop runs on after session.start returns: wait for its first write.
  for (let i = 0; i < 50; i += 1) {
    const ui = await $.ui.mount({ plugin: 'pillbar', surface, ...BAND(200) })
    const cpu = await ui.find({ key: 'pillbar-cpu' })
    await ui.unmount()
    if (JSON.stringify(cpu ?? '').includes('19%')) return store
    await new Promise<void>(resolve => setTimeout(resolve, 10))
  }
  throw new Error('the sampler never wrote a sample')
}

const runPillbar = ($: any) => $.command.run({ command: 'pillbar', args: '' })

const PANE = {
  component: 'Pane',
  requestId: 'pillbar-disk-scan',
  props: { title: '磁碟盤點', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
} as const

// The scan script's output, cut mid-line so the parser has to join pieces.
const SCAN = [
  'FREE\t100000000\t25000000\nITEM\tsafe\t5242880\tcargo\t/Users/me/Projects/x/tar',
  'get\tRust build 產物\nITEM\tcheck\t1048576\tavd\t/Users/me/.android/avd/A.avd\t模擬器資料\n',
  "ITEM\tsafe\t204800\trm\t/Users/me/it's here\t記錄檔\nnoise line\n",
]

for (const surface of ['terminal', 'desktop'] as const) {
  test(`${surface}: the band draws all six meters at every width, above nothing it replaces`, async ($, on) => {
    await start($, on, surface)
    for (const columns of [200, 100, 60, 30]) {
      const ui = await $.ui.mount({ plugin: 'pillbar', surface, ...BAND(columns) })
      for (const key of ['5h', 'week', 'ctx', 'cpu', 'mem', 'disk']) {
        expect(await ui.find({ key: `pillbar-${key}` })).toBeDefined()
      }
      expect(JSON.stringify(await ui.find({ key: 'pillbar-week' }))).toContain('41%')
      // The band beneath (clawd-run's game, here the engine's) still draws.
      expect(await ui.find({ key: 'engine-band' })).toBeDefined()
      await ui.unmount()
    }
  })

  test(`${surface}: after a restart, before the engine has a reading, the stored quota shows`, async ($, on) => {
    // The engine reports no windows yet; the store holds the last session's reading.
    await start($, on, surface, { rateLimits: [], stored: WINDOWS })
    const ui = await $.ui.mount({ plugin: 'pillbar', surface, ...BAND(200) })
    expect(JSON.stringify(await ui.find({ key: 'pillbar-5h' }))).toContain('29%')
    expect(JSON.stringify(await ui.find({ key: 'pillbar-week' }))).toContain('41%')
    await ui.unmount()
  })

  test(`${surface}: the daemon's quota shows before the engine has answered anything`, async ($, on) => {
    // No engine windows, nothing stored: the feed's quota line alone fills 5h and 7d, and is stored.
    const quota = { type: 'quota', fiveHour: { percentUsed: 16, resetsAt: WINDOWS[0]!.resetsAt }, sevenDay: { percentUsed: 23, resetsAt: WINDOWS[1]!.resetsAt }, scoped: [], state: 'ok', errorCode: null, fetchedAt: NOW }
    const store = await start($, on, surface, { rateLimits: [], feed: [{ type: 'source', source: 'daemon', quota: true }, quota] })
    const ui = await $.ui.mount({ plugin: 'pillbar', surface, ...BAND(200) })
    expect(JSON.stringify(await ui.find({ key: 'pillbar-5h' }))).toContain('16%')
    expect(JSON.stringify(await ui.find({ key: 'pillbar-week' }))).toContain('23%')
    await ui.unmount()
    expect(parseWindows(store.get('windows')).map(w => w.percentUsed)).toEqual([16, 23])
  })

  test(`${surface}: a fresh reading is stored for the next session`, async ($, on) => {
    const store = await start($, on, surface)
    expect(parseWindows(store.get('windows'))).toEqual(WINDOWS)
  })

  test(`${surface}: the disk capsule opens the disk scan, whose rows copy their commands`, async ($, on) => {
    const opened: string[] = []
    const copied: string[] = []
    on('env.get', async () => ({ value: '/Users/me' }))
    on('ui.open', async (_$: unknown, e: any) => {
      opened.push(e.id)
      return { value: { isPlaced: true } }
    })
    on('ui.copy', async (_$: unknown, e: any) => {
      copied.push(e.text)
      return { value: { isCopied: true } }
    })
    on('ui.toast', async () => ({ value: undefined }))
    await start($, on, surface, { scan: SCAN })

    // Desktop shows its button over the capsule on hover; the terminal's meter is the button.
    const band = await $.ui.mount({ plugin: 'pillbar', surface, ...BAND(200) })
    await band.press({ key: surface === 'desktop' ? 'pillbar-disk-scan' : 'pillbar-disk' })
    await band.unmount()
    expect(opened).toEqual(['pillbar-disk-scan'])

    const pane = await $.ui.mount({ plugin: 'pillbar', surface, ...PANE })
    expect(await pane.find({ type: 'Text', text: /可用 23\.8G／已用 75%/ })).toBeDefined()
    expect(await pane.find({ type: 'Text', text: /可安全刪除：2 項，共 5\.2G/ })).toBeDefined()
    expect(await pane.find({ type: 'Text', text: /需要你確認：1 項，共 1\.0G/ })).toBeDefined()
    expect(await pane.find({ type: 'Text', text: /^~\/Projects\/x\/target$/ })).toBeDefined()
    expect(await pane.find({ type: 'Text', text: /掃描完成/ })).toBeDefined()
    await pane.press({ key: 'copy:/Users/me/Projects/x/target' })
    await pane.press({ key: "copy:/Users/me/it's here" })
    await pane.press({ key: 'copy:/Users/me/.android/avd/A.avd' })
    await pane.unmount()
    expect(copied).toEqual([
      "cargo clean --manifest-path '/Users/me/Projects/x/Cargo.toml'",
      "rm -rf '/Users/me/it'\\''s here'",
      '/Users/me/.android/avd/A.avd',
    ])
  })

  test(`${surface}: /pillbar hides the band and shows it again`, async ($, on) => {
    await start($, on, surface)
    expect((await runPillbar($)).text).toContain('hidden')
    let ui = await $.ui.mount({ plugin: 'pillbar', surface, ...BAND(200) })
    expect(await ui.find({ key: 'pillbar' })).toBeUndefined()
    await ui.unmount()
    expect((await runPillbar($)).text).toContain('shown')
    ui = await $.ui.mount({ plugin: 'pillbar', surface, ...BAND(200) })
    expect(await ui.find({ key: 'pillbar' })).toBeDefined()
    await ui.unmount()
  })
}

// ---- Refine ------------------------------------------------------------------

const REFINE_PANE = {
  component: 'Pane',
  requestId: 'pillbar-refine',
  props: { title: '改寫草稿', isFocused: true, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
} as const

const DRAFT = '幫我把 README 的安裝步驟改短一點，其他段落不要動'
const VERSION_A = '把 README 的安裝步驟改短，其他段落不動。'
const ADDED = '照新步驟在乾淨環境實際裝一次，確認能用'
const VERSION_B = `幫我把 README 的安裝步驟改短一點，其他段落不要動。\n\n另外：\n- ${ADDED}`
const reply = (a: { label: string; text: string }, b?: { label: string; axis: string; text: string; added: string[] }) =>
  JSON.stringify({ a, b: b ?? { label: '', axis: '', text: '', added: [] } })
const REPLY = reply({ label: '精簡版', text: VERSION_A }, { label: '加上驗證', axis: '深度', text: VERSION_B, added: [ADDED] })
const USAGE = { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }

/** The engine around a press of Refine: the draft, the model's reply, and the dialog's answer. */
function refineEngine(
  on: any,
  pick: unknown,
  { draft = DRAFT, reply = REPLY, whileOpen = async () => {} }: { draft?: string; reply?: string; whileOpen?: () => Promise<void> } = {},
) {
  const calls = { models: [] as string[], filled: [] as string[], submitted: [] as string[], logs: [] as string[], toasts: [] as string[] }
  let answered: () => void = () => {}
  const modelDone = new Promise<void>(r => (answered = r))
  on('ui.close', async () => ({ value: undefined }))
  on('ui.log', async (_$: unknown, e: any) => {
    calls.logs.push(e.text)
    return { value: undefined }
  })
  on('ui.toast', async (_$: unknown, e: any) => {
    calls.toasts.push(e.text ?? '')
    return { value: undefined }
  })
  on('session.messages', async () => ({ value: [] }))
  on('prompt.read', async () => ({ value: { text: draft, cursor: draft.length } }))
  on('model.complete', async (_$: unknown, e: any) => {
    calls.models.push(e.model)
    answered()
    return { value: { isAnswered: true, text: reply, usage: USAGE } }
  })
  on('ui.open', async () => {
    await modelDone
    for (let i = 0; i < 300; i++) await Promise.resolve()
    await whileOpen()
    return { value: { isPlaced: true, origin: { kind: 'plugin' }, value: pick } }
  })
  on('prompt.fill', async (_$: unknown, e: any) => {
    calls.filled.push(e.text)
    return { isFilled: true }
  })
  on('prompt.submit', async (_$: unknown, e: any) => {
    calls.submitted.push(e.text)
    return { text: e.text }
  })
  return calls
}

const settle = async () => {
  for (let i = 0; i < 600; i++) await Promise.resolve()
}
const typed = (text: string) => ({ text, wait: false, origin: { kind: 'composer' } }) as never
const runRefine = ($: any, args: string) => $.command.run({ command: 'refine', args })

async function pressRefine($: any, surface: string) {
  const ui = await $.ui.mount({ plugin: 'pillbar', surface, ...BAND(200) })
  await ui.press({ key: 'pillbar-refine' })
  await settle()
  await ui.unmount()
}

for (const surface of ['terminal', 'desktop'] as const) {
  test(`${surface}: Refine is in pillbar's row; /refine off takes it out, and the store remembers`, async ($, on) => {
    refineEngine(on, undefined)
    const store = await start($, on, surface)
    let ui = await $.ui.mount({ plugin: 'pillbar', surface, ...BAND(200) })
    const button = await ui.find({ type: 'Button', key: 'pillbar-refine' })
    expect(button).toBeDefined()
    // Inside the meters' own row, not a band of its own.
    expect(JSON.stringify(await ui.find({ key: 'pillbar' }))).toContain('pillbar-refine')
    if (surface === 'desktop') expect(button?.text).toBe('Refine 草稿')
    await ui.unmount()

    expect((await runRefine($, 'off')).text).toContain('收起')
    expect(store.get('refineOn')).toBe(false)
    ui = await $.ui.mount({ plugin: 'pillbar', surface, ...BAND(200) })
    expect(await ui.find({ key: 'pillbar-refine' })).toBeUndefined()
    expect(await ui.find({ key: 'pillbar-disk' })).toBeDefined()
    await ui.unmount()
  })

  test(`${surface}: Refine puts the picked version in the box and sends nothing`, async ($, on) => {
    const calls = refineEngine(on, { index: 1 })
    await start($, on, surface)
    await runRefine($, 'model sonnet')
    await pressRefine($, surface)

    expect(calls.models).toEqual(['sonnet'])
    expect(calls.filled).toEqual([VERSION_B])
    expect(calls.submitted.length).toBe(0)
    expect(calls.toasts.some(t => t.includes('B・加上驗證'))).toBe(true)

    // The person sends it: it goes as it is, with a line saying it was B.
    await $.prompt.submit(typed(VERSION_B))
    expect(calls.submitted).toEqual([VERSION_B])
    expect(calls.logs).toContain('送出 B・加上驗證（Sonnet 改寫）')
  })
}

test('Enter is never held back or rewritten', async ($, on) => {
  const calls = refineEngine(on, { index: 1 })
  await start($, on, 'desktop')
  await $.prompt.submit(typed(DRAFT))

  expect(calls.models.length).toBe(0)
  expect(calls.submitted).toEqual([DRAFT])
})

test('an edited version is noted as changed; an unrelated send after it is not noted', async ($, on) => {
  const calls = refineEngine(on, { index: 0 })
  await start($, on, 'desktop')
  await pressRefine($, 'desktop')
  await $.prompt.submit(typed(`${VERSION_A}順便更新目錄`))
  await $.prompt.submit(typed('請把 pillbar 的磁碟膠囊改成顯示剩餘空間'))

  expect(calls.logs).toEqual(['送出 A・精簡版（Opus 改寫）（你改過）'])
  expect(calls.submitted.length).toBe(2)
})

test('Escape leaves the draft as it was', async ($, on) => {
  const calls = refineEngine(on, undefined)
  await start($, on, 'desktop')
  await pressRefine($, 'desktop')
  expect(calls.models.length).toBe(1)
  expect(calls.filled.length).toBe(0)
  expect(calls.submitted.length).toBe(0)
})

test('an empty box asks for a draft first', async ($, on) => {
  const calls = refineEngine(on, { index: 0 }, { draft: '   ' })
  await start($, on, 'desktop')
  await pressRefine($, 'desktop')
  expect(calls.models.length).toBe(0)
  expect(calls.toasts[0]).toContain('輸入框是空的')
})

test('when both versions are the draft itself, the dialog closes and the draft stays', async ($, on) => {
  const text = '請把 pillbar 的磁碟膠囊改成顯示剩餘空間'
  // A is the draft (but for a full stop) and B has nothing to add: a plain request.
  const calls = refineEngine(on, { index: 0 }, { draft: text, reply: reply({ label: '原樣', text: `${text}。` }) })
  await start($, on, 'desktop')
  await pressRefine($, 'desktop')
  expect(calls.filled.length).toBe(0)
  expect(calls.toasts).toContain('原文已經很清楚，不用改。')
})

test('the Refine dialog shows both versions on every surface', async ($, on) => {
  const seen: string[] = []
  let looked: () => void = () => {}
  const allLooked = new Promise<void>(r => (looked = r))
  refineEngine(on, undefined, {
    whileOpen: async () => {
      for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
        const ui = await $.ui.mount({ plugin: 'pillbar', surface, ...REFINE_PANE })
        seen.push(`${surface}:${(await ui.find({ type: 'Text', text: /不要動。$/ }))?.text ?? ''}`)
        seen.push(`${surface}:${(await ui.find({ type: 'Button', text: /用 B/ }))?.text ?? ''}`)
        seen.push(`${surface}:${(await ui.find({ type: 'Text', text: /^＋ / }))?.text ?? ''}`)
        seen.push(`${surface}:${(await ui.find({ type: 'Text', text: /（深度）$/ }))?.text ?? ''}`)
        await ui.unmount()
      }
      looked()
    },
  })
  await start($, on, 'desktop')
  await pressRefine($, 'desktop')
  await allLooked
  await settle()

  // B draws line by line; its additions are marked in place, not listed a second time.
  expect(seen).toContain('desktop:幫我把 README 的安裝步驟改短一點，其他段落不要動。')
  expect(seen).toContain('terminal:2 用 B（加深，放進輸入框）')
  expect(seen).toContain('mobile:2 用 B（加深，放進輸入框）')
  expect(seen).toContain(`desktop:＋ ${ADDED}`)
  expect(seen).toContain('desktop:B 加深・加上驗證（深度）')
})

test('B marks its additions line by line; unmarked additions fall back to a list', () => {
  const b = { kind: 'B' as const, label: 'x', axis: '深度', text: VERSION_B, added: [ADDED] }
  expect(layoutLines(b)).toEqual([
    { text: '幫我把 README 的安裝步驟改短一點，其他段落不要動。', isAdded: false },
    { text: '', isAdded: false },
    { text: '另外：', isAdded: true },
    { text: `＋ ${ADDED}`, isAdded: true },
  ])
  // Run together in one sentence: nothing is marked, so the dialog lists the additions instead.
  expect(layoutLines({ ...b, text: `改短安裝步驟，${ADDED}。` }).some(l => l.isAdded)).toBe(false)
  // A is never marked, even when a line matches.
  expect(layoutLines({ ...b, kind: 'A' }).some(l => l.isAdded)).toBe(false)
})

test('hard tokens: code, URLs, paths, file names, flags and longer numbers', () => {
  const draft = '把 `bun test` 跑過，再看 mods/pillbar/hooks/refine.tsx 和 README.md 的第 3 段，用 --ff-only 合進 main，見 https://example.com/a?b=1。版本 2.1.334，共 34 個測試。'
  expect(hardTokens(draft).sort()).toEqual(
    // Pieces of a longer token (example.com inside the URL) come along; they are kept with it.
    ['bun test', 'mods/pillbar/hooks/refine.tsx', 'refine.tsx', 'README.md', '--ff-only', 'https://example.com/a?b=1', 'example.com/a', 'example.com', '2.1.334', '34'].sort(),
  )
  expect(hardTokens(DRAFT)).toEqual([])
})

test('a version that loses a file name is left out with a note; a plain operation gets no B', () => {
  const draft = '把 mods/pillbar/README.md 的安裝段落改短'
  const lostA = reply(
    { label: '精簡', text: '把安裝段落改短' },
    { label: '加上驗證', axis: '深度', text: `${draft}，改完照著裝一次確認可用`, added: ['照著裝一次確認可用'] },
  )
  const parsed = parseOptions(lostA, draft)
  if (typeof parsed === 'string') throw new Error(parsed)
  expect(parsed.options.map(o => o.kind)).toEqual(['B'])
  expect(parsed.note).toBe('A 漏了 mods/pillbar/README.md、README.md，沒有列出。')

  // push main: A may tidy it, B stays empty.
  const plain = parseOptions(reply({ label: '推送', text: 'push main' }), 'push main 吧')
  if (typeof plain === 'string') throw new Error(plain)
  expect(plain.options.map(o => o.kind)).toEqual(['A'])

  // A B that claims additions but lists none is not shown either.
  const bare = parseOptions(reply({ label: 'x', text: 'y' }, { label: 'z', axis: '高度', text: 'y 而且更多', added: [] }), 'y')
  expect(typeof bare === 'string' ? bare : bare.options.map(o => o.kind)).toEqual(['A'])
})

test('only B shown: its hotkey is still 2, and picking it fills B', async ($, on) => {
  const draft = '把 mods/pillbar/README.md 的安裝段落改短'
  const b = `${draft}，改完照著裝一次確認可用`
  const seen: string[] = []
  let looked: () => void = () => {}
  const allLooked = new Promise<void>(r => (looked = r))
  const calls = refineEngine(on, { index: 0 }, {
    draft,
    reply: reply({ label: '精簡', text: '把安裝段落改短' }, { label: '加上驗證', axis: '深度', text: b, added: ['照著裝一次確認可用'] }),
    whileOpen: async () => {
      const ui = await $.ui.mount({ plugin: 'pillbar', surface: 'terminal', ...REFINE_PANE })
      seen.push(`A:${(await ui.find({ type: 'Button', text: /用 A/ }))?.text ?? ''}`)
      seen.push(`B:${(await ui.find({ type: 'Button', text: /用 B/ }))?.text ?? ''}`)
      seen.push(`note:${(await ui.find({ type: 'Text', text: /A 漏了/ }))?.text ?? ''}`)
      await ui.unmount()
      looked()
    },
  })
  await start($, on, 'desktop')
  await pressRefine($, 'desktop')
  await allLooked
  await settle()
  expect(seen).toEqual(['A:', 'B:2 用 B（加深，放進輸入框）', 'note:A 漏了 mods/pillbar/README.md、README.md，沒有列出。'])
  expect(calls.filled).toEqual([b])
})
