import { useEffect, useState } from 'react'
import type { ContentGraph } from '../../shared/graph.ts'
import { defineMessages } from '../../shared/i18n.ts'
import { isKnownLanguage } from '../../shared/languages.ts'
import type { ReviewState } from '../../shared/model.ts'
import { useMessages } from '../i18n.ts'
import { QuestionsView } from '../modules/QuestionsView.tsx'
import type { Settings, UpdateSettings } from '../settings.ts'
import { AddWord } from './AddWord.tsx'
import { Icon } from './Icon.tsx'

const M = defineMessages({
  'zh-Hant': {
    toolbar: '反白選取操作',
    createCard: '建立新卡',
    aiQuiz: '以 AI 出題',
    quizTitle: '以 AI 出題',
    quizExcerpt: (text: string) => `請針對以下反白內容出題：「${text}」`,
    close: '關閉',
  },
  en: {
    toolbar: 'Selection actions',
    createCard: 'Create New Card',
    aiQuiz: 'AI Quiz',
    quizTitle: 'Generate questions with AI',
    quizExcerpt: (text: string) => `Create questions based on this excerpt: “${text}”`,
    close: 'Close',
  },
  id: { toolbar: 'Tindakan teks terpilih', createCard: 'Buat kartu baru', aiQuiz: 'Soal AI', quizTitle: 'Buat soal dengan AI', quizExcerpt: (text: string) => `Buat soal berdasarkan kutipan ini: “${text}”`, close: 'Tutup' },
  ko: { toolbar: '선택한 텍스트 작업', createCard: '새 카드 만들기', aiQuiz: 'AI 문제', quizTitle: 'AI로 문제 만들기', quizExcerpt: (text: string) => `다음 내용을 바탕으로 문제를 만드세요: “${text}”`, close: '닫기' },
})

interface SelectionState {
  text: string
  lang?: string
  x: number
  y: number
}

function closestLang(node: Node | null): string | undefined {
  let el: Element | null = node instanceof Element ? node : node?.parentElement ?? null
  while (el) {
    const code = el.getAttribute('lang')
    if (code && isKnownLanguage(code)) return code
    el = el.parentElement
  }
  return undefined
}

function isEditable(node: Node | null): boolean {
  const el = node instanceof Element ? node : node?.parentElement
  if (!el) return false
  return !!el.closest('input, textarea, [contenteditable="true"], .selection-toolbar')
}

interface Props {
  graph: ContentGraph
  progress: ReviewState[]
  settings: Settings
  updateSettings: UpdateSettings
  onChange: () => Promise<void>
  onOpenWord: (lexemeId: string) => void
}

/**
 * 全站反白文字浮動工具列：選取任意非輸入區文字後，於選區上方顯示「建立新卡」與「以 AI 出題」。
 */
export function SelectionActions({ graph, progress, settings, updateSettings, onChange, onOpenWord }: Props) {
  const m = useMessages(M)
  const [sel, setSel] = useState<SelectionState | null>(null)
  const [cardReq, setCardReq] = useState<{ form: string; nonce: number }>()
  const [quizReq, setQuizReq] = useState<{ notes: string; senseIds: string[]; nonce: number }>()

  useEffect(() => {
    const readSelection = () => {
      const s = window.getSelection()
      if (!s || s.isCollapsed || s.rangeCount === 0) {
        setSel(null)
        return
      }
      if (isEditable(s.anchorNode) || isEditable(s.focusNode)) {
        setSel(null)
        return
      }
      const text = s.toString().trim().replace(/\s+/g, ' ')
      if (!text || text.length > 500) {
        setSel(null)
        return
      }
      const rect = s.getRangeAt(0).getBoundingClientRect()
      if (!rect.width && !rect.height) {
        setSel(null)
        return
      }
      const x = Math.min(window.innerWidth - 130, Math.max(130, rect.left + rect.width / 2))
      const y = rect.top > 56 ? rect.top - 10 : rect.bottom + 42
      setSel({ text, lang: closestLang(s.anchorNode), x, y })
    }

    const onUp = () => window.setTimeout(readSelection, 0)
    const onDown = (e: MouseEvent) => {
      if ((e.target as Element | null)?.closest('.selection-toolbar')) return
      setSel(null)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSel(null)
        setQuizReq(undefined)
      }
    }
    const onScroll = () => setSel(null)

    document.addEventListener('mouseup', onUp)
    document.addEventListener('keyup', onUp)
    document.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    window.addEventListener('scroll', onScroll, true)
    return () => {
      document.removeEventListener('mouseup', onUp)
      document.removeEventListener('keyup', onUp)
      document.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [])

  function openCreateCard() {
    if (!sel) return
    if (sel.lang) updateSettings({ lastLang: sel.lang })
    setCardReq({ form: sel.text, nonce: Date.now() })
    setSel(null)
    window.getSelection()?.removeAllRanges()
  }

  function openAiQuiz() {
    if (!sel) return
    const targetLang = sel.lang ?? settings.lastLang
    if (sel.lang) updateSettings({ lastLang: sel.lang })
    const matched = graph.lexemesByForm(targetLang, sel.text).flatMap((l) => graph.sensesOf(l.id).map((s) => s.id))
    setQuizReq({ notes: m.quizExcerpt(sel.text), senseIds: matched, nonce: Date.now() })
    setSel(null)
    window.getSelection()?.removeAllRanges()
  }

  return (
    <>
      {sel && (
        <div
          className="selection-toolbar"
          role="toolbar"
          aria-label={m.toolbar}
          style={{ left: `${sel.x}px`, top: `${sel.y}px` }}
          onMouseDown={(e) => e.preventDefault()}
        >
          <button type="button" onClick={openCreateCard}>
            <Icon name="plus" size={14} /> {m.createCard}
          </button>
          <span className="selection-toolbar-sep" aria-hidden="true" />
          <button type="button" onClick={openAiQuiz}>
            <Icon name="sparkle" size={14} /> {m.aiQuiz}
          </button>
        </div>
      )}

      <AddWord
        graph={graph}
        progress={progress}
        settings={settings}
        hideTrigger
        external={cardReq}
        onCardLang={(lastLang) => updateSettings({ lastLang })}
        onChange={onChange}
        onOpenWord={onOpenWord}
      />

      {quizReq && (
        <div className="modal-backdrop help-backdrop" onClick={() => setQuizReq(undefined)}>
          <div className="modal qbank-add-modal" role="dialog" aria-modal="true" aria-label={m.quizTitle} onClick={(e) => e.stopPropagation()}>
            <header className="settings-modal-head">
              <div className="settings-modal-title">
                <span className="help-head-icon">
                  <Icon name="sparkle" size={18} />
                </span>
                <h2>{m.quizTitle}</h2>
              </div>
              <button type="button" className="icon-button" aria-label={m.close} onClick={() => setQuizReq(undefined)}>
                <Icon name="close" size={18} />
              </button>
            </header>
            <div className="qbank-add-body">
              <QuestionsView
                key={quizReq.nonce}
                graph={graph}
                settings={settings}
                updateSettings={updateSettings}
                initialNotes={quizReq.notes}
                initialSenseIds={quizReq.senseIds}
                onChange={onChange}
              />
            </div>
          </div>
        </div>
      )}
    </>
  )
}
