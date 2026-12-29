import { expect, it, vi } from 'vitest'
import { overlay, ReviewWrites } from '../src/reviewWrites.ts'
import { answerQuestion } from '../shared/senseReview.ts'
import type { ReviewState } from '../shared/model.ts'
import { senseLinks } from '../shared/questionLinks.ts'

const a = { itemType: 'question', itemId: 'a' } as const
const b = { itemType: 'symbol', itemId: 'b' } as const

it('立即套用兩筆進度，第一筆未回應時第二筆仍可評分，重複送出只排一次', async () => {
  let finish!: (value: ReviewState) => void
  const send = vi.fn(() => new Promise<ReviewState>(resolve => { finish = resolve }))
  const update = vi.fn()
  const writes = new ReviewWrites(update, vi.fn(), send)
  const first = writes.submit(a, undefined, 3, 'scheduled')
  const second = writes.submit(b, undefined, 1, 'scheduled')
  expect(writes.submit(a, undefined, 3, 'scheduled')).toEqual(first)
  expect(update).toHaveBeenCalledTimes(2)
  expect(send).toHaveBeenCalledTimes(1)
  const plain = [first, second].map(({ linked: _l, ...state }) => state)
  expect(overlay([], writes.pending())).toEqual(plain)
  finish(first)
  await Promise.resolve()
  expect(send).toHaveBeenCalledTimes(2)
  expect(writes.revision).toBe(1)
  finish({ ...second, reps: 42 })
  await Promise.resolve()
  expect(update).toHaveBeenLastCalledWith([expect.objectContaining({ reps: 42 })])
  expect(writes.pending()).toEqual([])
})

it('失敗留在隊首，重試使用原時間與基準，放棄只移除失敗的一筆', async () => {
  const send = vi.fn(async () => { throw Error('offline') })
  const status = vi.fn()
  const writes = new ReviewWrites(vi.fn(), status, send)
  writes.submit(a, undefined, 3, 'scheduled')
  await Promise.resolve()
  writes.submit(b, undefined, 3, 'scheduled')
  expect(status).toHaveBeenLastCalledWith(2, 'offline')
  expect(send).toHaveBeenCalledTimes(1)
  writes.retry()
  await Promise.resolve()
  expect(send.mock.calls[1]).toEqual(send.mock.calls[0])
  writes.skipFailed()
  expect(writes.pending().map(s => s.itemId)).toEqual(['b'])
  expect(send).toHaveBeenCalledTimes(3)
})

it('題目連帶更新單字：先試算，較早的回應不蓋掉後面還沒送出的同一張卡', async () => {
  let finish!: (value: ReviewState & { linked?: ReviewState[] }) => void
  const send = vi.fn(() => new Promise<ReviewState>(resolve => { finish = resolve }))
  const update = vi.fn()
  const writes = new ReviewWrites(update, vi.fn(), send)
  const question = { type: 'fill_in_blank' as const, tags: [], links: senseLinks(['s']) }
  const first = writes.submit(a, undefined, 3, 'scheduled', now => answerQuestion(question, a, 3, [], now))
  const word = first.linked![0]
  expect(word).toMatchObject({ itemType: 'sense', itemId: 's', lastReviewedAt: first.lastReviewedAt })
  const second = writes.submit({ itemType: 'question', itemId: 'c' }, undefined, 1, 'scheduled', now => answerQuestion(question, { itemType: 'question', itemId: 'c' }, 1, [word], now))
  finish(first)
  await Promise.resolve()
  const shown = update.mock.lastCall![0] as ReviewState[]
  expect(shown.find(s => s.itemId === 's')).toEqual(second.linked![0])
})
