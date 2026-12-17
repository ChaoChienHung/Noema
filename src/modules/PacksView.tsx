import { useState } from 'react'
import { ENTITY_KINDS } from '../../shared/model.ts'
import type { VaultSnapshot } from '../api.ts'
import { Icon } from '../components/Icon.tsx'
import { ImportResult } from '../components/ImportResult.tsx'
import { KIND_LABELS, useImporter } from '../importer.ts'
import { CONTENT_PACKS, packLabel, type ContentPack } from '../contentPacks.ts'
import { defineMessages, messagesFor, type UiLang } from '../../shared/i18n.ts'
import type { Settings } from '../settings.ts'
import { useMessages, useUiLang } from '../i18n.ts'

const M = defineMessages({
  'zh-Hant': {
    episodes: (n: number) => `${n} 集`,
    status: { added: '已加入', partial: '部分加入', new: '' },
    topic: '主題',
    learning: '正在學',
    importing: '匯入中…',
    recheck: '重新檢查',
    add: '加入',
    langPacks: '語言包',
    langPacksHint: '跟著故事學：同一個故事換個語言就能用。每個語言有自己的發音、文法課與練習題。',
    topicPacks: '主題內容',
    topicPacksHint: '概念、詞與題目，會進到概念圖譜。',
  },
  en: {
    episodes: (n: number) => `${n} episode${n === 1 ? '' : 's'}`,
    status: { added: 'Added', partial: 'Partly added', new: '' },
    topic: 'Topic',
    learning: 'Learning',
    importing: 'Importing…',
    recheck: 'Check again',
    add: 'Add',
    langPacks: 'Language packs',
    langPacksHint: 'Learn through a story: the same story works in every language, each with its own pronunciation, grammar lessons and exercises.',
    topicPacks: 'Topic content',
    topicPacksHint: 'Words and questions that go into your word graph.',
  },
})

type PackFile = Partial<Record<(typeof ENTITY_KINDS)[number], { id?: string }[]>>

function packSummary(data: unknown, uiLang: UiLang, lang?: string): string {
  const m = messagesFor(M, uiLang)
  const kinds = messagesFor(KIND_LABELS, uiLang)
  const file = data as PackFile
  const parts = ENTITY_KINDS.filter((k) => ['lexemes', 'senses', 'symbols', 'questions'].includes(k) && file[k]?.length).map(
    (k) => `${kinds[k]} ${file[k]!.length}`,
  )
  const lessons = (file.stories as { chapters?: { episodes?: { lessons?: Record<string, unknown> }[] }[] }[] | undefined)
    ?.flatMap((st) => st.chapters ?? [])
    .flatMap((c) => c.episodes ?? [])
    .filter((u) => lang && u.lessons?.[lang]).length
  if (lessons) parts.unshift(m.episodes(lessons))
  return parts.join(' · ') || '—'
}

/** 內容包裡的項目有多少已經在 Vault 裡（用 id 比對） */
function packStatus(pack: ContentPack, snapshot: VaultSnapshot): 'added' | 'partial' | 'new' {
  const file = pack.data as PackFile
  let total = 0
  let present = 0
  for (const kind of ENTITY_KINDS) {
    // 語言課程都帶著同一個故事，故事不算進「這個語言加入了沒」
    if (pack.lang && kind === 'stories') continue
    const existing = new Set((snapshot.content[kind] as { id?: string }[]).map((item) => item.id))
    for (const item of file[kind] ?? []) {
      if (!item.id) continue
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
}: {
  snapshot: VaultSnapshot
  settings: Settings
  onChange: () => Promise<void>
}) {
  const m = useMessages(M)
  const uiLang = useUiLang()
  const importer = useImporter(onChange)
  const [busy, setBusy] = useState<string>()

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
          <p className="muted small">{packSummary(pack.data, uiLang, pack.lang)}</p>
        </div>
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
