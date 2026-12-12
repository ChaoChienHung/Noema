/**
 * 學習路線：把某個故事依章與集排好，並從 SRS 進度推導每一集在學習語言裡的狀態。
 * 集完成與否不另外存：集裡的每個字母與題目都有複習紀錄，就算練習過。
 */
import { reviewKey, storyEpisodes } from './exchange.ts'
import type { Chapter, ContentData, LangSymbol, Localized, Question, ReviewState, Story, StoryEpisode, EpisodeLesson } from './model.ts'

/** done：練習過；available：可以學；locked：前面還有沒練完的集（仍可先讀） */
export type EpisodeStatus = 'done' | 'available' | 'locked'

export interface RoadmapEpisode {
  episode: StoryEpisode
  chapter: Chapter
  /** 在整個故事裡是第幾集（從 1 開始） */
  number: number
  /** 這一集在學習語言要學的東西；沒有的話這一集在這個語言只能讀劇本 */
  lesson?: EpisodeLesson
  symbols: LangSymbol[]
  questions: Question[]
  /** 練習項目總數（字母 + 題目） */
  total: number
  /** 已有複習紀錄的項目數 */
  practiced: number
  status: EpisodeStatus
}

export interface Roadmap {
  story: Story
  chapters: { chapter: Chapter; episodes: RoadmapEpisode[] }[]
  episodes: RoadmapEpisode[]
  /** 下一個該學的那一集：第一個有練習、還沒完成的 */
  next?: RoadmapEpisode
}

export function itemKey(itemType: 'symbol' | 'question', itemId: string): string {
  return reviewKey({ itemType, itemId })
}

/**
 * 依偏好的語言順序取出多語言文字，都沒有就取第一個。
 * 旁白與標題：系統語言優先；台詞：學習語言優先。
 */
export function localize(text: Localized | undefined, ...langs: string[]): string {
  if (!text) return ''
  for (const l of langs) if (text[l]) return text[l]
  return Object.values(text)[0] ?? ''
}

/** 有這個語言課程的故事，排在前面的是課程較完整的。 */
export function storiesFor(content: ContentData, lang: string): Story[] {
  const count = (s: Story) => storyEpisodes(s).filter((u) => u.lessons[lang]).length
  return content.stories.filter((s) => count(s) > 0).sort((a, b) => count(b) - count(a) || a.id.localeCompare(b.id))
}

export function buildRoadmap(story: Story, content: ContentData, progress: ReviewState[], lang: string): Roadmap {
  const seen = new Set(progress.map(reviewKey))
  const episodes: RoadmapEpisode[] = []
  const chapters = story.chapters.map((chapter) => ({
    chapter,
    episodes: chapter.episodes.map((episode) => {
      const symbols = content.symbols.filter((s) => s.episodeId === episode.id && s.lang === lang).sort((a, b) => a.order - b.order)
      const questions = content.questions.filter((q) => q.episodeId === episode.id && q.lang === lang)
      const keys = [...symbols.map((s) => itemKey('symbol', s.id)), ...questions.map((q) => itemKey('question', q.id))]
      const practiced = keys.filter((k) => seen.has(k)).length
      const entry: RoadmapEpisode = {
        episode,
        chapter,
        number: episodes.length + 1,
        lesson: episode.lessons[lang],
        symbols,
        questions,
        total: keys.length,
        practiced,
        status: 'available',
      }
      episodes.push(entry)
      return entry
    }),
  }))

  // 依故事順序：前面有練習的集都完成了，這一集才算解鎖（沒有練習的集不擋路）
  let open = true
  for (const entry of episodes) {
    const done = entry.total > 0 && entry.practiced === entry.total
    entry.status = done ? 'done' : open ? 'available' : 'locked'
    if (entry.total > 0 && !done) open = false
  }
  return { story, chapters, episodes, next: episodes.find((u) => u.total > 0 && u.status !== 'done') }
}

/** 已經在集裡學過的項目才進複習；不屬於任何集的項目照舊直接進複習。 */
export function isIntroduced(item: { episodeId?: string }, itemType: 'symbol' | 'question', itemId: string, seen: Set<string>) {
  return item.episodeId === undefined || seen.has(itemKey(itemType, itemId))
}
