import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { placeholderIds } from '../shared/placeholders.ts'
import { applyInput, cardsPrompt, dumpEdits, loadPack, packStats, packText, PackError, PACKS, questionsPrompt, selectSenses, wordsPrompt } from '../tools/packEdit.ts'

const NOW = '2026-12-23T00:00:00.000Z'
const TS = { createdAt: NOW, updatedAt: NOW }
const zh = 'zh-Hant'
const sense = (id: string, lexemeId: string, text: string) => ({
  id, lexemeId, definition: text, definitionTranslations: { [zh]: `${text}中` }, noteTranslations: { [zh]: '說明', en: 'note' },
  partOfSpeech: 'noun', pronunciation: '/x/', register: 'neutral', collocations: ['a b'], examples: [{ text: `${text}.` }], tags: ['GRE'], source: 'import',
})
// 第一個詞的 etymology 故意放在最後：沒改到的項目寫回時要一字不變
const text = `${JSON.stringify({
  format: 'noema', version: 2, exportedAt: NOW,
  lexemes: [{ id: 'l.apex', lang: 'en', form: 'apex', tags: [], ...TS, etymology: '拉丁文' }, { id: 'l.acme', lang: 'en', form: 'acme', tags: [], ...TS }, { id: 'l.bank', lang: 'en', form: 'bank', tags: [], ...TS }],
  senses: [sense('s.apex', 'l.apex', 'top'), sense('s.acme', 'l.acme', 'peak'), sense('s.bank.0', 'l.bank', 'money'), sense('s.bank.1', 'l.bank', 'river')],
  relations: [], symbols: [], stories: [], passages: [], questions: [],
}, null, 2)}\n`
const base = () => loadPack(text).content
const apply = (data: object, content = base(), key = 'gre') => applyInput(content, key, PACKS[key], JSON.stringify(data), zh, NOW)
const senseIn = (r: { content: ReturnType<typeof base> }, id: string) => r.content.senses.find((s) => s.id === id)!
const issuesOf = (fn: () => unknown) => {
  try {
    fn()
  } catch (e) {
    if (e instanceof PackError) return e.issues.map((i) => `${i.path} ${i.message}`).join('\n') || e.message
    throw e
  }
  throw new Error('應該要失敗')
}
const mcq = { type: 'mcq', prompt: 'The ___ of the hill', options: ['apex', 'bank'], answer: 'apex', explanation: '頂點', senseIds: ['s.apex'] }

describe('內容包批次充實', () => {
  it('沒改到的項目寫回時一字不變', () => {
    const pack = loadPack(text)
    expect(packText(pack.content, pack.raw, NOW)).toBe(text)
    const r = applyInput(pack.content, 'gre', PACKS.gre, JSON.stringify({ edits: [{ word: 'acme', register: 'formal' }] }), zh, NOW)
    const [before, after] = [text.split('\n'), packText(r.content, pack.raw, NOW).split('\n')]
    expect(after.filter((line, i) => line !== before[i])).toEqual(['      "register": "formal",'])
  })

  it('edits：只改寫到的欄位，翻譯依語言合併，null 清掉', () => {
    const r = apply({ edits: [{ word: 'Apex', definitionTranslations: { [zh]: '頂點' }, noteTranslations: { [zh]: '新' }, register: null, etymology: null }] })
    const s = senseIn(r, 's.apex')
    expect(s).toMatchObject({ definition: 'top', definitionTranslations: { [zh]: '頂點' }, noteTranslations: { [zh]: '新', en: 'note' }, collocations: ['a b'], tags: ['GRE'] })
    expect(s.examples).toEqual([{ text: 'top.' }])
    expect(s.register).toBeUndefined()
    expect(r.content.lexemes[0].etymology).toBeUndefined()
    expect(r.report.replaced).toMatchObject({ senses: 1, lexemes: 1 })
  })

  it('edits：多義詞要指定 senseId；欄位打錯、詞不存在都整份拒絕', () => {
    expect(issuesOf(() => apply({ edits: [{ word: 'bank', note: 'x' }] }))).toContain('s.bank.0、s.bank.1')
    expect(senseIn(apply({ edits: [{ word: 'bank', senseId: 's.bank.1', note: 'x' }] }), 's.bank.1').note).toBe('x')
    expect(issuesOf(() => apply({ edits: [{ word: 'apex', exmaples: [] }] }))).toContain('edits.0')
    expect(issuesOf(() => apply({ edits: [{ word: 'nope', note: 'x' }] }))).toContain('找不到 nope')
    expect(issuesOf(() => apply({ edits: [{ word: 'apex', partOfSpeech: 'nuon' }] }))).toContain('edits.0.partOfSpeech')
  })

  it('補充：例句接在後面；包內單一意思的詞直接接，包外的詞只留拼法，多義的列出來', () => {
    const reply = { senses: [{ senseId: 's.apex', examples: [{ text: 'New.', translation: '新。' }], synonyms: ['acme', 'zenith'], contrasts: ['bank'] }] }
    const r = apply(reply)
    expect(senseIn(r, 's.apex').examples).toEqual([{ text: 'top.' }, { text: 'New.', translations: { [zh]: '新。' } }])
    const zenith = placeholderIds('en', 'zenith')
    expect(r.content.relations).toHaveLength(2)
    expect(r.content.relations).toContainEqual({ from: 's.acme', type: 'synonym', to: 's.apex' })
    expect(r.content.relations.some((x) => [x.from, x.to].includes(zenith.senseId))).toBe(true)
    expect(r.outsideLinks).toEqual([{ word: 'apex', kind: 'synonym', form: 'zenith' }])
    expect(r.skippedRelations.map((s) => [s.form, s.reason])).toEqual([['bank', '有 2 個意思']])
    // 包外的詞不是卡：不計數、不出題、不能改；之後新增它時連結自動接過去
    expect(packStats(r.content, zh)).toMatchObject({ words: 3, cards: 4, outsideWords: 1 })
    expect(selectSenses(r.content, PACKS.gre, 'questions', { system: zh, limit: 9 })).toHaveLength(4)
    expect(issuesOf(() => apply({ edits: [{ word: 'zenith', note: 'x' }] }, r.content))).toContain('找不到 zenith')
    expect(wordsPrompt(r.content, PACKS.gre, { system: zh, words: ['zenith'], limit: 9 })).toContain('zenith')
    const added = apply({ cards: [{ form: 'zenith', definition: '頂點' }] }, r.content)
    expect(added.newMeanings).toEqual([])
    expect(packStats(added.content, zh)).toMatchObject({ words: 4, outsideWords: 0, relations: 2 })
    expect(added.content.relations.some((x) => [x.from, x.to].includes('s.en.gre.zenith.0'))).toBe(true)
    const again = apply(reply, r.content)
    expect([...Object.values(again.report.added), ...Object.values(again.report.replaced)].every((n) => n === 0)).toBe(true)
  })

  it('題目：加標籤、說明存成系統語言，同題幹略過，未知詞義整份拒絕', () => {
    const r = apply({ format: 'noema', version: 2, questions: [mcq] })
    expect(r.content.questions).toMatchObject([{ lang: 'en', tags: ['GRE'], explanation: { [zh]: '頂點' }, source: 'ai' }])
    const again = apply({ questions: [mcq] }, r.content)
    expect(again.duplicateQuestions).toHaveLength(1)
    expect(again.content.questions).toHaveLength(1)
    expect(issuesOf(() => apply({ questions: [mcq, { ...mcq, prompt: 'x', senseIds: ['s.no'] }] }))).toContain('第 2 題')
    // 出過題的卡不再列入下一批
    expect(selectSenses(r.content, PACKS.gre, 'questions', { system: zh, limit: 9 }).map((w) => w.sense.id)).not.toContain('s.apex')
  })

  it('dump 改完可以直接 apply，包含已有的題目', () => {
    const withQuestion = apply({ questions: [mcq] }).content
    const file = dumpEdits(withQuestion, PACKS.gre, { system: zh, words: ['apex'], limit: 9 })
    const same = apply(file, withQuestion)
    expect(Object.values(same.report.replaced).every((n) => n === 0)).toBe(true)
    file.questions[0].prompt = 'The ___ of a career'
    const r = apply(file, withQuestion)
    expect(r.content.questions.map((q) => q.prompt)).toEqual(['The ___ of a career'])
  })

  it('新增詞：可以從空的內容包開始，同一批互相連關係，重貼不重複', () => {
    const cards = [
      { form: 'big', definition: '大', originalDefinition: 'large in size', examples: [{ text: 'A big dog.', translation: '大狗。' }], synonyms: ['large'], translations: [{ lang: zh, form: '大' }] },
      { form: 'large', definition: '大的（較正式）', originalDefinition: 'big', examples: [{ text: 'A large dog.' }] },
    ]
    const r = apply({ cards }, loadPack(undefined).content, 'junior')
    expect(r.content.lexemes.map((l) => l.id)).toEqual(['en.junior.big', 'en.junior.large'])
    expect(r.content.senses[0]).toMatchObject({ id: 's.en.junior.big.0', definition: 'large in size', definitionTranslations: { [zh]: '大' }, tags: ['國中核心單字'] })
    expect(r.content.relations).toHaveLength(1)
    expect(apply({ cards }, r.content, 'junior').content.senses).toHaveLength(2)
    const more = apply({ cards: [{ form: 'big', definition: '重要' }] }, r.content, 'junior')
    expect(more.newMeanings).toEqual(['big：重要'])
    expect(more.content.lexemes).toHaveLength(2)
    expect(more.content.senses.map((s) => s.id)).toContain('s.en.junior.big.1')
  })

  it('Prompt 只列這一批的詞；新增詞略過已有的', () => {
    expect(questionsPrompt(base(), PACKS.gre, { system: zh, limit: 1, skip: 1, types: ['mcq'] })).toMatch(/senseId: s\.acme/)
    const cards = cardsPrompt(base(), PACKS.gre, { system: zh, words: ['bank'], limit: 9 })
    expect(cards).toContain('senseId: s.bank.1')
    expect(cards).not.toContain('senseId: s.apex')
    expect(wordsPrompt(base(), PACKS.gre, { system: zh, words: ['apex', 'zenith'], limit: 20 })).toMatch(/## 素材\nzenith\n/)
    expect(() => cardsPrompt(base(), PACKS.gre, { system: zh, words: ['nope'], limit: 9 })).toThrow('nope')
  })

  it('格式不對就拒絕', () => {
    expect(() => apply({ lexemes: [] })).toThrow('lexemes')
    expect(() => apply({ edits: [] })).toThrow('沒有任何內容')
    expect(() => apply({ edits: {} })).toThrow('必須是陣列')
  })
})

describe('pack 指令', () => {
  const roots: string[] = []
  afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }) })

  it('預設只預覽，--write 才寫；失敗時檔案不變', () => {
    const dir = mkdtempSync(join(tmpdir(), 'noema-pack-'))
    roots.push(dir)
    const target = join(dir, 'gre-vocabulary.json')
    writeFileSync(target, text)
    const pack = (input: string, ...args: string[]) => spawnSync(process.execPath, ['--import', 'tsx', 'tools/pack.ts', ...args, '--dir', dir], { encoding: 'utf8', input })
    const good = `好的，以下是題目：\n\`\`\`json\n${JSON.stringify({ questions: [mcq] })}\n\`\`\``
    expect(JSON.parse(pack(good, 'apply', 'gre', '-').stdout)).toMatchObject({ written: false, report: { added: { questions: 1 } } })
    expect(readFileSync(target, 'utf8')).toBe(text)
    expect(pack('{"questions":[{"type":"mcq","prompt":"x"}]}', 'apply', 'gre', '-', '--write').status).toBe(1)
    expect(readFileSync(target, 'utf8')).toBe(text)
    expect(JSON.parse(pack(good, 'apply', 'gre', '-', '--write').stdout).written).toBe(true)
    expect(loadPack(readFileSync(target, 'utf8')).content.questions).toHaveLength(1)
    pack('{"cards":[{"form":"cat","definition":"貓"}]}', 'apply', 'junior', '-', '--write')
    expect(existsSync(join(dir, 'junior-high-vocabulary.json'))).toBe(true)
  }, 20000)
})
