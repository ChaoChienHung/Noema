import { defineMessages } from '../../shared/i18n.ts'
import { useMessages } from '../i18n.ts'

const M = defineMessages({
  'zh-Hant': { group: '複製並開啟 LLM', title: (app: string) => `複製 Prompt 並在新分頁開啟 ${app}`, open: (app: string) => `複製並開啟 ${app}` },
  en: { group: 'Copy and open an LLM', title: (app: string) => `Copy the prompt and open ${app} in a new tab`, open: (app: string) => `Copy & open ${app}` },
  id: { group: 'Salin dan buka LLM', title: (app: string) => `Salin prompt dan buka ${app} di tab baru`, open: (app: string) => `Salin dan buka ${app}` },
  ko: { group: '복사하고 LLM 열기', title: (app: string) => `프롬프트를 복사하고 새 탭에서 ${app} 열기`, open: (app: string) => `복사하고 ${app} 열기` },
})
/**
 * Prompt Bridge 的「複製並開啟」：先把 Prompt 複製到剪貼簿，再開新分頁到常用的 LLM 網頁版，
 * 使用者只要貼上就好。複製失敗（例如沒有剪貼簿權限）就不開分頁，讓原本的錯誤訊息說明原因。
 */
const LLM_WEB_APPS = [
  { id: 'gemini', label: 'Gemini', url: 'https://gemini.google.com/app' },
  { id: 'chatgpt', label: 'ChatGPT', url: 'https://chatgpt.com/' },
  { id: 'claude', label: 'Claude', url: 'https://claude.ai/new' },
] as const

interface Props {
  /** 複製 Prompt；成功回傳 true */
  onCopy: () => Promise<boolean>
  disabled?: boolean
}

export function OpenLlmButtons({ onCopy, disabled }: Props) {
  const m = useMessages(M)
  return (
    <span className="open-llm" role="group" aria-label={m.group}>
      {LLM_WEB_APPS.map((app) => (
        <button
          key={app.id}
          type="button"
          className="icon-button open-llm-button"
          disabled={disabled}
          aria-label={m.open(app.label)}
          title={m.title(app.label)}
          onClick={async () => {
            if (await onCopy()) window.open(app.url, '_blank', 'noopener,noreferrer')
          }}
        >
          <LlmMark id={app.id} />
        </button>
      ))}
    </span>
  )
}

/** 三個 LLM 的單色簡化標誌（currentColor，跟著按鈕的顏色與滑過狀態） */
function LlmMark({ id }: { id: (typeof LLM_WEB_APPS)[number]['id'] }) {
  return (
    <svg width={18} height={18} viewBox="0 0 24 24" aria-hidden="true">
      {id === 'gemini' && <path fill="currentColor" d="M12 2c.6 5.4 4.6 9.4 10 10-5.4.6-9.4 4.6-10 10-.6-5.4-4.6-9.4-10-10 5.4-.6 9.4-4.6 10-10z" />}
      {id === 'chatgpt' && (
        <g fill="none" stroke="currentColor" strokeWidth={1.6}>
          {[0, 60, 120].map((deg) => (
            <rect key={deg} x={8.5} y={3} width={7} height={18} rx={3.5} transform={`rotate(${deg} 12 12)`} />
          ))}
        </g>
      )}
      {id === 'claude' && (
        <g stroke="currentColor" strokeWidth={2.2} strokeLinecap="round">
          {[0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map((deg, i) => (
            <line key={deg} x1={12} y1={12} x2={12} y2={i % 2 ? 4 : 2.5} transform={`rotate(${deg} 12 12)`} />
          ))}
        </g>
      )}
    </svg>
  )
}
