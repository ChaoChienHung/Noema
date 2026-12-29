import { describe, expect, it } from 'vitest'
import { parseExchangeFile } from '../shared/exchange.ts'
import { buildEnrichPrompt, enrichCandidates, enrichedSense, lockedSenseIds, missingMeta, needsEnrichment, parseEnrichReply } from '../shared/enrichBridge.ts'
import { ContentGraph } from '../shared/graph.ts'
import { placeholderIds } from '../shared/placeholders.ts'
import { enrichLinks, enrichRelationsDraft } from '../src/enrichDraft.ts'

const TS = '2026-12-10T00:00:00.000Z'

function graph() {
  const parsed = parseExchangeFile(
    {
      format: 'noema',
      version: 2,
      lexemes: [
        { id: 'l.id.rusa', lang: 'id', form: 'rusa', createdAt: TS, updatedAt: TS },
        { id: 'l.zh.lu', lang: 'zh-Hant', form: '鹿', createdAt: TS, updatedAt: TS },
        { id: 'l.id.x', lang: 'id', form: 'x', createdAt: TS, updatedAt: TS },
      ],
      senses: [
        { id: 's.rusa', lexemeId: 'l.id.rusa', definitionTranslations: { 'zh-Hant': '鹿' }, examples: [{ text: 'Ada rusa.' }] },
        { id: 's.lu', lexemeId: 'l.zh.lu' },
        { id: 's.x', lexemeId: 'l.id.x' },
      ],
      relations: [{ from: 's.lu', type: 'synonym', to: 's.rusa' }],
    },
    TS,
  )
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues))
  return new ContentGraph(parsed.value)
}

describe('補充用法與例句', () => {
  it('缺定義（鎖住）、用法或例句的詞義都要列，鎖住的排最前面', () => {
    const g = graph()
    expect(needsEnrichment(g.word('s.rusa')!, 'zh-Hant')).toBe(true)
    expect(needsEnrichment(g.word('s.x')!, 'zh-Hant')).toBe(true)
    expect(enrichCandidates(g, 'id', 'zh-Hant').map((w) => w.sense.id)).toEqual(['s.x', 's.rusa'])
    // 每一張鎖住的卡都在清單裡
    const listed = new Set(enrichCandidates(g, 'id', 'zh-Hant').map((w) => w.sense.id))
    const locked = g.words('id').filter((w) => g.missing(w.sense.id, 'zh-Hant').length).map((w) => w.sense.id)
    expect(locked.every((id) => listed.has(id))).toBe(true)
  })

  it('鎖住的詞義：Prompt 要定義、回答漏寫定義算錯、寫入後解鎖，已有的定義不覆蓋', () => {
    const g = graph()
    const ids = ['s.x', 's.rusa']
    const locked = lockedSenseIds(g, ids, 'zh-Hant')
    expect([...locked]).toEqual(['s.x'])
    const prompt = buildEnrichPrompt(g, { senseIds: ids, learnLang: 'id', systemLang: 'zh-Hant' })
    expect(prompt.match(/^ {2}缺.+定義，要寫 definition$/gm)).toHaveLength(1)
    const reply = (x: object) => JSON.stringify({ senses: [{ senseId: 's.x', ...x }, { senseId: 's.rusa', definition: '別的', note: 'n' }] })
    const bad = parseEnrichReply(reply({ note: 'n' }), new Set(ids), locked)
    expect(!bad.ok && bad.issues).toEqual([{ path: '第 1 個 · definition', message: '缺少 definition' }])
    const ok = parseEnrichReply(reply({ definition: '某物' }), new Set(ids), locked)
    if (!ok.ok) throw new Error('bad')
    expect(enrichedSense(g.word('s.x')!, ok.items[0], 'zh-Hant')?.definitionTranslations).toEqual({ 'zh-Hant': '某物' })
    expect(enrichedSense(g.word('s.rusa')!, ok.items[1], 'zh-Hant')?.definitionTranslations).toEqual({ 'zh-Hant': '鹿' })
  })

  it('詞性、語體、讀音：只要求缺的、只補空的；照拼寫讀的語言不要讀音', () => {
    const g = graph()
    expect(missingMeta(g.word('s.rusa')!)).toEqual(['partOfSpeech', 'register'])
    expect(missingMeta(g.word('s.lu')!)).toEqual(['partOfSpeech', 'register', 'pronunciation'])
    const zh = buildEnrichPrompt(g, { senseIds: ['s.lu'], learnLang: 'zh-Hant', systemLang: 'zh-Hant', notes: '口語' })
    expect(zh).toContain('還要寫：partOfSpeech, register, pronunciation')
    expect(zh).toContain('注音')
    expect(zh).toContain('8. 口語')
    expect(buildEnrichPrompt(g, { senseIds: ['s.rusa'], learnLang: 'id', systemLang: 'zh-Hant' })).not.toContain('pronunciation')
    const reply = parseEnrichReply(JSON.stringify({ senses: [{ senseId: 's.lu', partOfSpeech: 'noun', register: '亂寫', pronunciation: 'ㄌㄨˋ' }] }), new Set(['s.lu']))
    if (!reply.ok) throw new Error('bad')
    const word = g.word('s.lu')!
    const next = enrichedSense(word, reply.items[0], 'zh-Hant')
    expect([next?.partOfSpeech, next?.register, next?.pronunciation]).toEqual(['noun', undefined, 'ㄌㄨˋ'])
    const kept = { ...word, sense: { ...word.sense, partOfSpeech: 'verb' as const, pronunciation: 'x' } }
    expect(enrichedSense(kept, reply.items[0], 'zh-Hant')).toBeUndefined()
  })

  it('覆蓋：不缺的也列、每個都要新定義；有寫的取代，沒寫的保留', () => {
    const g = graph()
    const ids = ['s.rusa']
    expect(enrichCandidates(g, 'id', 'zh-Hant', true).map((w) => w.sense.id)).toEqual(['s.x', 's.rusa'])
    const locked = lockedSenseIds(g, ids, 'zh-Hant', true)
    expect([...locked]).toEqual(ids)
    const opts = { senseIds: ids, learnLang: 'id', systemLang: 'zh-Hant' }
    const prompt = buildEnrichPrompt(g, { ...opts, overwrite: true })
    expect(prompt).toContain('目前的定義：鹿')
    expect(prompt).toContain('originalDefinition')
    expect(prompt).not.toContain('不要寫 definition')
    expect(buildEnrichPrompt(g, opts)).not.toContain('originalDefinition')
    const missing = parseEnrichReply(JSON.stringify({ senses: [{ senseId: 's.rusa', note: 'n' }] }), new Set(ids), locked)
    expect(missing.ok).toBe(false)
    const reply = { senseId: 's.rusa', definition: '鹿科動物的通稱。', originalDefinition: 'Binatang menyusui.', examples: [{ text: 'Rusa itu lari.', translation: '那隻鹿跑了。' }] }
    const ok = parseEnrichReply(JSON.stringify({ senses: [reply] }), new Set(ids), locked)
    if (!ok.ok) throw new Error('bad')
    const word = g.word('s.rusa')!
    const next = enrichedSense({ ...word, sense: { ...word.sense, register: 'formal' } }, ok.items[0], 'zh-Hant', true)!
    expect(next).toMatchObject({ id: 's.rusa', definition: 'Binatang menyusui.', definitionTranslations: { 'zh-Hant': '鹿科動物的通稱。' }, register: 'formal' })
    expect(next.examples).toEqual([{ text: 'Rusa itu lari.', translations: { 'zh-Hant': '那隻鹿跑了。' } }])
    // 沒有改變就不算一筆
    expect(enrichedSense({ ...word, sense: next }, ok.items[0], 'zh-Hant', true)).toBeUndefined()
    // 平常的補充不受影響
    expect(enrichedSense(word, ok.items[0], 'zh-Hant')?.definitionTranslations).toEqual({ 'zh-Hant': '鹿' })
  })

  it('Prompt 列出詞、定義、翻譯與已有的例句', () => {
    const prompt = buildEnrichPrompt(graph(), { senseIds: ['s.rusa'], learnLang: 'id', systemLang: 'zh-Hant' })
    expect(prompt).toContain('senseId: s.rusa')
    expect(prompt).toContain('翻譯：鹿')
    expect(prompt).toContain('已有例句（不要重複）：Ada rusa.')
  })

  it('解析回答：只收這次的詞義，錯誤指到第幾個', () => {
    const allowed = new Set(['s.rusa'])
    const ok = parseEnrichReply(
      '```json\n{"senses":[{"senseId":"s.rusa","note":"常見於動物園","examples":[{"text":"Rusa itu cepat.","translation":"那隻鹿很快。"}]}]}\n```',
      allowed,
    )
    expect(ok.ok && ok.items[0].examples[0].translation).toBe('那隻鹿很快。')
    const bad = parseEnrichReply('{"senses":[{"senseId":"s.other","note":"…"}]}', allowed)
    expect(!bad.ok && bad.issues[0].path).toBe('第 1 個 · senseId')
  })

  it('併進詞義：已有的用法說明不覆蓋，重複的例句略過', () => {
    const g = graph()
    const word = g.word('s.rusa')!
    const fresh = enrichedSense(word, { senseId: 's.rusa', note: '新的', examples: [] }, 'zh-Hant')
    // 印尼文的詞、系統語言中文：用法說明寫進中文那一份，不是 note（原文）
    expect(fresh?.noteTranslations).toEqual({ 'zh-Hant': '新的' })
    expect(fresh?.note).toBeUndefined()
    const sense = { ...word.sense, noteTranslations: { 'zh-Hant': '原本的' } }
    const next = enrichedSense(
      { ...word, sense },
      { senseId: 's.rusa', note: '新的', examples: [{ text: 'Ada rusa.' }, { text: 'Rusa itu cepat.', translation: '那隻鹿很快。' }] },
      'zh-Hant',
    )
    expect(next?.noteTranslations).toEqual({ 'zh-Hant': '原本的' })
    expect(next?.examples).toEqual([{ text: 'Ada rusa.' }, { text: 'Rusa itu cepat.', translations: { 'zh-Hant': '那隻鹿很快。' } }])
    expect(enrichedSense({ ...word, sense }, { senseId: 's.rusa', note: '新的', examples: [{ text: 'Ada rusa.' }] }, 'zh-Hant')).toBeUndefined()
  })

  it('沒有任何關係的詞義也算要補；Prompt 要相關的詞、列出已有的關係', () => {
    const g = graph()
    const parsed = parseExchangeFile(
      {
        format: 'noema',
        version: 2,
        lexemes: [{ id: 'l.id.kijang', lang: 'id', form: 'kijang', createdAt: TS, updatedAt: TS }],
        senses: [{ id: 's.kijang', lexemeId: 'l.id.kijang', definitionTranslations: { 'zh-Hant': '麂' }, partOfSpeech: 'noun', register: 'neutral', note: 'x', noteTranslations: { 'zh-Hant': '小型鹿' }, examples: [{ text: 'Ada kijang.' }] }],
      },
      TS,
    )
    if (!parsed.ok) throw new Error('bad')
    const g2 = new ContentGraph(parsed.value)
    expect(needsEnrichment(g2.word('s.kijang')!, 'zh-Hant')).toBe(false)
    expect(needsEnrichment(g2.word('s.kijang')!, 'zh-Hant', g2)).toBe(true)
    const prompt = buildEnrichPrompt(g, { senseIds: ['s.rusa'], learnLang: 'id', systemLang: 'zh-Hant' })
    expect(prompt).toContain('synonyms')
    expect(prompt).toContain('translations')
  })

  it('解析相關的詞，接到卡庫已有的詞，沒有的建成未註冊的詞；已連上的不重複', () => {
    const g = graph()
    const reply = JSON.stringify({ senses: [{ senseId: 's.rusa', synonyms: ['kijang', 'rusa'], antonyms: [], contrasts: ['kijang', 'rasa'], translations: ['鹿', '雄鹿'] }] })
    const result = parseEnrichReply(reply, new Set(['s.rusa']))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    // contrasts 拿掉已在 synonyms 的 kijang
    expect(result.items[0].contrasts).toEqual(['rasa'])
    const links = enrichLinks(g, result.items[0], 'zh-Hant')
    // 鹿 已經連上、rusa 是自己：都不列
    expect(links.map((l) => [l.kind, l.form, l.existing ?? 'new'])).toEqual([
      ['translation', '雄鹿', 'new'],
      ['synonym', 'kijang', 'new'],
      ['contrast', 'rasa', 'new'],
    ])
    const draft = enrichRelationsDraft(g, links)
    expect(draft.lexemes.map((l) => l.id)).toEqual([
      placeholderIds('zh-Hant', '雄鹿').lexemeId,
      placeholderIds('id', 'kijang').lexemeId,
      placeholderIds('id', 'rasa').lexemeId,
    ])
    expect(draft.relations).toHaveLength(3)
  })

  it('同字有好幾個意思：先接成待確認，不加新的意思', () => {
    const base = graph().content
    const two = new ContentGraph({
      ...base,
      lexemes: [...base.lexemes, { ...base.lexemes[0], id: 'l.bisa', lang: 'id', form: 'bisa' }],
      senses: [
        ...base.senses,
        { ...base.senses[0], id: 's.bisa.1', lexemeId: 'l.bisa', definition: 'dapat' },
        { ...base.senses[0], id: 's.bisa.2', lexemeId: 'l.bisa', definition: 'racun' },
      ],
    })
    const result = parseEnrichReply(JSON.stringify({ senses: [{ senseId: 's.rusa', synonyms: ['bisa'] }] }), new Set(['s.rusa']))
    if (!result.ok) throw new Error('bad')
    const links = enrichLinks(two, result.items[0], 'zh-Hant')
    expect(links).toMatchObject([{ form: 'bisa', ambiguous: true }])
    const draft = enrichRelationsDraft(two, links)
    expect(draft.senses.map((s) => s.id)).toEqual([placeholderIds('id', 'bisa').senseId])
    expect(draft.relations).toHaveLength(1)
  })

  it('同詞族（選填）：解析成 family 關係，沒寫也照樣收', () => {
    const g = graph()
    const reply = JSON.stringify({ senses: [{ senseId: 's.rusa', family: ['perusaan', 'perusaan'] }] })
    const result = parseEnrichReply(reply, new Set(['s.rusa']))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.items[0].family).toEqual(['perusaan'])
    expect(enrichLinks(g, result.items[0], 'zh-Hant').map((l) => [l.kind, l.form])).toEqual([['family', 'perusaan']])
    expect(buildEnrichPrompt(g, { senseIds: ['s.rusa'], learnLang: 'id', systemLang: 'zh-Hant' })).toContain('family（同詞族，選填）')
  })
})

