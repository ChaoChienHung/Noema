/**
 * FSRS-5 記憶模型（Free Spaced Repetition Scheduler）。純函式，不碰儲存與日期。
 * 公式、預設參數與四捨五入規則見 docs/specs/fsrs-spec.md；Mentorion 有一份照同一份規格寫的 Python 版，
 * 兩邊用 tests/fixtures/fsrs-vectors.json 核對結果。
 */

/** 四個評分：忘了、困難、記得、簡單 */
export type Grade = 1 | 2 | 3 | 4
export const GRADES: readonly Grade[] = [1, 2, 3, 4]

/** FSRS-5 預設權重（官方用大量複習紀錄訓練的結果） */
export const DEFAULT_WEIGHTS: readonly number[] = [
  0.40255, 1.18385, 3.173, 15.69105, 7.1949, 0.5345, 1.4604, 0.0046, 1.54575, 0.1192, 1.01925, 1.9395, 0.11,
  0.29605, 2.2698, 0.2315, 2.9898, 0.51655, 0.6621,
]
/** 排程時希望還記得的機率 */
export const DESIRED_RETENTION = 0.9
/** 最長間隔（天）：到了就固定在這裡繼續輪替，不會畢業 */
export const MAX_INTERVAL_DAYS = 180

const DECAY = -0.5
const FACTOR = 19 / 81 // 0.9^(1/DECAY) - 1：讓 S 天後的記得機率剛好是 90%
const MIN_STABILITY = 0.01

/** 記憶狀態：穩定度（天，大約能記住多久）與難度（1–10） */
export interface Memory {
  stability: number
  difficulty: number
}

/** 存檔前統一四捨五入到小數 4 位，兩種語言的結果才會一致、檔案也穩定 */
export const round4 = (x: number): number => Math.round(x * 10_000) / 10_000
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))
const clampDifficulty = (d: number) => clamp(d, 1, 10)

/** 經過 elapsedDays 天後還記得的機率 */
export function retrievability(elapsedDays: number, stability: number): number {
  return (1 + (FACTOR * Math.max(0, elapsedDays)) / stability) ** DECAY
}

function initDifficulty(grade: Grade, w: readonly number[]): number {
  return w[4] - Math.exp(w[5] * (grade - 1)) + 1
}

/** 第一次評分後的記憶狀態 */
export function initMemory(grade: Grade, w: readonly number[] = DEFAULT_WEIGHTS): Memory {
  return {
    stability: round4(Math.max(MIN_STABILITY, w[grade - 1])),
    difficulty: round4(clampDifficulty(initDifficulty(grade, w))),
  }
}

/**
 * 複習一次後的記憶狀態。elapsedDays 是距離上次複習的天數（日曆天）；同一天（< 1）用短期公式。
 */
export function nextMemory(memory: Memory, elapsedDays: number, grade: Grade, w: readonly number[] = DEFAULT_WEIGHTS): Memory {
  const { stability: s, difficulty: d } = memory
  // 難度：往評分方向移動，越接近 10 移得越少，再往「簡單」的初始難度回歸一點
  const linear = d - w[6] * (grade - 3) * ((10 - d) / 9)
  const difficulty = clampDifficulty(w[7] * initDifficulty(4, w) + (1 - w[7]) * linear)

  let stability: number
  if (elapsedDays < 1) {
    stability = s * Math.exp(w[17] * (grade - 3 + w[18]))
  } else {
    const r = retrievability(elapsedDays, s)
    if (grade === 1) {
      const forget = w[11] * d ** -w[12] * ((s + 1) ** w[13] - 1) * Math.exp(w[14] * (1 - r))
      stability = Math.min(forget, s)
    } else {
      const hard = grade === 2 ? w[15] : 1
      const easy = grade === 4 ? w[16] : 1
      stability = s * (1 + Math.exp(w[8]) * (11 - d) * s ** -w[9] * (Math.exp(w[10] * (1 - r)) - 1) * hard * easy)
    }
  }
  return { stability: round4(Math.max(MIN_STABILITY, stability)), difficulty: round4(difficulty) }
}

/** 穩定度 → 下次間隔（整天，1 到最長間隔）。四捨五入用 floor(x + 0.5)，兩種語言一致。 */
export function intervalDays(
  stability: number,
  retention: number = DESIRED_RETENTION,
  maxInterval: number = MAX_INTERVAL_DAYS,
): number {
  const raw = (stability / FACTOR) * (retention ** (1 / DECAY) - 1)
  return clamp(Math.floor(raw + 0.5), 1, maxInterval)
}

/** 熟練度的門檻（穩定度天數）：達到第 i 個就是 i+1 階；6 = 已熟練（穩定度到最長間隔） */
export const MASTERY_THRESHOLDS: readonly number[] = [0, 3, 10, 30, 90, MAX_INTERVAL_DAYS]
/** 手動設定熟練度 1–6 時各自的預設穩定度（天），與門檻及預設下次間隔對齊 */
export const MASTERY_DEFAULT_STABILITY: readonly number[] = [1, 3, 10, 30, 90, MAX_INTERVAL_DAYS]
export const MAX_MASTERY_LEVEL = 6

/** 熟練度 0–6：0 是還沒評分過，6 是已熟練。只是顯示用的標記，不影響排程。 */
export function masteryLevel(memory: Memory | undefined): number {
  if (!memory) return 0
  let level = 0
  MASTERY_THRESHOLDS.forEach((t, i) => {
    if (memory.stability >= t) level = i + 1
  })
  return level
}

/**
 * 舊的 SM-2 進度換算成 FSRS：目前的間隔當成穩定度（90% 保留率下兩者相等），
 * 難易係數 2.5 對到難度 5、1.3（最難）對到 10，越容易難度越低。
 */
export function memoryFromSm2(intervalDaysSm2: number, easeFactor: number): Memory {
  return {
    stability: round4(Math.max(MIN_STABILITY, intervalDaysSm2 > 0 ? intervalDaysSm2 : DEFAULT_WEIGHTS[2])),
    difficulty: round4(clampDifficulty(5 + (2.5 - easeFactor) * (5 / 1.2))),
  }
}
