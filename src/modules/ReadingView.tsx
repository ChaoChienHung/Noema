import { useMemo, useState, type ReactNode } from 'react'
import { toExchangeFile } from '../../shared/exchange.ts'
import { questionSupportsSystemLang, SENTENCE_BUILDING_TAG } from '../../shared/exercise.ts'
import type { ContentGraph } from '../../shared/graph.ts'
import { defineMessages } from '../../shared/i18n.ts'
import { languageName } from '../../shared/languages.ts'
import { emptyContent, QUESTION_TYPES, type PracticeSession, type Question, type ReviewState } from '../../shared/model.ts'
import type { QuestionType } from '../../shared/questionBridge.ts'
import { buildReadingPrompt, isCloze, parseBuildingReply, parseChatResults, parseReadingReply, passageVisibleIn, type ReadingKind } from '../../shared/readingBridge.ts'
import { questionChanges } from '../../shared/practiceFeedback.ts'
import { api, ApiError } from '../api.ts'
import { copyText } from '../clipboard.ts'
import { WordTargetPicker } from '../components/WordTargetPicker.tsx'
import { targetText, type WordTarget } from '../wordTargets.ts'
import { Icon, type IconName } from '../components/Icon.tsx'
import { LangPicker } from '../components/LangPicker.tsx'
import { ModeCards } from '../components/ModeCards.tsx'
import { OpenLlmButtons } from '../components/OpenLlmButtons.tsx'
import { useMessages, useUiLang } from '../i18n.ts'
import type { Settings, UpdateSettings } from '../settings.ts'
import { ReadingCreate, type ReadingSet } from './ReadingCreate.tsx'
import { QuestionSetRunner } from '../components/QuestionSetRunner.tsx'
import { senseIdsOf } from '../../shared/questionLinks.ts'

type Tab = 'bank' | 'instant' | 'create'

const M = defineMessages({
  'zh-Hant': {
    chooseMode: '選一種閱讀練習',
    modes: { reading: '閱讀測驗', cloze: '克漏字', building: '句子重組' } as Record<ReadingKind, string>,
    modeHints: {
      reading: '讀一篇短文，回答選擇、多選、填空或簡答題，一篇一起計分。',
      cloze: '整篇文章挖空，從上下文填回每一格：詞彙、搭配、文法一起練。',
      building: '看一個情境，把打散的詞塊排成一句自然的回應，練語序與句型。',
    } as Record<ReadingKind, string>,
    allModes: '所有模式',
    tabs: { bank: '題庫練習', instant: '即時練習', create: '新增練習題' } as Record<Tab, string>,
    tabHints: {
      bank: '從存好的文章與題目裡挑一組來做，成績會留下紀錄。',
      instant: '讓 LLM 當場出一組，直接作答；做完看報告，再勾選要存哪些題。',
      create: '自己出題（或用 AI 幫忙填），先作答或直接存進題庫。',
    } as Record<Tab, string>,
    empty: (mode: string, lang?: string) => `還沒有${lang ? ` ${lang} ` : ''}的${mode}`,
    emptyHint: '用「即時練習」讓 AI 出一組，或到「新增練習題」自己出；也可以到「擴充」匯入內容包。',
    goPacks: '前往擴充',
    stats: (q: number, runs: number) => `${q} 題 · 已練習 ${runs} 次`,
    latest: (c: number, t: number) => ` · 最近成績 ${c}/${t}`,
    start: '開始',
    buildingBank: (n: number) => `題庫裡有 ${n} 題句子重組。`,
    buildingStart: (n: number) => `隨機練 ${n} 題`,
    buildingTitle: '句子重組',
    recent: '最近紀錄',
    lang: '語言',
    notes: '其他要求（選填）',
    notesHint: '例：職場情境、一定要用到 negotiate、程度 B2',
    material: '素材（選填）',
    materialHint: '貼上一篇文章，就照它出題；留空由 AI 寫一篇。',
    distractors: '誘餌詞數',
    count: (kind: ReadingKind): string => (kind === 'cloze' ? '空格數' : '題數'),
    types: '題型',
    typeLabels: { mcq: '選擇題', multi_select: '多選題', fill_in_blank: '填空題', transform: '簡答題' } as Record<QuestionType, string>,
    copy: '複製 Prompt',
    copied: '已複製',
    noClipboard: '無法存取剪貼簿，請稍後再試。',
    answerIn: '在哪裡作答',
    answerPlaces: { noema: '在 Noema 作答', ai: '在 AI 作答' },
    answerHints: { noema: 'AI 只出題，貼回來後在這裡作答，自動更新選好的單字。', ai: '直接在 AI 的對話裡作答，批改完把最後的 JSON 貼回來更新選好的單字。' },
    pickFirst: '還沒有選單字：可以照常練習，但不會更新任何單字卡。',
    apply: '更新熟練度',
    applied: (n: number, tested: number) => (tested ? `考到 ${tested} 個單字，更新了 ${n} 張卡。${n < tested ? '還沒到期又答對的不更新。' : ''}` : '這次沒有考到選好的單字，沒有更新卡片。'),
    skipped: (n: number) => `有 ${n} 筆結果對不到卡庫的單字，已略過。`,
    paste: '貼回 LLM 的 JSON',
    begin: '開始作答',
    issue: (path: string, msg: string) => `${path}：${msg}`,
  },
  en: {
    chooseMode: 'Choose a reading practice',
    modes: { reading: 'Reading comprehension', cloze: 'Cloze', building: 'Sentence building' } as Record<ReadingKind, string>,
    modeHints: {
      reading: 'Read a short passage and answer multiple-choice, select-all, fill-in or short-answer questions, scored together.',
      cloze: 'A whole passage with blanks: fill each from context to practise vocabulary, collocations and grammar.',
      building: 'Given a situation, put scrambled chunks in order to form a natural reply: word order and sentence patterns.',
    } as Record<ReadingKind, string>,
    allModes: 'All modes',
    tabs: { bank: 'Saved sets', instant: 'Instant practice', create: 'New practice' } as Record<Tab, string>,
    tabHints: {
      bank: 'Pick a saved passage and questions; your score is recorded.',
      instant: 'Have an LLM write a set on the spot and answer it; see the report, then tick which questions to save.',
      create: 'Write your own (or let AI fill the form), then answer it first or save it.',
    } as Record<Tab, string>,
    empty: (mode: string, lang?: string) => `No ${lang ? `${lang} ` : ''}${mode} yet`,
    emptyHint: 'Use “Instant practice” to have AI write one, or write your own in “New practice”; you can also import a content pack in Explore.',
    goPacks: 'Go to Explore',
    stats: (q: number, runs: number) => `${q} question${q === 1 ? '' : 's'} · practiced ${runs} time${runs === 1 ? '' : 's'}`,
    latest: (c: number, t: number) => ` · last score ${c}/${t}`,
    start: 'Start',
    buildingBank: (n: number) => `${n} sentence-building item${n === 1 ? '' : 's'} saved.`,
    buildingStart: (n: number) => `Practise ${n} at random`,
    buildingTitle: 'Sentence building',
    recent: 'Recent',
    lang: 'Language',
    notes: 'Other requests (optional)',
    notesHint: 'e.g. workplace setting, must use “negotiate”, B2 level',
    material: 'Material (optional)',
    materialHint: 'Paste a passage to get questions on it; leave empty and AI writes one.',
    distractors: 'Distractors',
    count: (kind: ReadingKind): string => (kind === 'cloze' ? 'Blanks' : 'Questions'),
    types: 'Question types',
    typeLabels: { mcq: 'Multiple choice', multi_select: 'Select all', fill_in_blank: 'Fill in the blank', transform: 'Short answer' } as Record<QuestionType, string>,
    copy: 'Copy prompt',
    copied: 'Copied',
    noClipboard: "Can't access the clipboard. Try again later.",
    answerIn: 'Where to answer',
    answerPlaces: { noema: 'Answer in Noema', ai: 'Answer in the AI chat' },
    answerHints: { noema: 'AI only writes the questions; paste them back, answer here, and the picked words update automatically.', ai: 'Answer in the AI chat, then paste the final JSON back to update the picked words.' },
    pickFirst: 'No words picked: you can still practise, but no word cards will be updated.',
    apply: 'Update mastery',
    applied: (n: number, tested: number) => (tested ? `${tested} word${tested === 1 ? '' : 's'} tested, ${n} card${n === 1 ? '' : 's'} updated.${n < tested ? ' Correct answers before the due date change nothing.' : ''}` : 'None of the picked words were tested, so no cards changed.'),
    skipped: (n: number) => `${n} result${n === 1 ? '' : 's'} matched no word in your library and were skipped.`,
    paste: "Paste the LLM's JSON",
    begin: 'Start answering',
    issue: (path: string, msg: string) => `${path}: ${msg}`,
  },
  id: { chooseMode: 'Pilih latihan membaca', modes: { reading: 'Pemahaman bacaan', cloze: 'Teks rumpang', building: 'Susun kalimat' }, modeHints: { reading: 'Baca teks pendek dan jawab soal pilihan, isian, atau jawaban singkat.', cloze: 'Isi bagian kosong berdasarkan konteks untuk melatih kosakata dan tata bahasa.', building: 'Susun potongan kata menjadi jawaban yang alami.' }, allModes: 'Semua mode', tabs: { bank: 'Latihan tersimpan', instant: 'Latihan instan', create: 'Latihan baru' }, tabHints: { bank: 'Pilih bacaan dan soal tersimpan; hasil dicatat.', instant: 'Minta LLM membuat latihan, jawab, lalu pilih soal untuk disimpan.', create: 'Tulis soal sendiri atau gunakan AI, lalu jawab atau simpan.' }, empty: (mode: string, lang?: string) => `Belum ada ${mode}${lang ? ` (${lang})` : ''}`, emptyHint: 'Gunakan latihan instan, buat soal sendiri, atau impor paket konten.', goPacks: 'Buka Jelajahi', stats: (q: number, runs: number) => `${q} soal · ${runs} kali latihan`, latest: (c: number, t: number) => ` · nilai terakhir ${c}/${t}`, start: 'Mulai', buildingBank: (n: number) => `${n} soal susun kalimat tersimpan.`, buildingStart: (n: number) => `Latih ${n} soal acak`, buildingTitle: 'Susun kalimat', recent: 'Terbaru', lang: 'Bahasa', notes: 'Permintaan lain (opsional)', notesHint: 'Misalnya situasi kerja, gunakan negotiate, tingkat B2', material: 'Materi (opsional)', materialHint: 'Tempel bacaan untuk membuat soal; kosongkan agar AI menulisnya.', distractors: 'Jumlah pengecoh', count: (kind: ReadingKind): string => kind === 'cloze' ? 'Bagian kosong' : 'Jumlah soal', types: 'Jenis soal', typeLabels: { mcq: 'Pilihan ganda', multi_select: 'Pilihan jamak', fill_in_blank: 'Isian', transform: 'Jawaban singkat' }, copy: 'Salin prompt', copied: 'Disalin', noClipboard: 'Papan klip tidak tersedia. Coba lagi nanti.', answerIn: 'Tempat menjawab', answerPlaces: { noema: 'Jawab di Noema', ai: 'Jawab di obrolan AI' }, answerHints: { noema: 'AI hanya membuat soal; tempel kembali dan jawab di sini, kata pilihan diperbarui otomatis.', ai: 'Jawab di obrolan AI, lalu tempel JSON terakhir untuk memperbarui kata pilihan.' }, pickFirst: 'Belum ada kata yang dipilih: latihan tetap bisa, tetapi kartu tidak diperbarui.', apply: 'Perbarui penguasaan', applied: (n: number, tested: number) => tested ? `${tested} kata diuji, ${n} kartu diperbarui.` : 'Tidak ada kata pilihan yang diuji.', skipped: (n: number) => `${n} hasil tidak cocok dengan kata di pustaka dan dilewati.`, paste: 'Tempel JSON dari LLM', begin: 'Mulai menjawab', issue: (path: string, msg: string) => `${path}: ${msg}` },
  ko: { chooseMode: '읽기 연습 선택', modes: { reading: '독해', cloze: '빈칸 채우기', building: '문장 배열' }, modeHints: { reading: '짧은 지문을 읽고 선택, 빈칸 또는 단답형 문제에 답하세요.', cloze: '문맥에 맞게 빈칸을 채우며 어휘와 문법을 연습합니다.', building: '단어 조각을 배열해 자연스러운 답을 만듭니다.' }, allModes: '모든 모드', tabs: { bank: '저장된 연습', instant: '즉시 연습', create: '새 연습' }, tabHints: { bank: '저장된 지문과 문제를 선택하면 점수가 기록됩니다.', instant: 'LLM이 만든 문제에 답하고 저장할 문제를 고릅니다.', create: '직접 문제를 만들거나 AI의 도움을 받아 답하거나 저장합니다.' }, empty: (mode: string, lang?: string) => `${lang ? `${lang} ` : ''}${mode}이(가) 아직 없습니다`, emptyHint: '즉시 연습이나 새 연습을 사용하거나 확장에서 콘텐츠 팩을 가져오세요.', goPacks: '확장으로 이동', stats: (q: number, runs: number) => `문제 ${q}개 · 연습 ${runs}회`, latest: (c: number, t: number) => ` · 최근 점수 ${c}/${t}`, start: '시작', buildingBank: (n: number) => `문장 배열 문제 ${n}개가 저장되어 있습니다.`, buildingStart: (n: number) => `무작위 ${n}문제 연습`, buildingTitle: '문장 배열', recent: '최근 기록', lang: '언어', notes: '기타 요청 (선택)', notesHint: '예: 직장 상황, negotiate 사용, B2 수준', material: '자료 (선택)', materialHint: '지문을 붙여 넣거나 비워 두어 AI가 작성하게 하세요.', distractors: '오답 단어 수', count: (kind: ReadingKind): string => kind === 'cloze' ? '빈칸 수' : '문제 수', types: '문제 유형', typeLabels: { mcq: '객관식', multi_select: '복수 선택', fill_in_blank: '빈칸 채우기', transform: '단답형' }, copy: '프롬프트 복사', copied: '복사됨', noClipboard: '클립보드에 접근할 수 없습니다. 나중에 다시 시도하세요.', answerIn: '답할 곳', answerPlaces: { noema: 'Noema에서 답하기', ai: 'AI 대화에서 답하기' }, answerHints: { noema: 'AI는 문제만 만들고, 여기서 답하면 고른 단어가 자동으로 갱신됩니다.', ai: 'AI 대화에서 답한 뒤 마지막 JSON을 붙여 넣어 고른 단어를 갱신합니다.' }, pickFirst: '고른 단어가 없습니다. 연습은 가능하지만 카드는 갱신되지 않습니다.', apply: '숙련도 갱신', applied: (n: number, tested: number) => tested ? `단어 ${tested}개 출제, 카드 ${n}장 갱신.` : '고른 단어가 출제되지 않아 바뀐 카드가 없습니다.', skipped: (n: number) => `라이브러리에 없는 결과 ${n}개를 건너뛰었습니다.`, paste: 'LLM의 JSON 붙여넣기', begin: '답변 시작', issue: (path: string, msg: string) => `${path}: ${msg}` },
})

const MODE_ICONS: Record<ReadingKind, IconName> = { reading: 'book', cloze: 'edit', building: 'grid' }
const MODE_TONES = { reading: 'accent', cloze: 'green', building: 'violet' } as const
const BUILDING_RUN = 10

interface Props {
  graph: ContentGraph
  progress: ReviewState[]
  practiceSessions: PracticeSession[]
  settings: Settings
  updateSettings: UpdateSettings
  onChange: () => Promise<void>
  onOpenPacks: () => void
  /** 選了哪個模式；沒選時只顯示模式卡 */
  mode: ReadingKind | undefined
  onMode: (mode: ReadingKind | undefined) => void
  /** 語言篩選：只在挑題庫裡的題目時出現 */
  langFilter: ReactNode
}


/** 在 AI 作答的紀錄沒有存文章，用 prompt 欄記是哪個模式 */
const chatKind = (s: PracticeSession) => (s.reviewSource === 'bridge' ? s.prompt : undefined)

const isBuilding = (q: Question) => q.tags.includes(SENTENCE_BUILDING_TAG)

/**
 * 閱讀（零 AI 依賴的題庫練習＋用 Prompt Bridge 的即時練習與出題）。
 * 先選模式（閱讀測驗、克漏字、句子重組），再選題庫練習、即時練習或新增練習題。
 * 一組題目一起作答與計分，紀錄存在 practiceSessions（不進複習排程）。
 * 系統語言：只顯示這個系統語言看得到的題目；文章有看得到的題目才顯示（passageVisibleIn）。
 */
export function ReadingView({ graph, progress, practiceSessions, settings, updateSettings, onChange, onOpenPacks, mode, onMode, langFilter }: Props) {
  const m = useMessages(M)
  const { langs, systemLang } = settings
  const [tab, setTab] = useState<Tab>('bank')
  const [run, setRun] = useState<{ set: ReadingSet; ephemeral: boolean }>()

  const visibleQuestions = useMemo(
    () => graph.content.questions.filter((q) => langs.includes(q.lang) && questionSupportsSystemLang(q, systemLang)),
    [graph, langs, systemLang],
  )
  const passages = useMemo(
    () => graph.content.passages.filter((p) => langs.includes(p.lang) && passageVisibleIn(p, visibleQuestions, systemLang)),
    [graph, langs, visibleQuestions, systemLang],
  )
  const questionsByPassage = useMemo(() => {
    const map = new Map<string, Question[]>()
    for (const q of visibleQuestions) {
      if (!q.passageId) continue
      map.set(q.passageId, [...(map.get(q.passageId) ?? []), q])
    }
    return map
  }, [visibleQuestions])
  const buildingQuestions = useMemo(() => visibleQuestions.filter((q) => isBuilding(q) && !q.passageId), [visibleQuestions])
  const history = useMemo(() => practiceSessions.filter((s) => s.mode === 'reading' && langs.includes(s.lang)), [practiceSessions, langs])

  const save = async (set: ReadingSet) => {
    await api.importContent(toExchangeFile({ ...emptyContent(), passages: set.passage ? [set.passage] : [], questions: set.questions }))
    await onChange()
  }

  if (run) {
    const { passage, questions } = run.set
    const title = passage?.title ?? m.buildingTitle
    return (
      <QuestionSetRunner
        set={run.set}
        graph={graph}
        settings={settings}
        title={title}
        ephemeral={run.ephemeral}
        onBack={() => setRun(undefined)}
        onSaveSelected={save}
        onRecord={async (score) => {
          await api.savePracticeSession({
            mode: 'reading',
            lang: passage?.lang ?? questions[0].lang,
            systemLang: settings.systemLang,
            title,
            ...(passage ? { passageId: passage.id } : {}),
            senseIds: passage?.senseIds ?? [...new Set(questions.flatMap(senseIdsOf))],
            score,
            reviewSource: 'static',
          })
          await onChange()
        }}
        onSaved={onChange}
      />
    )
  }

  if (!mode)
    return (
      <ModeCards
        label={m.chooseMode}
        cards={(['reading', 'cloze', 'building'] as const).map((k) => ({ id: k, title: m.modes[k], hint: m.modeHints[k], icon: MODE_ICONS[k], tone: MODE_TONES[k] }))}
        onPick={(k) => {
          onMode(k)
          setTab('bank')
        }}
      />
    )

  const modePassages = passages.filter((p) => (mode === 'cloze' ? isCloze(p) : !isCloze(p)))
  const modeIds = new Set(modePassages.map((p) => p.id))
  const modeHistory = history.filter((s) => chatKind(s) ? chatKind(s) === mode : mode === 'building' ? !s.passageId : s.passageId && modeIds.has(s.passageId))

  return (
    <section className="reading">
      <div className="practice-intro panel">
        <div className="row spread wrap">
          <button type="button" className="link" onClick={() => onMode(undefined)}>
            <Icon name="back" size={15} /> {m.allModes}
          </button>
          <span className="practice-mode-name">
            <Icon name={MODE_ICONS[mode]} size={16} /> {m.modes[mode]}
          </span>
        </div>
        <div className="segmented practice-tracks" role="tablist">
          {(['bank', 'instant', 'create'] as const).map((t) => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>
              {m.tabs[t]}
            </button>
          ))}
        </div>
        <p className="muted small">{m.tabHints[tab]}</p>
        {tab === 'bank' && langFilter}
      </div>

      {tab === 'instant' && (
        <InstantForm kind={mode} graph={graph} progress={progress} settings={settings} updateSettings={updateSettings} onChange={onChange} onStart={(set) => setRun({ set, ephemeral: true })} />
      )}

      {tab === 'create' && (
        <ReadingCreate
          key={mode}
          kind={mode}
          passages={passages.filter((p) => !isCloze(p))}
          graph={graph}
          progress={progress}
          settings={settings}
          updateSettings={updateSettings}
          onTry={(set) => setRun({ set, ephemeral: true })}
          onSave={save}
        />
      )}

      {tab === 'bank' &&
        (mode === 'building' ? (
          buildingQuestions.length === 0 ? (
            <EmptyBank mode={m.modes[mode]} langs={langs} onPacks={onOpenPacks} onInstant={() => setTab('instant')} />
          ) : (
            <div className="panel row spread wrap">
              <p>{m.buildingBank(buildingQuestions.length)}</p>
              <button
                className="primary"
                onClick={() => {
                  const picked = [...buildingQuestions].sort(() => Math.random() - 0.5).slice(0, BUILDING_RUN)
                  setRun({ set: { questions: picked }, ephemeral: false })
                }}
              >
                {m.buildingStart(Math.min(BUILDING_RUN, buildingQuestions.length))}
              </button>
            </div>
          )
        ) : modePassages.length === 0 ? (
          <EmptyBank mode={m.modes[mode]} langs={langs} onPacks={onOpenPacks} onInstant={() => setTab('instant')} />
        ) : (
          <div className="passage-list">
            {modePassages.map((p) => {
              const qs = questionsByPassage.get(p.id) ?? []
              const runs = history.filter((s) => s.passageId === p.id)
              const latest = runs[0]
              return (
                <article key={p.id} className="panel passage-card">
                  <div className="row spread">
                    <div>
                      <h3 lang={p.lang}>{p.title}</h3>
                      <p className="muted small">
                        {languageName(p.lang)} · {m.stats(mode === 'cloze' ? (qs[0]?.prompt.match(/\{\{/g)?.length ?? 0) : qs.length, runs.length)}
                        {latest?.score ? m.latest(latest.score.correct, latest.score.total) : ''}
                      </p>
                    </div>
                    <button className="primary" onClick={() => setRun({ set: { passage: p, questions: qs }, ephemeral: false })}>
                      {m.start}
                    </button>
                  </div>
                  <p className="passage-snippet" lang={p.lang}>
                    {p.body.length > 140 ? `${p.body.slice(0, 140)}…` : p.body}
                  </p>
                </article>
              )
            })}
          </div>
        ))}

      {tab === 'bank' && modeHistory.length > 0 && (
        <div className="panel">
          <h3>{m.recent}</h3>
          <ul className="session-list">
            {modeHistory.slice(0, 8).map((s) => (
              <li key={s.id} className="session-row">
                <div>
                  <strong>{s.title}</strong>
                  <span className="muted small"> · {s.createdAt.slice(0, 10)}</span>
                </div>
                {s.score && (
                  <span className="pill tabular">
                    {s.score.correct} / {s.score.total}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

function EmptyBank({ mode, langs, onPacks, onInstant }: { mode: string; langs: string[]; onPacks: () => void; onInstant: () => void }) {
  const m = useMessages(M)
  return (
    <div className="empty-state">
      <span className="empty-icon">
        <Icon name="package" size={28} />
      </span>
      <h2>{m.empty(mode, langs.length === 1 ? languageName(langs[0]) : undefined)}</h2>
      <p className="muted">{m.emptyHint}</p>
      <div className="row">
        <button className="primary" onClick={onInstant}>
          {m.tabs.instant}
        </button>
        <button onClick={onPacks}>{m.goPacks}</button>
      </div>
    </div>
  )
}

/** 即時練習：讓 LLM 當場出一組（Prompt Bridge），貼回就直接作答；做完再決定要不要存。 */
function InstantForm({
  kind,
  graph,
  progress,
  settings,
  updateSettings,
  onChange,
  onStart,
}: {
  kind: ReadingKind
  graph: ContentGraph
  progress: ReviewState[]
  settings: Settings
  updateSettings: UpdateSettings
  onChange: () => Promise<void>
  onStart: (set: ReadingSet) => void
}) {
  const m = useMessages(M)
  const uiLang = useUiLang()
  const { systemLang } = settings
  const [lang, setLang] = useState(settings.lastLang)
  const [notes, setNotes] = useState('')
  const [material, setMaterial] = useState('')
  const [targets, setTargets] = useState<WordTarget[]>([])
  const [distractors, setDistractors] = useState(0)
  const [count, setCount] = useState(kind === 'cloze' ? 8 : kind === 'building' ? 6 : 4)
  const [types, setTypes] = useState<QuestionType[]>(['mcq', 'fill_in_blank'])
  const [copied, setCopied] = useState(false)
  const [reply, setReply] = useState('')
  const [error, setError] = useState<string>()
  const [answerIn, setAnswerIn] = useState<'noema' | 'ai'>('noema')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string>()
  // 用素材出題時不指定詞
  const activeTargets = kind !== 'building' && material.trim() ? [] : targets
  const max = kind === 'cloze' ? 20 : kind === 'building' ? 15 : 10

  const copyPrompt = async () => {
    const text = buildReadingPrompt(
      {
        kind,
        lang,
        systemLang,
        notes,
        count,
        types: kind === 'reading' ? types : undefined,
        passage: kind !== 'building' && material.trim() ? { body: material } : undefined,
        distractors: kind === 'cloze' ? distractors : undefined,
        words: activeTargets.map((t) => ({ senseId: t.senseId, text: targetText(t) })),
        answerIn,
      },
      uiLang,
    )
    if (!(await copyText(text))) {
      setError(m.noClipboard)
      return false
    }
    setCopied(true)
    window.setTimeout(() => setCopied(false), 2000)
    return true
  }

  /** 在 AI 作答：貼回的結果更新選好的單字，並存一筆紀錄 */
  const applyResults = async () => {
    const r = parseChatResults(reply, { kind, known: (id) => graph.word(id)?.lexeme.lang === lang })
    if (!r.ok) {
      setNotice(undefined)
      setError(r.issues.map((i) => m.issue(i.path, i.message)).join('\n'))
      return
    }
    setBusy(true)
    setError(undefined)
    try {
      const changes = questionChanges(r.results)
      const senseIds = [...new Set(changes.map((c) => c.senseId))]
      const { updated } = changes.length ? await api.applyPractice(changes) : { updated: 0 }
      // 已經套用，先清空，避免按兩次重複計算
      setReply('')
      setNotice([m.applied(updated, senseIds.length), r.skipped ? m.skipped(r.skipped) : ''].filter(Boolean).join(' '))
      await api.savePracticeSession({ mode: 'reading', lang, systemLang, title: m.modes[kind], prompt: kind, senseIds, ...(r.score ? { score: r.score } : {}), reviewSource: 'bridge' })
      await onChange()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const begin = () => {
    const targetIds = activeTargets.map((t) => t.senseId)
    const r =
      kind === 'building'
        ? parseBuildingReply(reply, { lang, systemLang, targetIds })
        : parseReadingReply(reply, { kind, lang, systemLang, passage: material.trim() ? { body: material } : undefined, targetIds, graph })
    if (!r.ok) {
      setError(r.issues.map((i) => m.issue(i.path, i.message)).join('\n'))
      return
    }
    setError(undefined)
    onStart({ passage: 'passage' in r ? (r.passage as ReadingSet['passage']) : undefined, questions: r.questions })
  }

  return (
    <div className="panel practice-form">
      <div className="field">
        <span className="field-label">{m.answerIn}</span>
        <div className="segmented" role="group" aria-label={m.answerIn}>
          {(['noema', 'ai'] as const).map((place) => (
            <button
              key={place}
              type="button"
              aria-pressed={answerIn === place}
              className={answerIn === place ? 'active' : ''}
              onClick={() => {
                setAnswerIn(place)
                setError(undefined)
                setNotice(undefined)
              }}
            >
              {m.answerPlaces[place]}
            </button>
          ))}
        </div>
        <span className="muted small">{m.answerHints[answerIn]}</span>
      </div>
      <LangPicker
        label={m.lang}
        value={lang}
        onChange={(l) => {
          setLang(l)
          setTargets([])
          updateSettings({ lastLang: l })
        }}
      />
      {kind !== 'building' && (
        <label className="field">
          <span className="field-label">{m.material}</span>
          <textarea rows={3} lang={lang} value={material} placeholder={m.materialHint} onChange={(e) => setMaterial(e.target.value)} />
        </label>
      )}
      {(kind === 'building' || !material.trim()) && (
        <WordTargetPicker
          graph={graph}
          progress={progress}
          lang={lang}
          settings={settings}
          selected={targets.map((t) => t.senseId)}
          onChange={setTargets}
        />
      )}
      <label className="field">
        <span className="field-label">{m.notes}</span>
        <textarea rows={2} value={notes} placeholder={m.notesHint} onChange={(e) => setNotes(e.target.value)} />
      </label>
      <div className="reading-ai-options">
        <label className="field">
          <span className="field-label">{m.count(kind)}</span>
          <input type="number" min={1} max={max} value={count} onChange={(e) => setCount(Math.max(1, Math.min(max, Number(e.target.value) || 1)))} />
        </label>
        {kind === 'cloze' && (
          <label className="field">
            <span className="field-label">{m.distractors}</span>
            <input type="number" min={0} max={10} value={distractors} onChange={(e) => setDistractors(Math.max(0, Math.min(10, Number(e.target.value) || 0)))} />
          </label>
        )}
      </div>
      {kind === 'reading' && (
        <div className="field">
          <span className="field-label">{m.types}</span>
          <div className="row wrap">
            {QUESTION_TYPES.map((t) => (
              <label key={t} className="check-pill">
                <input
                  type="checkbox"
                  checked={types.includes(t)}
                  onChange={(e) => setTypes(e.target.checked ? [...types, t] : types.length > 1 ? types.filter((x) => x !== t) : types)}
                />
                {m.typeLabels[t]}
              </label>
            ))}
          </div>
        </div>
      )}
      {!activeTargets.length && <p className="muted small">{m.pickFirst}</p>}
      <div className="row wrap">
        <button type="button" className="primary" onClick={() => void copyPrompt()}>
          <Icon name={copied ? 'check' : 'copy'} size={15} /> {copied ? m.copied : m.copy}
        </button>
        <OpenLlmButtons onCopy={copyPrompt} />
      </div>
      <label className="field">
        <span className="field-label">{m.paste}</span>
        <textarea rows={4} value={reply} onChange={(e) => setReply(e.target.value)} />
      </label>
      {error && <p className="error-text pre-line">{error}</p>}
      {notice && <p className="muted small" role="status">{notice}</p>}
      <div className="row">
        <button type="button" className="primary" disabled={!reply.trim() || busy} onClick={answerIn === 'ai' ? () => void applyResults() : begin}>
          {answerIn === 'ai' ? m.apply : m.begin}
        </button>
      </div>
    </div>
  )
}
