import { toJapanDateInputValue } from './dateUtils'

/**
 * 会員の状況が「継続中」のときの「〇月現在」の月（客先依頼 2026-12-22）。
 * 互助会員1・2、けやきの3行とも同じ扱い。1〜12から選び、見積・請求書の会員表に「継続中12月現在」と出す。
 * 年は持たない（来年1月なら「1」を選ぶ運用。客先回答 2026-12-22）。
 */
export const ACTIVE_AS_OF_MONTH_MIN = 1
export const ACTIVE_AS_OF_MONTH_MAX = 12

/** 現在の月を持つ状況（継続中） */
export const ACTIVE_MEMBERSHIP_STATUS = 'ACTIVE'

/** 画面の選択肢（1月〜12月） */
export const ACTIVE_AS_OF_MONTH_OPTIONS = Array.from(
    { length: ACTIVE_AS_OF_MONTH_MAX - ACTIVE_AS_OF_MONTH_MIN + 1 },
    (_, i) => {
        const month = ACTIVE_AS_OF_MONTH_MIN + i
        return { value: String(month), label: `${month}月` }
    }
)

// 日本時間の日付（YYYY-MM-DD）の月の位置
const MONTH_START = 5
const MONTH_END = 7

/** 現在の月の初期値（客先依頼 2026-12-22）: 処理日（日本時間の今日）の月。選択欄の値の形（'1'〜'12'）で返す */
export function defaultActiveAsOfMonth(now: Date = new Date()): string {
    return String(Number(toJapanDateInputValue(now).slice(MONTH_START, MONTH_END)))
}

/**
 * 保存する現在の月。継続中のときだけ 1〜12 の整数を返し、それ以外（保留・完納・未設定・範囲外・空）は null。
 * 保留や完納に切り替えたあとに古い月が残らないようにする（完納日を完納のときだけ保存するのと同じ考え方）
 */
export function toActiveAsOfMonth(status: unknown, value: unknown): number | null {
    if (status !== ACTIVE_MEMBERSHIP_STATUS) return null
    if (value === null || value === undefined || value === '') return null
    const month = Number(value)
    if (!Number.isInteger(month) || month < ACTIVE_AS_OF_MONTH_MIN || month > ACTIVE_AS_OF_MONTH_MAX) return null
    return month
}

/** 会員表の状況欄に続けて出す文字（例: 「12月現在」）。出さないときは空 */
export function activeAsOfMonthText(status: unknown, value: unknown): string {
    const month = toActiveAsOfMonth(status, value)
    return month === null ? '' : `${month}月現在`
}
