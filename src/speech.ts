import { speechLang } from '../shared/languages.ts'

/** 瀏覽器內建語音合成（Web Speech API），離線可用、不需要 API Key。 */
export function canSpeak(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window
}

export function speak(text: string, lang: string): void {
  if (!canSpeak()) return
  window.speechSynthesis.cancel()
  const utterance = new SpeechSynthesisUtterance(text)
  utterance.lang = speechLang(lang)
  utterance.rate = 0.85
  window.speechSynthesis.speak(utterance)
}
