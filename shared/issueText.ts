/**
 * 錯誤與驗證訊息的英文版：伺服器、zod schema 與解析器的訊息只寫一份中文（單一來源），
 * 介面是英文時由前端在顯示前照這張表翻成英文（src/api.ts 的 ApiError、IssueList）。
 * 規則依序套用、可以組合（例：「第 3 題 · answer」的路徑）；表裡沒有的訊息原樣顯示。
 * 新增中文訊息時在這裡補一條英文；tests/issueText.test.ts 檢查 shared/、server/ 的訊息都有對應。
 */
import type { UiLang } from './i18n.ts'

type Rule = readonly [RegExp, string, string, string]

/** 完整訊息（整句比對，放前面） */
const RULES: readonly Rule[] = [
  // 路徑
  [/第 (\d+) 題/g, 'Question $1', "Soal $1", "문제 $1"],
  [/第 (\d+) 張/g, 'Card $1', "Kartu $1", "카드 $1"],
  [/第 (\d+) 個(?= ·|$)/g, 'Item $1', "Item $1", "항목 $1"],
  [/\(回答\)/g, '(reply)', "(jawaban)", "(응답)"],
  [/\(檔案\)/g, '(file)', "(berkas)", "(파일)"],
  // 解析 LLM 回答
  [/^是空的$/, 'is empty', "kosong", "비어 있습니다"],
  [/^不是合法的 JSON：/, 'Not valid JSON: ', "JSON tidak valid: ", "올바른 JSON이 아닙니다: "],
  [/^找不到卡片陣列（cards）$/, 'No cards array (cards) found', "Array kartu (cards) tidak ditemukan", "카드 배열(cards)을 찾을 수 없습니다"],
  [/^找不到詞義陣列（senses）$/, 'No meanings array (senses) found', "Array makna (senses) tidak ditemukan", "뜻 배열(senses)을 찾을 수 없습니다"],
  [/^找不到題目陣列（questions）$/, 'No questions array (questions) found', "Array soal (questions) tidak ditemukan", "문제 배열(questions)을 찾을 수 없습니다"],
  [/^沒有任何題目$/, 'No questions', "Tidak ada soal", "문제가 없습니다"],
  [/^這裡只接受題目；其他內容請到「匯入」$/, 'Only questions are accepted here; import other content under Exchange', "Hanya soal yang diterima di sini; impor konten lain melalui Impor / Ekspor", "여기서는 문제만 허용됩니다. 다른 콘텐츠는 가져오기에서 처리하세요"],
  [/^不是物件$/, 'is not an object', "bukan objek", "객체가 아닙니다"],
  [/^不是這次要補的詞義：(.+)$/, 'Not one of the requested meanings: $1', "Bukan makna yang diminta: $1", "요청한 뜻이 아닙니다: $1"],
  [/^缺少 senseId$/, 'Missing senseId', "senseId tidak ada", "senseId가 없습니다"],
  [/^缺少 definition$/, 'Missing definition', "definition tidak ada", "definition이 없습니다"],
  [/^回答裡沒有任何可以補的內容$/, 'The reply has nothing to fill in', "Jawaban tidak berisi apa pun untuk dilengkapi", "응답에 채울 내용이 없습니다"],
  // 資料格式（shared/model.ts、shared/exchange.ts）
  [/^ID 只能包含英數字、點、底線、連字號，且以英數字開頭（最多 128 字元）$/, 'IDs may contain only letters, digits, dots, underscores and hyphens, and must start with a letter or digit (up to 128 characters)', "ID hanya boleh berisi huruf, angka, titik, garis bawah, dan tanda hubung; harus diawali huruf atau angka (maksimal 128 karakter)", "ID에는 영문, 숫자, 점, 밑줄, 하이픈만 사용할 수 있으며 영문 또는 숫자로 시작해야 합니다 (최대 128자)"],
  [/^不在語言註冊表中的語言代碼$/, 'Language code not in the language registry', "Kode bahasa tidak terdaftar", "등록되지 않은 언어 코드입니다"],
  [/^關係不能指向自己$/, 'A relation cannot point to itself', "Hubungan tidak dapat menunjuk ke dirinya sendiri", "관계가 자기 자신을 가리킬 수 없습니다"],
  [/^至少要有一種語言的文字$/, 'Needs text in at least one language', "Harus ada teks dalam setidaknya satu bahasa", "하나 이상의 언어로 된 텍스트가 필요합니다"],
  [/^ID 重複：(.+)$/, 'Duplicate ID: $1', "ID duplikat: $1", "중복 ID: $1"],
  [/^找不到角色 (.+)$/, 'Character not found: $1', "Tokoh tidak ditemukan: $1", "등장인물을 찾을 수 없습니다: $1"],
  [/^選擇題至少要有兩個選項$/, 'Multiple choice needs at least two options', "Soal pilihan ganda memerlukan setidaknya dua pilihan", "객관식에는 최소 두 개의 선택지가 필요합니다"],
  [/^選擇題的答案必須是選項之一$/, 'The multiple-choice answer must be one of the options', "Jawaban pilihan ganda harus termasuk salah satu pilihan", "객관식 정답은 선택지 중 하나여야 합니다"],
  [/^多選題至少要有兩個選項$/, 'Select-all needs at least two options', "Soal pilihan jamak memerlukan setidaknya dua pilihan", "복수 선택 문제에는 최소 두 개의 선택지가 필요합니다"],
  [/^多選題的選項不能重複$/, 'Select-all options must be unique', "Pilihan tidak boleh duplikat", "복수 선택 문제의 선택지는 중복될 수 없습니다"],
  [/^多選題至少要有一個正確答案$/, 'Select-all needs at least one correct answer', "Soal pilihan jamak memerlukan setidaknya satu jawaban benar", "복수 선택 문제에는 정답이 하나 이상 필요합니다"],
  [/^多選題的每個答案都必須是選項之一$/, 'Every select-all answer must be one of the options', "Setiap jawaban harus termasuk dalam pilihan", "각 정답은 선택지 중 하나여야 합니다"],
  [/^改寫題必須有答案$/, 'A rewrite question needs an answer', "Soal penulisan ulang memerlukan jawaban", "문장 바꾸기 문제에는 정답이 필요합니다"],
  [/^填空題的題目至少要有一個 \{\{答案\}\} 空格$/, 'A fill-in-the-blank question needs at least one {{answer}} blank', "Soal isian memerlukan setidaknya satu bagian kosong {{answer}}", "빈칸 채우기 문제에는 {{answer}} 빈칸이 하나 이상 필요합니다"],
  [/^(\S+) 要指定 senseId$/, '$1 needs a senseId', "$1 memerlukan senseId", "$1에 senseId가 필요합니다"],
  [/^relation 要有 relation 欄位$/, 'relation needs a relation field', "relation memerlukan kolom relation", "relation에 relation 필드가 필요합니다"],
  [/^retype 要有 newType$/, 'retype needs newType', "retype memerlukan newType", "retype에 newType이 필요합니다"],
  [/^(\S+) 要指定 lang$/, '$1 needs lang', "$1 memerlukan lang", "$1에 lang이 필요합니다"],
  [/^(\S+) 要指定 index$/, '$1 needs index', "$1 memerlukan index", "$1에 index가 필요합니다"],
  [/^version (\S+) 的舊格式已不支援，只接受 version (\S+)$/, 'The old format of version $1 is no longer supported; only version $2 is accepted', "Format lama versi $1 tidak lagi didukung; hanya versi $2 diterima", "이전 버전 $1 형식은 지원되지 않으며 버전 $2만 허용됩니다"],
  [/^與 (\S+) 的識別鍵重複：(.+)$/, 'Same key as $1: $2', "Kunci sama dengan $1: $2", "$1과 같은 키: $2"],
  [/^找不到詞義 (\S+)$/, 'Meaning not found: $1', "Makna tidak ditemukan: $1", "뜻을 찾을 수 없습니다: $1"],
  [/^找不到詞 (\S+?)(，無法寫入)?$/, 'Word not found: $1', "Kata tidak ditemukan: $1", "단어를 찾을 수 없습니다: $1"],
  [/^詞 (\S+)（(.+)）沒有任何詞義，至少需要一個$/, 'Word $1 ($2) has no meanings; it needs at least one', "Kata $1 ($2) tidak memiliki makna; diperlukan setidaknya satu", "단어 $1 ($2)에 뜻이 없습니다. 하나 이상 필요합니다"],
  [/^(\S+) 只能連同一個語言的詞義（(.+)）$/, '$1 can only link meanings in the same language ($2)', "$1 hanya dapat menghubungkan makna dalam bahasa yang sama ($2)", "$1은(는) 같은 언어의 뜻만 연결할 수 있습니다 ($2)"],
  [/^與 (\S+) 重複：(\S+) 的 (.+) 已經存在$/, 'Duplicate of $1: $3 already exists in $2', "Duplikat $1: $3 sudah ada dalam $2", "$1과 중복: $2에 $3이 이미 있습니다"],
  [/^集 ID (\S+) 和其他故事重複$/, 'Episode ID $1 is used by another story', "ID episode $1 digunakan oleh cerita lain", "에피소드 ID $1이 다른 이야기에 사용 중입니다"],
  [/^找不到集 (\S+)$/, 'Episode not found: $1', "Episode tidak ditemukan: $1", "에피소드를 찾을 수 없습니다: $1"],
  [/^集 (\S+) 沒有 (\S+) 的課，不能放 \S+ 的練習$/, 'Episode $1 has no $2 lesson, so it cannot hold $2 exercises', "Episode $1 tidak memiliki pelajaran $2 sehingga tidak dapat memuat latihan $2", "에피소드 $1에 $2 수업이 없어 $2 연습을 추가할 수 없습니다"],
  [/^找不到文章 (\S+)$/, 'Passage not found: $1', "Bacaan tidak ditemukan: $1", "지문을 찾을 수 없습니다: $1"],
  // Vault 檔案（shared/vaultFiles.ts、server/vault.ts）
  [/^JSON 語法錯誤：/, 'JSON syntax error: ', "Kesalahan sintaks JSON: ", "JSON 구문 오류: "],
  [/^第 (\d+) 行：JSON 語法錯誤（(.+)）$/, 'Line $1: JSON syntax error ($2)', "Baris $1: kesalahan sintaks JSON ($2)", "$1행: JSON 구문 오류 ($2)"],
  [/^不是 Noema 認得的檔案位置$/, 'Not a file location Noema recognizes', "Lokasi berkas tidak dikenali Noema", "Noema가 인식하지 못하는 파일 위치입니다"],
  [/^語言資料夾 (\S+) 不在語言註冊表中$/, 'Language folder $1 is not in the language registry', "Folder bahasa $1 tidak terdaftar", "언어 폴더 $1이(가) 등록되지 않았습니다"],
  [/^檔名只能用英數字與 \. _ -$/, 'File names may use only letters, digits and . _ -', "Nama berkas hanya boleh berisi huruf, angka, dan . _ -", "파일 이름에는 영문, 숫자와 . _ -만 사용할 수 있습니다"],
  [/^Git 衝突標記（<<<<<<< \/ ======= \/ >>>>>>>）：合併時有衝突還沒解決$/, 'Git conflict markers (<<<<<<< / ======= / >>>>>>>): an unresolved merge conflict', "Penanda konflik Git (<<<<<<< / ======= / >>>>>>>): konflik penggabungan belum diselesaikan", "Git 충돌 표시 (<<<<<<< / ======= / >>>>>>>): 해결되지 않은 병합 충돌이 있습니다"],
  [/^檔名與 (\S+?)（(.+)）不一致$/, 'File name does not match $1 ($2)', "Nama berkas tidak cocok dengan $1 ($2)", "파일 이름이 $1 ($2)과 일치하지 않습니다"],
  [/^檔名與 (\S+) 不一致$/, 'File name does not match $1', "Nama berkas tidak cocok dengan $1", "파일 이름이 $1과 일치하지 않습니다"],
  [/^(\S+?)（(.+)）與資料夾不一致$/, '$1 ($2) does not match the folder', "$1 ($2) tidak cocok dengan folder", "$1 ($2)이(가) 폴더와 일치하지 않습니다"],
  [/^詞義的 lexemeId 必須是這個詞$/, "Meanings' lexemeId must be this word", "lexemeId makna harus menunjuk ke kata ini", "뜻의 lexemeId는 이 단어를 가리켜야 합니다"],
  [/^關係的 from 必須是這個詞的詞義$/, "Relations' from must be one of this word's meanings", "from hubungan harus menunjuk ke makna kata ini", "관계의 from은 이 단어의 뜻을 가리켜야 합니다"],
  [/^檔案裡有 Git 衝突標記：(.+)$/, 'Git conflict markers in file: $1', "Penanda konflik Git dalam berkas: $1", "파일에 Git 충돌 표시가 있습니다: $1"],
  [/^無法解析 JSON：(.+)$/, "Couldn't parse JSON: $1", "Tidak dapat mengurai JSON: $1", "JSON을 분석할 수 없습니다: $1"],
  [/^不合法的 ID：(.+)$/, 'Invalid ID: $1', "ID tidak valid: $1", "잘못된 ID: $1"],
  [/^複習紀錄第 (\d+) 行格式錯誤$/, 'Review log line $1 is malformed', "Baris $1 riwayat ulasan memiliki format salah", "복습 기록 $1행의 형식이 잘못되었습니다"],
  [/^(\S+) 不是支援的 Noema Vault 版本$/, '$1 is not a supported Noema Vault version', "$1 bukan versi Noema Vault yang didukung", "$1은(는) 지원되는 Noema Vault 버전이 아닙니다"],
  [/^不在語言註冊表中的語言資料夾：裡面的詞都沒有載入$/, 'Language folder not in the registry: none of its words were loaded', "Folder bahasa tidak terdaftar: kata di dalamnya tidak dimuat", "등록되지 않은 언어 폴더: 단어를 불러오지 않았습니다"],
  [/^不在語言註冊表中的語言資料夾：裡面的字母與音標都沒有載入$/, 'Language folder not in the registry: none of its letters and sounds were loaded', "Folder bahasa tidak terdaftar: huruf dan bunyi di dalamnya tidak dimuat", "등록되지 않은 언어 폴더: 문자와 발음을 불러오지 않았습니다"],
  [/^要寫入的檔案在「待修正」區，修好之前不能覆蓋$/, 'The file to write is in “To fix”; it cannot be overwritten until fixed', "Berkas berada di Perlu diperbaiki dan tidak dapat ditimpa sebelum diperbaiki", "파일이 수정 필요 영역에 있어 수정 전에는 덮어쓸 수 없습니다"],
  [/^這個檔在待修正區$/, 'This file is in “To fix”', "Berkas ini berada di Perlu diperbaiki", "이 파일은 수정 필요 영역에 있습니다"],
  [/^找不到詞義 (\S+)，無法寫入關係$/, 'Meaning not found: $1; cannot write the relation', "Makna tidak ditemukan: $1; hubungan tidak dapat disimpan", "뜻을 찾을 수 없어 관계를 저장할 수 없습니다: $1"],
  [/^待修正區沒有這個檔：(.+)$/, 'No such file in “To fix”: $1', "Berkas tidak ada di Perlu diperbaiki: $1", "수정 필요 영역에서 파일을 찾을 수 없습니다: $1"],
  [/^進度檔格式錯誤$/, 'The progress file is malformed', "Format berkas progres salah", "진도 파일의 형식이 잘못되었습니다"],
  [/^練習紀錄檔格式錯誤$/, 'The practice log file is malformed', "Format catatan latihan salah", "연습 기록 파일의 형식이 잘못되었습니다"],
  // AI 端點（server/ai.ts）
  [/^連不到 AI 端點，請確認 NOEMA_AI_BASE_URL$/, "Can't reach the AI endpoint; check NOEMA_AI_BASE_URL", "Tidak dapat terhubung ke endpoint AI; periksa NOEMA_AI_BASE_URL", "AI 엔드포인트에 연결할 수 없습니다. NOEMA_AI_BASE_URL을 확인하세요"],
  [/（額度用完或請求太頻繁，可以改用「產生 Prompt」）/, ' (quota used up or too many requests; use “Copy prompt” instead)', " (kuota habis atau terlalu banyak permintaan; gunakan Salin prompt)", " (할당량을 초과했거나 요청이 너무 많습니다. 프롬프트 복사를 사용하세요)"],
  [/^AI 端點回傳 HTTP (\d+)/, 'The AI endpoint returned HTTP $1', "Endpoint AI mengembalikan HTTP $1", "AI 엔드포인트가 HTTP $1을 반환했습니다"],
  [/^AI 端點沒有回傳文字$/, 'The AI endpoint returned no text', "Endpoint AI tidak mengembalikan teks", "AI 엔드포인트가 텍스트를 반환하지 않았습니다"],
  // 套用檢查建議（shared/applyFinding.ts）
  [/^這筆建議要自己修改$/, 'This suggestion needs a manual edit', "Saran ini perlu diedit secara manual", "이 제안은 직접 수정해야 합니다"],
  [/^找不到意思 (\S+)，可能已經刪掉$/, 'Meaning $1 not found; it may have been deleted', "Makna $1 tidak ditemukan; mungkin telah dihapus", "뜻 $1을(를) 찾을 수 없습니다. 삭제되었을 수 있습니다"],
  [/^找不到意思 (\S+) 的詞$/, 'Word of meaning $1 not found', "Kata untuk makna $1 tidak ditemukan", "뜻 $1의 단어를 찾을 수 없습니다"],
  [/^第 (\d+) 個例句不存在，可能已經改過$/, 'Example $1 does not exist; it may have changed', "Contoh $1 tidak ada; mungkin telah diubah", "예문 $1이(가) 없습니다. 변경되었을 수 있습니다"],
  [/^這條關係已經有了$/, 'This relation already exists', "Hubungan ini sudah ada", "이 관계가 이미 있습니다"],
  [/^找不到另一端的意思 (\S+)$/, 'Meaning at the other end not found: $1', "Makna di ujung lain tidak ditemukan: $1", "반대쪽 뜻을 찾을 수 없습니다: $1"],
  [/^這條關係已經不在了$/, 'This relation no longer exists', "Hubungan ini sudah tidak ada", "이 관계가 더 이상 없습니다"],
]

/** 翻譯一段錯誤訊息或路徑；中文介面原樣回傳 */
export function localizeText(text: string, lang: UiLang | string): string {
  if (lang.toLowerCase().startsWith('zh')) return text
  // 中文冒號在英文裡換成 ': '（訊息之間或結尾的原文細節）
  const key = lang.toLowerCase().split('-')[0]
  const index = key === 'id' ? 2 : key === 'ko' ? 3 : 1
  return RULES.reduce((out, rule) => out.replace(rule[0], rule[index]), text).replace(/：/g, ': ')
}

export function localizeIssues<T extends { path: string; message: string }>(issues: readonly T[], lang: UiLang | string): T[] {
  return issues.map((i) => ({ ...i, path: localizeText(i.path, lang), message: localizeText(i.message, lang) }))
}
