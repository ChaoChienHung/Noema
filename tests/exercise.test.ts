import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import { blankSpellingHint, checkExercise, DEFAULT_INSTRUCTION, isAccepted, isSentencePrompt, maskAnswers, questionHint, parseBlanks, questionExercise, questionSupportsSystemLang, seededShuffle, solutionText, symbolExercise, type Exercise } from '../shared/exercise.ts'
import { parseExchangeFile } from '../shared/exchange.ts'
import { ContentGraph } from '../shared/graph.ts'
import { emptyContent, questionSchema, type ContentData, type LangSymbol } from '../shared/model.ts'
import { buildQueue } from '../src/reviewQueue.ts'

describe('答案比對', () => {
  it('填空提示保留首尾與詞尾變化，避免洩漏短詞或誤導其他答案', () => {
    expect(blankSpellingHint(['swimming'])).toBe('s__ming')
    expect(blankSpellingHint(['walked'])).toBe('w__ked')
    expect(blankSpellingHint(['desolate'])).toBe('d__e')
    expect(blankSpellingHint(['sing'])).toBe('s__ng')
    expect(blankSpellingHint(['down-to-earth'])).toBe('d__n-to-e__h')
    expect(blankSpellingHint(['fall short of'])).toBe('f__l s__t of')
    expect(blankSpellingHint(['well-loved'])).toBe('w__l-l__ved')
    expect(blankSpellingHint(['is'])).toBeUndefined()
    expect(blankSpellingHint(['is not'])).toBe('is n__t')
    expect(blankSpellingHint(['holdout', 'held-out'])).toBe('h__t / h__d-o__t')
    expect(blankSpellingHint(['teacher', 'tutor'])).toBe('t__r')
    expect(blankSpellingHint(['is', 'is not'])).toBeUndefined()
  })
  it('忽略大小寫、空白、彎引號與句尾標點，接受 | 分隔的寫法', () => {
    expect(isAccepted("  she ISN’T   busy ", ["She is not busy.", "She isn't busy."])).toBe(true)
    expect(isAccepted('She is busy', ['She is not busy.'])).toBe(false)
    expect(isAccepted('', [''])).toBe(false)
  })

  it('正確答案寫成一行：每種題型只有這一份寫法', () => {
    const base = { itemType: 'question' as const, itemId: 'q', lang: 'en', instruction: '', prompt: '' }
    const cases: [Exercise, string][] = [
      [{ ...base, kind: 'choice', options: ['a', 'b'], optionsInLang: true, answer: 'b' }, 'b'],
      [{ ...base, kind: 'multi', options: ['a', 'b', 'c'], optionsInLang: true, answers: ['a', 'c'] }, 'a、c'],
      [{ ...base, kind: 'blank', ...parseBlanks('I {{went|walked}} to {{school}}.') }, 'I went to school.'],
      [{ ...base, kind: 'write', accepted: ['She is not busy.', "She isn't busy."] }, 'She is not busy.'],
    ]
    for (const [exercise, answer] of cases) expect(solutionText(exercise)).toBe(answer)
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
  it('沒有空格的中文句子及挖空題幹使用句子字級，短詞仍放大', () => {
    expect(isSentencePrompt('微風＿＿窗外')).toBe(true)
    expect(isSentencePrompt('天空灰得像剛哭過')).toBe(true)
    expect(isSentencePrompt('微風')).toBe(false)
    expect(isSentencePrompt('A')).toBe(false)
    expect(isSentencePrompt('hello world')).toBe(true)
  })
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

  it('說明文字沒有目前系統語言的題目不出題，並對填空題補上定義與翻譯提示', () => {
    const parsed = parseExchangeFile({
      format: 'noema',
      version: 2,
      lexemes: [
        { id: 'l.en.phenomenal', lang: 'en', form: 'phenomenal' },
        { id: 'l.zh.phenomenal', lang: 'zh-Hant', form: '非凡的' },
      ],
      senses: [
        {
          id: 's.en.phenomenal',
          lexemeId: 'l.en.phenomenal',
          definition: 'very remarkable; extraordinary',
          definitionTranslations: { 'zh-Hant': '極為出色、令人驚嘆的' },
        },
        { id: 's.zh.phenomenal', lexemeId: 'l.zh.phenomenal' },
      ],
      relations: [{ from: 's.en.phenomenal', type: 'synonym', to: 's.zh.phenomenal' }],
      questions: [
        {
          id: 'q.zh',
          type: 'fill_in_blank',
          lang: 'en',
          systemLang: 'zh-Hant',
          hint: '形容很出色的東西',
          prompt: 'The local cuisine was {{phenomenal}}.',
          senseIds: ['s.en.phenomenal'],
          source: 'manual',
        },
        {
          id: 'q.any',
          type: 'fill_in_blank',
          lang: 'en',
          prompt: 'The view was {{phenomenal}}.',
          senseIds: ['s.en.phenomenal'],
          source: 'manual',
        },
      ],
    })
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues))
    const content: ContentData = { ...emptyContent(), ...parsed.value }
    const graph = new ContentGraph(content)
    const qZh = content.questions[0]
    const qAny = content.questions[1]

    expect(questionSupportsSystemLang(qZh, 'zh-Hant')).toBe(true)
    expect(questionSupportsSystemLang(qZh, 'en')).toBe(false)
    expect(questionSupportsSystemLang(qAny, 'en')).toBe(true)

    const zhQueue = buildQueue(graph, [], ['en'], 'zh-Hant', '2026-12-13')
    expect(zhQueue.totalByFilter.all).toBe(2)
    const enQueue = buildQueue(graph, [], ['en'], 'en', '2026-12-13')
    expect(enQueue.totalByFilter.all).toBe(1)

    const bilingualBlank = questionExercise(qZh, { graph, systemLang: 'zh-Hant' })
    expect(bilingualBlank.kind).toBe('blank')
    if (bilingualBlank.kind === 'blank') {
      expect(bilingualBlank.cue).toContain('非凡的')
      expect(bilingualBlank.cue).toContain('極為出色、令人驚嘆的')
      expect(bilingualBlank.cue).toBe('非凡的：極為出色、令人驚嘆的')
    }

    const monolingualBlank = questionExercise(qAny, { graph, systemLang: 'en' })
    expect(monolingualBlank.kind).toBe('blank')
    if (monolingualBlank.kind === 'blank') {
      expect(monolingualBlank.cue).toContain('very remarkable; extraordinary')
      expect(monolingualBlank.cue).not.toContain('非凡的')
    }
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

describe('多選題', () => {
  it('全部選中且沒有多選才算對，順序不影響', async () => {
    const { questionExercise, checkExercise } = await import('../shared/exercise.ts')
    const ex = questionExercise({
      id: 'q.syn.big',
      type: 'multi_select',
      lang: 'en',
      prompt: 'Which words mean "big"?',
      options: ['large', 'tiny', 'huge', 'narrow'],
      answers: ['large', 'huge'],
      links: [],
      source: 'manual',
      tags: [],
    })
    expect(ex.kind).toBe('multi')
    if (ex.kind !== 'multi') return
    expect(ex.instruction).toContain('可複選')
    expect([...ex.options].sort()).toEqual(['huge', 'large', 'narrow', 'tiny'])
    expect(checkExercise(ex, { kind: 'multi', values: ['huge', 'large'] })).toBe(true)
    expect(checkExercise(ex, { kind: 'multi', values: ['large'] })).toBe(false)
    expect(checkExercise(ex, { kind: 'multi', values: ['large', 'huge', 'tiny'] })).toBe(false)
    expect(checkExercise(ex, { kind: 'multi', values: [] })).toBe(false)
  })
})

describe('題目格式統一：作答說明與提示', () => {
  const base = { id: 'q.x', lang: 'en', prompt: 'p', links: [], source: 'manual' as const, tags: [] }
  it('選擇、多選、填空用題型的作答說明，題目自己的細節變成提示', () => {
    expect(questionHint({ type: 'mcq', instruction: '選出最自然搭配「idea sounds ___」的形容詞' })).toBe('選出最自然搭配「idea sounds ___」的形容詞')
    expect(questionHint({ type: 'fill_in_blank', instruction: '填入名詞（不可知論者）' })).toBeUndefined()
    expect(questionHint({ type: 'fill_in_blank', instruction: '填入適當的詞' })).toBeUndefined()
    expect(questionHint({ type: 'mcq', instruction: '選出「x」', hint: '提示' })).toBe('提示')
    const ex = questionExercise({ ...base, type: 'mcq', instruction: '選出「x」', options: ['a', 'b', 'c'], answer: 'a' })
    expect(ex.instruction).toBe(DEFAULT_INSTRUCTION['zh-Hant'].mcq)
    expect(ex.hint).toBe('選出「x」')
  })
  it('改寫題的 instruction 是作答說明，不當提示', () => {
    expect(questionHint({ type: 'transform', instruction: '改成否定句（用 not）' })).toBeUndefined()
    expect(questionExercise({ ...base, type: 'transform', instruction: '改成否定句', answer: 'x' }).instruction).toBe('改成否定句')
  })

  it('填空題的提示把答案遮掉', () => {
    const exercise = questionExercise({ ...base, type: 'fill_in_blank', prompt: 'a {{holdout|held-out}} critic', instruction: '填入名詞（接受 holdout 或 held-out）' })
    expect(exercise.kind === 'blank' && exercise.cue).toBe('填入名詞（接受 ＿＿ 或 ＿＿）')
    expect(exercise.hint).toBeUndefined()
    const withHint = questionExercise({ ...base, type: 'fill_in_blank', prompt: 'a {{holdout}}', instruction: '拒絕合作的人', hint: '名詞' })
    expect(withHint.kind === 'blank' && withHint.cue).toBe('拒絕合作的人')
    expect(withHint.hint).toBe('名詞')
    expect(maskAnswers('料理、菜系（如 local / regional Cuisine）', ['cuisine'])).toBe('料理、菜系（如 local / regional ＿＿）')
    expect(maskAnswers('regional cuisines', ['cuisine'])).toBe('regional ＿＿s')
    expect(maskAnswers('a haute-cuisine x', ['cuisine'])).toBe('a haute-＿＿ x')
    expect(maskAnswers('recuisine', ['cuisine'])).toBe('recuisine')
    expect(maskAnswers('用來形容托兒所', ['托兒所'])).toBe('用來形容＿＿')
  })
})
