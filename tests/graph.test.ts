import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import { parseExchangeFile } from '../shared/exchange.ts'
import { ContentGraph, noteIn, pickBalancedNeighbors, relationAllowed, withNoteIn, type Neighbor, type WordSense } from '../shared/graph.ts'

const parsed = parseExchangeFile(JSON.parse(await readFile('tests/fixtures/sample-food.json', 'utf8')))
if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues))
const graph = new ContentGraph(parsed.value)
const ids = (xs: WordSense[]) => xs.map((x) => x.sense.id).sort()
const forms = (xs: WordSense[]) => xs.map((x) => x.lexeme.form).sort()

describe('ContentGraph（以詞義為中心的局部視圖）', () => {
  it('一詞多義是同一個詞底下的多個詞義，各自有編號', () => {
    expect(graph.sensesOf('lex.en.rice').map((s) => s.id)).toEqual(['sense.en.rice.grain', 'sense.en.rice.cooked', 'sense.en.rice.plant'])
    expect(graph.senseNumber('sense.en.rice.cooked')).toBe(2)
    expect(graph.senseNumber('sense.en.meal')).toBeUndefined()
  })

  it('同義詞：同語言的 synonym；翻譯：跨語言的 synonym', () => {
    expect(forms(graph.synonyms('sense.en.big'))).toEqual(['large'])
    expect(forms(graph.synonyms('sense.zh.mi'))).toEqual([])
    expect(forms(graph.translations('sense.zh.fan.cooked'))).toEqual(['nasi', 'rice', '밥'])
    expect(forms(graph.translations('sense.zh.fan.cooked', 'id'))).toEqual(['nasi'])
  })

  it('關係連在詞義上：同形不同義的詞不會混在一起', () => {
    // 「飯」（煮熟的飯）的翻譯是 rice 的那一個詞義，不是 rice 的其他意思
    expect(ids(graph.translations('sense.zh.fan.cooked', 'en'))).toEqual(['sense.en.rice.cooked'])
    expect(ids(graph.translations('sense.zh.fan.meal', 'en'))).toEqual(['sense.en.meal'])
    expect(graph.translations('sense.en.rice.grain', 'zh-Hant').map((w) => w.lexeme.form)).toEqual(['米'])
  })

  it('關係雙向成立：存一筆，兩邊都看得到', () => {
    expect(forms(graph.antonyms('sense.zh.da'))).toEqual(['小'])
    expect(forms(graph.antonyms('sense.zh.xiao'))).toEqual(['大'])
    expect(forms(graph.antonyms('sense.en.small'))).toEqual(['big', 'large'])
    expect(graph.hasRelation('sense.en.large', 'antonym', 'sense.en.small')).toBe(true)
  })

  it('關係不遞移；推薦只走一層、不含已連上的與自己', () => {
    const content = structuredClone(parsed.value)
    // light①（輕）↔ heavy、light②（亮）↔ dark、heavy ↔ weighty（同義）
    content.lexemes.push(
      ...['light', 'heavy', 'dark', 'weighty', 'bright'].map((form) => ({
        id: `lex.en.${form}`,
        lang: 'en',
        form,
        tags: [],
        createdAt: '2026-12-15T00:00:00.000Z',
        updatedAt: '2026-12-15T00:00:00.000Z',
      })),
    )
    const sense = (id: string, lexemeId: string) => ({ id, lexemeId, examples: [], tags: [], source: 'manual' as const })
    content.senses.push(
      sense('s.light.weight', 'lex.en.light'),
      sense('s.light.bright', 'lex.en.light'),
      sense('s.heavy', 'lex.en.heavy'),
      sense('s.dark', 'lex.en.dark'),
      sense('s.weighty', 'lex.en.weighty'),
      sense('s.bright', 'lex.en.bright'),
    )
    content.relations.push(
      { from: 's.heavy', type: 'antonym', to: 's.light.weight' },
      { from: 's.dark', type: 'antonym', to: 's.light.bright' },
      { from: 's.bright', type: 'synonym', to: 's.light.bright' },
      { from: 's.heavy', type: 'synonym', to: 's.weighty' },
    )
    const g = new ContentGraph(content)
    // 從 heavy 只走到「輕」的那個 light，不會串到 bright
    expect(ids(g.antonyms('s.heavy'))).toEqual(['s.light.weight'])
    expect(g.recommend('s.heavy', 'synonym')).toEqual([])
    // 反義詞推薦：反義詞的同義詞、同義詞的反義詞
    expect(ids(g.recommend('s.weighty', 'antonym'))).toEqual(['s.light.weight'])
    expect(ids(g.recommend('s.dark', 'antonym'))).toEqual(['s.bright'])
    expect(g.recommend('s.heavy', 'antonym')).toEqual([])
    // 不遞移：dark 的反義詞不會自動包含 bright
    expect(ids(g.antonyms('s.dark'))).toEqual(['s.light.bright'])
  })

  it('推薦按證據排序：中間詞兩個以上時只列兩條路以上的，最多 5 個，不推薦容易混淆', () => {
    const content = structuredClone(parsed.value)
    const words = ['prevent', 'avert', 'forestall', 'preempt', 'stop', 'attempt', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'solo']
    content.lexemes.push(
      ...words.map((form) => ({ id: `lex.en.${form}`, lang: 'en', form, tags: [], createdAt: '2026-12-15T00:00:00.000Z', updatedAt: '2026-12-15T00:00:00.000Z' })),
    )
    content.senses.push(...words.map((form) => ({ id: `s.${form}`, lexemeId: `lex.en.${form}`, examples: [], tags: [], source: 'manual' as const })))
    const syn = (a: string, b: string) => ({ from: `s.${a}`, type: 'synonym' as const, to: `s.${b}` })
    content.relations.push(
      syn('prevent', 'avert'),
      syn('prevent', 'forestall'),
      syn('prevent', 'preempt'),
      // stop：avert、forestall 兩條路都走得到；其他只有一條路
      syn('avert', 'stop'),
      syn('forestall', 'stop'),
      syn('preempt', 'a1'),
      { from: 's.preempt', type: 'contrast', to: 's.attempt' },
    )
    const g = new ContentGraph(content)
    expect(ids(g.recommend('s.prevent', 'synonym'))).toEqual(['s.stop'])
    // 同義詞的容易混淆（拼法像）不會傳下去
    expect(g.recommend('s.prevent', 'contrast')).toEqual([])
    // 只有一個中間詞時，一條路也列；最多 5 個，同分照寫法
    // （solo 只連 a1；a1 另有 preempt 與 a2–a6 共 6 個候選）
    content.relations.push(syn('solo', 'a1'), ...['a2', 'a3', 'a4', 'a5', 'a6'].map((x) => syn('a1', x)))
    const g2 = new ContentGraph(content)
    expect(g2.recommend('s.solo', 'synonym').map((w) => w.lexeme.form)).toEqual(['a2', 'a3', 'a4', 'a5', 'a6'])
  })

  it('翻譯推薦：同義詞的翻譯、翻譯的同義詞', () => {
    // 拿掉 large 的翻譯後，從它的同義詞 big 推薦回來
    const content = structuredClone(parsed.value)
    content.relations = content.relations.filter((r) => !(r.type === 'synonym' && [r.from, r.to].includes('sense.en.large') && [r.from, r.to].some((x) => !x.startsWith('sense.en.'))))
    const g = new ContentGraph(content)
    expect(g.translations('sense.en.large')).toEqual([])
    expect(forms(g.recommend('sense.en.large', 'translation', 'zh-Hant'))).toEqual(['大'])
    expect(forms(graph.recommend('sense.en.large', 'translation', 'zh-Hant'))).toEqual([])
  })

  it('關係能連哪些語言：翻譯跨語言，其他同語言', () => {
    expect(relationAllowed('translation', 'en', 'zh-Hant')).toBe(true)
    expect(relationAllowed('translation', 'en', 'en')).toBe(false)
    expect(relationAllowed('antonym', 'en', 'en')).toBe(true)
    expect(relationAllowed('synonym', 'en', 'id')).toBe(false)
  })

  it('單字卡缺什麼：要有用系統語言寫的定義；翻譯是選填', () => {
    expect(graph.missing('sense.en.rice.cooked', 'en')).toEqual(['definition'])

    const content = structuredClone(parsed.value)
    const sense = content.senses.find((s) => s.id === 'sense.en.rice.cooked')!
    sense.definition = 'rice that has been cooked'
    // 拿掉中文的翻譯也不會鎖：翻譯不影響鎖定，只是待填
    content.relations = content.relations.filter((r) => ![r.from, r.to].includes('sense.zh.fan.cooked'))
    const g = new ContentGraph(content)
    expect(g.missing('sense.en.rice.cooked', 'en')).toEqual([])
    expect(g.needsTranslation('sense.en.rice.cooked', 'en')).toBe(false)
    expect(g.needsTranslation('sense.en.rice.cooked', 'zh-Hant')).toBe(true)
    // 系統語言是中文時，英文的定義不算：要有中文寫的定義
    expect(g.missing('sense.en.rice.cooked', 'zh-Hant')).toEqual(['definition'])
    sense.definitionTranslations = { 'zh-Hant': '煮熟的米' }
    expect(new ContentGraph(content).missing('sense.en.rice.cooked', 'zh-Hant')).toEqual([])
  })

  it('某語言的單字卡：一個詞義一張', () => {
    expect(graph.words('en').length).toBe(8)
    expect(graph.words('xx')).toEqual([])
  })

  it('依寫法找詞：不分大小寫，限定語言', () => {
    expect(graph.lexemesByForm('zh-Hant', ' 飯 ').map((l) => l.id)).toEqual(['lex.zh.fan'])
    expect(graph.lexemesByForm('en', 'RICE').map((l) => l.id)).toEqual(['lex.en.rice'])
    expect(graph.lexemesByForm('id', '飯')).toEqual([])
  })
})

describe('用法說明分語言', () => {
  const now = '2026-12-16T00:00:00.000Z'
  const lexeme = { id: 'l.id', lang: 'id', form: 'rusa', tags: [], createdAt: now, updatedAt: now }
  const sense = { id: 's.id', lexemeId: 'l.id', note: 'Kata umum.', noteTranslations: { 'zh-Hant': '常用詞' }, examples: [], tags: [], source: 'manual' as const }

  it('只取系統語言那一份；和詞同語言時是 note', () => {
    expect(noteIn({ lexeme, sense }, 'zh-Hant')).toBe('常用詞')
    expect(noteIn({ lexeme, sense }, 'id')).toBe('Kata umum.')
    expect(noteIn({ lexeme, sense }, 'en')).toBeUndefined()
  })

  it('寫回只改那個語言的版本，空白就拿掉', () => {
    expect(withNoteIn({ lexeme, sense }, 'en', 'common').noteTranslations).toEqual({ 'zh-Hant': '常用詞', en: 'common' })
    const cleared = withNoteIn({ lexeme, sense }, 'zh-Hant', ' ')
    expect(cleared.noteTranslations).toBeUndefined()
    expect(cleared.note).toBe('Kata umum.')
    expect(withNoteIn({ lexeme, sense }, 'id', '').note).toBeUndefined()
  })

  it('已在同義或反義出現的詞義，不再重複列在容易混淆（contrast）', () => {
    const content = structuredClone(parsed.value)
    // sense.en.big 與 sense.en.large 已經是 synonym，再加一條 contrast 也不該重複出現
    content.relations.push({ from: 'sense.en.big', to: 'sense.en.large', type: 'contrast' })
    const g = new ContentGraph(content)
    expect(forms(g.synonyms('sense.en.big'))).toContain('large')
    expect(forms(g.related('sense.en.big', 'contrast'))).not.toContain('large')
  })

  it('pickBalancedNeighbors 超過上限時依關係類別輪流抽樣，不會整類被截斷', () => {
    const fake = (kind: Neighbor['kind'], id: string): Neighbor => ({
      kind,
      lexeme: { id: `l.${id}`, lang: 'en', form: id, tags: [], createdAt: '', updatedAt: '' },
      sense: { id: `s.${id}`, lexemeId: `l.${id}`, examples: [], tags: [], source: 'manual' },
      relation: { from: 'center', to: `s.${id}`, type: kind === 'translation' ? 'synonym' : kind },
    })
    const all: Neighbor[] = [
      ...Array.from({ length: 10 }, (_, i) => fake('synonym', `syn${i}`)),
      ...Array.from({ length: 10 }, (_, i) => fake('translation', `tr${i}`)),
      fake('antonym', 'ant0'),
      fake('contrast', 'con0'),
    ]
    const picked = pickBalancedNeighbors(all, 6)
    expect(picked).toHaveLength(6)
    expect(picked.some((n) => n.kind === 'antonym')).toBe(true)
    expect(picked.some((n) => n.kind === 'contrast')).toBe(true)
    expect(picked.filter((n) => n.kind === 'synonym')).toHaveLength(2)
    expect(picked.filter((n) => n.kind === 'translation')).toHaveLength(2)
  })

  it('lexemeLinkCount 計算關係與關聯題目文章數，無連結的孤立詞為 0', () => {
    const content = structuredClone(parsed.value)
    content.lexemes.push({
      id: 'lex.en.orphan',
      lang: 'en',
      form: 'orphan',
      tags: [],
      createdAt: '2026-12-17T00:00:00.000Z',
      updatedAt: '2026-12-17T00:00:00.000Z',
    })
    content.senses.push({ id: 'sense.en.orphan', lexemeId: 'lex.en.orphan', tags: [], examples: [], source: 'manual' })
    const g = new ContentGraph(content)
    expect(g.lexemeLinkCount('lex.en.orphan')).toBe(0)
    expect(g.lexemeLinkCount('lex.en.big')).toBeGreaterThan(0)
  })
})
