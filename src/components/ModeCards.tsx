import { defineMessages } from '../../shared/i18n.ts'
import { useMessages } from '../i18n.ts'
import { Icon, type IconName } from './Icon.tsx'

const M = defineMessages({
  'zh-Hant': { start: '開始', later: '之後開放' },
  en: { start: 'Start', later: 'Coming later' },
  id: { start: 'Mulai', later: 'Segera hadir' },
  ko: { start: '시작', later: '준비 중' },
})

export interface ModeCard<T extends string> {
  id: T
  title: string
  hint: string
  icon: IconName
  /** 卡片的顏色：預設 accent */
  tone?: 'accent' | 'blue' | 'green' | 'gold' | 'violet'
  /** 還沒開放：卡片變灰、不能點 */
  locked?: boolean
}

/** 頁面進去先看到的模式卡（實戰、閱讀）：大張、有圖示與一句說明，點了才進入那個模式。 */
export function ModeCards<T extends string>({ label, cards, onPick }: { label: string; cards: readonly ModeCard<T>[]; onPick: (id: T) => void }) {
  const m = useMessages(M)
  return (
    <section className="mode-cards" aria-label={label}>
      {cards.map((c) => (
        <button key={c.id} type="button" className={`mode-card tone-${c.tone ?? 'accent'}`} disabled={c.locked} onClick={() => onPick(c.id)}>
          <span className="mode-card-icon" aria-hidden="true">
            <Icon name={c.icon} size={26} />
          </span>
          <span className="mode-card-title">{c.title}</span>
          <span className="mode-card-hint">{c.hint}</span>
          <span className="mode-card-go" aria-hidden="true">
            {c.locked ? (
              <>
                <Icon name="lock" size={14} /> {m.later}
              </>
            ) : (
              <>
                {m.start} <Icon name="arrowRight" size={15} />
              </>
            )}
          </span>
        </button>
      ))}
    </section>
  )
}
