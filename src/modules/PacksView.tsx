import { useMemo, useState } from 'react'
import { ENTITY_KINDS } from '../../shared/model.ts'
import type { VaultSnapshot } from '../api.ts'
import { Icon } from '../components/Icon.tsx'
import { ImportResult } from '../components/ImportResult.tsx'
import { useImporter } from '../importer.ts'
import { CONTENT_PACKS, packLabel, type ContentPack } from '../contentPacks.ts'
import { defineMessages, messagesFor, type UiLang } from '../../shared/i18n.ts'
import type { Settings } from '../settings.ts'
import { PackDetail } from './PackDetail.tsx'
import { existingIdsOf, packUnregistered, remainingCounts, type ExistingIds } from '../../shared/packSelect.ts'
import { useMessages, useUiLang } from '../i18n.ts'

const M = defineMessages({
  'zh-Hant': {
    episodes: (n: number) => `${n} 集`,
    status: { added: '已加入', partial: '部分加入', new: '' },
    topic: '主題',
    learning: '正在學',
    importing: '匯入中…',
    recheck: '重新檢查',
    add: '全部加入',
    open: '瀏覽與挑選',
    left: (words: number, senses: number, symbols: number, questions: number): string =>
      [words && `詞 ${words}`, senses && `詞義 ${senses}`, symbols && `字母／音標 ${symbols}`, questions && `題目 ${questions}`].filter(Boolean).join(' · '),
    langPacks: '語言包',
    langPacksHint: '跟著故事學：同一個故事換個語言就能用。每個語言有自己的發音、文法課與練習題。',
    topicPacks: '主題內容',
    topicPacksHint: '依主題擴充詞彙與練習題。',
  },
  en: {
    episodes: (n: number) => `${n} episode${n === 1 ? '' : 's'}`,
    status: { added: 'Added', partial: 'Partly added', new: '' },
    topic: 'Topic',
    learning: 'Learning',
    importing: 'Importing…',
    recheck: 'Check again',
    add: 'Add all',
    open: 'Browse and pick',
    left: (words: number, senses: number, symbols: number, questions: number): string =>
      [words && `${words} words`, senses && `${senses} meanings`, symbols && `${symbols} letters/sounds`, questions && `${questions} questions`].filter(Boolean).join(' · '),
    langPacks: 'Language packs',
    langPacksHint: 'Learn through a story: the same story works in every language, each with its own pronunciation, grammar lessons and exercises.',
    topicPacks: 'Topic content',
    topicPacksHint: 'Expand your vocabulary and practice by topic.',
  },
  id: { episodes: (n: number) => `${n} episode`, status: { added: 'Ditambahkan', partial: 'Sebagian ditambahkan', new: '' }, topic: 'Topik', learning: 'Sedang dipelajari', importing: 'Mengimpor…', recheck: 'Periksa lagi', add: 'Tambahkan semua', open: 'Jelajahi dan pilih', left: (words: number, senses: number, symbols: number, questions: number): string => [words && `${words} kata`, senses && `${senses} makna`, symbols && `${symbols} huruf / bunyi`, questions && `${questions} soal`].filter(Boolean).join(' · '), langPacks: 'Paket bahasa', langPacksHint: 'Belajar melalui cerita dengan pelafalan, tata bahasa, dan latihan untuk setiap bahasa.', topicPacks: 'Konten topik', topicPacksHint: 'Perluas kosakata dan latihan berdasarkan topik.' },
  ko: { episodes: (n: number) => `${n}회`, status: { added: '추가됨', partial: '일부 추가됨', new: '' }, topic: '주제', learning: '학습 중', importing: '가져오는 중…', recheck: '다시 확인', add: '모두 추가', open: '살펴보고 선택', left: (words: number, senses: number, symbols: number, questions: number): string => [words && `단어 ${words}개`, senses && `뜻 ${senses}개`, symbols && `문자 / 발음 ${symbols}개`, questions && `문제 ${questions}개`].filter(Boolean).join(' · '), langPacks: '언어 팩', langPacksHint: '이야기를 따라 각 언어의 발음, 문법과 연습을 배웁니다.', topicPacks: '주제별 콘텐츠', topicPacksHint: '주제별 단어와 연습 문제를 추가합니다.' },
})

type PackFile = Partial<Record<(typeof ENTITY_KINDS)[number], { id?: string }[]>>

/** 內容包摘要：還沒加入的詞、詞義、字母與題目（加入的會扣掉） */
function packSummary(data: unknown, uiLang: UiLang, existing: ExistingIds, lang?: string): string {
  const m = messagesFor(M, uiLang)
  const file = data as PackFile
  const { left, words } = remainingCounts(data as Record<string, unknown>, existing)
  const rest = m.left(words, left.senses.length, left.symbols.length, left.questions.length)
  const parts = rest ? [rest] : []
  const lessons = (file.stories as { chapters?: { episodes?: { lessons?: Record<string, unknown> }[] }[] }[] | undefined)
    ?.flatMap((st) => st.chapters ?? [])
    .flatMap((c) => c.episodes ?? [])
    .filter((u) => lang && u.lessons?.[lang]).length
  if (lessons) parts.unshift(m.episodes(lessons))
  return parts.join(' · ') || '—'
}

/** 內容包裡的項目有多少已經在 Vault 裡（用 id 比對）；未註冊的詞不算，接上卡庫的詞之後它的 id 就不在了 */
function packStatus(pack: ContentPack, snapshot: VaultSnapshot): 'added' | 'partial' | 'new' {
  const file = pack.data as PackFile
  const outside = packUnregistered(pack.data)
  let total = 0
  let present = 0
  for (const kind of ENTITY_KINDS) {
    // 語言課程都帶著同一個故事，故事不算進「這個語言加入了沒」
    if (pack.lang && kind === 'stories') continue
    const existing = new Set((snapshot.content[kind] as { id?: string }[]).map((item) => item.id))
    for (const item of file[kind] ?? []) {
      if (!item.id || outside.has(item.id) || outside.has((item as { lexemeId?: string }).lexemeId ?? '')) continue
      total++
      if (existing.has(item.id)) present++
    }
  }
  if (total > 0 && present === total) return 'added'
  return present > 0 ? 'partial' : 'new'
}


/**
 * 內容包：Noema 隨附的靜態內容（content/），按下才匯入 Vault。
 * 語言包（學習路線）依語言列出，學習語言排第一；主題內容包放在下面。
 */
export function PacksView({
  snapshot,
  settings,
  onChange,
  open,
  onOpen,
}: {
  snapshot: VaultSnapshot
  settings: Settings
  onChange: () => Promise<void>
  /** 打開成整頁的內容包（path）；狀態放在 App，打開時 App 收起右邊篩選欄 */
  open?: string
  onOpen: (path?: string) => void
}) {
  const m = useMessages(M)
  const uiLang = useUiLang()
  const importer = useImporter(onChange)
  const [busy, setBusy] = useState<string>()
  const existing = useMemo(() => existingIdsOf(snapshot.content), [snapshot])
  const opened = CONTENT_PACKS.find((p) => p.path === open)

  const languagePacks = CONTENT_PACKS.filter((p) => p.lang).sort(
    (a, b) => Number(settings.langs.includes(b.lang ?? '')) - Number(settings.langs.includes(a.lang ?? '')),
  )
  const topicPacks = CONTENT_PACKS.filter((p) => !p.lang)

  async function add(pack: ContentPack) {
    setBusy(pack.path)
    await importer.preview(pack.data)
    setBusy(undefined)
  }

  const row = (pack: ContentPack) => {
    const status = packStatus(pack, snapshot)
    const current = !!pack.lang && settings.langs.includes(pack.lang) && pack.lang !== settings.systemLang
    return (
      <li key={pack.path} className={current ? 'pack-row current' : 'pack-row'}>
        <span className="pack-kind">{pack.lang ? pack.lang.toUpperCase() : m.topic}</span>
        <div className="pack-info">
          <p className="pack-title">
            <span lang={pack.lang}>{packLabel(pack, uiLang)}</span>
            {current && <span className="tag accent">{m.learning}</span>}
            {status !== 'new' && (
              <span className="tag done">
                {status === 'added' && <Icon name="check" size={13} />}
                {m.status[status]}
              </span>
            )}
          </p>
          <p className="muted small">{packSummary(pack.data, uiLang, existing, pack.lang)}</p>
        </div>
        <button type="button" className="pack-action" onClick={() => {
            onOpen(pack.path)
            window.scrollTo({ top: 0 })
          }}>
          {m.open}
        </button>
        <button
          className={status === 'added' ? 'pack-action' : 'pack-action primary'}
          disabled={busy !== undefined}
          onClick={() => void add(pack)}
        >
          {busy === pack.path ? m.importing : status === 'added' ? m.recheck : m.add}
        </button>
      </li>
    )
  }

  if (opened) {
    return <PackDetail pack={opened} snapshot={snapshot} settings={settings} onBack={() => onOpen(undefined)} onChange={onChange} />
  }

  return (
    <div className="packs">
      <ImportResult importer={importer} />

      <section className="pack-section">
        <div className="section-head">
          <h2>{m.langPacks}</h2>
          <p className="muted small">{m.langPacksHint}</p>
        </div>
        <ul className="pack-list">{languagePacks.map(row)}</ul>
      </section>

      <section className="pack-section">
        <div className="section-head">
          <h2>{m.topicPacks}</h2>
          <p className="muted small">{m.topicPacksHint}</p>
        </div>
        <ul className="pack-list">{topicPacks.map(row)}</ul>
      </section>
    </div>
  )
}
