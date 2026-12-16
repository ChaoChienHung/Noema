import { languageName } from '../shared/languages.ts'

/** 放進中文句子裡的語言名稱：拉丁字母的名稱前後加空格（「用 Bahasa Indonesia 寫」），中文名稱不加。 */
export function langInText(code: string): string {
  const name = languageName(code)
  return /^\p{Script=Latin}/u.test(name) ? ` ${name} ` : name
}
