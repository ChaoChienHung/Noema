import { expect, it, vi } from 'vitest'
import { overlay, ReviewWrites } from '../src/reviewWrites.ts'
import type { ReviewState } from '../shared/model.ts'

const a = { itemType: 'question', itemId: 'a' } as const
const b = { itemType: 'symbol', itemId: 'b' } as const

it('立即套用兩筆進度，第一筆未回應時第二筆仍可評分，重複送出只排一次', async () => {
  let finish!: (value: ReviewState) => void
  const send = vi.fn(() => new Promise<ReviewState>(resolve => { finish = resolve }))
  const update = vi.fn()
  const writes = new ReviewWrites(update, vi.fn(), send)
  const first = writes.submit(a, undefined, 3, 'scheduled')
  const second = writes.submit(b, undefined, 1, 'scheduled')
  expect(writes.submit(a, undefined, 3, 'scheduled')).toBe(first)
  expect(update).toHaveBeenCalledTimes(2)
  expect(send).toHaveBeenCalledTimes(1)
  expect(overlay([], writes.pending())).toEqual([first, second])
  finish(first)
  await Promise.resolve()
  expect(send).toHaveBeenCalledTimes(2)
  expect(writes.revision).toBe(1)
  finish({ ...second, reps: 42 })
  await Promise.resolve()
  expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ reps: 42 }))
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
