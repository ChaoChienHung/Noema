import { useMemo, useRef, useState } from 'react'
import { useToday } from '../useToday.ts'
import { createPortal } from 'react-dom'
import { questionHint, questionSupportsSystemLang } from '../../shared/exercise.ts'
import type { ContentGraph } from '../../shared/graph.ts'
import { defineMessages } from '../../shared/i18n.ts'
import { languageName } from '../../shared/languages.ts'
import { EXCHANGE_VERSION, QUESTION_TYPES, type Passage, type Question, type ReviewState } from '../../shared/model.ts'
import { QUESTION_TYPE_LABELS, type QuestionType } from '../../shared/questionBridge.ts'
import { questionTextIn } from '../../shared/questionText.ts'
import { masteryOf } from '../../shared/srs.ts'
import { CARD_STATE_LABELS, dueOf, progressMap, questionStatus, type CardStatus } from '../cardStatus.ts'
import { grammarName } from '../../shared/grammar.ts'
import { activeTargets, followsLinked, type AnswerSummary } from '../../shared/senseReview.ts'
import { reviewKey } from '../../shared/exchange.ts'
import { CardStatusControl } from '../components/CardStatusControl.tsx'
import { FilterPicker } from '../components/FilterPicker.tsx'
import { TagFilter } from '../components/TagFilter.tsx'
import { TagEditor } from '../components/TagEditor.tsx'
import { api, ApiError } from '../api.ts'
import { matchesTags, tagCounts, userTags } from '../../shared/tags.ts'
import { CopyId } from '../components/CopyId.tsx'
import { Icon } from '../components/Icon.tsx'
import { LibraryFilters } from '../components/LibraryFilters.tsx'
import { Pager } from '../components/Pager.tsx'
import { PassageDialog } from '../components/PassageDialog.tsx'
import { QuestionEditor } from '../components/QuestionEditor.tsx'
import { QuestionPreview } from '../components/QuestionPreview.tsx'
import { Select } from '../components/Select.tsx'
import { useMessages } from '../i18n.ts'
import { contentLangs } from '../langs.ts'
import type { Settings, UpdateSettings } from '../settings.ts'
import { QuestionsView } from './QuestionsView.tsx'
import { grammarIdsOf, senseIdsOf, shownPassageIds } from '../../shared/questionLinks.ts'

const M = defineMessages({
  'zh-Hant': {
    addQuestion: '新增題目',
    addTitle: '新增題目',
    close: '關閉',
    search: '搜尋題目、提示、解析、標籤、考詞或文章',
    openPassage: (title: string) => `打開文章「${title}」`,
    lang: '語言',
    typeLabel: '題型',
    stateLabel: '狀態',
    masteryLabel: '熟練度',
    sortLabel: '排序',
    sorts: { default: '預設順序', due: '到期日', linksAsc: '連結最少', linksDesc: '連結最多' } as Record<Sort, string>,
    links: (n: number) => `${n} 連結`,
    all: '全部',
    states: { all: '全部', ...CARD_STATE_LABELS['zh-Hant'], new: '還沒學', due: '今天到期' } as Record<StateFilter, string>,
    masteries: {
      all: '全部',
      '0': 'Lv.0（未複習）',
      '1': 'Lv.1',
      '2': 'Lv.2',
      '3': 'Lv.3',
      '4': 'Lv.4',
      '5': 'Lv.5',
      '6': 'Lv.6（已熟練）',
    } as Record<MasteryFilter, string>,
    total: (n: number) => `共 ${n} 題`,
    clearFilters: '清除篩選',
    empty: '還沒有任何題目',
    emptyHint: '按右上角的「新增題目」手動出題或讓 AI 出題。',
    noMatch: '沒有符合條件的題目。',
    missing: (lang: string) => `缺${lang}的說明`,
    edit: '編輯題目',
    preview: '預覽',
    delete: '刪除',
    deleteConfirm: (n: number): string => (n ? '確定刪除這題？會一起刪掉它的複習進度，無法復原。' : '確定刪除這題？無法復原。'),
    deleteYes: '刪除',
    deleting: '刪除中…',
    cancel: '取消',
    clue: '必要線索',
    instruction: '作答說明',
    answer: '答案',
    hint: '提示',
    explanation: '解析',
  },
  en: {
    openPassage: (title: string) => `Open article “${title}”`,
    addQuestion: 'Add questions',
    addTitle: 'Add questions',
    close: 'Close',
    search: 'Search prompts, hints, explanations, tags or linked words',
    lang: 'Language',
    typeLabel: 'Type',
    stateLabel: 'Status',
    masteryLabel: 'Mastery',
    sortLabel: 'Sort',
    sorts: { default: 'Default', due: 'Due date', linksAsc: 'Fewest links', linksDesc: 'Most links' } as Record<Sort, string>,
    links: (n: number) => `${n} link${n === 1 ? '' : 's'}`,
    all: 'All',
    states: { all: 'All', ...CARD_STATE_LABELS.en, new: 'Not started', due: 'Due today' } as Record<StateFilter, string>,
    masteries: {
      all: 'All',
      '0': 'Lv.0 (Unreviewed)',
      '1': 'Lv.1',
      '2': 'Lv.2',
      '3': 'Lv.3',
      '4': 'Lv.4',
      '5': 'Lv.5',
      '6': 'Lv.6 (Mastered)',
    } as Record<MasteryFilter, string>,
    total: (n: number) => `${n} question${n === 1 ? '' : 's'}`,
    clearFilters: 'Clear filters',
    empty: 'No questions yet',
    emptyHint: 'Click “Add questions” at the top right to write or generate questions with AI.',
    noMatch: 'No matching questions.',
    missing: (lang: string) => `Missing ${lang} text`,
    edit: 'Edit question',
    preview: 'Preview',
    delete: 'Delete',
    deleteConfirm: (n: number) => (n ? 'Delete this question? Its review progress is deleted too. This cannot be undone.' : 'Delete this question? This cannot be undone.'),
    deleteYes: 'Delete',
    deleting: 'Deleting…',
    cancel: 'Cancel',
    clue: 'Clue',
    instruction: 'Instructions',
    answer: 'Answer',
    hint: 'Hint',
    explanation: 'Explanation',
  },
  id: { openPassage: (title: string) => `Buka artikel “${title}”`, addQuestion: 'Tambah soal', addTitle: 'Tambah soal', close: 'Tutup', search: 'Cari soal, petunjuk, penjelasan, tag, atau kata', lang: 'Bahasa', typeLabel: 'Jenis', stateLabel: 'Status', masteryLabel: 'Penguasaan', sortLabel: 'Urutkan', sorts: { default: 'Urutan standar', due: 'Jatuh tempo', linksAsc: 'Tautan paling sedikit', linksDesc: 'Tautan paling banyak' }, links: (n: number) => `${n} tautan`, all: 'Semua', states: { all: 'Semua', ...CARD_STATE_LABELS.id, new: 'Belum dimulai', due: 'Jatuh tempo hari ini' }, masteries: { all: 'Semua', '0': 'Lv.0 (Belum diulas)', '1': 'Lv.1', '2': 'Lv.2', '3': 'Lv.3', '4': 'Lv.4', '5': 'Lv.5', '6': 'Lv.6 (Dikuasai)' }, total: (n: number) => `${n} soal`, clearFilters: 'Hapus filter', empty: 'Belum ada soal', emptyHint: 'Pilih “Tambah soal” untuk menulis atau membuat soal dengan AI.', noMatch: 'Tidak ada soal yang cocok.', missing: (lang: string) => `Teks ${lang} belum ada`, edit: 'Edit soal', preview: 'Pratinjau', delete: 'Hapus', deleteConfirm: (n: number) => n ? 'Hapus soal ini beserta progres ulasannya? Tindakan ini tidak dapat dibatalkan.' : 'Hapus soal ini? Tindakan ini tidak dapat dibatalkan.', deleteYes: 'Hapus', deleting: 'Menghapus…', cancel: 'Batal', clue: 'Petunjuk penting', instruction: 'Instruksi', answer: 'Jawaban', hint: 'Petunjuk', explanation: 'Penjelasan' },
  ko: { openPassage: (title: string) => `글 “${title}” 열기`, addQuestion: '문제 추가', addTitle: '문제 추가', close: '닫기', search: '문제, 힌트, 해설, 태그 또는 연결된 단어 검색', lang: '언어', typeLabel: '유형', stateLabel: '상태', masteryLabel: '숙련도', sortLabel: '정렬', sorts: { default: '기본 순서', due: '복습 예정일', linksAsc: '연결 적은 순', linksDesc: '연결 많은 순' }, links: (n: number) => `연결 ${n}개`, all: '전체', states: { all: '전체', ...CARD_STATE_LABELS.ko, new: '시작 전', due: '오늘 복습 예정' }, masteries: { all: '전체', '0': 'Lv.0 (복습 전)', '1': 'Lv.1', '2': 'Lv.2', '3': 'Lv.3', '4': 'Lv.4', '5': 'Lv.5', '6': 'Lv.6 (숙달)' }, total: (n: number) => `문제 ${n}개`, clearFilters: '필터 지우기', empty: '아직 문제가 없습니다', emptyHint: '문제 추가를 눌러 직접 작성하거나 AI로 생성하세요.', noMatch: '일치하는 문제가 없습니다.', missing: (lang: string) => `${lang} 설명 없음`, edit: '문제 편집', preview: '미리보기', delete: '삭제', deleteConfirm: (n: number) => n ? '이 문제와 복습 진도를 삭제하시겠습니까? 되돌릴 수 없습니다.' : '이 문제를 삭제하시겠습니까? 되돌릴 수 없습니다.', deleteYes: '삭제', deleting: '삭제 중…', cancel: '취소', clue: '필수 단서', instruction: '답변 안내', answer: '정답', hint: '힌트', explanation: '해설' },
})

const STATE_FILTERS = ['all', 'locked', 'new', 'archived', 'reviewing', 'due'] as const
type StateFilter = (typeof STATE_FILTERS)[number]

const MASTERY_FILTERS = ['all', '0', '1', '2', '3', '4', '5', '6'] as const
type MasteryFilter = (typeof MASTERY_FILTERS)[number]

type TypeFilter = 'all' | QuestionType

const SORTS = ['default', 'due', 'linksAsc', 'linksDesc'] as const
type Sort = (typeof SORTS)[number]

interface QuestionRow {
  question: Question
  state?: ReviewState
  status: CardStatus | 'locked'
  /** 連到意思的題目沒有自己的熟練度，改顯示作答統計 */
  level?: number
  answers?: { attempts: number; wrong: number }
  due: boolean
  dueDate?: string
  missing: boolean
  promptText: string
  instructionText: string
  hintText: string
  subtitleText: string
  answerText: string
  explanationText: string
  linkedForms: string[]
  /** 考的文法點名稱 */
  grammarNames: string[]
  /** 作答時顯示或在考的文章 */
  passages: Passage[]
  /** 連結到有效詞義、文章與文法點的數量 */
  links: number
}

const PAGE_SIZE = 25

function answerSummary(q: Question): string {
  if (q.type === 'fill_in_blank') {
    const blanks = [...q.prompt.matchAll(/\{\{([^{}]+)\}\}/g)].map((m) => m[1])
    return blanks.join(' / ')
  }
  if (q.type === 'multi_select') return (q.answers ?? []).join('、')
  return q.answer ?? ''
}

interface Props {
  graph: ContentGraph
  progress: ReviewState[]
  answers: readonly AnswerSummary[]
  settings: Settings
  updateSettings: UpdateSettings
  onChange: () => Promise<void>
  actionsSlot?: HTMLElement | null
}

/**
 * 題庫：以單列（row）呈現所有練習題目，提供搜尋與語言／題型／狀態／熟練度篩選，
 * 每列可直接查看題幹、考詞與調整熟練度／封存，右上角可打開手動／AI 新增題目視窗。
 */
export function QuestionBankView({ graph, progress, answers, settings, updateSettings, onChange, actionsSlot }: Props) {
  const m = useMessages(M)
  const typeLabels = useMessages(QUESTION_TYPE_LABELS)
  const { langs, systemLang } = settings
  const available = useMemo(() => contentLangs(graph.content), [graph])
  const today = useToday()
  const [query, setQuery] = useState('')
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all')
  const [tagFilter, setTagFilter] = useState<string[]>()
  const [stateFilter, setStateFilter] = useState<StateFilter>('all')
  const [masteryFilter, setMasteryFilter] = useState<MasteryFilter>('all')
  const [sort, setSort] = useState<Sort>('default')
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [addOpen, setAddOpen] = useState(false)
  const [editing, setEditing] = useState<Question | null>(null)
  const [openPassage, setOpenPassage] = useState<string>()
  const [previewing, setPreviewing] = useState<Question | null>(null)
  /** 確認刪除中的題目（先 dryRun 取得影響） */
  const [deleting, setDeleting] = useState<{ id: string; reviewStates: number }>()
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [deleteError, setDeleteError] = useState<string>()
  const [page, setPageState] = useState({ key: '', n: 0 })
  const listTop = useRef<HTMLDivElement>(null)

  const allRows = useMemo(() => {
    const states = progressMap(progress)
    const grammar = new Map(graph.content.grammar.map((g) => [g.id, g]))
    const passageById = new Map(graph.content.passages.map((p) => [p.id, p]))
    const answered = new Map(answers.map((a) => [reviewKey(a), a]))
    return graph.content.questions.map((q): QuestionRow => {
      const state = states.get(`question:${q.id}`)
      const missing = !questionSupportsSystemLang(q, systemLang)
      const status = questionStatus(state, missing)
      const linked = followsLinked(q)
      // 連到意思或文法點的題目跟著它們到期；還沒有進度的意思今天就可以考，還沒開始學或封存的文法點不出
      const nextDue = linked
        ? activeTargets(q, (key) => states.get(key)).map((t) => states.get(reviewKey(t))?.dueDate ?? today).sort()[0]
        : state?.dueDate
      const grammarNames = grammarIdsOf(q).flatMap((id) => {
        const point = grammar.get(id)
        return point ? [grammarName(point, systemLang)] : []
      })
      const passages = shownPassageIds(q).flatMap((id) => passageById.get(id) ?? [])
      const linkedForms = senseIdsOf(q).flatMap((sid) => {
        const w = graph.word(sid)
        return w ? [w.lexeme.form] : []
      })
      const instructionText = q.type === 'fill_in_blank' || q.type === 'transform' ? (questionTextIn(q, 'instruction', systemLang) ?? '') : ''
      const hintText = questionHint(q, systemLang) ?? ''
      return {
        question: q,
        state,
        status,
        level: linked ? undefined : masteryOf(state),
        answers: linked ? (answered.get(`question:${q.id}`) ?? { attempts: 0, wrong: 0 }) : undefined,
        due: linked ? status !== 'locked' && status !== 'archived' && !!nextDue && nextDue <= today : status !== 'locked' && dueOf(state, today),
        dueDate: status === 'reviewing' ? nextDue : undefined,
        missing,
        promptText: q.prompt.replace(/\{\{([^{}|]+)[^{}]*\}\}/g, '＿＿'),
        instructionText,
        hintText,
        subtitleText: missing ? m.missing(languageName(systemLang)) : instructionText || hintText,
        answerText: answerSummary(q),
        explanationText: questionTextIn(q, 'explanation', systemLang) ?? '',
        linkedForms: [...new Set(linkedForms)],
        grammarNames,
        passages,
        links: linkedForms.length + grammarNames.length + passages.length,
      }
    })
  }, [graph, progress, answers, systemLang, today, m])

  const langRows = useMemo(() => allRows.filter((r) => langs.includes(r.question.lang)), [allRows, langs])
  const tagOptions = useMemo(() => tagCounts(langRows.map((r) => r.question.tags)), [langRows])
  const untagged = useMemo(() => langRows.filter((r) => !userTags(r.question.tags).length).length, [langRows])
  const inLang = useMemo(() => langRows.filter((r) => matchesTags(r.question.tags, tagFilter)), [langRows, tagFilter])
  const knownTags = useMemo(() => tagCounts(graph.content.questions.map((q) => q.tags)).map((t) => t.tag), [graph])
  const saveTags = async (question: Question, tags: string[]) => {
    await api.importContent({ format: 'noema', version: EXCHANGE_VERSION, questions: [{ ...question, tags }] }, {
      resolutions: { [`questions:${question.id}`]: 'incoming' },
    })
    await onChange()
  }

  const matchesType = (r: QuestionRow, f: TypeFilter) => f === 'all' || r.question.type === f
  const matchesState = (r: QuestionRow, f: StateFilter) => (f === 'all' ? true : f === 'due' ? r.due : r.status === f)
  const matchesMastery = (r: QuestionRow, f: MasteryFilter) => f === 'all' || r.level === Number(f)

  const typeCounts = useMemo(
    () =>
      Object.fromEntries(
        (['all', ...QUESTION_TYPES] as const).map((f) => [
          f,
          inLang.filter((r) => matchesType(r, f) && matchesState(r, stateFilter) && matchesMastery(r, masteryFilter)).length,
        ]),
      ) as Record<TypeFilter, number>,
    [inLang, stateFilter, masteryFilter],
  )

  const stateCounts = useMemo(
    () =>
      Object.fromEntries(
        STATE_FILTERS.map((f) => [
          f,
          inLang.filter((r) => matchesType(r, typeFilter) && matchesState(r, f) && matchesMastery(r, masteryFilter)).length,
        ]),
      ) as Record<StateFilter, number>,
    [inLang, typeFilter, masteryFilter],
  )

  const masteryCounts = useMemo(
    () =>
      Object.fromEntries(
        MASTERY_FILTERS.map((f) => [
          f,
          inLang.filter((r) => matchesType(r, typeFilter) && matchesState(r, stateFilter) && matchesMastery(r, f)).length,
        ]),
      ) as Record<MasteryFilter, number>,
    [inLang, typeFilter, stateFilter],
  )

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = inLang.filter((r) => {
      if (!matchesType(r, typeFilter) || !matchesState(r, stateFilter) || !matchesMastery(r, masteryFilter)) return false
      if (!q) return true
      return (
        r.question.id.toLowerCase() === q ||
        r.promptText.toLowerCase().includes(q) ||
        r.instructionText.toLowerCase().includes(q) ||
        r.hintText.toLowerCase().includes(q) ||
        r.answerText.toLowerCase().includes(q) ||
        r.explanationText.toLowerCase().includes(q) ||
        r.question.tags.some((t) => t.toLowerCase().includes(q)) ||
        r.linkedForms.some((f) => f.toLowerCase().includes(q)) ||
        r.grammarNames.some((f) => f.toLowerCase().includes(q)) ||
        r.passages.some((p) => p.title.toLowerCase().includes(q))
      )
    })
    if (sort === 'due') return [...list].sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999'))
    if (sort === 'linksAsc') return [...list].sort((a, b) => a.links - b.links)
    if (sort === 'linksDesc') return [...list].sort((a, b) => b.links - a.links)
    return list
  }, [inLang, query, typeFilter, stateFilter, masteryFilter, sort])

  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE))
  const filterKey = JSON.stringify([query, typeFilter, stateFilter, masteryFilter, sort, langs, tagFilter])
  const pageIndex = Math.min(page.key === filterKey ? page.n : 0, totalPages - 1)
  const pageRows = rows.slice(pageIndex * PAGE_SIZE, (pageIndex + 1) * PAGE_SIZE)
  const goTo = (n: number) => {
    setPageState({ key: filterKey, n })
    listTop.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const toggleExpand = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const errorText = (err: unknown) => (err instanceof ApiError ? err.message : String(err))

  async function askDelete(id: string) {
    setDeleteError(undefined)
    setDeleteBusy(true)
    try {
      const { impact } = await api.deleteQuestions([id], true)
      setDeleting({ id, reviewStates: impact.reviewStates })
    } catch (err) {
      setDeleteError(errorText(err))
    } finally {
      setDeleteBusy(false)
    }
  }

  async function confirmDelete() {
    if (!deleting) return
    setDeleteBusy(true)
    setDeleteError(undefined)
    try {
      await api.deleteQuestions([deleting.id])
      setDeleting(undefined)
      await onChange()
    } catch (err) {
      setDeleteError(errorText(err))
    } finally {
      setDeleteBusy(false)
    }
  }

  const addButton = (
    <button type="button" className="primary" onClick={() => setAddOpen(true)}>
      <Icon name="plus" size={16} /> {m.addQuestion}
    </button>
  )

  const addModal = addOpen && (
    <div className="modal-backdrop help-backdrop" onClick={() => setAddOpen(false)}>
      <div className="modal qbank-add-modal" role="dialog" aria-modal="true" aria-label={m.addTitle} onClick={(e) => e.stopPropagation()}>
        <header className="settings-modal-head">
          <div className="settings-modal-title">
            <span className="help-head-icon">
              <Icon name="plus" size={18} />
            </span>
            <h2>{m.addTitle}</h2>
          </div>
          <button type="button" className="icon-button" aria-label={m.close} onClick={() => setAddOpen(false)}>
            <Icon name="close" size={18} />
          </button>
        </header>
        <div className="qbank-add-body">
          <QuestionsView graph={graph} settings={settings} updateSettings={updateSettings} onChange={onChange} />
        </div>
      </div>
    </div>
  )

  const showLang = langs.length > 1
  const clearFilters = () => {
    setQuery('')
    setTypeFilter('all')
    setStateFilter('all')
    setMasteryFilter('all')
  }
  const applied = [typeFilter !== 'all', stateFilter !== 'all', masteryFilter !== 'all', !!tagFilter, langs.length < available.length].filter(Boolean).length

  return (
    <div className="words-page library">
      {actionsSlot ? createPortal(addButton, actionsSlot) : <div className="qbank-inline-action">{addButton}</div>}

      {allRows.length === 0 ? (
        <div className="empty-state">
          <span className="empty-icon">
            <Icon name="list" size={28} />
          </span>
          <h2>{m.empty}</h2>
          <p className="muted">{m.emptyHint}</p>
          {addButton}
        </div>
      ) : (
        <>
          <LibraryFilters
            sectionRef={listTop}
            query={query}
            onQuery={setQuery}
            placeholder={m.search}
            applied={applied}
            results={rows.length}
            onClear={() => {
              clearFilters()
              setTagFilter(undefined)
              updateSettings({ langs: undefined })
            }}
            meta={
              <div className="library-meta">
                <span>{m.total(rows.length)}</span>
                {(query || typeFilter !== 'all' || stateFilter !== 'all' || masteryFilter !== 'all') && (
                  <button
                    type="button"
                    className="link small"
                    onClick={clearFilters}
                  >
                    {m.clearFilters}
                  </button>
                )}
              </div>
            }
          >
            <div className="library-filter-row">
              {available.length > 1 && (
                <FilterPicker
                  label={m.lang}
                  options={available.map((l) => ({ value: l, label: languageName(l) }))}
                  selected={langs}
                  onChange={(next) => updateSettings({ langs: next })}
                  onSelectAll={() => updateSettings({ langs: undefined })}
                />
              )}
              <TagFilter tags={tagOptions} untagged={untagged} selected={tagFilter} onChange={setTagFilter} />
              <div className="filter-picker">
                <span className="filter-picker-label">{m.typeLabel}</span>
                <Select
                  className="library-select"
                  ariaLabel={m.typeLabel}
                  value={typeFilter}
                  options={(['all', ...QUESTION_TYPES] as const).map((t) => ({
                    value: t,
                    label: t === 'all' ? m.all : typeLabels[t],
                    hint: String(typeCounts[t]),
                  }))}
                  onChange={(v) => setTypeFilter(v as TypeFilter)}
                />
              </div>
              <div className="filter-picker">
                <span className="filter-picker-label">{m.stateLabel}</span>
                <Select
                  className="library-select"
                  ariaLabel={m.stateLabel}
                  value={stateFilter}
                  options={STATE_FILTERS.map((f) => ({ value: f, label: m.states[f], hint: String(stateCounts[f]) }))}
                  onChange={(v) => setStateFilter(v as StateFilter)}
                />
              </div>
              <div className="filter-picker">
                <span className="filter-picker-label">{m.masteryLabel}</span>
                <Select
                  className="library-select"
                  ariaLabel={m.masteryLabel}
                  value={masteryFilter}
                  options={MASTERY_FILTERS.map((f) => ({ value: f, label: m.masteries[f], hint: String(masteryCounts[f]) }))}
                  onChange={(v) => setMasteryFilter(v as MasteryFilter)}
                />
              </div>
              <div className="filter-picker">
                <span className="filter-picker-label">{m.sortLabel}</span>
                <Select
                  className="library-select"
                  ariaLabel={m.sortLabel}
                  value={sort}
                  options={SORTS.map((s) => ({ value: s, label: m.sorts[s] }))}
                  onChange={(v) => setSort(v as Sort)}
                />
              </div>
            </div>
          </LibraryFilters>

          <ul className="qbank-list">
            {pageRows.map((row) => {
              const q = row.question
              const isOpen = expanded.has(q.id)
              return (
                <li key={q.id} className={row.missing ? 'qbank-row locked' : 'qbank-row'}>
                  <div className="qbank-row-main">
                    <button type="button" className="qbank-row-trigger" aria-expanded={isOpen} onClick={() => toggleExpand(q.id)}>
                      <div className="qbank-row-badges">
                        <span className="badge">{typeLabels[q.type]}</span>
                        {showLang && <span className="badge">{languageName(q.lang)}</span>}
                        {row.linkedForms.map((form) => (
                          <span key={form} className="tag" lang={q.lang}>
                            {form}
                          </span>
                        ))}
                        {row.grammarNames.map((name) => (
                          <span key={name} className="tag">
                            {name}
                          </span>
                        ))}
                        {row.passages.map((p) => (
                          <span key={p.id} className="tag" lang={p.lang}>
                            {p.title}
                          </span>
                        ))}
                        {userTags(q.tags).map((tag) => (
                          <span key={tag} className="tag user-tag">
                            {tag}
                          </span>
                        ))}
                        {(sort === 'linksAsc' || sort === 'linksDesc') && <span className="muted small">{m.links(row.links)}</span>}
                      </div>
                      <p className="qbank-prompt" lang={q.lang}>
                        {row.promptText}
                      </p>
                      {row.subtitleText && <p className="muted small qbank-hint">{row.subtitleText}</p>}
                    </button>
                    <CardStatusControl
                      item={{ itemType: 'question', itemId: q.id }}
                      state={row.state}
                      answers={row.answers}
                      today={today}
                      locked={row.missing}
                      onChange={onChange}
                    />
                  </div>
                  {isOpen && (
                    <div className="qbank-detail">
                      <div className="qbank-detail-head">
                        <p className="qbank-tags">
                          <TagEditor tags={q.tags} known={knownTags} onSave={(tags) => saveTags(q, tags)} />
                          <CopyId id={q.id} />
                        </p>
                        <div className="qbank-detail-actions">
                          <button type="button" className="ghost-button small" onClick={() => setPreviewing(q)}>
                            <Icon name="eye" size={14} /> {m.preview}
                          </button>
                          <button type="button" className="ghost-button small" onClick={() => setEditing(q)}>
                            <Icon name="edit" size={14} /> {m.edit}
                          </button>
                          <button
                            type="button"
                            className="ghost-button small"
                            disabled={deleteBusy}
                            aria-label={m.delete}
                            onClick={() => void askDelete(q.id)}
                          >
                            <Icon name="trash" size={14} /> {m.delete}
                          </button>
                        </div>
                      </div>
                      {deleting?.id === q.id && (
                        <div className="qbank-delete-confirm" role="alertdialog" aria-label={m.delete}>
                          <p className="small">{m.deleteConfirm(deleting.reviewStates)}</p>
                          <button type="button" className="danger small" disabled={deleteBusy} onClick={() => void confirmDelete()}>
                            {deleteBusy ? m.deleting : m.deleteYes}
                          </button>
                          <button type="button" className="ghost-button small" disabled={deleteBusy} onClick={() => setDeleting(undefined)}>
                            {m.cancel}
                          </button>
                        </div>
                      )}
                      {deleteError && (deleting?.id === q.id || !deleting) && <p className="error-text small">{deleteError}</p>}
                      {row.passages.length > 0 && (
                        <div className="qbank-passages">
                          {row.passages.map((p) => (
                            <button key={p.id} type="button" className="link small" onClick={() => setOpenPassage(p.id)}>
                              <Icon name="book" size={14} /> {m.openPassage(p.title)}
                            </button>
                          ))}
                        </div>
                      )}
                      {row.instructionText && (
                        <p className="small muted">
                          <strong>{q.type === 'fill_in_blank' ? m.clue : m.instruction}：</strong>
                          {row.instructionText}
                        </p>
                      )}
                      {row.hintText && (
                        <p className="small muted">
                          <strong>{m.hint}：</strong>
                          {row.hintText}
                        </p>
                      )}
                      {(q.type === 'mcq' || q.type === 'multi_select') && q.options && (
                        <ul className="qbank-options">
                          {q.options.map((opt, idx) => {
                            const correct = q.type === 'multi_select' ? (q.answers ?? []).includes(opt) : q.answer === opt
                            return (
                              <li key={idx} className={correct ? 'correct' : undefined} lang={q.lang}>
                                {opt}
                              </li>
                            )
                          })}
                        </ul>
                      )}
                      {row.answerText && (
                        <p className="small">
                          <strong>{m.answer}：</strong>
                          <span lang={q.lang}>{row.answerText}</span>
                        </p>
                      )}
                      {row.explanationText && (
                        <p className="small muted">
                          <strong>{m.explanation}：</strong>
                          {row.explanationText}
                        </p>
                      )}
                    </div>
                  )}
                </li>
              )
            })}
            {rows.length === 0 && <li className="muted small library-empty">{m.noMatch}</li>}
          </ul>

          <Pager index={pageIndex} total={totalPages} onGo={goTo} />
        </>
      )}
      {addModal}
      {editing && (
        <QuestionEditor
          key={editing.id}
          question={editing}
          graph={graph}
          settings={settings}
          onClose={() => setEditing(null)}
          onSaved={onChange}
        />
      )}
      {openPassage && (
        <PassageDialog
          key={openPassage}
          graph={graph}
          passageId={openPassage}
          onClose={() => setOpenPassage(undefined)}
          onChange={onChange}
          onOpenQuestion={(q) => {
            setOpenPassage(undefined)
            clearFilters()
            setTagFilter(undefined)
            setQuery(q.id)
            setExpanded((prev) => new Set(prev).add(q.id))
          }}
        />
      )}
      {previewing && (
        <QuestionPreview question={previewing} graph={graph} systemLang={systemLang} onClose={() => setPreviewing(null)} />
      )}
    </div>
  )
}
