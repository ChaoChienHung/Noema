import { useState, type ReactNode } from 'react'
import { defineMessages } from '../../shared/i18n.ts'
import { Icon } from '../components/Icon.tsx'
import { ModeCards } from '../components/ModeCards.tsx'
import { useMessages } from '../i18n.ts'

const M = defineMessages({
  'zh-Hant': {
    choose: '選擇要學的內容',
    all: '篇章',
    grammar: '文法',
    grammarHint: '一個一個讀說明、做練習，之後照熟練度複習。',
    story: '故事',
    storyHint: '跟著劇情學，你的選擇會走向不同的結局。',
  },
  en: {
    choose: 'Choose what to learn',
    all: 'Chapters',
    grammar: 'Grammar',
    grammarHint: 'Read each explanation, practise, then review by mastery.',
    story: 'Story',
    storyHint: 'Learn through a story where your choices lead to different endings.',
  },
  id: {
    choose: 'Pilih yang ingin dipelajari',
    all: 'Bab',
    grammar: 'Tata bahasa',
    grammarHint: 'Baca penjelasan, berlatih, lalu ulas sesuai penguasaan.',
    story: 'Cerita',
    storyHint: 'Belajar lewat cerita; pilihan Anda menentukan akhirnya.',
  },
  ko: {
    choose: '학습할 내용 선택',
    all: '챕터',
    grammar: '문법',
    grammarHint: '설명을 읽고 연습한 뒤 숙련도에 따라 복습하세요.',
    story: '이야기',
    storyHint: '이야기를 따라 배우며, 선택에 따라 결말이 달라집니다.',
  },
})

/** 篇章的入口：先選文法或故事。沒有給的那一種鎖住、標「之後開放」。 */
export function ChaptersView({ grammar, story }: { grammar?: ReactNode; story?: ReactNode }) {
  const m = useMessages(M)
  const [part, setPart] = useState<'grammar' | 'story'>()
  if (!part)
    return (
      <ModeCards
        label={m.choose}
        cards={[
          { id: 'grammar', title: m.grammar, hint: m.grammarHint, icon: 'book', locked: !grammar },
          { id: 'story', title: m.story, hint: m.storyHint, icon: 'route', tone: 'violet', locked: !story },
        ]}
        onPick={setPart}
      />
    )
  return (
    <>
      <button type="button" className="link chapters-back" onClick={() => setPart(undefined)}>
        <Icon name="back" size={15} /> {m.all}
      </button>
      {part === 'grammar' ? grammar : story}
    </>
  )
}
