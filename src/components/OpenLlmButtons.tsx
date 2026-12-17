import { defineMessages } from '../../shared/i18n.ts'
import { useMessages } from '../i18n.ts'

const M = defineMessages({
  'zh-Hant': { group: '複製並開啟 LLM', title: (app: string) => `複製 Prompt 並在新分頁開啟 ${app}`, open: (app: string) => `複製並開啟 ${app}` },
  en: { group: 'Copy and open an LLM', title: (app: string) => `Copy the prompt and open ${app} in a new tab`, open: (app: string) => `Copy & open ${app}` },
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
          className="link small"
          disabled={disabled}
          title={m.title(app.label)}
          onClick={async () => {
            if (await onCopy()) window.open(app.url, '_blank', 'noopener,noreferrer')
          }}
        >
          {m.open(app.label)}
        </button>
      ))}
    </span>
  )
}
