import { useMemo, useState } from 'react'
import type { ContentGraph } from '../../shared/graph.ts'
import { defineMessages } from '../../shared/i18n.ts'
import type { ReviewState } from '../../shared/model.ts'
import { buildScenePrompt, builtInScenes, dealWords, parseSceneReply, SCENE_TOPIC_LIMIT, type Scene, type SceneRequest } from '../../shared/scenes.ts'
import { drawWords, gameWords, senseStates, shuffled, type GameWord } from '../../shared/wordGames.ts'
import { parsedAs } from '../aiTracks.ts'
import { api } from '../api.ts'
import { BRIDGE } from '../bridgeMessages.ts'
import { useMessages, useUiLang } from '../i18n.ts'
import type { Settings, UpdateSettings } from '../settings.ts'
import { useAiTask } from '../useAiTask.ts'
import { AiTaskPanel } from './AiTaskPanel.tsx'
import { Icon } from './Icon.tsx'
import { LangPicker } from './LangPicker.tsx'

const M = defineMessages({
  'zh-Hant': {
    lang: '練習的語言', howTo: '兩個人一起練。先一起看場景，再輪流看自己的角色，不要告訴對方你的目標，然後開始說。',
    scene: '場景', role: (x: string) => `角色 ${x}`, show: '只有這個人看，按了顯示', hide: '蓋起來', goal: '你的目標', words: '試著用到',
    nextScene: '換情境', nextWords: '換單字', noWords: '複習中的卡還沒有有定義的詞，所以沒有指定單字。',
    ai: '用 AI 出新的情境', topic: '主題（選填）', topicHint: '例：買菜、看醫生、和主管討論加薪', useApi: '用 LLM API 出情境',
    added: (n: number) => `換成 AI 出的 ${n} 個情境了，按「換情境」看下一個。`, builtIn: '換回內建的情境',
  },
  en: {
    lang: 'Practice language', howTo: 'For two people. Read the scene together, then take turns reading your own role. Keep your goal secret, then start talking.',
    scene: 'Scene', role: (x: string) => `Role ${x}`, show: 'For this person only. Tap to show', hide: 'Hide', goal: 'Your goal', words: 'Try to use',
    nextScene: 'New scene', nextWords: 'New words', noWords: 'No words are assigned: none of your cards in review has a definition yet.',
    ai: 'Get new scenes from AI', topic: 'Topic (optional)', topicHint: 'e.g. groceries, seeing a doctor, asking for a raise', useApi: 'Write scenes with LLM API',
    added: (n: number) => `Now using ${n} scenes from AI. Press “New scene” for the next one.`, builtIn: 'Back to built-in scenes',
  },
  id: {
    lang: 'Bahasa latihan', howTo: 'Untuk dua orang. Baca situasinya bersama, lalu bergantian membaca peran masing-masing. Rahasiakan tujuan Anda, lalu mulai berbicara.',
    scene: 'Situasi', role: (x: string) => `Peran ${x}`, show: 'Hanya untuk orang ini. Ketuk untuk melihat', hide: 'Tutup', goal: 'Tujuan Anda', words: 'Coba gunakan',
    nextScene: 'Ganti situasi', nextWords: 'Ganti kata', noWords: 'Belum ada kata: kartu yang sedang diulas belum memiliki definisi.',
    ai: 'Minta situasi baru dari AI', topic: 'Topik (opsional)', topicHint: 'mis. belanja, ke dokter, meminta kenaikan gaji', useApi: 'Buat situasi dengan API LLM',
    added: (n: number) => `Sekarang memakai ${n} situasi dari AI. Tekan “Ganti situasi” untuk berikutnya.`, builtIn: 'Kembali ke situasi bawaan',
  },
  ko: {
    lang: '연습 언어', howTo: '두 사람이 함께합니다. 상황을 같이 읽고 차례로 자기 역할을 보세요. 목표는 비밀로 하고 대화를 시작하세요.',
    scene: '상황', role: (x: string) => `역할 ${x}`, show: '이 사람만 보세요. 눌러서 보기', hide: '가리기', goal: '나의 목표', words: '사용해 볼 단어',
    nextScene: '상황 바꾸기', nextWords: '단어 바꾸기', noWords: '복습 중인 카드에 정의가 있는 단어가 없어 단어를 지정하지 않았습니다.',
    ai: 'AI로 새 상황 만들기', topic: '주제 (선택)', topicHint: '예: 장보기, 병원, 연봉 협상', useApi: 'LLM API로 상황 만들기',
    added: (n: number) => `AI가 만든 상황 ${n}개를 사용합니다. “상황 바꾸기”를 누르면 다음으로 넘어갑니다.`, builtIn: '기본 상황으로 돌아가기',
  },
})

/** 每個人分到幾個詞 */
const WORDS_EACH = 3

/** 和人練：場景兩個人一起看，角色與目標各看各的。情境內建或請 AI 出，都不寫進 Vault。 */
export function ScenePractice({ graph, progress, settings, updateSettings, langs }: { graph: ContentGraph; progress: ReviewState[]; settings: Settings; updateSettings: UpdateSettings; langs: readonly string[] }) {
  const m = useMessages(M)
  const uiLang = useUiLang()
  const lang = settings.lastLang
  const reviewing = useMemo(() => gameWords(graph, senseStates(progress), lang, settings.systemLang).filter((w) => w.state), [graph, progress, lang, settings.systemLang])
  const [scenes, setScenes] = useState(() => shuffled(builtInScenes(uiLang)))
  const [fromAi, setFromAi] = useState(false)
  const [at, setAt] = useState(0)
  const [drawn, setDrawn] = useState<{ lang: string; words: GameWord[] }>()
  const [open, setOpen] = useState<'a' | 'b'>()

  const draw = () => drawWords(reviewing, WORDS_EACH * 2)
  // 換語言時重抽；其他時候固定，不會因為背景重新讀取而換掉
  if (drawn?.lang !== lang) setDrawn({ lang, words: draw() })
  const words = drawn?.lang === lang ? drawn.words : []
  const hands = dealWords(words)
  const scene = scenes[at % scenes.length]

  const replace = (next: Scene[], ai: boolean) => {
    setScenes(next)
    setFromAi(ai)
    setAt(0)
    setOpen(undefined)
  }

  return (
    <div className="scene-practice">
      <div className="panel practice-form">
        <p className="muted small">{m.howTo}</p>
        <LangPicker label={m.lang} value={lang} langs={langs} onChange={(lastLang) => updateSettings({ lastLang })} />
      </div>
      <article className="panel scene-card">
        <p className="card-kicker">{m.scene}</p>
        <p className="scene-situation">{scene.situation}</p>
        <div className="scene-roles">
          {(['a', 'b'] as const).map((who) => (
            <section key={who} className={`scene-role is-${who}`}>
              <div className="row spread">
                <h3>{m.role(who.toUpperCase())}</h3>
                {open === who && (
                  <button type="button" className="link small" onClick={() => setOpen(undefined)}>
                    {m.hide}
                  </button>
                )}
              </div>
              {open === who ? (
                <>
                  <p>
                    <strong>{scene[who].role}</strong>
                  </p>
                  <p className="field-label">{m.goal}</p>
                  <p>{scene[who].goal}</p>
                  {hands[who].length > 0 && (
                    <>
                      <p className="field-label">{m.words}</p>
                      <ul className="game-words">
                        {hands[who].map((w) => (
                          <li key={w.word.sense.id}>
                            <strong lang={lang}>{w.word.lexeme.form}</strong>
                            <span className="muted small">{w.definition}</span>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </>
              ) : (
                <button type="button" className="scene-cover" onClick={() => setOpen(who)}>
                  <Icon name="eye" size={20} /> {m.show}
                </button>
              )}
            </section>
          ))}
        </div>
        <div className="row wrap">
          <button
            type="button"
            className="primary"
            onClick={() => {
              setAt(at + 1)
              setOpen(undefined)
            }}
          >
            <Icon name="shuffle" size={16} /> {m.nextScene}
          </button>
          {reviewing.length > 0 && (
            <button type="button" onClick={() => setDrawn({ lang, words: draw() })}>
              {m.nextWords}
            </button>
          )}
          {fromAi && (
            <button type="button" className="link small" onClick={() => replace(shuffled(builtInScenes(uiLang)), false)}>
              {m.builtIn}
            </button>
          )}
        </div>
        {!reviewing.length && <p className="muted small">{m.noWords}</p>}
      </article>
      <SceneMaker
        request={(topic) => ({ learnLang: lang, systemLang: settings.systemLang, topic: topic.trim() || undefined, words: words.map((w) => w.word.lexeme.form) })}
        onScenes={(next) => replace(next, true)}
      />
    </div>
  )
}

/** 請 AI 出情境：LLM API（雲端或本機）或複製 Prompt 再貼回，同一份 Prompt 與解析 */
function SceneMaker({ request, onScenes }: { request: (topic: string) => SceneRequest; onScenes: (scenes: Scene[]) => void }) {
  const m = useMessages(M)
  const b = useMessages(BRIDGE)
  const uiLang = useUiLang()
  const [topic, setTopic] = useState('')
  const state = useAiTask(
    {
      prompt: () => buildScenePrompt(request(topic), uiLang),
      parse: (reply) => parsedAs(parseSceneReply(reply), (x) => x.scenes),
      ask: async () => (await api.aiScenes(request(topic))).scenes,
    },
    {
      onResult: (scenes) => {
        onScenes(scenes)
        state.clear()
        state.report(m.added(scenes.length))
      },
    },
  )

  return (
    <details className="panel practice-form scene-maker">
      <summary>
        <Icon name="sparkle" size={16} /> {m.ai}
      </summary>
      <label className="field">
        <span className="field-label">{m.topic}</span>
        <input value={topic} maxLength={SCENE_TOPIC_LIMIT} placeholder={m.topicHint} onChange={(e) => setTopic(e.target.value)} />
      </label>
      <AiTaskPanel state={state} modelLabel={m.useApi} actions={[{ label: b.parse, onClick: () => state.parse(), primary: true }]} />
    </details>
  )
}
