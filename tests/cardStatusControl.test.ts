import { expect, it } from 'vitest'
import { CARD_STATE_LABELS, questionStatus } from '../src/cardStatus.ts'

it('題庫篩選與狀態列優先顯示已鎖定，說明補齊後恢復原狀態', () => {
  const state = { itemType: 'question' as const, itemId: 'q.test', dueDate: '2026-12-22', intervalDays: 1, reps: 1 }
  for (const progress of [undefined, state, { ...state, archived: true as const }]) {
    expect(questionStatus(progress, true)).toBe('locked')
  }
  expect(questionStatus(undefined, false)).toBe('new')
  expect(questionStatus(state, false)).toBe('reviewing')
  expect(questionStatus({ ...state, archived: true }, false)).toBe('archived')
  expect(CARD_STATE_LABELS['zh-Hant'].locked).toBe('已鎖定')
  expect(CARD_STATE_LABELS.en.locked).toBe('Locked')
})
