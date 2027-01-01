import { afterEach, describe, expect, it, vi } from 'vitest'
import { AI_TRACKS, parsedAs, type AiTask } from '../src/aiTracks.ts'

const task = (over: Partial<AiTask<string>> = {}): AiTask<string> => ({
  prompt: () => 'PROMPT',
  parse: (reply) => ({ ok: true, value: reply }),
  ask: vi.fn(async () => 'ANSWER'),
  ...over,
})
afterEach(() => vi.unstubAllGlobals())

describe('AI 三軌（docs/specs/ai-provider-spec.md）', () => {
  it('prompt 軌只複製，不問模型；剪貼簿不能用時仍交出 Prompt', async () => {
    const written: string[] = []
    vi.stubGlobal('navigator', { clipboard: { writeText: async (text: string) => void written.push(text) } })
    const t = task()
    expect(await AI_TRACKS.prompt.run(t)).toEqual({ kind: 'prompt', prompt: 'PROMPT', copied: true })
    expect(written).toEqual(['PROMPT'])
    expect(t.ask).not.toHaveBeenCalled()
    vi.stubGlobal('navigator', { clipboard: { writeText: async () => Promise.reject(new Error('blocked')) } })
    expect(await AI_TRACKS.prompt.run(t)).toEqual({ kind: 'prompt', prompt: 'PROMPT', copied: false })
    expect(await AI_TRACKS.prompt.run(task({ prompt: () => undefined }))).toBeUndefined()
  })

  it('api 與 local 軌問模型；失敗時不會自己換成別軌', async () => {
    for (const id of ['api', 'local'] as const) {
      expect(await AI_TRACKS[id].run(task())).toEqual({ kind: 'answer', value: 'ANSWER' })
      const prompt = vi.fn(() => 'PROMPT')
      await expect(AI_TRACKS[id].run(task({ prompt, ask: async () => Promise.reject(new Error('連不到')) }))).rejects.toThrow('連不到')
      expect(prompt).not.toHaveBeenCalled()
    }
  })

  it('parsedAs 挑出結果；沒通過時保留問題', () => {
    type R = { ok: true; cards: number[] } | { ok: false; issues: { path: string; message: string }[] }
    expect(parsedAs({ ok: true, cards: [1] } as R, (x) => x.cards)).toEqual({ ok: true, value: [1] })
    const issues = [{ path: 'a', message: 'b' }]
    expect(parsedAs({ ok: false, issues } as R, (x) => x.cards)).toEqual({ ok: false, issues })
  })
})
