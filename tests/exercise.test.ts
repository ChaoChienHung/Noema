import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import { checkExercise, isAccepted, parseBlanks, questionExercise, seededShuffle, symbolExercise } from '../shared/exercise.ts'
import { parseExchangeFile } from '../shared/exchange.ts'
import { questionSchema, type LangSymbol } from '../shared/model.ts'

describe('答案比對', () => {
  it('忽略大小寫、空白、彎引號與句尾標點，接受 | 分隔的寫法', () => {
    expect(isAccepted("  she ISN’T   busy ", ["She is not busy.", "She isn't busy."])).toBe(true)
    expect(isAccepted('She is busy', ['She is not busy.'])).toBe(false)
    expect(isAccepted('', [''])).toBe(false)
  })

  it('解析多個空格', () => {
    expect(parseBlanks('She {{is not|isn\'t}} a {{teacher}}.')).toEqual({
      segments: ['She ', { blank: 0 }, ' a ', { blank: 1 }, '.'],
      blanks: [['is not', "isn't"], ['teacher']],
    })
  })

  it('洗牌結果只由種子決定', () => {
    expect(seededShuffle([1, 2, 3, 4, 5], 'a')).toEqual(seededShuffle([1, 2, 3, 4, 5], 'a'))
    expect(seededShuffle([1, 2, 3, 4, 5], 'a').sort()).toEqual([1, 2, 3, 4, 5])
  })
})

describe('題目練習', () => {
  const q = (raw: object) => questionSchema.parse({ id: 'q', lang: 'en', source: 'manual', ...raw })

  it('選擇題、填空、改寫都能判斷對錯', () => {
    const mcq = questionExercise(q({ type: 'mcq', prompt: 'I ___ a student.', options: ['am', 'is', 'are'], answer: 'am' }))
    expect(checkExercise(mcq, { kind: 'choice', value: 'am' })).toBe(true)
    expect(checkExercise(mcq, { kind: 'choice', value: 'is' })).toBe(false)

    const blank = questionExercise(q({ type: 'fill_in_blank', prompt: 'We {{are}} {{not}} tired.' }))
    expect(checkExercise(blank, { kind: 'blank', values: ['Are', 'not'] })).toBe(true)
    expect(checkExercise(blank, { kind: 'blank', values: ['are'] })).toBe(false)

    const write = questionExercise(q({ type: 'transform', prompt: 'You are from Taiwan.', answer: 'Are you from Taiwan?' }))
    expect(write.kind === 'write' && write.instruction).toBe('改寫句子')
    expect(checkExercise(write, { kind: 'write', value: 'are you from taiwan' })).toBe(true)
  })
})

describe('字母練習', async () => {
  const load = async (lang: string) => {
    const parsed = parseExchangeFile(JSON.parse(await readFile(`content/languages/${lang}/course.json`, 'utf8')))
    if (!parsed.ok) throw new Error('bad pack')
    return parsed.value.symbols
  }
  const en = await load('en')
  const ko = await load('ko')

  it('英文：例詞讀音挖空，選出缺的音標', () => {
    const ae = en.find((s) => s.symbol === '[æ]')!
    const ex = symbolExercise(ae, en)!
    expect(ex.kind).toBe('choice')
    if (ex.kind !== 'choice') return
    expect(ex.cue).toContain('＿')
    expect(ex.options).toContain('[æ]')
    expect(new Set(ex.options).size).toBe(ex.options.length)
    expect(checkExercise(ex, { kind: 'choice', value: '[æ]' })).toBe(true)
  })

  it('韓文：看字母選羅馬拼音', () => {
    const ex = symbolExercise(ko.find((s) => s.symbol === 'ㄱ')!, ko)!
    expect(ex.kind === 'choice' && ex.answer).toBe('g / k')
  })

  it('每個語言包的每個字母都做得出至少一種題目，選項不重複', async () => {
    for (const lang of ['en', 'ko', 'zh-Hant', 'id']) {
      const symbols: LangSymbol[] = await load(lang)
      for (const s of symbols) {
        for (const variant of [0, 1, 2]) {
          const ex = symbolExercise(s, symbols, variant)
          expect(ex, `${s.id}`).toBeDefined()
          if (ex?.kind === 'choice') {
            expect(ex.cue?.includes(ex.answer.replace(/^[[/]|[\]/]$/g, '')) ?? false, `${s.id} 提示洩漏答案`).toBe(false)
            expect(new Set(ex.options).size, s.id).toBe(ex.options.length)
            expect(ex.options).toContain(ex.answer)
          }
        }
      }
    }
  })
})

describe('對話的強調記號', () => {
  it('拆出 [[ ]] 的部分，也能去掉記號', async () => {
    const { splitHighlights, stripHighlights } = await import('../shared/exercise.ts')
    expect(splitHighlights('I [[am]] Mia.')).toEqual([
      { text: 'I ', mark: false },
      { text: 'am', mark: true },
      { text: ' Mia.', mark: false },
    ])
    expect(stripHighlights('[[Are]] you [[Jake]]?')).toBe('Are you Jake?')
  })
})
