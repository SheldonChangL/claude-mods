import { expect, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

const PANE = {
  plugin: 'prompt-refiner',
  component: 'Pane',
  requestId: 'prompt-refiner',
  props: {
    title: '整理你的要求',
    isFocused: true,
    bodyColumns: 60,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
} as const

const REPLY = JSON.stringify({
  options: [
    { label: '精簡直接版', text: '幫我把 README 的安裝步驟改短。' },
    { label: '完整結構版', text: '目標：縮短 README 的安裝步驟。\n- 範圍：只改 Install 段落' },
  ],
})
const USAGE = { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }

function engine(
  on: Parameters<TestBody>[1],
  pick: unknown,
  whileOpen: () => Promise<void> = async () => {},
  reply: string = REPLY,
) {
  const calls = { prompts: [] as string[], models: [] as string[], filled: [] as string[], submitted: [] as string[], logs: [] as string[] }
  let answered: () => void = () => {}
  const modelDone = new Promise<void>(r => (answered = r))
  on('command.register', () => ({ value: { command: 'refine' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.close', () => ({ value: undefined }))
  on('ui.log', (_, e) => {
    calls.logs.push(e.text)
    return { value: undefined }
  })
  on('session.messages', () => ({ value: [] }))
  on('model.complete', (_, e) => {
    calls.models.push(e.model)
    calls.prompts.push(typeof e.prompt === 'string' ? e.prompt : JSON.stringify(e.prompt))
    answered()
    return { value: { isAnswered: true, text: reply, usage: USAGE } }
  })
  on('ui.open', async () => {
    await modelDone
    for (let i = 0; i < 300; i++) await Promise.resolve()
    await whileOpen()
    return { value: { isPlaced: true as const, origin: { kind: 'plugin' as const }, value: pick } }
  })
  on('prompt.fill', (_, e) => {
    calls.filled.push(e.text)
    return { isFilled: true }
  })
  on('prompt.submit', (_, e) => {
    calls.submitted.push(e.text)
    return { text: e.text }
  })

  return calls
}

const typed = (text: string) => ({ text, wait: false, origin: { kind: 'composer' } }) as never

test('off by default: a prompt goes straight through', async ($, on) => {
  const calls = engine(on, { action: 'send', index: 1 })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.prompt.submit(typed('幫我把 README 的安裝步驟改短一點，其他段落不要動'))

  expect(calls.models.length).toBe(0)
  expect(calls.submitted[0]).toBe('幫我把 README 的安裝步驟改短一點，其他段落不要動')
})

test('on: picking B fills the box with it; Enter sends it unrefined and says it was B', async ($, on) => {
  const calls = engine(on, { action: 'edit', index: 1 })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  // @ts-ignore the command input type is too deep for tsc here
  await $.command.run({ command: 'refine', args: 'model sonnet' } as never)
  // @ts-ignore the command input type is too deep for tsc here
  await $.command.run({ command: 'refine', args: 'on' } as never)
  const first = await $.prompt.submit(typed('幫我把 README 的安裝步驟改短一點，其他段落不要動'))

  expect(calls.models[0]).toBe('sonnet')
  expect(first.drop).toContain('B・完整結構版')
  expect(calls.submitted.length).toBe(0)
  expect(calls.filled[0]).toBe('目標：縮短 README 的安裝步驟。\n- 範圍：只改 Install 段落')

  await $.prompt.submit(typed(calls.filled[0]!))
  expect(calls.models.length).toBe(1)
  expect(calls.submitted[0]).toBe('目標：縮短 README 的安裝步驟。\n- 範圍：只改 Install 段落')
  expect(calls.logs).toContain('prompt-refiner：送出 B・完整結構版（Sonnet 整理）')
})

test('edit puts the version back in the box, and the next send is not refined again', async ($, on) => {
  const calls = engine(on, { action: 'edit', index: 0 })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  // @ts-ignore the command input type is too deep for tsc here
  await $.command.run({ command: 'refine', args: 'on' } as never)
  const first = await $.prompt.submit(typed('幫我把 README 的安裝步驟改短一點，其他段落不要動'))

  expect(first.drop).toBeTruthy()
  expect(calls.filled[0]).toBe('幫我把 README 的安裝步驟改短。')
  expect(calls.submitted.length).toBe(0)

  await $.prompt.submit(typed('幫我把 README 的安裝步驟改短，順便加中文版'))
  expect(calls.models.length).toBe(1)
  expect(calls.submitted[0]).toBe('幫我把 README 的安裝步驟改短，順便加中文版')
})

test('sending the original says so in the transcript', async ($, on) => {
  const calls = engine(on, { action: 'send', index: -1 })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  // @ts-ignore the command input type is too deep for tsc here
  await $.command.run({ command: 'refine', args: 'on' } as never)
  await $.prompt.submit(typed('幫我把 README 的安裝步驟改短一點，其他段落不要動'))

  expect(calls.submitted[0]).toBe('幫我把 README 的安裝步驟改短一點，其他段落不要動')
  expect(calls.logs).toContain('prompt-refiner：送出原文（未整理）')
})

test('cancel sends nothing and leaves nothing: the next prompt is refined as usual', async ($, on) => {
  const calls = engine(on, undefined)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  // @ts-ignore the command input type is too deep for tsc here
  await $.command.run({ command: 'refine', args: 'on' } as never)
  const first = await $.prompt.submit(typed('幫我把 README 的安裝步驟改短一點，其他段落不要動'))

  expect(first.drop).toBeTruthy()
  expect(calls.filled.length).toBe(0)
  expect(calls.submitted.length).toBe(0)

  await $.prompt.submit(typed('請把 pillbar 的磁碟膠囊改成顯示剩餘空間'))
  expect(calls.models.length).toBe(2)
  expect(calls.submitted.length).toBe(0)
})

test('a version put back only spares its own resend, not a later unrelated prompt', async ($, on) => {
  const calls = engine(on, { action: 'edit', index: 0 })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  // @ts-ignore the command input type is too deep for tsc here
  await $.command.run({ command: 'refine', args: 'on' } as never)
  await $.prompt.submit(typed('幫我把 README 的安裝步驟改短一點，其他段落不要動'))
  expect(calls.filled[0]).toBe('幫我把 README 的安裝步驟改短。')

  // Something else entirely is sent next: it is refined, and the put-back text never rides along.
  await $.prompt.submit(typed('請把 pillbar 的磁碟膠囊改成顯示剩餘空間'))
  expect(calls.models.length).toBe(2)
  expect(calls.prompts[1]).not.toContain('README')
})

test('a short command like push main goes straight through, no model call', async ($, on) => {
  const calls = engine(on, { action: 'edit', index: 0 })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  // @ts-ignore the command input type is too deep for tsc here
  await $.command.run({ command: 'refine', args: 'on' } as never)
  await $.prompt.submit(typed('push main'))

  expect(calls.models.length).toBe(0)
  expect(calls.submitted[0]).toBe('push main')
})

test('when both versions are what was typed, it is sent as it is without a pick', async ($, on) => {
  const text = '請把 pillbar 的磁碟膠囊改成顯示剩餘空間'
  const same = JSON.stringify({ options: [{ label: '精簡版', text }, { label: '原樣版', text: `${text}。` }] })
  const calls = engine(on, { action: 'edit', index: 0 }, async () => {}, same)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  // @ts-ignore the command input type is too deep for tsc here
  await $.command.run({ command: 'refine', args: 'on' } as never)
  await $.prompt.submit(typed(text))

  expect(calls.models.length).toBe(1)
  expect(calls.filled.length).toBe(0)
  expect(calls.submitted[0]).toBe(text)
  expect(calls.logs).toContain('prompt-refiner：原文已經很清楚，直接送出（未整理）')
})

test('short prompts skip the refiner', async ($, on) => {
  const calls = engine(on, { action: 'send', index: 0 })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  // @ts-ignore the command input type is too deep for tsc here
  await $.command.run({ command: 'refine', args: 'on' } as never)
  await $.prompt.submit(typed('繼續'))

  expect(calls.models.length).toBe(0)
  expect(calls.submitted[0]).toBe('繼續')
})

test('the dialog shows both versions on every surface', async ($, on) => {
  const seen: string[] = []
  engine(on, { action: 'send', index: 0 }, async () => {
    for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
      const ui = await $.ui.mount({ ...PANE, surface })
      seen.push(`${surface}:${(await ui.find({ type: 'Text', text: /只改 Install/ }))?.text ?? ''}`)
      seen.push(`${surface}:${(await ui.find({ type: 'Button', text: /用 B/ }))?.text ?? ''}`)
      await ui.unmount()
    }
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  // @ts-ignore the command input type is too deep for tsc here
  await $.command.run({ command: 'refine', args: 'on' } as never)
  await $.prompt.submit(typed('幫我把 README 的安裝步驟改短一點，其他段落不要動'))

  expect(seen).toContain('desktop:目標：縮短 README 的安裝步驟。\n- 範圍：只改 Install 段落')
  expect(seen).toContain('terminal:2 用 B（填回輸入框）')
  expect(seen).toContain('mobile:2 用 B（填回輸入框）')
})
