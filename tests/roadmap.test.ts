import { describe, expect, it } from 'vitest'
import { checkReferences, filterContent, parseExchangeFile } from '../shared/exchange.ts'
import type { ContentData, ReviewState } from '../shared/model.ts'
import { buildRoadmap, localize, storiesFor } from '../shared/roadmap.ts'

const lesson = (topic: string) => ({ topic })

function course(): ContentData {
  const parsed = parseExchangeFile({
    format: 'noema',
    version: 1,
    stories: [
      {
        id: 'st',
        title: { 'zh-Hant': '故事', en: 'Story' },
        characters: [{ id: 'mia', name: { en: 'Mia' } }],
        chapters: [
          {
            id: 'c1',
            title: { 'zh-Hant': '第一章' },
            episodes: [
              {
                id: 'u1',
                title: { 'zh-Hant': '飛機上' },
                script: [
                  { type: 'narration', text: { 'zh-Hant': '出發。' } },
                  { type: 'line', speaker: 'mia', text: { en: 'I [[am]] Mia.', 'zh-Hant': '我是 Mia。' } },
                ],
                lessons: { en: lesson('母音'), ko: lesson('母音') },
              },
              { id: 'u2', title: { 'zh-Hant': '入境' }, lessons: { en: lesson('be 動詞') } },
            ],
          },
          {
            id: 'c2',
            title: { 'zh-Hant': '第二章' },
            episodes: [
              { id: 'u3', title: { 'zh-Hant': '準備中' } },
              { id: 'u4', title: { 'zh-Hant': '室友' }, lessons: { en: lesson('現在式') } },
            ],
          },
        ],
      },
    ],
    symbols: [{ id: 's1', lang: 'en', symbol: '[i]', group: '母音', order: 1, episodeId: 'u1' }],
    questions: [
      { id: 'q1', type: 'mcq', lang: 'en', prompt: 'I ___ a student.', options: ['am', 'is'], answer: 'am', episodeId: 'u2' },
      { id: 'q2', type: 'transform', lang: 'en', prompt: 'She is busy.', answer: "She isn't busy.", episodeId: 'u4' },
    ],
  })
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues))
  const { format: _f, version: _v, exportedAt: _e, ...content } = parsed.value
  return content
}

const state = (itemType: 'symbol' | 'question', itemId: string): ReviewState => ({
  itemType,
  itemId,
  easeFactor: 2.5,
  intervalDays: 1,
  repetitions: 1,
  dueDate: '2026-12-13',
})

describe('故事的驗證與參照檢查', () => {
  it('台詞的角色必須存在，章與集的 ID 不能重複', () => {
    const raw = {
      format: 'noema',
      version: 1,
      stories: [
        {
          id: 'st',
          title: { en: 'x' },
          chapters: [
            {
              id: 'c1',
              title: { en: 'x' },
              episodes: [
                { id: 'c1', title: { en: 'x' }, script: [{ type: 'line', speaker: 'nobody', text: { en: 'hi' } }] },
              ],
            },
          ],
        },
      ],
    }
    const parsed = parseExchangeFile(raw)
    expect(parsed.ok ? [] : parsed.issues.map((i) => i.message)).toEqual(['ID 重複：c1', '找不到角色 nobody'])
  })

  it('episodeId 必須指到存在、而且有該語言課程的集', () => {
    const content = course()
    content.questions[0].episodeId = 'missing'
    content.symbols.push({ ...content.symbols[0], id: 's2', symbol: 'ㄅ', lang: 'zh-Hant' })
    expect(checkReferences(content).map((i) => i.path)).toEqual(['symbols[1].episodeId', 'questions[0].episodeId'])
  })

  it('改寫題必須有答案', () => {
    const parsed = parseExchangeFile({
      format: 'noema',
      version: 1,
      questions: [{ type: 'transform', lang: 'en', prompt: 'x', answer: ' | ' }],
    })
    expect(parsed.ok ? [] : parsed.issues.map((i) => i.path)).toEqual(['questions[0].answer'])
  })

  it('匯出時帶上題目所屬的故事，匯出檔仍能通過參照檢查', () => {
    const content = course()
    const tagged = { ...content, questions: content.questions.map((q) => ({ ...q, tags: q.id === 'q2' ? ['x'] : [] })) }
    const out = filterContent(tagged, { tag: 'x' })
    expect(out.stories.map((s) => s.id)).toEqual(['st'])
    expect(checkReferences(out)).toEqual([])
    expect(filterContent(content, { lang: 'id' }).stories).toEqual([])
  })
})

describe('buildRoadmap', () => {
  const roadmap = (progress: ReviewState[], lang = 'en') => {
    const content = course()
    return buildRoadmap(content.stories[0], content, progress, lang)
  }

  it('依進度推導狀態；沒有練習的集不擋路，集數跨章連續', () => {
    let map = roadmap([])
    expect(map.episodes.map((u) => u.status)).toEqual(['available', 'locked', 'locked', 'locked'])
    expect(map.episodes.map((u) => u.number)).toEqual([1, 2, 3, 4])
    expect(map.next?.episode.id).toBe('u1')

    map = roadmap([state('symbol', 's1')])
    expect(map.episodes.map((u) => u.status)).toEqual(['done', 'available', 'locked', 'locked'])

    map = roadmap([state('symbol', 's1'), state('question', 'q1')])
    expect(map.episodes.map((u) => u.status)).toEqual(['done', 'done', 'available', 'available'])
    expect(map.next?.episode.id).toBe('u4')
    expect(map.chapters.map((c) => [c.chapter.id, c.episodes.length])).toEqual([
      ['c1', 2],
      ['c2', 2],
    ])
  })

  it('同一個故事換語言：只看那個語言的課程與練習', () => {
    const map = roadmap([], 'ko')
    expect(map.episodes.map((u) => u.lesson?.topic)).toEqual(['母音', undefined, undefined, undefined])
    expect(map.episodes.every((u) => u.total === 0)).toBe(true)
    expect(storiesFor(course(), 'ko').map((s) => s.id)).toEqual(['st'])
    expect(storiesFor(course(), 'id')).toEqual([])
  })

  it('多語言文字依偏好順序取，沒有就取第一個', () => {
    expect(localize({ en: 'Story', 'zh-Hant': '故事' }, 'zh-Hant')).toBe('故事')
    expect(localize({ en: 'Story' }, 'ko', 'zh-Hant')).toBe('Story')
    expect(localize(undefined)).toBe('')
  })
})
