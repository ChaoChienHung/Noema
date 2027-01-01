/**
 * 和人練的情境卡：一個場景、兩個角色、各自的目標。內建一批，沒有網路也能玩；也可以請 AI 出新的。
 * 三軌共用這一份 Prompt 與解析（Mode A 貼回、Mode B/C 走 /api/ai/scenes）。情境不寫進 Vault。
 */
import { z } from 'zod'
import type { ValidationIssue } from './exchange.ts'
import { defineMessages, messagesFor, type UiLang } from './i18n.ts'
import { languageName } from './languages.ts'
import { extractJson } from './questionBridge.ts'

const line = z.string().trim().min(1).max(400)
const roleSchema = z.object({ role: line, goal: line })
export const sceneSchema = z.object({ situation: line, a: roleSchema, b: roleSchema })
export type Scene = z.infer<typeof sceneSchema>

export const SCENE_COUNT = 5
export const SCENE_TOPIC_LIMIT = 500

export const sceneRequestSchema = z.object({
  learnLang: z.string().min(1),
  systemLang: z.string().min(1),
  topic: z.string().max(SCENE_TOPIC_LIMIT).optional(),
  words: z.array(z.string().max(200)).max(20),
})
export type SceneRequest = z.infer<typeof sceneRequestSchema>

const P = defineMessages({
  'zh-Hant': {
    intro: (learn: string) => `請出 ${SCENE_COUNT} 個情境，給兩個人面對面練習說「${learn}」。你只出情境，不參與對話。`,
    topic: (t: string) => `主題：${t}`,
    anyTopic: '主題：日常生活、旅遊、工作都可以，五個不要重複。',
    words: '情境要讓他們自然用得到這些詞：',
    rules: [
      '規則：',
      '1. 兩個人的目標要不同，最好互相衝突，或各自知道對方不知道的事，這樣才需要一直談下去。',
      '2. 目標要具體，談完能判斷有沒有達成；大約談三到五分鐘。',
      '3. 只寫場景、角色與目標，不要替他們寫台詞。',
      '4. 是一般人會遇到的狀況，不需要專業知識。',
    ],
    lang: (system: string) => `所有說明用「${system}」寫。`,
    output: '只輸出下面格式的 JSON，不要其他文字：',
    example: ['兩人在哪裡、發生什麼事', '第一個人是誰', '第一個人想達成什麼', '第二個人是誰', '第二個人想達成什麼'],
  },
  en: {
    intro: (learn: string) => `Write ${SCENE_COUNT} situations for two people to practise speaking ${learn} face to face. You only write the situations; you do not take part.`,
    topic: (t: string) => `Topic: ${t}`,
    anyTopic: 'Topic: everyday life, travel or work. Make all five different.',
    words: 'The situations should give them natural chances to use these words:',
    rules: [
      'Rules:',
      '1. Give the two people different goals, ideally in conflict, or let each know something the other does not, so they have to keep talking.',
      '2. Make each goal specific enough to tell whether it was reached. Aim for three to five minutes.',
      '3. Write only the situation, roles and goals. Do not write their lines.',
      '4. Use situations ordinary people meet; no expert knowledge needed.',
    ],
    lang: (system: string) => `Write every description in ${system}.`,
    output: 'Reply with JSON in exactly this format and nothing else:',
    example: ['Where they are and what is happening', 'Who the first person is', 'What the first person wants', 'Who the second person is', 'What the second person wants'],
  },
})

export function buildScenePrompt(req: SceneRequest, uiLang: UiLang = 'zh-Hant'): string {
  const t = messagesFor(P, uiLang)
  const [situation, aRole, aGoal, bRole, bGoal] = t.example
  return [
    t.intro(languageName(req.learnLang)),
    '',
    req.topic?.trim() ? t.topic(req.topic.trim()) : t.anyTopic,
    ...(req.words.length ? [t.words, ...req.words.map((w) => `- ${w}`)] : []),
    '',
    ...t.rules,
    '',
    t.lang(languageName(req.systemLang)),
    t.output,
    '```json',
    JSON.stringify({ scenes: [{ situation, a: { role: aRole, goal: aGoal }, b: { role: bRole, goal: bGoal } }] }, null, 2),
    '```',
  ].join('\n')
}

export type SceneReply = { ok: true; scenes: Scene[] } | { ok: false; issues: ValidationIssue[] }

/** 解析 AI 的回答；有幾個寫壞時留下好的，全部壞掉才算失敗 */
export function parseSceneReply(reply: string): SceneReply {
  let raw: unknown
  try {
    raw = JSON.parse(extractJson(reply))
  } catch (err) {
    return { ok: false, issues: [{ path: '', message: err instanceof Error ? err.message : String(err) }] }
  }
  const list = Array.isArray(raw) ? raw : (raw as { scenes?: unknown } | null)?.scenes
  if (!Array.isArray(list) || !list.length) return { ok: false, issues: [{ path: 'scenes', message: 'Required' }] }
  const results = list.map((item) => sceneSchema.safeParse(item))
  const scenes = results.flatMap((r) => (r.success ? [r.data] : []))
  if (scenes.length) return { ok: true, scenes }
  return {
    ok: false,
    issues: results.flatMap((r, i) => (r.success ? [] : r.error.issues.map((x) => ({ path: ['scenes', i, ...x.path].join('.'), message: x.message })))),
  }
}

/** 把想練的詞輪流分給兩個人 */
export function dealWords<T>(words: readonly T[]): { a: T[]; b: T[] } {
  return { a: words.filter((_, i) => i % 2 === 0), b: words.filter((_, i) => i % 2 === 1) }
}

/** [場景, A 是誰, A 的目標, B 是誰, B 的目標] */
type Row = readonly [string, string, string, string, string]
const toScene = ([situation, aRole, aGoal, bRole, bGoal]: Row): Scene => ({ situation, a: { role: aRole, goal: aGoal }, b: { role: bRole, goal: bGoal } })

const ROWS = defineMessages<readonly Row[]>({
  'zh-Hant': [
    ['在服飾店的櫃台。', '想退外套的客人', '穿過一次才發現太小，想拿回全額退款。', '店員', '店裡規定穿過的不能退，只能換尺寸或給折扣，想讓客人滿意地離開。'],
    ['兩個朋友在計畫四天的旅行。', '想放鬆的人', '只想待在海邊，每天最多一個行程。', '想到處看的人', '想每天去三個地方，而且預算比對方少一半。'],
    ['在餐廳，菜已經上桌。', '客人', '點的菜送錯了，而且再四十分鐘就要去趕車。', '服務生', '廚房很忙，重做要三十分鐘，想找到別的辦法。'],
    ['房東帶人看一間公寓。', '想租房子的人', '喜歡房子，但想降房租，還想養一隻貓。', '房東', '不想降價，擔心寵物弄壞地板，但也急著租出去。'],
    ['在飯店櫃台，晚上十一點。', '剛到的旅客', '訂了安靜的雙人房，很累，明天一早要開會。', '櫃台人員', '只剩一間靠馬路的單人房，想說服客人先住一晚。'],
    ['兩個同事在茶水間。', '想換班的人', '週六要參加朋友的婚禮，想請對方代班。', '被拜託的同事', '週六本來想休息，除非對方答應一個公平的交換條件。'],
    ['鄰居在走廊遇到。', '住樓下的人', '樓上每天半夜都有聲音，已經一週沒睡好。', '住樓上的人', '最近上夜班，只有半夜能做家事，不知道有吵到人。'],
    ['在二手市集的攤位。', '買家', '想買一台腳踏車，只帶了定價的六成。', '賣家', '知道煞車需要修理，想誠實說明，又不想降太多。'],
    ['在診所。', '病人', '咳了兩週，不想吃藥，下週還要出國。', '醫生', '想問清楚症狀，並說服病人先休息、再做一個檢查。'],
    ['兩個室友在廚房。', '愛乾淨的人', '想訂出打掃的分工，今天就開始。', '很忙的人', '覺得現在這樣就好，但願意多出錢或負責煮飯。'],
    ['在面試。', '應徵者', '很想要這份工作，但希望每週能在家上班兩天。', '面試官', '想了解對方的經驗，公司希望大家每天進辦公室。'],
    ['在車站，最後一班車剛開走。', '迷路的旅客', '今晚要到朋友家，手機沒電，身上現金不多。', '當地人', '知道兩種去法，一種便宜但慢、一種快但貴，想幫忙又趕著回家。'],
  ],
  en: [
    ['At the counter of a clothes shop.', 'A customer returning a jacket', 'You wore it once, found it too small, and want a full refund.', 'A shop assistant', 'Worn items cannot be refunded, only exchanged or discounted. You want the customer to leave happy.'],
    ['Two friends are planning a four-day trip.', 'The one who wants to relax', 'You want to stay by the sea and do one thing a day at most.', 'The one who wants to see everything', 'You want to visit three places a day, and your budget is half of your friend’s.'],
    ['In a restaurant; the food has just arrived.', 'A customer', 'You got the wrong dish, and you must leave for a train in forty minutes.', 'A waiter', 'The kitchen is busy and a new dish takes thirty minutes. Find another solution.'],
    ['A landlord is showing a flat.', 'Someone looking for a flat', 'You like it, but want lower rent and permission to keep a cat.', 'The landlord', 'You do not want to lower the rent and worry about the floor, but you need a tenant soon.'],
    ['At a hotel desk, eleven at night.', 'A guest who has just arrived', 'You booked a quiet double room. You are tired and have a meeting early tomorrow.', 'The receptionist', 'Only a single room facing the road is left. Persuade the guest to take it for one night.'],
    ['Two colleagues are in the office kitchen.', 'The one who wants to swap shifts', 'You have a friend’s wedding on Saturday and need someone to cover for you.', 'The colleague being asked', 'You planned to rest on Saturday, unless you are offered a fair exchange.'],
    ['Neighbours meet in the hallway.', 'The person living downstairs', 'There is noise from upstairs every night, and you have slept badly for a week.', 'The person living upstairs', 'You work late now and can only do housework at night. You did not know anyone could hear.'],
    ['At a second-hand market.', 'A buyer', 'You want a bicycle but brought only 60% of the price.', 'A seller', 'You know the brakes need repair. Be honest about it without dropping the price too much.'],
    ['At a clinic.', 'A patient', 'You have been coughing for two weeks, do not want medicine, and travel abroad next week.', 'A doctor', 'Find out the symptoms, and persuade the patient to rest and have one test.'],
    ['Two flatmates are in the kitchen.', 'The tidy one', 'You want to agree on a cleaning plan, starting today.', 'The busy one', 'You think things are fine, but would pay more or do the cooking.'],
    ['At a job interview.', 'The applicant', 'You really want the job, but hope to work from home two days a week.', 'The interviewer', 'Learn about the applicant’s experience. The company wants everyone in the office every day.'],
    ['At a station; the last train has just left.', 'A lost traveller', 'You must reach a friend’s home tonight. Your phone is dead and you have little cash.', 'A local', 'You know a cheap slow way and a fast expensive one. You want to help, but need to get home.'],
  ],
  id: [
    ['Di kasir toko pakaian.', 'Pelanggan yang mengembalikan jaket', 'Jaket sudah dipakai sekali dan ternyata kekecilan. Anda ingin uang kembali penuh.', 'Pegawai toko', 'Barang yang sudah dipakai hanya bisa ditukar atau diberi diskon. Buat pelanggan tetap puas.'],
    ['Dua teman merencanakan perjalanan empat hari.', 'Yang ingin bersantai', 'Anda ingin di pantai saja, paling banyak satu kegiatan sehari.', 'Yang ingin melihat semuanya', 'Anda ingin mengunjungi tiga tempat sehari, dan anggaran Anda setengah dari teman Anda.'],
    ['Di restoran, makanan baru saja datang.', 'Pelanggan', 'Pesanan salah, dan empat puluh menit lagi Anda harus mengejar kereta.', 'Pelayan', 'Dapur sibuk dan masakan baru perlu tiga puluh menit. Cari jalan keluar lain.'],
    ['Pemilik menunjukkan sebuah apartemen.', 'Calon penyewa', 'Anda suka tempatnya, tetapi ingin harga lebih murah dan boleh memelihara kucing.', 'Pemilik', 'Anda tidak ingin menurunkan harga dan khawatir lantai rusak, tetapi perlu segera mendapat penyewa.'],
    ['Di resepsionis hotel, pukul sebelas malam.', 'Tamu yang baru tiba', 'Anda memesan kamar ganda yang tenang. Anda lelah dan besok pagi ada rapat.', 'Resepsionis', 'Hanya tersisa satu kamar tunggal menghadap jalan. Bujuk tamu menginap semalam di sana.'],
    ['Dua rekan kerja di dapur kantor.', 'Yang ingin bertukar jadwal', 'Sabtu ada pernikahan teman dan Anda perlu pengganti.', 'Rekan yang dimintai tolong', 'Anda ingin istirahat hari Sabtu, kecuali ada tukaran yang adil.'],
    ['Tetangga bertemu di lorong.', 'Penghuni lantai bawah', 'Setiap malam ada suara dari atas, dan seminggu ini Anda kurang tidur.', 'Penghuni lantai atas', 'Anda sedang kerja malam dan hanya bisa membereskan rumah larut malam. Anda tidak tahu suaranya terdengar.'],
    ['Di pasar barang bekas.', 'Pembeli', 'Anda ingin membeli sepeda, tetapi hanya membawa 60% dari harganya.', 'Penjual', 'Anda tahu remnya perlu diperbaiki. Jujurlah tanpa menurunkan harga terlalu banyak.'],
    ['Di klinik.', 'Pasien', 'Anda batuk dua minggu, tidak mau minum obat, dan minggu depan ke luar negeri.', 'Dokter', 'Tanyakan gejalanya, lalu bujuk pasien untuk istirahat dan menjalani satu pemeriksaan.'],
    ['Dua teman serumah di dapur.', 'Yang suka rapi', 'Anda ingin membuat jadwal bersih-bersih mulai hari ini.', 'Yang sibuk', 'Menurut Anda keadaan sudah baik, tetapi Anda mau membayar lebih atau memasak.'],
    ['Di wawancara kerja.', 'Pelamar', 'Anda sangat ingin pekerjaan ini, tetapi berharap bisa bekerja dari rumah dua hari seminggu.', 'Pewawancara', 'Cari tahu pengalaman pelamar. Perusahaan ingin semua orang masuk kantor setiap hari.'],
    ['Di stasiun, kereta terakhir baru berangkat.', 'Pelancong yang tersesat', 'Malam ini Anda harus sampai di rumah teman. Ponsel mati dan uang tunai sedikit.', 'Warga setempat', 'Anda tahu cara murah tetapi lambat dan cara cepat tetapi mahal. Anda ingin membantu, tetapi harus segera pulang.'],
  ],
  ko: [
    ['옷 가게 계산대입니다.', '재킷을 환불하려는 손님', '한 번 입어 보니 작아서 전액 환불을 받고 싶습니다.', '점원', '입은 옷은 환불이 안 되고 교환이나 할인만 가능합니다. 손님이 만족하고 가게 하세요.'],
    ['두 친구가 나흘 동안의 여행을 계획합니다.', '쉬고 싶은 사람', '바닷가에 머물며 하루에 한 가지만 하고 싶습니다.', '많이 보고 싶은 사람', '하루에 세 곳을 가고 싶고, 예산은 친구의 절반입니다.'],
    ['식당에 음식이 막 나왔습니다.', '손님', '다른 음식이 나왔고 40분 뒤에 기차를 타러 가야 합니다.', '종업원', '주방이 바빠서 새로 만들면 30분이 걸립니다. 다른 방법을 찾으세요.'],
    ['집주인이 아파트를 보여 줍니다.', '집을 구하는 사람', '집은 마음에 들지만 월세를 낮추고 고양이도 키우고 싶습니다.', '집주인', '월세를 낮추기 싫고 바닥이 걱정되지만 빨리 세입자를 구해야 합니다.'],
    ['밤 11시, 호텔 프런트입니다.', '막 도착한 손님', '조용한 2인실을 예약했습니다. 피곤하고 내일 아침 일찍 회의가 있습니다.', '프런트 직원', '도로 쪽 1인실 하나만 남았습니다. 하룻밤만 묵도록 설득하세요.'],
    ['두 동료가 탕비실에 있습니다.', '근무를 바꾸고 싶은 사람', '토요일에 친구 결혼식이 있어 대신 일할 사람이 필요합니다.', '부탁받은 동료', '토요일에는 쉬려고 했지만 공평한 조건이라면 생각해 볼 수 있습니다.'],
    ['이웃이 복도에서 만났습니다.', '아래층 사람', '매일 밤 위층 소리 때문에 일주일 동안 잠을 못 잤습니다.', '위층 사람', '요즘 늦게까지 일해서 밤에만 집안일을 할 수 있습니다. 소리가 들리는 줄 몰랐습니다.'],
    ['중고 시장입니다.', '사는 사람', '자전거를 사고 싶지만 가격의 60%만 가져왔습니다.', '파는 사람', '브레이크를 고쳐야 한다는 것을 압니다. 솔직하게 말하되 너무 많이 깎아 주지는 마세요.'],
    ['병원입니다.', '환자', '2주째 기침을 하지만 약은 먹기 싫고 다음 주에 해외로 갑니다.', '의사', '증상을 자세히 묻고, 쉬면서 검사를 하나 받도록 설득하세요.'],
    ['두 룸메이트가 부엌에 있습니다.', '깔끔한 사람', '오늘부터 청소를 나누어 하기로 정하고 싶습니다.', '바쁜 사람', '지금도 괜찮다고 생각하지만 돈을 더 내거나 요리를 맡을 수 있습니다.'],
    ['면접 중입니다.', '지원자', '이 일을 꼭 하고 싶지만 일주일에 이틀은 집에서 일하고 싶습니다.', '면접관', '지원자의 경험을 알아보세요. 회사는 모두 매일 출근하기를 바랍니다.'],
    ['역에서 막차가 방금 떠났습니다.', '길을 잃은 여행자', '오늘 밤 친구 집에 가야 합니다. 휴대폰은 꺼졌고 현금도 적습니다.', '현지인', '싸지만 느린 방법과 빠르지만 비싼 방법을 압니다. 돕고 싶지만 집에 가야 합니다.'],
  ],
})

export const builtInScenes = (uiLang: UiLang): Scene[] => messagesFor(ROWS, uiLang).map(toScene)
