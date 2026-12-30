import { copyText } from '../clipboard.ts'
import { defineMessages } from '../../shared/i18n.ts'
import { useMessages } from '../i18n.ts'
import { showToast } from '../toast.ts'
import { Icon } from './Icon.tsx'

const M = defineMessages({
  'zh-Hant': { label: '複製 ID', copy: (id: string) => `複製 ID：${id}`, copied: '已複製 ID', failed: '無法使用剪貼簿，沒有複製' },
  en: { label: 'Copy ID', copy: (id: string) => `Copy ID: ${id}`, copied: 'ID copied', failed: "Can't access the clipboard; nothing was copied" },
  id: { label: 'Salin ID', copy: (id: string) => `Salin ID: ${id}`, copied: 'ID disalin', failed: 'Papan klip tidak dapat diakses; ID tidak disalin' },
  ko: { label: 'ID 복사', copy: (id: string) => `ID 복사: ${id}`, copied: 'ID를 복사했습니다', failed: '클립보드를 사용할 수 없어 복사하지 못했습니다' },
})

/**
 * 卡片或題目的 ID：畫面上可能截短，點一下複製完整的。記下來之後可以貼進卡庫或題庫的搜尋找回那一張。
 * 有些題目的 ID 就寫著答案（例如 `q.en.vocab.delicacy`），作答前用 `hidden`：不顯示內容，但一樣可以複製。
 */
export function CopyId({ id, hidden, tabIndex }: { id: string; hidden?: boolean; tabIndex?: number }) {
  const m = useMessages(M)
  const label = hidden ? m.label : m.copy(id)
  return (
    <button
      type="button"
      className="copy-id"
      title={label}
      aria-label={label}
      tabIndex={tabIndex}
      onClick={async () => ((await copyText(id)) ? showToast(m.copied) : showToast(m.failed, 'error'))}
    >
      <span>{hidden ? m.label : id}</span>
      <Icon name="copy" size={12} />
    </button>
  )
}
