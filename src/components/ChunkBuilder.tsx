import { useRef, useState } from 'react'
import { joinChunks } from '../../shared/exercise.ts'
import { defineMessages } from '../../shared/i18n.ts'
import { useMessages } from '../i18n.ts'

const M = defineMessages({
  'zh-Hant': { answer: '你的句子', bank: '詞塊', empty: '點下面的詞塊排成句子', remove: (c: string) => `拿掉「${c}」` },
  en: { answer: 'Your sentence', bank: 'Chunks', empty: 'Tap the chunks below to build the sentence', remove: (c: string) => `Remove “${c}”` },
  id: { answer: 'Kalimat Anda', bank: 'Potongan kata', empty: 'Ketuk potongan di bawah untuk menyusun kalimat', remove: (c: string) => `Hapus “${c}”` },
  ko: { answer: '내 문장', bank: '단어 조각', empty: '아래 조각을 눌러 문장을 만드세요', remove: (c: string) => `“${c}” 제거` },
})

/** 句子重組：點詞塊放進句子，點句子裡的詞塊拿回去。每次改變回傳接好的句子。 */
export function ChunkBuilder({ chunks, lang, disabled, onChange }: { chunks: string[]; lang: string; disabled?: boolean; onChange: (sentence: string) => void }) {
  const m = useMessages(M)
  const [placed, setPlaced] = useState<number[]>([])
  // 最新的排列放在 ref：連續點很快時，每一下都接在上一下後面
  const latest = useRef<number[]>([])
  const set = (next: number[]) => {
    latest.current = next
    setPlaced(next)
    onChange(joinChunks(next.map((i) => chunks[i])))
  }
  return (
    <div className="chunk-builder" lang={lang}>
      <div className="chunk-answer" role="group" aria-label={m.answer}>
        {placed.length === 0 && <span className="muted small">{m.empty}</span>}
        {placed.map((i) => (
          <button key={i} type="button" className="chunk placed" disabled={disabled} aria-label={m.remove(chunks[i])} onClick={() => set(latest.current.filter((x) => x !== i))}>
            {chunks[i]}
          </button>
        ))}
      </div>
      <div className="chunk-bank" role="group" aria-label={m.bank}>
        {chunks.map((c, i) => (
          <button key={i} type="button" className="chunk" disabled={disabled || placed.includes(i)} onClick={() => !latest.current.includes(i) && set([...latest.current, i])}>
            {c}
          </button>
        ))}
      </div>
    </div>
  )
}
