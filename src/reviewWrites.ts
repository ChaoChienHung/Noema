import { reviewKey } from '../shared/exchange.ts'
import type { ReviewState } from '../shared/model.ts'
import { reviewIfDue, type Grade, type ReviewAnchor } from '../shared/srs.ts'
import { api, type ReviewResult } from './api.ts'

type Item = Pick<ReviewState, 'itemType' | 'itemId'>
export type SubmitReview = (item: Item, previous: ReviewState | undefined, grade: Grade, anchor: ReviewAnchor,
  /** 題目：用同一個作答時間試算題目與單字的進度（shared/senseReview.ts 的 answerQuestion） */
  answerAt?: (now: Date) => { next?: ReviewState; linked: ReviewState[] }) => ReviewResult
type Job = { next: ReviewState; linked: ReviewState[]; send: () => Promise<ReviewResult> }

export function overlay(progress: ReviewState[], changes: ReviewState[]) {
  if (!changes.length) return progress
  const states = new Map(progress.map(s => [reviewKey(s), s]))
  for (const state of changes) states.set(reviewKey(state), state)
  return [...states.values()]
}

/** One worker per App. Keep the failed head until explicitly retried. */
export class ReviewWrites {
  private jobs: Job[] = []
  private running = false
  private failure?: string
  private send: typeof api.review
  private update: (states: ReviewState[]) => void
  private status: (pending: number, error?: string) => void
  revision = 0

  constructor(update: ReviewWrites['update'], status: ReviewWrites['status'], send = api.review) {
    this.update = update
    this.status = status
    this.send = send
  }

  pending() {
    return this.jobs.flatMap(job => [job.next, ...job.linked])
  }

  submit: SubmitReview = (item, previous, grade, anchor, answerAt) => {
    const key = reviewKey(item)
    const queued = this.jobs.find(job => reviewKey(job.next) === key)
    if (queued) return { ...queued.next, linked: queued.linked }
    const now = new Date()
    const answer = answerAt?.(now)
    const next = (answer ? answer.next : reviewIfDue(previous, item, grade, now, anchor)) ?? previous!
    const linked = answer?.linked ?? []
    const guard = { at: now.toISOString(), previous: previous?.lastReviewedAt ?? null }
    this.jobs.push({ next, linked, send: () => this.send(item.itemType, item.itemId, grade, anchor, guard, { ...next, linked }) })
    this.update([next, ...linked])
    this.status(this.jobs.length, this.failure)
    if (!this.failure) void this.drain()
    return { ...next, linked }
  }

  skipFailed = () => {
    if (!this.failure) return
    this.jobs.shift()
    this.retry()
  }

  retry = () => {
    if (!this.failure) return
    this.failure = undefined
    this.status(this.jobs.length)
    void this.drain()
  }

  private async drain() {
    if (this.running) return
    this.running = true
    try {
      while (this.jobs.length) {
        const job = this.jobs[0]
        const { linked = [], ...saved } = await job.send()
        if (reviewKey(saved) !== reviewKey(job.next) || !saved.lastReviewedAt) throw Error('Invalid review response')
        this.jobs.shift()
        this.revision++
        // 後面還有待送的評分改到同一張卡時，畫面保留較新的預期進度
        this.update(overlay([saved, ...linked], this.pending()))
        this.status(this.jobs.length)
      }
    } catch (error) {
      this.failure = (error instanceof Error ? error.message : String(error)) || 'Review failed'
      this.status(this.jobs.length, this.failure)
    } finally {
      this.running = false
    }
  }
}
