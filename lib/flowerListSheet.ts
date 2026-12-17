// 供花一覧の印刷（客先の手書きの一覧表と同じ形: A4横。2026-12-17）。印刷画面は app/(protected)/pdf/flower-list
import type { FlowerPaymentMethod } from './flowerFields'

/**
 * 1ページの行数。紙の一覧表は20行だが、A4横の用紙に余白があれば行を増やす（客先ヒアリング 2026-12-17）。
 * 1行27pxで22行が、見出し・合計を含めて用紙の高さに収まる（実測 704px / 728px）。足りない分は空行で埋める
 */
export const FLOWER_LIST_ROWS_PER_PAGE = 22

export type FlowerListRow<F> = { no: number; flower: F | null }
export type FlowerListPage<F> = { pageNo: number; rows: FlowerListRow<F>[]; isLast: boolean }

/** 登録順のまま FLOWER_LIST_ROWS_PER_PAGE 行ずつのページに分ける。番号はページをまたいで通し、最後のページの空行も番号を振る */
export function paginateFlowerList<F>(flowers: readonly F[]): FlowerListPage<F>[] {
    const pageCount = Math.ceil(flowers.length / FLOWER_LIST_ROWS_PER_PAGE)
    return Array.from({ length: pageCount }, (_, pageIndex) => {
        const start = pageIndex * FLOWER_LIST_ROWS_PER_PAGE
        const rows = Array.from({ length: FLOWER_LIST_ROWS_PER_PAGE }, (_, i) => ({
            no: start + i + 1,
            flower: flowers[start + i] ?? null,
        }))
        return { pageNo: pageIndex + 1, rows, isLast: pageIndex === pageCount - 1 }
    })
}

/** 備考欄の表記（紙の一覧表と同じ）。式場支払いだけは入金の有無で変える */
const REMARK_BY_PAYMENT_METHOD: Record<Exclude<FlowerPaymentMethod, 'VENUE'>, string> = {
    TRANSFER: '別途請求',
    KIYORAKA: 'きよらか',
    FAMILY_HOLD: '喪家預け',
}
const VENUE_PAID_REMARK = '領収済'
// 式場支払いで未入金なら何も出さない（客先ヒアリング 2026-12-17）
const VENUE_UNPAID_REMARK = ''

export function flowerListRemark(flower: { paymentMethod: string; isPaid?: boolean }): string {
    const remark = REMARK_BY_PAYMENT_METHOD[flower.paymentMethod as keyof typeof REMARK_BY_PAYMENT_METHOD]
    if (remark) return remark
    return flower.isPaid ? VENUE_PAID_REMARK : VENUE_UNPAID_REMARK
}

const JST_TIME_ZONE = 'Asia/Tokyo'

/** 日本時間の月日を「M/D」で返す（印刷する環境のタイムゾーンに左右されない） */
export function formatMonthDayJst(value: string | Date): string {
    const parts = new Intl.DateTimeFormat('ja-JP', {
        timeZone: JST_TIME_ZONE,
        month: 'numeric',
        day: 'numeric',
    }).formatToParts(new Date(value))
    const month = parts.find((p) => p.type === 'month')?.value ?? ''
    const day = parts.find((p) => p.type === 'day')?.value ?? ''
    return `${month}/${day}`
}

/** 集金日欄の「済」の前に書く文字。入金済なら「12/9No.11483」、未入金なら空 */
export function flowerListCollectedText(flower: {
    isPaid?: boolean
    paidAt?: string | null
    receiptNo?: string | null
}): string {
    if (!flower.isPaid || !flower.paidAt) return ''
    const receiptNo = flower.receiptNo?.trim() ?? ''
    return `${formatMonthDayJst(flower.paidAt)}${receiptNo ? `No.${receiptNo}` : ''}`
}
