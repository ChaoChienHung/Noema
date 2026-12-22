import type { PartOfSpeech, Sense } from '../shared/model.ts'
import { defineMessages } from '../shared/i18n.ts'

/** 詞性在畫面上的名稱（詞義上的選填欄位，見 shared/model.ts 的 PARTS_OF_SPEECH） */
export const PART_OF_SPEECH_LABELS = defineMessages<Record<PartOfSpeech, string>>({
  'zh-Hant': {
    noun: '名詞',
    verb: '動詞',
    adjective: '形容詞',
    adverb: '副詞',
    pronoun: '代名詞',
    preposition: '介系詞',
    conjunction: '連接詞',
    interjection: '感嘆詞',
    numeral: '數詞',
    classifier: '量詞',
    particle: '助詞',
    idiom: '成語／慣用語',
  },
  en: {
    noun: 'noun',
    verb: 'verb',
    adjective: 'adjective',
    adverb: 'adverb',
    pronoun: 'pronoun',
    preposition: 'preposition',
    conjunction: 'conjunction',
    interjection: 'interjection',
    numeral: 'numeral',
    classifier: 'classifier',
    particle: 'particle',
    idiom: 'idiom',
  },
  id: { noun: 'kata benda', verb: 'kata kerja', adjective: 'kata sifat', adverb: 'kata keterangan', pronoun: 'kata ganti', preposition: 'kata depan', conjunction: 'kata hubung', interjection: 'kata seru', numeral: 'kata bilangan', classifier: 'kata penggolong', particle: 'partikel', idiom: 'idiom' },
  ko: { noun: '명사', verb: '동사', adjective: '형용사', adverb: '부사', pronoun: '대명사', preposition: '전치사', conjunction: '접속사', interjection: '감탄사', numeral: '수사', classifier: '분류사', particle: '조사', idiom: '관용구' },
})

/** 語體（正式程度，詞義上的選填欄位，見 shared/model.ts 的 REGISTERS） */
export const REGISTER_LABELS = defineMessages<Record<NonNullable<Sense['register']>, string>>({
  'zh-Hant': { formal: '正式', neutral: '中性', informal: '口語' },
  en: { formal: 'formal', neutral: 'neutral', informal: 'informal' },
  id: { formal: 'formal', neutral: 'netral', informal: 'informal' },
  ko: { formal: '격식체', neutral: '중립', informal: '비격식체' },
})
