import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_WEIGHTS,
  DESIRED_RETENTION,
  MAX_INTERVAL_DAYS,
  initMemory,
  intervalDays,
  masteryLevel,
  memoryFromSm2,
  nextMemory,
  retrievability,
  type Grade,
  type Memory,
} from '../shared/fsrs.ts'

/** 與 Mentorion 共用的測試資料（docs/specs/fsrs-spec.md） */
const vectors = JSON.parse(readFileSync(new URL('./fixtures/fsrs-vectors.json', import.meta.url), 'utf8')) as {
  weights: number[]
  desiredRetention: number
  maxIntervalDays: number
  sequences: {
    name: string
    steps: { elapsedDays: number; grade: Grade; stability: number; difficulty: number; intervalDays: number; mastery: number }[]
  }[]
  retrievability: { elapsedDays: number; stability: number; value: number }[]
  fromSm2: { intervalDays: number; easeFactor: number; stability: number; difficulty: number }[]
}

describe('FSRS 共用測試資料', () => {
  it('參數和規格一致', () => {
    expect(vectors.weights).toEqual([...DEFAULT_WEIGHTS])
    expect(vectors.desiredRetention).toBe(DESIRED_RETENTION)
    expect(vectors.maxIntervalDays).toBe(MAX_INTERVAL_DAYS)
  })

  for (const sequence of vectors.sequences) {
    it(`評分序列 ${sequence.name}`, () => {
      let memory: Memory | undefined
      for (const step of sequence.steps) {
        memory = memory ? nextMemory(memory, step.elapsedDays, step.grade) : initMemory(step.grade)
        expect(memory.stability).toBeCloseTo(step.stability, 4)
        expect(memory.difficulty).toBeCloseTo(step.difficulty, 4)
        expect(intervalDays(memory.stability)).toBe(step.intervalDays)
        expect(masteryLevel(memory)).toBe(step.mastery)
      }
    })
  }

  it('記得機率與 SM-2 換算', () => {
    for (const r of vectors.retrievability) expect(retrievability(r.elapsedDays, r.stability)).toBeCloseTo(r.value, 6)
    for (const c of vectors.fromSm2) {
      expect(memoryFromSm2(c.intervalDays, c.easeFactor)).toEqual({ stability: c.stability, difficulty: c.difficulty })
    }
  })
})

describe('FSRS 行為', () => {
  it('一直按記得：間隔變長，到 180 天封頂並標成已熟練', () => {
    let memory = initMemory(3)
    const intervals = [intervalDays(memory.stability)]
    for (let i = 0; i < 6; i++) {
      memory = nextMemory(memory, intervals.at(-1)!, 3)
      intervals.push(intervalDays(memory.stability))
    }
    expect(intervals).toEqual([3, 11, 35, 101, 180, 180, 180])
    expect(masteryLevel(memory)).toBe(6)
  })

  it('忘了會讓穩定度掉回來、難度上升', () => {
    const before = nextMemory(initMemory(3), 3, 3)
    const after = nextMemory(before, 11, 1)
    expect(after.stability).toBeLessThan(before.stability)
    expect(after.difficulty).toBeGreaterThan(before.difficulty)
  })

  it('評分越高，間隔越長', () => {
    const base = nextMemory(initMemory(3), 3, 3)
    const next = ([1, 2, 3, 4] as Grade[]).map((g) => intervalDays(nextMemory(base, 11, g).stability))
    expect(next).toEqual([...next].sort((a, b) => a - b))
    expect(new Set(next).size).toBe(4)
  })
})
