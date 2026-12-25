import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { PackList } from '../shared/model.ts'
import { placeholderIds } from '../shared/placeholders.ts'
import { addWords, applyInput, cardsPrompt, dumpEdits, libraryTexts, loadLibrary, packStats, PackError, PACKS, questionsPrompt, selectSenses, wordsPrompt } from '../tools/packEdit.ts'

const NOW = '2026-12-23T00:00:00.000Z'
const TS = { createdAt: NOW, updatedAt: NOW }
const zh = 'zh-Hant'
const sense = (id: string, lexemeId: string, text: string) => ({
  id, lexemeId, definition: text, definitionTranslations: { [zh]: `${text}中` }, noteTranslations: { [zh]: '說明', en: 'note' },
  partOfSpeech: 'noun', pronunciation: '/x/', register: 'neutral', collocations: ['a b'], examples: [{ text: `${text}.` }], tags: [], source: 'import',
})
// 第一個詞的 etymology 故意放在最後：沒改到的項目寫回時要一字不變
const library = {
  format: 'noema', version: 2,
  lexemes: [{ id: 'l.apex', lang: 'en', form: 'apex', tags: [], ...TS, etymology: '拉丁文' }, { id: 'l.acme', lang: 'en', form: 'acme', tags: [], ...TS }, { id: 'l.bank', lang: 'en', form: 'bank', tags: [], ...TS }],
  senses: [sense('s.apex', 'l.apex', 'top'), sense('s.acme', 'l.acme', 'peak'), sense('s.bank.0', 'l.bank', 'money'), sense('s.bank.1', 'l.bank', 'river')],
}
const text = JSON.stringify(library)
const gre: PackList = { ...PACKS.gre, senses: library.senses.map((s) => s.id) }
const base = () => loadLibrary(structuredClone(library)).content
const apply = (data: object, content = base(), pack = gre) => applyInput(content, pack, JSON.stringify(data), zh, NOW)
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
  it('沒改到的檔案與項目寫回時一字不變', () => {
    const { content, raw } = loadLibrary(structuredClone(library))
    const before = libraryTexts(content, raw, gre)
    expect([...before.keys()]).toEqual(['library/en/a.json', 'library/en/b.json', 'packs/gre.json'])
    expect(JSON.parse(before.get('library/en/a.json')!)).toEqual({ lexemes: library.lexemes.slice(0, 2), senses: library.senses.slice(0, 2) })
    const r = applyInput(content, gre, JSON.stringify({ edits: [{ word: 'acme', register: 'formal' }] }), zh, NOW)
    const after = libraryTexts(r.content, raw, r.pack)
    expect([...after].filter(([k, v]) => before.get(k) !== v).map(([k]) => k)).toEqual(['library/en/a.json'])
    const old = before.get('library/en/a.json')!.split('\n')
    expect(after.get('library/en/a.json')!.split('\n').filter((line, n) => line !== old[n])).toEqual(['      "register": "formal",'])
  })

  it('edits：只改寫到的欄位，翻譯依語言合併，null 清掉', () => {
    const r = apply({ edits: [{ word: 'Apex', definitionTranslations: { [zh]: '頂點' }, noteTranslations: { [zh]: '新' }, register: null, etymology: null }] })
    const s = senseIn(r, 's.apex')
    expect(s).toMatchObject({ definition: 'top', definitionTranslations: { [zh]: '頂點' }, noteTranslations: { [zh]: '新', en: 'note' }, collocations: ['a b'] })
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

  it('補充：例句接在後面；字庫單一意思的詞直接接，沒有的詞只留拼法，多義的列出來', () => {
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
    expect(packStats(r.content, gre, zh)).toMatchObject({ words: 3, cards: 4, outsideWords: 1 })
    expect(selectSenses(r.content, gre, 'questions', { system: zh, limit: 9 })).toHaveLength(4)
    expect(issuesOf(() => apply({ edits: [{ word: 'zenith', note: 'x' }] }, r.content))).toContain('找不到 zenith')
    expect(wordsPrompt(r.content, gre, { system: zh, words: ['zenith'], limit: 9 })).toContain('zenith')
    const added = apply({ cards: [{ form: 'zenith', definition: '頂點' }] }, r.content)
    expect(added.newMeanings).toEqual([])
    expect(packStats(added.content, added.pack, zh)).toMatchObject({ words: 4, outsideWords: 0, relations: 2 })
    expect(added.content.relations.some((x) => [x.from, x.to].includes('s.en.zenith.0'))).toBe(true)
    const again = apply(reply, r.content)
    expect([...Object.values(again.report.added), ...Object.values(again.report.replaced)].every((n) => n === 0)).toBe(true)
  })

  it('題目：加標籤、說明存成系統語言，同題幹略過，未知詞義整份拒絕', () => {
    const r = apply({ format: 'noema', version: 2, questions: [mcq] })
    expect(r.content.questions).toMatchObject([{ lang: 'en', tags: [], explanation: { [zh]: '頂點' }, source: 'ai' }])
    const again = apply({ questions: [mcq] }, r.content)
    expect(again.duplicateQuestions).toHaveLength(1)
    expect(again.content.questions).toHaveLength(1)
    expect(issuesOf(() => apply({ questions: [mcq, { ...mcq, prompt: 'x', senseIds: ['s.no'] }] }))).toContain('第 2 題')
    // 出過題的卡不再列入下一批
    expect(selectSenses(r.content, gre, 'questions', { system: zh, limit: 9 }).map((w) => w.sense.id)).not.toContain('s.apex')
  })

  it('dump 改完可以直接 apply，包含已有的題目', () => {
    const withQuestion = apply({ questions: [mcq] }).content
    const file = dumpEdits(withQuestion, gre, { system: zh, words: ['apex'], limit: 9 })
    const same = apply(file, withQuestion)
    expect(Object.values(same.report.replaced).every((n) => n === 0)).toBe(true)
    file.questions[0].prompt = 'The ___ of a career'
    const r = apply(file, withQuestion)
    expect(r.content.questions.map((q) => q.prompt)).toEqual(['The ___ of a career'])
  })

  it('新增詞：可以從空的字庫開始，同一批互相連關係，重貼不重複', () => {
    const cards = [
      { form: 'big', register: 'neutral', definition: '大', originalDefinition: 'large in size', examples: [{ text: 'A big dog.', translation: '大狗。' }], synonyms: ['large'], translations: [{ lang: zh, form: '大' }] },
      { form: 'large', definition: '大的（較正式）', originalDefinition: 'big', examples: [{ text: 'A large dog.' }] },
    ]
    const r = apply({ cards }, loadLibrary({ format: 'noema', version: 2 }).content, PACKS.junior)
    expect(r.content.lexemes.map((l) => l.id)).toEqual(['en.big', 'en.large'])
    expect(r.content.senses[0]).toMatchObject({ id: 's.en.big.0', definition: 'large in size', definitionTranslations: { [zh]: '大' }, register: 'neutral', tags: [] })
    expect(r.pack.senses).toEqual(['s.en.big.0', 's.en.large.0'])
    expect(r.content.relations).toHaveLength(1)
    const again = apply({ cards }, r.content, r.pack)
    expect([again.content.senses.length, again.pack.senses.length, again.listed]).toEqual([2, 2, []])
    const more = apply({ cards: [{ form: 'big', definition: '重要' }] }, r.content, r.pack)
    expect(more.newMeanings).toEqual(['big：重要'])
    expect(more.content.lexemes).toHaveLength(2)
    expect(more.pack.senses).toContain('s.en.big.1')
    // 別的包做過同一張卡：只加進名單
    const toefl = apply({ cards: [cards[1]] }, r.content, PACKS.toefl)
    expect([toefl.listed, toefl.pack.senses, toefl.content.senses.length]).toEqual([['large'], ['s.en.large.0'], 2])
  })

  it('add：字庫已有的詞加進名單；多義詞要指定意思，沒有的詞整份拒絕', () => {
    expect(addWords(base(), PACKS.toefl, ['Apex']).pack.senses).toEqual(['s.apex'])
    expect(addWords(base(), gre, ['apex']).listed).toEqual([])
    expect(issuesOf(() => addWords(base(), PACKS.toefl, ['apex', 'bank', 'nope']))).toMatch(/bank 有 2 個意思.*s\.bank\.1[\s\S]*nope 字庫裡沒有/)
    expect(addWords(base(), PACKS.toefl, [], ['s.bank.1']).listed).toEqual(['s.bank.1'])
  })

  it('只處理這一包的卡；字庫已有的詞不再請 AI 做一張', () => {
    const toefl = { ...PACKS.toefl, senses: ['s.bank.1'] }
    expect(packStats(base(), toefl, zh)).toMatchObject({ words: 1, cards: 1 })
    expect(senseIn(apply({ edits: [{ word: 'bank', note: 'x' }] }, base(), toefl), 's.bank.1').note).toBe('x')
    expect(issuesOf(() => apply({ edits: [{ word: 'apex', note: 'x' }] }, base(), toefl))).toContain('找不到 apex')
    expect(() => wordsPrompt(base(), toefl, { system: zh, words: ['apex', 'zenith'], limit: 9 })).toThrow('add')
  })

  it('Prompt 只列這一批的詞；新增詞略過已有的', () => {
    expect(questionsPrompt(base(), gre, { system: zh, limit: 1, skip: 1, types: ['mcq'] })).toMatch(/senseId: s\.acme/)
    const cards = cardsPrompt(base(), gre, { system: zh, words: ['bank'], limit: 9 })
    expect(cards).toContain('senseId: s.bank.1')
    expect(cards).not.toContain('senseId: s.apex')
    expect(wordsPrompt(base(), gre, { system: zh, words: ['apex', 'zenith'], limit: 20 })).toMatch(/## 素材\nzenith\n/)
    expect(() => cardsPrompt(base(), gre, { system: zh, words: ['nope'], limit: 9 })).toThrow('nope')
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
    const target = join(dir, 'library/en/questions.json')
    mkdirSync(join(dir, 'library/en'), { recursive: true })
    mkdirSync(join(dir, 'packs'))
    writeFileSync(join(dir, 'library/en/a.json'), text)
    writeFileSync(join(dir, 'packs/gre.json'), JSON.stringify(gre))
    const pack = (input: string, ...args: string[]) => spawnSync(process.execPath, ['--import', 'tsx', 'tools/pack.ts', ...args, '--dir', dir], { encoding: 'utf8', input })
    const good = `好的，以下是題目：\n\`\`\`json\n${JSON.stringify({ questions: [mcq] })}\n\`\`\``
    expect(JSON.parse(pack(good, 'apply', 'gre', '-').stdout)).toMatchObject({ written: [], report: { added: { questions: 1 } } })
    expect(existsSync(target)).toBe(false)
    expect(pack('{"questions":[{"type":"mcq","prompt":"x"}]}', 'apply', 'gre', '-', '--write').status).toBe(1)
    expect(existsSync(target)).toBe(false)
    expect(JSON.parse(pack(good, 'apply', 'gre', '-', '--write').stdout).written).toContain(target)
    expect(JSON.parse(readFileSync(target, 'utf8')).questions).toHaveLength(1)
    pack('{"cards":[{"form":"cat","definition":"貓"}]}', 'apply', 'junior', '-', '--write')
    pack('', 'add', 'junior', '--words', 'apex', '--write')
    expect(JSON.parse(readFileSync(join(dir, 'packs/junior.json'), 'utf8')).senses).toEqual(['s.en.cat.0', 's.apex'])
    // 匯出的獨立檔帶標籤，題目不在名單裡就不帶
    expect(JSON.parse(pack('', 'export', 'junior').stdout)).toMatchObject({ format: 'noema', senses: [{ id: 's.en.cat.0', tags: ['國中核心單字'] }, { id: 's.apex', tags: ['GRE', '國中核心單字'] }] })
  }, 30000)
})
