interface Props {
  options: readonly string[]
  /** 目前選中的選項（單選 0–1 個，複選 0–多個） */
  selected: readonly string[]
  /** 正確答案（單選 1 個，複選 1–多個） */
  answers: readonly string[]
  /** 是否已經對答案／交卷 */
  checked: boolean
  /** 複選模式：補上 group / checkbox 語意，對完答案沒選到的正解標成 missed */
  multi?: boolean
  /** 複選群組的無障礙標籤 */
  groupLabel?: string
  /** 選項文字的語言（與題目語言相同時傳入） */
  lang?: string
  onSelect: (option: string) => void
}

/**
 * 單選題與複選題共用的選項格（ExerciseCard、QuestionSetRunner 共用）。
 * 兩者結構、樣式與鍵盤編號提示完全一致，只差在複選的無障礙屬性與漏選標記。
 */
export function ChoiceOptions({ options, selected, answers, checked, multi = false, groupLabel, lang, onSelect }: Props) {
  return (
    <div className="options" role={multi ? 'group' : undefined} aria-label={multi ? groupLabel : undefined}>
      {options.map((option, i) => {
        const isSelected = selected.includes(option)
        const isAnswer = answers.includes(option)
        const state = !checked
          ? isSelected
            ? 'selected'
            : ''
          : isAnswer
            ? multi && !isSelected
              ? 'missed'
              : 'correct'
            : isSelected
              ? 'wrong'
              : 'dim'
        return (
          <button
            key={option}
            type="button"
            role={multi ? 'checkbox' : undefined}
            aria-checked={multi ? isSelected : undefined}
            className={`option ${state}`}
            disabled={checked}
            lang={lang}
            onClick={() => onSelect(option)}
          >
            <kbd>{i + 1}</kbd>
            {option}
          </button>
        )
      })}
    </div>
  )
}
