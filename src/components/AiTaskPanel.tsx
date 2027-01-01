import type { ReactNode } from 'react'
import { BRIDGE } from '../bridgeMessages.ts'
import { useMessages } from '../i18n.ts'
import type { AiTaskState } from '../useAiTask.ts'
import { Icon } from './Icon.tsx'
import { IssueList } from './IssueList.tsx'
import { OpenLlmButtons } from './OpenLlmButtons.tsx'

interface Props {
  /** useAiTask 的狀態 */
  state: AiTaskState
  /** 用模型回答的按鈕文字 */
  modelLabel: string
  /** 資料還沒填好，不能直接問模型（複製 Prompt 仍可以，AI 會先問） */
  modelDisabled?: boolean
  copyDisabled?: boolean
  onCopy?: () => void
  promptLabel?: string
  /** 回答的格式範例 */
  replySample?: string
  /** 貼回後的動作：第一個放前面；`primary` 是主要的那個 */
  actions: readonly { label: string; onClick: () => void; primary?: boolean }[]
  /** 按鈕下面的說明 */
  children?: ReactNode
}

/** AI 三軌共用的面板：用模型回答（雲端或本機）、複製 Prompt、貼回回答、訊息與格式問題 */
export function AiTaskPanel({ state: s, modelLabel, modelDisabled, copyDisabled, onCopy, promptLabel = 'Prompt', replySample, actions, children }: Props) {
  const b = useMessages(BRIDGE)
  const ready = Boolean(s.ai?.available)
  return (
    <>
      <div className="ai-actions">
        <button type="button" className="primary llm-direct" disabled={modelDisabled || s.busy || !ready} title={s.ai?.model && `${b.tracks[s.ai.track ?? 'api']} · ${s.ai.model}`} onClick={() => void s.runModel()}>
          <Icon name={ready ? 'sparkle' : 'lock'} size={16} /> {s.busy ? b.busy : modelLabel}
        </button>
        <button type="button" disabled={copyDisabled} onClick={onCopy ?? (() => void s.run('prompt'))}>
          <Icon name="copy" size={15} /> {b.copyPrompt}
        </button>
        {s.ai && !ready && <p className="muted small llm-direct">{b.noApi}</p>}
        {children}
      </div>
      {s.prompt && (
        <div className="bridge">
          <div className="field">
            <span className="field-label">
              {b.step1}
              <button type="button" className="link small" onClick={() => void s.copyAgain()}>
                {b.copyAgain}
              </button>
              <OpenLlmButtons onCopy={s.copyAgain} />
            </span>
            <textarea readOnly rows={6} value={s.prompt} aria-label={promptLabel} onFocus={(e) => e.currentTarget.select()} />
          </div>
          <div className="field">
            <span className="field-label">{b.step2}</span>
            <textarea rows={6} value={s.reply} aria-label={b.reply} placeholder={replySample} onChange={(e) => s.setReply(e.target.value)} />
          </div>
          <div className="bridge-actions">
            {actions.map((a) => (
              <button key={a.label} type="button" className={a.primary ? 'primary' : 'ghost-button'} disabled={s.busy || !s.reply.trim()} onClick={a.onClick}>
                {a.label}
              </button>
            ))}
          </div>
        </div>
      )}
      {s.message && (
        <p className="muted small" role="status">
          {s.message}
        </p>
      )}
      <IssueList issues={s.issues} />
      {s.rawReply && (
        <details className="paste">
          <summary>{b.raw}</summary>
          <textarea readOnly rows={8} value={s.rawReply} aria-label={b.raw} />
        </details>
      )}
    </>
  )
}
