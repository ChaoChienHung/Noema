import { useMemo, useState } from 'react'
import { usePhone } from '../phone.ts'
import type { ContentGraph } from '../../shared/graph.ts'
import { defineMessages } from '../../shared/i18n.ts'
import { LANGUAGES, languageName } from '../../shared/languages.ts'
import type { PracticeSession, ReviewState } from '../../shared/model.ts'
import { buildDialoguePrompt, buildTranslationPrompt, type PracticeTarget } from '../../shared/practiceBridge.ts'
import { parsePracticeFeedback, planFeedback, type FeedbackItem, type PracticeFeedback, type PracticeSkill, type Verdict } from '../../shared/practiceFeedback.ts'
import { masteryOf } from '../../shared/srs.ts'
import { api, ApiError } from '../api.ts'
import { progressMap, senseKey } from '../cardStatus.ts'
import { copyText } from '../clipboard.ts'
import { AddWord } from '../components/AddWord.tsx'
import { CharadesGame } from '../components/CharadesGame.tsx'
import { CrosswordGame } from '../components/CrosswordGame.tsx'
import { FilterPicker } from '../components/FilterPicker.tsx'
import { Icon, type IconName } from '../components/Icon.tsx'
import { LangPicker } from '../components/LangPicker.tsx'
import { ModeCards } from '../components/ModeCards.tsx'
import { OpenLlmButtons } from '../components/OpenLlmButtons.tsx'
import { ScenePractice } from '../components/ScenePractice.tsx'
import { Select } from '../components/Select.tsx'
import { useMessages, useUiLang } from '../i18n.ts'
import { contentLangs } from '../langs.ts'
import type { SubmitReview } from '../reviewWrites.ts'
import { isGame, STUDIO_PAGES, type GameMode, type StudioMode, type StudioPage } from '../studioPages.ts'
import { senseGloss } from '../senseLabel.ts'
import type { Settings, UpdateSettings } from '../settings.ts'

type Track = 'bridge' | 'api' | 'local'

const M = defineMessages({
  'zh-Hant': {
    track: '練習方式',
    tracks: { bridge: '複製 Prompt', api: 'LLM API', local: 'Local LLM' } as Record<Track, string>,
    later: '之後開放',
    chooseMode: '選一種練習',
    games: { people: '和人練', charades: '你演我猜', crossword: '填字遊戲' } as Record<GameMode, string>,
    gameHints: { people: '兩個人、一個情境、各自的目標，面對面說。', charades: '隨機抽單字，一個人演、其他人猜，不影響複習。', crossword: '用例句和定義填出單字，先出到期的卡，可以當複習。' } as Record<GameMode, string>,
    howTo: '使用說明',
    steps: [
      '選一種練習，視需要填寫設定（皆為選填），按「複製 Prompt」。',
      '貼到 ChatGPT、Claude、Gemini 等任一 LLM，直接與它對話或翻譯；它一次只回一輪。',
      '練完打「結束」，它會回一段 JSON。整段貼回這裡，預覽後套用：閱讀與口說的熟練度會跟著更新，卡庫沒有的詞可以順便新增。',
    ],
    modes: { dialogue: '對話練習', translation: '翻譯練習' } as Record<StudioMode, string>,
    modeHints: {
      dialogue: '多輪對話：主題、情境與想練的詞都可以自己定，LLM 會找機會讓你用到。',
      translation: '選好從哪個語言翻到哪個語言，給原文或讓 LLM 出題，一句一句翻。',
    } as Record<StudioMode, string>,
    back: '換一種練習',
    lang: '練習的語言',
    topic: '主題（選填）',
    topicHint: '留空就是自由對話',
    scenario: '情境設定（選填）',
    scenarioHint: '例：在咖啡店點餐，店員很忙',
    from: '從',
    to: '翻成',
    swap: '對調語言',
    source: '原文（選填）',
    sourceHint: '貼上要翻的原文；留空就由 LLM 出題',
    transTopic: '出題主題（選填）',
    transTopicHint: '例：新聞、旅遊、職場 email',
    targets: '想練的詞（依口說熟練度由低到高）',
    targetLabel: (form: string, speaking: number, reading: number) => `${form}　口說 ${speaking}・閱讀 ${reading}`,
    extra: '其他想練的詞（卡庫沒有也可以；逗號或換行分隔）',
    copy: '複製 Prompt',
    copied: '已複製',
    noClipboard: '無法存取剪貼簿，請稍後再試。',
    paste: '貼回 LLM 最後給的 JSON',
    pasteHint: '```json\n{ "summary": …, "corrections": […], "words": […] }\n```',
    parse: '解析並預覽',
    parseError: (msg: string) => `看不懂這段回答：${msg}`,
    skipped: (n: number) => `有 ${n} 個詞的格式不對，已略過。`,
    summary: '整體評語',
    level: '程度估計（CEFR，粗估）',
    corrections: '修正',
    words: '熟練度變化',
    skills: { reading: '閱讀', speaking: '口說' } as Record<PracticeSkill, string>,
    verdicts: { mastered: '熟練', shaky: '不穩', misused: '用錯', unknown: '不知道' } as Record<Verdict, string>,
    effect: (skill: PracticeSkill, verdict: Verdict) =>
      skill === 'reading'
        ? { mastered: '讀：記得', shaky: '讀：困難', misused: '讀：忘了', unknown: '讀：忘了' }[verdict]
        : { mastered: '說 +1', shaky: '說不變', misused: '說 −1', unknown: '說歸 0' }[verdict],
    notInLibrary: '卡庫沒有',
    sense: '對到的意思',
    newWords: '卡庫沒有的詞',
    addCards: (n: number) => `用 AI 新增這 ${n} 個詞`,
    apply: '套用並存成紀錄',
    applying: '套用中…',
    applied: (n: number) => `已更新 ${n} 張卡的熟練度，並存成練習紀錄。`,
    nothing: '沒有勾選任何變化。',
    history: (n: number) => `練習紀錄（${n}）`,
    none: '還沒有練習紀錄。',
    delete: '刪除',
    setup: '設定',
    feedback: '回饋',
  },
  en: {
    track: 'How to practise',
    tracks: { bridge: 'Copy prompt', api: 'LLM API', local: 'Local LLM' } as Record<Track, string>,
    later: 'Coming later',
    chooseMode: 'Choose a practice',
    games: { people: 'With a partner', charades: 'Charades', crossword: 'Crossword' } as Record<GameMode, string>,
    gameHints: { people: 'Two people, one situation, different goals. Talk it out face to face.', charades: 'Draw random words: one person acts, the others guess. Does not affect reviews.', crossword: 'Fill in words from example sentences and definitions. Due cards come first and count as reviews.' } as Record<GameMode, string>,
    howTo: 'Instructions',
    steps: [
      'Pick a practice, fill in any setup you need — every field is optional — and press "Copy prompt".',
      'Paste it into an LLM such as ChatGPT, Claude or Gemini and talk or translate with it; it replies one turn at a time.',
      'Type "end" when done and it replies with JSON. Paste the whole reply here, preview and apply: reading and speaking mastery update, and words missing from your library can be added.',
    ],
    modes: { dialogue: 'Conversation', translation: 'Translation' } as Record<StudioMode, string>,
    modeHints: {
      dialogue: 'Multi-turn conversation: choose the topic, situation and words to practise, and the LLM gives you chances to use them.',
      translation: 'Choose which language to translate from and into, give a text or let the LLM write sentences, one at a time.',
    } as Record<StudioMode, string>,
    back: 'Choose another practice',
    lang: 'Practice language',
    topic: 'Topic (optional)',
    topicHint: 'Leave empty for free conversation',
    scenario: 'Situation (optional)',
    scenarioHint: 'e.g. Ordering at a busy café',
    from: 'From',
    to: 'Into',
    swap: 'Swap languages',
    source: 'Source text (optional)',
    sourceHint: 'Paste a text to translate; leave empty and the LLM writes sentences',
    transTopic: 'Topic for the sentences (optional)',
    transTopicHint: 'e.g. news, travel, work email',
    targets: 'Words to practise (lowest speaking mastery first)',
    targetLabel: (form: string, speaking: number, reading: number) => `${form}  speak ${speaking} · read ${reading}`,
    extra: 'Other words to practise (need not be in your library; comma or line separated)',
    copy: 'Copy prompt',
    copied: 'Copied',
    noClipboard: "Can't access the clipboard. Try again later.",
    paste: 'Paste the JSON the LLM gave at the end',
    pasteHint: '```json\n{ "summary": …, "corrections": […], "words": […] }\n```',
    parse: 'Parse and preview',
    parseError: (msg: string) => `Couldn't read this reply: ${msg}`,
    skipped: (n: number) => `${n} words were malformed and skipped.`,
    summary: 'Overall',
    level: 'Estimated level (CEFR, rough)',
    corrections: 'Corrections',
    words: 'Mastery changes',
    skills: { reading: 'Read', speaking: 'Speak' } as Record<PracticeSkill, string>,
    verdicts: { mastered: 'Mastered', shaky: 'Shaky', misused: 'Misused', unknown: "Didn't know" } as Record<Verdict, string>,
    effect: (skill: PracticeSkill, verdict: Verdict) =>
      skill === 'reading'
        ? { mastered: 'Read: good', shaky: 'Read: hard', misused: 'Read: again', unknown: 'Read: again' }[verdict]
        : { mastered: 'Speak +1', shaky: 'Speak same', misused: 'Speak −1', unknown: 'Speak to 0' }[verdict],
    notInLibrary: 'Not in library',
    sense: 'Matched meaning',
    newWords: 'Words not in your library',
    addCards: (n: number) => `Add these ${n} words with AI`,
    apply: 'Apply and save session',
    applying: 'Applying…',
    applied: (n: number) => `Updated mastery on ${n} cards and saved the session.`,
    nothing: 'No changes selected.',
    history: (n: number) => `Practice history (${n})`,
    none: 'No practice sessions yet.',
    delete: 'Delete',
    setup: 'Setup',
    feedback: 'Feedback',
  },
  id: { track: 'Cara berlatih', tracks: { bridge: 'Salin prompt', api: 'API LLM', local: 'LLM lokal' }, later: 'Segera hadir', chooseMode: 'Pilih latihan', games: { people: 'Bersama teman', charades: 'Tebak gaya', crossword: 'Teka-teki silang' }, gameHints: { people: 'Dua orang, satu situasi, tujuan berbeda. Berbicara langsung.', charades: 'Kata acak: satu orang memperagakan, yang lain menebak. Tidak memengaruhi ulasan.', crossword: 'Isi kata dari contoh kalimat dan definisi. Kartu jatuh tempo lebih dulu dan dihitung sebagai ulasan.' }, howTo: 'Petunjuk', steps: ['Pilih latihan, isi pengaturan opsional, lalu salin prompt.', 'Tempel ke LLM seperti ChatGPT, Claude, atau Gemini untuk bercakap atau menerjemahkan.', 'Ketik “end” setelah selesai, tempel JSON, lalu tinjau dan terapkan untuk memperbarui penguasaan.'], modes: { dialogue: 'Percakapan', translation: 'Terjemahan' }, modeHints: { dialogue: 'Pilih topik, situasi, dan kata untuk percakapan beberapa putaran.', translation: 'Pilih bahasa sumber dan tujuan, lalu terjemahkan satu kalimat setiap kali.' }, back: 'Pilih latihan lain', lang: 'Bahasa latihan', topic: 'Topik (opsional)', topicHint: 'Kosongkan untuk percakapan bebas', scenario: 'Situasi (opsional)', scenarioHint: 'Misalnya memesan di kafe yang sibuk', from: 'Dari', to: 'Ke', swap: 'Tukar bahasa', source: 'Teks sumber (opsional)', sourceHint: 'Tempel teks atau kosongkan agar LLM membuatnya', transTopic: 'Topik kalimat (opsional)', transTopicHint: 'Misalnya berita, perjalanan, email kerja', targets: 'Kata untuk latihan (penguasaan bicara terendah dahulu)', targetLabel: (form: string, speaking: number, reading: number) => `${form}  bicara ${speaking} · baca ${reading}`, extra: 'Kata lain untuk latihan (pisahkan dengan koma atau baris baru)', copy: 'Salin prompt', copied: 'Disalin', noClipboard: 'Papan klip tidak tersedia. Coba lagi nanti.', paste: 'Tempel JSON terakhir dari LLM', pasteHint: '```json\n{ "summary": …, "corrections": […], "words": […] }\n```', parse: 'Baca dan tinjau', parseError: (msg: string) => `Tidak dapat membaca jawaban: ${msg}`, skipped: (n: number) => `${n} kata berformat salah dilewati.`, summary: 'Ringkasan', level: 'Perkiraan tingkat (CEFR)', corrections: 'Koreksi', words: 'Perubahan penguasaan', skills: { reading: 'Membaca', speaking: 'Berbicara' }, verdicts: { mastered: 'Dikuasai', shaky: 'Belum mantap', misused: 'Salah digunakan', unknown: 'Tidak tahu' }, effect: (skill: PracticeSkill, verdict: Verdict) => skill === 'reading' ? { mastered: 'Baca: ingat', shaky: 'Baca: sulit', misused: 'Baca: ulangi', unknown: 'Baca: ulangi' }[verdict] : { mastered: 'Bicara +1', shaky: 'Bicara tetap', misused: 'Bicara −1', unknown: 'Bicara ke 0' }[verdict], notInLibrary: 'Tidak ada di koleksi', sense: 'Makna yang cocok', newWords: 'Kata yang belum ada di koleksi', addCards: (n: number) => `Tambah ${n} kata dengan AI`, apply: 'Terapkan dan simpan sesi', applying: 'Menerapkan…', applied: (n: number) => `Penguasaan ${n} kartu diperbarui dan sesi disimpan.`, nothing: 'Tidak ada perubahan yang dipilih.', history: (n: number) => `Riwayat latihan (${n})`, none: 'Belum ada sesi latihan.', delete: 'Hapus', setup: 'Pengaturan', feedback: 'Umpan balik' },
  ko: { track: '연습 방식', tracks: { bridge: '프롬프트 복사', api: 'LLM API', local: '로컬 LLM' }, later: '준비 중', chooseMode: '연습 선택', games: { people: '함께 연습', charades: '몸으로 말해요', crossword: '십자말풀이' }, gameHints: { people: '두 사람이 한 상황에서 서로 다른 목표로 대화합니다.', charades: '무작위 단어를 한 사람이 표현하고 다른 사람이 맞힙니다. 복습에 영향을 주지 않습니다.', crossword: '예문과 정의를 보고 단어를 채웁니다. 복습할 카드가 먼저 나오고 복습으로 기록됩니다.' }, howTo: '사용 방법', steps: ['연습을 선택하고 필요한 설정을 입력한 뒤 프롬프트를 복사하세요.', 'ChatGPT, Claude, Gemini 등의 LLM에 붙여 넣고 대화하거나 번역하세요.', '끝나면 “end”를 입력하고 받은 JSON을 붙여 넣어 확인 및 적용하세요.'], modes: { dialogue: '대화 연습', translation: '번역 연습' }, modeHints: { dialogue: '주제, 상황과 연습할 단어를 정해 여러 차례 대화합니다.', translation: '원문과 번역 언어를 선택해 한 문장씩 번역합니다.' }, back: '다른 연습 선택', lang: '연습 언어', topic: '주제 (선택)', topicHint: '비워 두면 자유 대화', scenario: '상황 (선택)', scenarioHint: '예: 바쁜 카페에서 주문하기', from: '원문 언어', to: '번역 언어', swap: '언어 바꾸기', source: '원문 (선택)', sourceHint: '원문을 붙여 넣거나 비워 두어 LLM이 생성하게 하세요', transTopic: '문장 주제 (선택)', transTopicHint: '예: 뉴스, 여행, 업무 이메일', targets: '연습할 단어 (말하기 숙련도가 낮은 순)', targetLabel: (form: string, speaking: number, reading: number) => `${form}  말하기 ${speaking} · 읽기 ${reading}`, extra: '추가 단어 (쉼표 또는 줄바꿈으로 구분)', copy: '프롬프트 복사', copied: '복사됨', noClipboard: '클립보드에 접근할 수 없습니다. 나중에 다시 시도하세요.', paste: 'LLM의 마지막 JSON 붙여넣기', pasteHint: '```json\n{ "summary": …, "corrections": […], "words": […] }\n```', parse: '분석 및 미리보기', parseError: (msg: string) => `응답을 읽을 수 없습니다: ${msg}`, skipped: (n: number) => `형식이 잘못된 단어 ${n}개를 건너뛰었습니다.`, summary: '전체 평가', level: '예상 수준 (CEFR)', corrections: '수정 사항', words: '숙련도 변화', skills: { reading: '읽기', speaking: '말하기' }, verdicts: { mastered: '숙달', shaky: '불안정', misused: '잘못 사용', unknown: '모름' }, effect: (skill: PracticeSkill, verdict: Verdict) => skill === 'reading' ? { mastered: '읽기: 기억', shaky: '읽기: 어려움', misused: '읽기: 다시', unknown: '읽기: 다시' }[verdict] : { mastered: '말하기 +1', shaky: '말하기 유지', misused: '말하기 −1', unknown: '말하기 0' }[verdict], notInLibrary: '보관함에 없음', sense: '일치하는 뜻', newWords: '보관함에 없는 단어', addCards: (n: number) => `AI로 단어 ${n}개 추가`, apply: '적용하고 기록 저장', applying: '적용 중…', applied: (n: number) => `카드 ${n}장의 숙련도를 갱신하고 기록을 저장했습니다.`, nothing: '선택한 변경 사항이 없습니다.', history: (n: number) => `연습 기록 (${n})`, none: '아직 연습 기록이 없습니다.', delete: '삭제', setup: '설정', feedback: '피드백' },
})

const MODE_ICONS: Record<StudioPage, IconName> = { dialogue: 'chat', translation: 'exchange', people: 'people', charades: 'mask', crossword: 'crossword' }
const MODE_TONES = { dialogue: 'accent', translation: 'blue', people: 'green', charades: 'gold', crossword: 'violet' } as const

interface Props {
  graph: ContentGraph
  progress: ReviewState[]
  practiceSessions: PracticeSession[]
  settings: Settings
  updateSettings: UpdateSettings
  onChange: () => Promise<void>
  onOpenWord: (lexemeId: string) => void
  /** 選了哪個模式；沒選時只顯示模式卡 */
  mode: StudioPage | undefined
  onMode: (mode: StudioPage | undefined) => void
  /** 填字遊戲答完到期的卡時記一次複習 */
  submitReview: SubmitReview
}

/**
 * 實戰練習：和 AI 練對話、翻譯（三軌，目前只開複製 Prompt），或和人練、你演我猜、填字（不用 AI）。
 * Prompt 一開始就講好設定與結束時的回饋格式；貼回的回饋更新讀、說的熟練度（shared/practiceFeedback.ts）。
 */
export function PracticeView({ graph, progress, practiceSessions, settings, updateSettings, onChange, onOpenWord, mode, onMode, submitReview }: Props) {
  const m = useMessages(M)
  const phone = usePhone()

  const sessions = useMemo(
    () => practiceSessions.filter((s) => s.mode === 'dialogue' || s.mode === 'translation'),
    [practiceSessions],
  )

  const removeSession = async (id: string) => {
    await api.deletePracticeSession(id)
    await onChange()
  }

  if (!mode)
    return (
      <ModeCards
        label={m.chooseMode}
        cards={STUDIO_PAGES.map((k) => ({ id: k, title: isGame(k) ? m.games[k] : m.modes[k], hint: isGame(k) ? m.gameHints[k] : m.modeHints[k], icon: MODE_ICONS[k], tone: MODE_TONES[k] }))}
        onPick={onMode}
      />
    )

  if (isGame(mode)) {
    const game = { graph, progress, settings, updateSettings, langs: contentLangs(graph.content) }
    return (
      <section className="practice-studio">
        <div className="row spread">
          <h2>
            <Icon name={MODE_ICONS[mode]} size={18} /> {m.games[mode]}
          </h2>
          <button type="button" className="link small" onClick={() => onMode(undefined)}>
            <Icon name="back" size={14} /> {m.back}
          </button>
        </div>
        {mode === 'people' && <ScenePractice {...game} />}
        {mode === 'charades' && <CharadesGame {...game} />}
        {mode === 'crossword' && <CrosswordGame {...game} submitReview={submitReview} />}
      </section>
    )
  }

  const history = sessions.filter((s) => s.mode === mode)
  return (
    <section className="practice-studio">
      <div className="panel practice-intro">
        {/* 還不能用的方式只在桌面列出，手機省下這一塊 */}
        {!phone && (
          <div className="practice-tracks" role="radiogroup" aria-label={m.track}>
            <span className="field-label">{m.track}</span>
            <div className="segmented">
              {(['bridge', 'api', 'local'] as const).map((t) => (
                <button key={t} type="button" role="radio" aria-checked={t === 'bridge'} className={t === 'bridge' ? 'active' : ''} disabled={t !== 'bridge'} title={t === 'bridge' ? undefined : m.later}>
                  {t !== 'bridge' && <Icon name="lock" size={12} />} {m.tracks[t]}
                </button>
              ))}
            </div>
          </div>
        )}
        <details className="practice-howto">
          <summary>{m.howTo}</summary>
          <ol>
            {m.steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
        </details>
      </div>

      <PracticeSessionForm
        key={mode}
        mode={mode}
        graph={graph}
        progress={progress}
        settings={settings}
        updateSettings={updateSettings}
        onChange={onChange}
        onOpenWord={onOpenWord}
        onBack={() => onMode(undefined)}
      />

      <div className="panel">
        <h3>{m.history(history.length)}</h3>
        {history.length === 0 ? (
          <p className="muted small">{m.none}</p>
        ) : (
          <div className="session-cards">
            {history.map((s) => (
              <details key={s.id} className="session-item">
                <summary className="session-summary">
                  <div className="session-title">
                    <span className="pill">{m.modes[s.mode as StudioMode]}</span>
                    <strong>{s.title}</strong>
                  </div>
                  <div className="row">
                    <span className="muted small tabular">{s.createdAt.slice(0, 10)}</span>
                    <button
                      type="button"
                      className="icon-button"
                      aria-label={m.delete}
                      title={m.delete}
                      onClick={(e) => {
                        e.preventDefault()
                        void removeSession(s.id)
                      }}
                    >
                      <Icon name="trash" size={14} />
                    </button>
                  </div>
                </summary>
                <div className="session-detail">
                  {s.prompt && (
                    <div>
                      <p className="muted small">{m.setup}</p>
                      <p>{s.prompt}</p>
                    </div>
                  )}
                  {s.feedback && (
                    <div>
                      <p className="muted small">{m.feedback}</p>
                      <pre className="session-feedback">{s.feedback}</pre>
                    </div>
                  )}
                </div>
              </details>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}

interface FormProps {
  mode: StudioMode
  graph: ContentGraph
  progress: ReviewState[]
  settings: Settings
  updateSettings: UpdateSettings
  onChange: () => Promise<void>
  onOpenWord: (lexemeId: string) => void
  onBack: () => void
}

const splitWords = (text: string) => [...new Set(text.split(/[,，、\n]/).map((w) => w.trim()).filter(Boolean))]

function PracticeSessionForm({ mode, graph, progress, settings, updateSettings, onChange, onOpenWord, onBack }: FormProps) {
  const m = useMessages(M)
  const uiLang = useUiLang()
  const { systemLang } = settings
  const learnLang = settings.lastLang
  // 翻譯方向：預設從系統語言翻成學習語言，可以自己選、可以對調
  const [from, setFrom] = useState(() => (learnLang === systemLang ? LANGUAGES.find((l) => l.code !== systemLang)!.code : systemLang))
  const [to, setTo] = useState(learnLang)
  const [topic, setTopic] = useState('')
  const [scenario, setScenario] = useState('')
  const [source, setSource] = useState('')
  const [picked, setPicked] = useState<string[]>([])
  const [extra, setExtra] = useState('')
  const [copied, setCopied] = useState(false)
  const [reply, setReply] = useState('')
  const [preview, setPreview] = useState<{ feedback: PracticeFeedback; items: FeedbackItem[]; newWords: { lang: string; form: string }[] }>()
  const [choices, setChoices] = useState<{ on: boolean; senseId?: string }[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const [notice, setNotice] = useState<string>()
  const [addReq, setAddReq] = useState<{ form: string; nonce: number; lang?: string; ai: true }>()

  // 想練的詞來自哪個語言：對話是練習的語言；翻譯是兩邊裡不是系統語言的那個（都不是就用翻成的語言）
  const targetLang = mode === 'dialogue' ? learnLang : to !== systemLang ? to : from
  const states = useMemo(() => progressMap(progress), [progress])
  const targetOptions = useMemo(() => {
    const rows = graph
      .words(targetLang)
      .filter((w) => !graph.isUnregistered(w.lexeme.id))
      .map((w) => {
        const state = states.get(senseKey(w.sense.id))
        return { w, speaking: state?.speaking ?? 0, reading: masteryOf(state) }
      })
    rows.sort((a, b) => a.speaking - b.speaking || a.w.lexeme.form.localeCompare(b.w.lexeme.form))
    return rows
  }, [graph, targetLang, states])

  const targets = (): PracticeTarget[] => {
    const fromLibrary = picked.flatMap((id) => {
      const row = targetOptions.find((r) => r.w.sense.id === id)
      return row ? [{ form: row.w.lexeme.form, gloss: senseGloss(graph, row.w, settings) || undefined, senseId: id }] : []
    })
    const known = new Set(fromLibrary.map((t) => t.form.toLowerCase()))
    return [...fromLibrary, ...splitWords(extra).filter((w) => !known.has(w.toLowerCase())).map((form) => ({ form }))]
  }

  const promptText = () =>
    mode === 'dialogue'
      ? buildDialoguePrompt({ learnLang, systemLang, topic, scenario, targets: targets() }, uiLang)
      : buildTranslationPrompt({ from, to, systemLang, topic, source, targets: targets() }, uiLang)

  const copyPrompt = async (): Promise<boolean> => {
    if (!(await copyText(promptText()))) {
      setError(m.noClipboard)
      return false
    }
    setError(undefined)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 2000)
    return true
  }

  const parse = () => {
    setNotice(undefined)
    const result = parsePracticeFeedback(reply)
    if (!result.ok) {
      setPreview(undefined)
      setError(m.parseError(result.message))
      return
    }
    setError(undefined)
    const plan = planFeedback(graph, result.feedback, targetLang)
    setPreview({ feedback: result.feedback, ...plan })
    setChoices(plan.items.map((item) => ({ on: item.candidates.length > 0, senseId: item.candidates[0] })))
    if (result.skipped) setNotice(m.skipped(result.skipped))
  }

  const apply = async () => {
    if (!preview || busy) return
    const changes = preview.items.flatMap((item, i) => {
      const c = choices[i]
      return c?.on && c.senseId ? [{ senseId: c.senseId, skill: item.skill, verdict: item.verdict }] : []
    })
    setBusy(true)
    setError(undefined)
    try {
      const { updated } = changes.length ? await api.applyPractice(changes) : { updated: 0 }
      const setup = mode === 'dialogue' ? [scenario.trim()] : [`${languageName(from)} → ${languageName(to)}`, source.trim()]
      await api.savePracticeSession({
        mode,
        lang: mode === 'dialogue' ? learnLang : targetLang,
        systemLang,
        title: topic.trim() || m.modes[mode],
        prompt: setup.filter(Boolean).join('\n') || undefined,
        input: '',
        feedback: reply.trim(),
        reviewSource: 'bridge',
      })
      setNotice(changes.length ? m.applied(updated) : m.nothing)
      setPreview(undefined)
      setReply('')
      await onChange()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const langOptions = LANGUAGES.map((l) => ({ value: l.code, label: l.name }))

  return (
    <div className="panel practice-form">
      <div className="row spread">
        <h2>
          <Icon name={MODE_ICONS[mode]} size={18} /> {m.modes[mode]}
        </h2>
        <button type="button" className="link small" onClick={onBack}>
          <Icon name="back" size={14} /> {m.back}
        </button>
      </div>

      {mode === 'dialogue' ? (
        <>
          <LangPicker label={m.lang} value={learnLang} onChange={(lastLang) => updateSettings({ lastLang })} />
          <label className="field">
            <span className="field-label">{m.topic}</span>
            <input value={topic} placeholder={m.topicHint} onChange={(e) => setTopic(e.target.value)} />
          </label>
          <label className="field">
            <span className="field-label">{m.scenario}</span>
            <textarea rows={2} value={scenario} placeholder={m.scenarioHint} onChange={(e) => setScenario(e.target.value)} />
          </label>
        </>
      ) : (
        <>
          <div className="translation-langs">
            <div className="field">
              <span className="field-label">{m.from}</span>
              <Select ariaLabel={m.from} value={from} options={langOptions} onChange={(v) => (v === to ? (setTo(from), setFrom(v)) : setFrom(v))} />
            </div>
            <button
              type="button"
              className="icon-button translation-swap"
              aria-label={m.swap}
              title={m.swap}
              onClick={() => {
                setFrom(to)
                setTo(from)
              }}
            >
              <Icon name="exchange" size={16} />
            </button>
            <div className="field">
              <span className="field-label">{m.to}</span>
              <Select ariaLabel={m.to} value={to} options={langOptions} onChange={(v) => (v === from ? (setFrom(to), setTo(v)) : setTo(v))} />
            </div>
          </div>
          <label className="field">
            <span className="field-label">{m.source}</span>
            <textarea rows={3} lang={from} value={source} placeholder={m.sourceHint} onChange={(e) => setSource(e.target.value)} />
          </label>
          {!source.trim() && (
            <label className="field">
              <span className="field-label">{m.transTopic}</span>
              <input value={topic} placeholder={m.transTopicHint} onChange={(e) => setTopic(e.target.value)} />
            </label>
          )}
        </>
      )}

      <div className="field">
        {targetOptions.length > 0 && (
          <FilterPicker
            key={targetLang}
            label={m.targets}
            options={targetOptions.map((r) => ({ value: r.w.sense.id, label: m.targetLabel(r.w.lexeme.form, r.speaking, r.reading) }))}
            selected={picked}
            onChange={setPicked}
          />
        )}
      </div>
      <label className="field">
        <span className="field-label">{m.extra}</span>
        <input lang={targetLang} value={extra} onChange={(e) => setExtra(e.target.value)} />
      </label>

      <div className="row wrap">
        <button type="button" className="primary" onClick={() => void copyPrompt()}>
          <Icon name={copied ? 'check' : 'copy'} size={16} /> {copied ? m.copied : m.copy}
        </button>
        <OpenLlmButtons onCopy={copyPrompt} />
      </div>

      <label className="field">
        <span className="field-label">{m.paste}</span>
        <textarea rows={4} value={reply} placeholder={m.pasteHint} onChange={(e) => setReply(e.target.value)} />
      </label>
      <div className="row">
        <button type="button" disabled={!reply.trim()} onClick={parse}>
          {m.parse}
        </button>
      </div>

      {error && <p className="error-text">{error}</p>}
      {notice && <p className="muted small">{notice}</p>}

      {preview && (
        <div className="practice-preview">
          {preview.feedback.summary && (
            <section>
              <h3>{m.summary}</h3>
              <p>{preview.feedback.summary}</p>
            </section>
          )}
          {preview.feedback.level && (
            <section className="practice-level">
              <h3>{m.level}</h3>
              <p>
                <span className="pill tabular">{preview.feedback.level.cefr}</span>
                {preview.feedback.level.why && <span className="muted small">　{preview.feedback.level.why}</span>}
              </p>
            </section>
          )}
          {preview.feedback.corrections.length > 0 && (
            <section>
              <h3>{m.corrections}</h3>
              <ul className="practice-corrections">
                {preview.feedback.corrections.map((c, i) => (
                  <li key={i}>
                    <s>{c.original}</s> → <strong>{c.better}</strong>
                    {c.why && <span className="muted small">　{c.why}</span>}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {preview.items.length > 0 && (
            <section>
              <h3>{m.words}</h3>
              <ul className="practice-words">
                {preview.items.map((item, i) => {
                  const c = choices[i]
                  const usable = item.candidates.length > 0
                  return (
                    <li key={i} className={usable ? undefined : 'muted'}>
                      <label className="practice-word-head">
                        <input
                          type="checkbox"
                          className="checkbox"
                          disabled={!usable}
                          checked={!!c?.on}
                          onChange={(e) => setChoices(choices.map((x, j) => (j === i ? { ...x, on: e.target.checked } : x)))}
                        />
                        <strong lang={item.lang}>{item.form}</strong>
                        <span className="badge">{m.skills[item.skill]}</span>
                        <span className={`badge verdict-${item.verdict}`}>{m.verdicts[item.verdict]}</span>
                        <span className="muted small">{usable ? m.effect(item.skill, item.verdict) : m.notInLibrary}</span>
                      </label>
                      {item.candidates.length > 1 && (
                        <Select
                          ariaLabel={m.sense}
                          className="practice-word-sense"
                          value={c?.senseId ?? item.candidates[0]}
                          options={item.candidates.map((id) => {
                            const w = graph.word(id)
                            return { value: id, label: w ? `${graph.senseNumber(id) ?? ''} ${senseGloss(graph, w, settings)}`.trim() : id }
                          })}
                          onChange={(v) => setChoices(choices.map((x, j) => (j === i ? { ...x, senseId: v } : x)))}
                        />
                      )}
                      {(item.note || item.better) && (
                        <p className="muted small">
                          {item.note}
                          {item.better && (
                            <>
                              {item.note ? '　' : ''}→ <span lang={item.lang}>{item.better}</span>
                            </>
                          )}
                        </p>
                      )}
                    </li>
                  )
                })}
              </ul>
            </section>
          )}
          {preview.newWords.length > 0 && (
            <section>
              <h3>{m.newWords}</h3>
              <p className="practice-new-words">
                {preview.newWords.map((w) => (
                  <span key={`${w.lang}:${w.form}`} className="tag" lang={w.lang}>
                    {w.form}
                  </span>
                ))}
              </p>
              <button
                type="button"
                onClick={() =>
                  setAddReq({ form: preview.newWords.map((w) => w.form).join('\n'), lang: preview.newWords[0].lang, nonce: Date.now(), ai: true })
                }
              >
                <Icon name="sparkle" size={14} /> {m.addCards(preview.newWords.length)}
              </button>
            </section>
          )}
          <div className="row">
            <button type="button" className="primary" disabled={busy} onClick={() => void apply()}>
              {busy ? m.applying : m.apply}
            </button>
          </div>
        </div>
      )}

      <AddWord
        graph={graph}
        progress={progress}
        settings={settings}
        hideTrigger
        external={addReq}
        onCardLang={(lastLang) => updateSettings({ lastLang })}
        onChange={onChange}
        onOpenWord={onOpenWord}
      />
    </div>
  )
}
