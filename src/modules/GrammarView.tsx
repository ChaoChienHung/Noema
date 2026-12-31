import { useMemo, useState } from 'react'
import { questionExercise } from '../../shared/exercise.ts'
import { reviewKey } from '../../shared/exchange.ts'
import { grammarLesson, grammarName, grammarPoints, grammarQuestions } from '../../shared/grammar.ts'
import type { ContentGraph } from '../../shared/graph.ts'
import { defineMessages } from '../../shared/i18n.ts'
import { languageName } from '../../shared/languages.ts'
import type { GrammarPoint } from '../../shared/model.ts'
import { localize } from '../../shared/roadmap.ts'
import { masteryOf } from '../../shared/srs.ts'
import { api, ApiError, type VaultSnapshot } from '../api.ts'
import { CardStatusControl } from '../components/CardStatusControl.tsx'
import { Icon } from '../components/Icon.tsx'
import { ImportResult } from '../components/ImportResult.tsx'
import { LessonBlockView } from '../components/LessonBlockView.tsx'
import { PracticeSession } from '../components/PracticeSession.tsx'
import { QuestionCoach } from '../components/QuestionCoach.tsx'
import { Select } from '../components/Select.tsx'
import { grammarPack, grammarPackLangs } from '../contentPacks.ts'
import { useImporter } from '../importer.ts'
import { useMessages } from '../i18n.ts'
import type { Settings, UpdateSettings } from '../settings.ts'
import { useToday } from '../useToday.ts'

const M = defineMessages({
  'zh-Hant': {
    grammar: '文法',
    language: '語言',
    contents: '目錄',
    empty: (lang: string) => `還沒有 ${lang} 的文法`,
    emptyHint: (n: number, questions: number) => `內建 ${n} 個文法點和 ${questions} 題練習，加入後就能開始。`,
    noPack: '這個語言的文法還沒寫好。',
    add: (lang: string) => `加入 ${lang} 文法`,
    more: (n: number) => `還有 ${n} 個文法點可以加入`,
    adding: '加入中…',
    progress: (done: number, total: number) => `已開始 ${done} / ${total}`,
    story: '故事還在寫，寫好後會放在這裡。',
    otherLang: (want: string, got: string) => `這份說明還沒有 ${want} 版本，先顯示 ${got} 的。`,
    start: '開始練習',
    yourTurn: '換你練習',
    again: '再練一次',
    questions: (n: number) => `${n} 題，答錯的會再出一次。`,
    joins: '開始後，這個文法會排進「複習」。',
    archived: '這個文法已封存，練習不會更新熟練度。',
    noQuestions: '這個文法還沒有可以練習的題目。',
    practicing: (name: string) => `${name} · 練習`,
    done: '練完了',
    next: (name: string) => `下一個：${name}`,
    back: '回到說明',
    review: '去複習',
  },
  en: {
    grammar: 'Grammar',
    language: 'Language',
    contents: 'Contents',
    empty: (lang: string) => `No ${lang} grammar yet`,
    emptyHint: (n: number, questions: number) => `Add the ${n} built-in grammar points and ${questions} practice questions to begin.`,
    noPack: 'Grammar for this language has not been written yet.',
    add: (lang: string) => `Add ${lang} grammar`,
    more: (n: number) => `${n} more grammar point${n === 1 ? '' : 's'} available`,
    adding: 'Adding…',
    progress: (done: number, total: number) => `${done} / ${total} started`,
    story: 'The story is still being written. It will appear here.',
    otherLang: (want: string, got: string) => `This explanation is not available in ${want} yet; showing ${got}.`,
    start: 'Start practice',
    yourTurn: 'Your turn',
    again: 'Practice again',
    questions: (n: number) => `${n} question${n === 1 ? '' : 's'}; wrong answers come back once more.`,
    joins: 'Once you start, this grammar point joins Review.',
    archived: 'This grammar point is archived, so practice does not change its mastery.',
    noQuestions: 'No practice questions for this grammar point yet.',
    practicing: (name: string) => `${name} · Practice`,
    done: 'Practice complete',
    next: (name: string) => `Next: ${name}`,
    back: 'Back to the explanation',
    review: 'Go to Review',
  },
  id: {
    grammar: 'Tata bahasa',
    language: 'Bahasa',
    contents: 'Daftar isi',
    empty: (lang: string) => `Belum ada tata bahasa ${lang}`,
    emptyHint: (n: number, questions: number) => `Tambahkan ${n} pokok tata bahasa dan ${questions} soal latihan bawaan untuk memulai.`,
    noPack: 'Tata bahasa untuk bahasa ini belum ditulis.',
    add: (lang: string) => `Tambahkan tata bahasa ${lang}`,
    more: (n: number) => `${n} pokok tata bahasa lagi dapat ditambahkan`,
    adding: 'Menambahkan…',
    progress: (done: number, total: number) => `${done} / ${total} dimulai`,
    story: 'Ceritanya masih ditulis dan akan muncul di sini.',
    otherLang: (want: string, got: string) => `Penjelasan ini belum tersedia dalam ${want}; ditampilkan dalam ${got}.`,
    start: 'Mulai latihan',
    yourTurn: 'Giliran Anda',
    again: 'Latihan lagi',
    questions: (n: number) => `${n} soal; jawaban salah akan muncul sekali lagi.`,
    joins: 'Setelah dimulai, tata bahasa ini masuk ke Ulasan.',
    archived: 'Tata bahasa ini diarsipkan, jadi latihan tidak mengubah penguasaannya.',
    noQuestions: 'Belum ada soal latihan untuk tata bahasa ini.',
    practicing: (name: string) => `${name} · Latihan`,
    done: 'Latihan selesai',
    next: (name: string) => `Berikutnya: ${name}`,
    back: 'Kembali ke penjelasan',
    review: 'Buka Ulasan',
  },
  ko: {
    grammar: '문법',
    language: '언어',
    contents: '목차',
    empty: (lang: string) => `아직 ${lang} 문법이 없습니다`,
    emptyHint: (n: number, questions: number) => `기본 제공 문법 ${n}개와 연습 문제 ${questions}개를 추가하면 시작할 수 있습니다.`,
    noPack: '이 언어의 문법은 아직 준비되지 않았습니다.',
    add: (lang: string) => `${lang} 문법 추가`,
    more: (n: number) => `추가할 수 있는 문법이 ${n}개 더 있습니다`,
    adding: '추가 중…',
    progress: (done: number, total: number) => `${done} / ${total} 시작함`,
    story: '이야기는 아직 쓰는 중이며, 완성되면 여기에 표시됩니다.',
    otherLang: (want: string, got: string) => `이 설명은 아직 ${want} 버전이 없어 ${got} 버전을 표시합니다.`,
    start: '연습 시작',
    yourTurn: '연습할 차례',
    again: '다시 연습',
    questions: (n: number) => `문제 ${n}개, 틀린 문제는 한 번 더 나옵니다.`,
    joins: '시작하면 이 문법이 복습에 추가됩니다.',
    archived: '보관된 문법이라 연습해도 숙련도가 바뀌지 않습니다.',
    noQuestions: '이 문법에는 아직 연습 문제가 없습니다.',
    practicing: (name: string) => `${name} · 연습`,
    done: '연습 완료',
    next: (name: string) => `다음: ${name}`,
    back: '설명으로 돌아가기',
    review: '복습하러 가기',
  },
})

interface Props {
  snapshot: VaultSnapshot
  graph: ContentGraph
  settings: Settings
  updateSettings: UpdateSettings
  onChange: () => Promise<void>
  onOpenReview: () => void
}

/**
 * 篇章裡的文法：左邊依學習順序列出文法點，右邊讀說明、做練習。
 * 第一次開始練習時加入複習，之後由「複習」從連到它的題目抽題（docs/specs/sense-review-spec.md〈文法點〉）。
 */
export function GrammarView({ snapshot, graph, settings, updateSettings, onChange, onOpenReview }: Props) {
  const m = useMessages(M)
  const today = useToday()
  const { systemLang } = settings
  const { content, progress, answers } = snapshot
  const importer = useImporter(onChange)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const [chosenId, setChosenId] = useState<string>()
  const [practicing, setPracticing] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)

  const langs = useMemo(() => [...new Set([...content.grammar.map((g) => g.lang), ...grammarPackLangs])], [content])
  const lang = langs.includes(settings.lastLang) ? settings.lastLang : (langs[0] ?? settings.lastLang)
  const points = useMemo(() => grammarPoints(content, lang), [content, lang])
  const pack = useMemo(() => grammarPack(lang, content), [lang, content])
  const states = useMemo(() => new Map(progress.map((s) => [reviewKey(s), s])), [progress])
  const lastAnswered = useMemo(() => new Map(answers.flatMap((a) => (a.itemType === 'question' ? [[a.itemId, a.last] as const] : []))), [answers])
  const stateOf = (g: GrammarPoint) => states.get(reviewKey({ itemType: 'grammar', itemId: g.id }))

  async function addPack() {
    setBusy(true)
    await importer.preview(pack.file)
    setBusy(false)
  }
  const addButton = (
    <button type="button" className={points.length ? 'small' : 'primary'} disabled={busy} onClick={() => void addPack()}>
      {busy ? m.adding : m.add(languageName(lang))}
    </button>
  )
  const langSelect = langs.length > 1 && (
    <Select
      value={lang}
      options={langs.map((l) => ({ value: l, label: languageName(l) }))}
      ariaLabel={m.language}
      onChange={(lastLang) => {
        updateSettings({ lastLang })
        setChosenId(undefined)
        setPracticing(false)
      }}
    />
  )

  if (!points.length) {
    return (
      <>
        <ImportResult importer={importer} />
        <div className="empty-state">
          <span className="empty-icon">
            <Icon name="route" size={28} />
          </span>
          {langSelect}
          <h2>{m.empty(languageName(lang))}</h2>
          <p className="muted">{pack.points ? m.emptyHint(pack.points, pack.questions) : m.noPack}</p>
          {pack.points > 0 && addButton}
          <p className="muted small">{m.story}</p>
        </div>
      </>
    )
  }

  const selected = points.find((g) => g.id === chosenId) ?? points.find((g) => !stateOf(g)) ?? points[0]
  const following = points[points.indexOf(selected) + 1]
  const name = (g: GrammarPoint) => grammarName(g, systemLang)
  const state = stateOf(selected)
  const lesson = grammarLesson(selected, systemLang)
  const questions = grammarQuestions(content, selected.id, systemLang, lastAnswered)

  function open(g: GrammarPoint) {
    setChosenId(g.id)
    setPracticing(false)
    setError(undefined)
    setMobileOpen(true)
    window.scrollTo({ top: 0 })
  }

  async function start() {
    setBusy(true)
    setError(undefined)
    try {
      // 先加入複習，練習的結果才會記在這個文法上；封存的維持封存
      if (!state) await api.setArchived({ itemType: 'grammar', itemId: selected.id }, false)
      // 固定在這個文法：重新載入後預設會換成下一個還沒學的
      setChosenId(selected.id)
      setMobileOpen(true)
      setPracticing(true)
      window.scrollTo({ top: 0 })
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <ImportResult importer={importer} />
      <div className={mobileOpen ? 'roadmap has-selection' : 'roadmap'}>
        <aside className="route" aria-label={m.contents}>
          <div className="route-head">
            {langSelect || <p className="route-title">{languageName(lang)} · {m.grammar}</p>}
            <p className="muted small">{m.progress(points.filter(stateOf).length, points.length)}</p>
          </div>
          <ol className="route-list">
            {points.map((g, i) => {
              const s = stateOf(g)
              return (
                <li key={g.id}>
                  <button className={`route-item ${s ? 'done' : 'available'}${g === selected ? ' active' : ''}`} aria-current={g === selected ? 'step' : undefined} onClick={() => open(g)}>
                    <span className="route-marker" aria-hidden="true">{s ? <Icon name="check" size={14} /> : i + 1}</span>
                    <span className="route-text">
                      <span className="route-scene">{name(g)}</span>
                      {g.summary && <span className="route-topic">{localize(g.summary, systemLang, 'en')}</span>}
                    </span>
                    {s && <span className="route-count">Lv.{masteryOf(s)}</span>}
                  </button>
                </li>
              )
            })}
          </ol>
          {pack.points > 0 && (
            <div className="route-head">
              <p className="muted small">{m.more(pack.points)}</p>
              {addButton}
            </div>
          )}
          <p className="muted small">{m.story}</p>
        </aside>

        <section className="scene">
          {!practicing && (
            <button className="back-button" onClick={() => setMobileOpen(false)}>
              <Icon name="back" size={16} />
              {m.contents}
            </button>
          )}
          {practicing ? (
            <>
              <p className="scene-kicker">{m.practicing(name(selected))}</p>
              <PracticeSession
                key={selected.id}
                exercises={questions.map((q) => questionExercise(q, { graph, systemLang }))}
                anchor={settings.reviewAnchor}
                onFinish={onChange}
                doneTitle={m.done}
                coach={(ex, outcome) => {
                  const question = content.questions.find((q) => q.id === ex.itemId)
                  return question ? <QuestionCoach graph={graph} settings={settings} question={question} userAnswer={outcome.userAnswer} correct={outcome.correct} onSaved={onChange} /> : null
                }}
                onQuit={() => {
                  // 中途離開也要重新載入：已作答的題目已經寫進進度
                  setPracticing(false)
                  void onChange()
                }}
                finishActions={
                  <>
                    {following && (
                      <button className="primary" onClick={() => open(following)}>
                        {m.next(name(following))}
                        <Icon name="arrowRight" size={16} />
                      </button>
                    )}
                    <button onClick={() => setPracticing(false)}>{m.back}</button>
                    <button onClick={onOpenReview}>{m.review}</button>
                  </>
                }
              />
            </>
          ) : (
            <article className="scene-body">
              <header className="scene-header">
                <h2>{name(selected)}</h2>
                {selected.summary && <p className="scene-setting">{localize(selected.summary, systemLang, 'en')}</p>}
                {state && <CardStatusControl item={{ itemType: 'grammar', itemId: selected.id }} state={state} today={today} onChange={onChange} />}
              </header>
              {lesson.lang !== systemLang && <p className="notice">{m.otherLang(languageName(systemLang), languageName(lesson.lang))}</p>}
              {lesson.blocks.map((block, i) => (
                <LessonBlockView key={i} block={block} lang={lang} systemLang={systemLang} />
              ))}
              {questions.length ? (
                <footer className="scene-footer">
                  <div>
                    <p className="scene-footer-title">{state ? m.again : m.yourTurn}</p>
                    <p className="muted small">{m.questions(questions.length)}</p>
                    {!state && <p className="muted small">{m.joins}</p>}
                    {state?.archived && <p className="muted small">{m.archived}</p>}
                  </div>
                  <button className="primary" disabled={busy} onClick={() => void start()}>
                    {m.start}
                    <Icon name="arrowRight" size={16} />
                  </button>
                </footer>
              ) : (
                <p className="notice">{m.noQuestions}</p>
              )}
              {error && <p className="error-text">{error}</p>}
            </article>
          )}
        </section>
      </div>
    </>
  )
}
