import { reviewKey } from '../shared/exchange.ts'
import type { ReviewState } from '../shared/model.ts'
import { review, type Grade, type ReviewAnchor } from '../shared/srs.ts'
import { api } from './api.ts'

type Item = Pick<ReviewState, 'itemType' | 'itemId'>
export type SubmitReview = (item: Item, previous: ReviewState | undefined, grade: Grade, anchor: ReviewAnchor) => ReviewState
type Job = { next: ReviewState; send: () => Promise<ReviewState> }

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
  private update: (state: ReviewState) => void
  private status: (pending: number, error?: string) => void
  revision = 0

  constructor(update: ReviewWrites['update'], status: ReviewWrites['status'], send = api.review) {
    this.update = update
    this.status = status
    this.send = send
  }

  pending() {
    return this.jobs.map(job => job.next)
  }

  submit: SubmitReview = (item, previous, grade, anchor) => {
    const key = reviewKey(item)
    const queued = this.jobs.find(job => reviewKey(job.next) === key)
    if (queued) return queued.next
    const now = new Date()
    const next = review(previous, item, grade, now, anchor)
    const guard = { at: now.toISOString(), previous: previous?.lastReviewedAt ?? null }
    this.jobs.push({ next, send: () => this.send(item.itemType, item.itemId, grade, anchor, guard) })
    this.update(next)
    this.status(this.jobs.length, this.failure)
    if (!this.failure) void this.drain()
    return next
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
        const saved = await job.send()
        if (reviewKey(saved) !== reviewKey(job.next) || !saved.lastReviewedAt) throw Error('Invalid review response')
        this.jobs.shift()
        this.revision++
        this.update(saved)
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
