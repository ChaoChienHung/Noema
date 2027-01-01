import { useState } from 'react'
import type { ContentGraph } from '../../shared/graph.ts'
import { buildSenseFillPrompt, parseSenseFillReply, type SenseFill, type SenseFillCurrent } from '../../shared/senseFillBridge.ts'
import { buildWordFillPrompt, parseWordFillReply, type WordFill, type WordFillRequest } from '../../shared/wordFillBridge.ts'
import { parsedAs, type AiTask } from '../aiTracks.ts'
import { api } from '../api.ts'
import { useAiTask } from '../useAiTask.ts'
import { AiTaskPanel } from './AiTaskPanel.tsx'
import { Icon } from './Icon.tsx'
import { defineMessages } from '../../shared/i18n.ts'
import { useMessages, useUiLang } from '../i18n.ts'

const M = defineMessages({
  'zh-Hant': {
    filled: '已填進表單，檢查後按「儲存」',
    title: 'AI 填寫',
    close: '關閉 AI 填寫',
    intro: '填詞性、語體、讀音、定義、補充說明、詞根／詞源、例句與同義／反義／容易混淆（不同語言的卡另外建議翻譯）。已經寫的內容會給 LLM 參考；填進表單後檢查、按儲存才會寫入。',
    wordIntro: '檢查拼寫、填詞根／詞源；定義和例句在每個意思自己的編輯裡填。填進表單後檢查、按儲存才會寫入。',
    wordNotesHint: '例：說明每個詞綴的意思',
    notes: '其他要求（選填）',
    notesHint: '例：例句偏商務、定義簡短一點',
    replace: '也取代已經填的欄位（不勾只填空的）',
    useApi: '用 LLM API 填寫',
    promptLabel: 'AI 填寫的 Prompt',
    parse: '解析並填入',
  },
  en: {
    filled: 'Filled into the form. Check it, then click Save.',
    title: 'AI fill',
    close: 'Close AI fill',
    intro: "Fills part of speech, register, pronunciation, definition, usage note, examples, and synonyms/antonyms/easily confused words (plus suggested translations for cards in another language). What you've already written is given to the LLM as context; nothing is saved until you click Save.",
    wordIntro: 'Checks the spelling and fills in the root / etymology. Definitions and examples are filled in from each meaning. Nothing is written until you check the form and save.',
    wordNotesHint: 'e.g. explain what each affix means',
    notes: 'Other requests (optional)',
    notesHint: 'e.g. business-style examples, a shorter definition',
    replace: 'Also replace fields that are already filled (otherwise only empty ones)',
    useApi: 'Fill with LLM API',
    promptLabel: 'AI fill prompt',
    parse: 'Parse and fill in',
  },
})

interface FillProps<T> {
  /** 說明與「其他要求」的例子；沒給用單字卡的 */
  intro?: string
  notesHint?: string
  /** 貼回欄位的格式示意 */
  replySample: string
  task: (notes: string) => AiTask<T>
  /** 解析好的內容；replace：也取代已經填的欄位 */
  onFill: (fill: T, replace: boolean) => void
  onClose: () => void
}

interface SenseProps {
  graph: ContentGraph
  senseId: string
  systemLang: string
  /** 表單目前的內容（有寫的給 LLM 當參考） */
  current: SenseFillCurrent
  onFill: (fill: SenseFill, replace: boolean) => void
  onClose: () => void
}

/** 編輯一個意思的「AI 填寫」：詞性、語體、讀音、定義、用法與例句。Prompt 與解析在 shared/senseFillBridge.ts。 */
export function AiFillPanel({ graph, senseId, systemLang, current, onFill, onClose }: SenseProps) {
  const uiLang = useUiLang()
  const request = (notes: string) => ({ senseId, systemLang, current, notes })
  return (
    <FillPanel
      replySample={'```json\n{"definition": "…", …}\n```'}
      task={(notes) => ({
        prompt: () => buildSenseFillPrompt(graph, request(notes), uiLang),
        parse: (reply) => parsedAs(parseSenseFillReply(reply), (x) => x.fill),
        ask: async () => (await api.aiFill(request(notes))).fill,
      })}
      onFill={onFill}
      onClose={onClose}
    />
  )
}

/** 編輯詞條的「AI 填寫」：拼寫與詞根／詞源。Prompt 與解析在 shared/wordFillBridge.ts。 */
export function AiWordFillPanel({ graph, onFill, onClose, ...base }: { graph: ContentGraph; onFill: (fill: WordFill, replace: boolean) => void; onClose: () => void } & Omit<WordFillRequest, 'notes'>) {
  const m = useMessages(M)
  const uiLang = useUiLang()
  return (
    <FillPanel
      intro={m.wordIntro}
      notesHint={m.wordNotesHint}
      replySample={'```json\n{"form": "…", "etymology": "…"}\n```'}
      task={(notes) => ({
        prompt: () => buildWordFillPrompt(graph, { ...base, notes }, uiLang),
        parse: (reply) => parsedAs(parseWordFillReply(reply), (x) => x.fill),
        ask: async () => (await api.aiFillWord({ ...base, notes })).fill,
      })}
      onFill={onFill}
      onClose={onClose}
    />
  )
}

/**
 * 「AI 填寫」共用的面板：說明、其他要求，加上三軌（AiTaskPanel）；解析後填進表單，檢查後按儲存才寫入。
 */
function FillPanel<T>({ intro, notesHint, replySample, task, onFill, onClose }: FillProps<T>) {
  const m = useMessages(M)
  const [notes, setNotes] = useState('')
  const [replace, setReplace] = useState(false)
  const state = useAiTask(task(notes), {
    onResult: (fill) => {
      onFill(fill, replace)
      state.clear()
      state.report(m.filled)
    },
  })

  return (
    <div className="ai-fill">
      <div className="ai-fill-head">
        <strong>
          <Icon name="sparkle" size={15} /> {m.title}
        </strong>
        <button type="button" className="icon-button" aria-label={m.close} onClick={onClose}>
          <Icon name="close" size={14} />
        </button>
      </div>
      <p className="muted small">{intro ?? m.intro}</p>
      <label className="field">
        <span className="field-label">{m.notes}</span>
        <input value={notes} placeholder={notesHint ?? m.notesHint} onChange={(e) => setNotes(e.target.value)} />
      </label>
      <label className="mastered-toggle">
        <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} />
        {m.replace}
      </label>
      <AiTaskPanel state={state} modelLabel={m.useApi} promptLabel={m.promptLabel} replySample={replySample} actions={[{ label: m.parse, onClick: () => state.parse(), primary: true }]} />
    </div>
  )
}
