import { Icon } from './Icon.tsx'

/**
 * 一詞多義時單一意思的勾選框（卡庫）。列表模式顯示勾選框＋編號；卡片格太窄，
 * 編號（①②③）本身就是勾選框：勾了變成 accent 實心圓加勾號（樣式見 app.css 的 `.sense-pick`）。
 */
export function SensePick({
  mark,
  label,
  checked,
  disabled,
  onChange,
}: {
  mark: string
  label: string
  checked: boolean
  disabled?: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <label className="sense-pick" title={label}>
      <input type="checkbox" aria-label={label} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="sense-mark" aria-hidden="true">
        {mark}
      </span>
      <span className="sense-pick-check" aria-hidden="true">
        <Icon name="check" size={11} />
      </span>
    </label>
  )
}
