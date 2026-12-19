/**
 * 漢語拼音轉注音（作者決定，2026-12-19：繁體中文的讀音用注音，漢語拼音留給簡體中文）。
 * 只處理標聲調的拼音（āi dào）；一個音節轉不了就整串回傳 undefined，不猜。
 */

const INITIALS: readonly [string, string][] = [
  ['zh', 'ㄓ'], ['ch', 'ㄔ'], ['sh', 'ㄕ'],
  ['b', 'ㄅ'], ['p', 'ㄆ'], ['m', 'ㄇ'], ['f', 'ㄈ'], ['d', 'ㄉ'], ['t', 'ㄊ'], ['n', 'ㄋ'], ['l', 'ㄌ'],
  ['g', 'ㄍ'], ['k', 'ㄎ'], ['h', 'ㄏ'], ['j', 'ㄐ'], ['q', 'ㄑ'], ['x', 'ㄒ'], ['r', 'ㄖ'], ['z', 'ㄗ'], ['c', 'ㄘ'], ['s', 'ㄙ'],
]

const FINALS: Readonly<Record<string, string>> = {
  a: 'ㄚ', o: 'ㄛ', e: 'ㄜ', ê: 'ㄝ', ai: 'ㄞ', ei: 'ㄟ', ao: 'ㄠ', ou: 'ㄡ', an: 'ㄢ', en: 'ㄣ', ang: 'ㄤ', eng: 'ㄥ', er: 'ㄦ', ong: 'ㄨㄥ',
  i: 'ㄧ', ia: 'ㄧㄚ', ie: 'ㄧㄝ', iao: 'ㄧㄠ', iu: 'ㄧㄡ', iou: 'ㄧㄡ', ian: 'ㄧㄢ', in: 'ㄧㄣ', iang: 'ㄧㄤ', ing: 'ㄧㄥ', iong: 'ㄩㄥ',
  u: 'ㄨ', ua: 'ㄨㄚ', uo: 'ㄨㄛ', uai: 'ㄨㄞ', ui: 'ㄨㄟ', uei: 'ㄨㄟ', uan: 'ㄨㄢ', un: 'ㄨㄣ', uen: 'ㄨㄣ', uang: 'ㄨㄤ', ueng: 'ㄨㄥ',
  ü: 'ㄩ', üe: 'ㄩㄝ', üan: 'ㄩㄢ', ün: 'ㄩㄣ',
}

/** 零聲母的 y／w 寫法還原成韻母 */
const ZERO_INITIAL: Readonly<Record<string, string>> = {
  yi: 'i', ya: 'ia', ye: 'ie', yao: 'iao', you: 'iou', yan: 'ian', yin: 'in', yang: 'iang', ying: 'ing', yong: 'iong',
  yu: 'ü', yue: 'üe', yuan: 'üan', yun: 'ün',
  wu: 'u', wa: 'ua', wo: 'uo', wai: 'uai', wei: 'uei', wan: 'uan', wen: 'uen', wang: 'uang', weng: 'ueng',
}

const TONED: Record<string, [string, number]> = {}
for (const [base, marks] of Object.entries({ a: 'āáǎà', e: 'ēéěè', i: 'īíǐì', o: 'ōóǒò', u: 'ūúǔù', ü: 'ǖǘǚǜ' })) {
  ;[...marks].forEach((ch, i) => (TONED[ch] = [base, i + 1]))
}
const TONE_MARKS = ['', '', 'ˊ', 'ˇ', 'ˋ']

/** 一個音節：回傳注音，轉不了回傳 undefined */
export function syllableToZhuyin(syllable: string): string | undefined {
  let tone = 0
  let plain = ''
  for (const ch of syllable.normalize('NFC').toLowerCase()) {
    const hit = TONED[ch]
    if (hit) {
      if (tone) return undefined
      plain += hit[0]
      tone = hit[1]
    } else plain += ch === 'v' ? 'ü' : ch
  }
  if (!/^[a-zêü]+$/.test(plain)) return undefined
  const body = (p: string): string | undefined => {
    if (ZERO_INITIAL[p]) return FINALS[ZERO_INITIAL[p]]
    const initial = INITIALS.find(([i]) => p.startsWith(i) && p.length > i.length)
    if (!initial) return FINALS[p]
    let rest = p.slice(initial[0].length)
    // zhi chi shi ri zi ci si：只寫聲母
    if (rest === 'i' && /^(zh|ch|sh|r|z|c|s)$/.test(initial[0])) return initial[1]
    // j q x 後面的 u 是 ü
    if (/^[jqx]$/.test(initial[0]) && rest.startsWith('u')) rest = 'ü' + rest.slice(1)
    const final = FINALS[rest]
    return final && initial[1] + final
  }
  let zhuyin = body(plain)
  // 兒化：nǎr → ㄋㄚˇㄦ
  let erhua = ''
  if (!zhuyin && plain.length > 2 && plain.endsWith('r')) {
    zhuyin = body(plain.slice(0, -1))
    erhua = 'ㄦ'
  }
  if (!zhuyin) return undefined
  return tone === 0 ? `˙${zhuyin}${erhua}` : `${zhuyin}${TONE_MARKS[tone]}${erhua}`
}

/** 整串拼音（音節用空白分隔）轉注音；已經是注音就原樣回傳，有任何一個音節轉不了就回傳 undefined。 */
export function pinyinToZhuyin(text: string): string | undefined {
  const trimmed = text.trim()
  if (/^[\u3100-\u312Fˊˇˋ˙\s]+$/.test(trimmed)) return trimmed
  const out: string[] = []
  for (const syllable of trimmed.split(/[\s'’]+/).filter(Boolean)) {
    const z = syllableToZhuyin(syllable)
    if (!z) return undefined
    out.push(z)
  }
  return out.length ? out.join(' ') : undefined
}
