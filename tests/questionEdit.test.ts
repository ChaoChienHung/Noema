import { describe, expect, it } from 'vitest'
import { applyQuestionEdit, draftFromQuestion, draftToNewQuestionInput, emptyQuestionDraft } from '../shared/questionEdit.ts'
import { parseQuestionReply } from '../shared/questionBridge.ts'
import type { Question } from '../shared/model.ts'
import { senseIdsOf, senseLinks } from '../shared/questionLinks.ts'

const baseBlank: Question = {
  id: 'q.id.ai.7f09d0ce',
  type: 'fill_in_blank',
  lang: 'id',
  instruction: {
    'zh-Hant': '填入動詞',
    en: 'Fill in the verb',
  },
  hint: {
    'zh-Hant': '原提示',
    en: 'Original hint',
  },
  prompt: 'Pidato singkatnya berhasil {{menggerakkan}} ratusan warga.',
  explanation: {
    'zh-Hant': '原解析',
    en: 'Original explanation',
  },
  links: senseLinks(['sense.id.gerak.1']),
  source: 'ai',
  tags: ['verb'],
}

describe('questionEdit', () => {
  it('updates current systemLang text while preserving other languages and metadata', () => {
    const draft = draftFromQuestion(baseBlank, 'zh-Hant')
    draft.instruction = '填入及物動詞（帶動眾人行動）'
    draft.hint = '注意雙 k'
    draft.explanation = 'meN- + gerak + -kan'
    draft.senseIds = ['sense.id.gerak.1', 'sense.id.gerak.2']

    const result = applyQuestionEdit(baseBlank, draft, 'zh-Hant')
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.question.id).toBe(baseBlank.id)
    expect(result.question.lang).toBe('id')
    expect(result.question.source).toBe('ai')
    expect(result.question.tags).toEqual(['verb'])
    expect(result.question.instruction).toEqual({
      'zh-Hant': '填入及物動詞（帶動眾人行動）',
      en: 'Fill in the verb',
    })
    expect(result.question.hint).toEqual({
      'zh-Hant': '注意雙 k',
      en: 'Original hint',
    })
    expect(result.question.explanation).toEqual({
      'zh-Hant': 'meN- + gerak + -kan',
      en: 'Original explanation',
    })
    expect(senseIdsOf(result.question)).toEqual(['sense.id.gerak.1', 'sense.id.gerak.2'])
  })

  it('migrates legacy string fields on edit without dropping text', () => {
    const legacy: Question = {
      id: 'q.en.legacy',
      type: 'mcq',
      lang: 'en',
      systemLang: 'zh-Hant',
      instruction: '選出正確搭配（skills）',
      prompt: 'She honed her ___ over years.',
      options: ['skills', 'skulls'],
      answer: 'skills',
      links: [],
      source: 'manual',
      tags: [],
    }
    const draft = draftFromQuestion(legacy, 'zh-Hant')
    expect(draft.hint).toBe('選出正確搭配（skills）')
    draft.hint = '搭配動詞 hone'

    const result = applyQuestionEdit(legacy, draft, 'zh-Hant')
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.question.systemLang).toBeUndefined()
    expect(result.question.instruction).toBeUndefined()
    expect(result.question.hint).toEqual({ 'zh-Hant': '搭配動詞 hone' })
  })

  it('preserves cloze word-bank options when editing a fill_in_blank question', () => {
    const cloze: Question = {
      id: 'q.en.cloze',
      type: 'fill_in_blank',
      lang: 'en',
      prompt: 'The sky turned {{bright}}.',
      options: ['bright', 'heavy'],
      passageId: 'passage.en.1',
      links: [],
      source: 'manual',
      tags: ['cloze'],
    }
    const draft = draftFromQuestion(cloze, 'zh-Hant')
    draft.prompt = 'The sky turned {{clear}}.'

    const result = applyQuestionEdit(cloze, draft, 'zh-Hant')
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.question.options).toEqual(['bright', 'heavy'])
    expect(result.question.passageId).toBe('passage.en.1')
  })

  it('returns validation issues when fill_in_blank has no blank marker', () => {
    const draft = draftFromQuestion(baseBlank, 'zh-Hant')
    draft.prompt = 'No blank here.'
    const result = applyQuestionEdit(baseBlank, draft, 'zh-Hant')
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.issues.length).toBeGreaterThan(0)
  })

  it('handles multi_select editing and strips stale answer field', () => {
    const multi: Question = {
      id: 'q.en.multi',
      type: 'multi_select',
      lang: 'en',
      prompt: 'Pick all verbs.',
      options: ['run', 'table', 'jump'],
      answers: ['run'],
      links: [],
      source: 'manual',
      tags: [],
    }
    const draft = draftFromQuestion(multi, 'zh-Hant')
    draft.answers = ['run', 'jump']
    const result = applyQuestionEdit(multi, draft, 'zh-Hant')
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.question.answers).toEqual(['run', 'jump'])
    expect(result.question.answer).toBeUndefined()
  })

  it('builds a valid new manual question from a draft via parseQuestionReply', () => {
    const draft = emptyQuestionDraft('fill_in_blank')
    draft.instruction = '填入動詞（吃）'
    draft.prompt = 'Saya {{makan}} nasi.'
    draft.senseIds = ['sense.id.makan']

    const result = parseQuestionReply([draftToNewQuestionInput(draft)], {
      learnLang: 'id',
      systemLang: 'zh-Hant',
      knownSenseIds: new Set(['sense.id.makan']),
      source: 'manual',
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.questions[0].source).toBe('manual')
    expect(result.questions[0].instruction).toEqual({ 'zh-Hant': '填入動詞（吃）' })
    expect(senseIdsOf(result.questions[0])).toEqual(['sense.id.makan'])
  })
})
