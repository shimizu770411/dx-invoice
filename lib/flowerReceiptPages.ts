/**
 * 供花の領収書を A4 1ページに2枚（上半分・下半分）ずつ並べる（客先指示 2026-12-17）。
 *
 * - 案件の領収書を順番どおり2枚ずつ1ページにする。奇数枚なら最後のページは上半分の1枚だけ
 * - 下の1枚はいつも用紙の真ん中から始まるので、半分に切ったときの位置がそろう
 * - 明細が FLOWER_RECEIPT_ROWS 行を超える領収書は半分に収まらないため、その1枚だけで1ページを使う
 */

/** 領収書の明細の行数（空行で埋める行数）。これを超える領収書は半分に収まらない */
export const FLOWER_RECEIPT_ROWS = 8

/** 1ページに並べる枚数 */
export const FLOWER_RECEIPTS_PER_PAGE = 2

export type FlowerReceiptPage<T> = {
    receipts: T[]
    /** true: 用紙の半分ずつに置く ／ false: 明細が多い1枚だけで1ページを使う */
    half: boolean
}

export function paginateFlowerReceipts<T extends { flowers: readonly unknown[] }>(
    receipts: readonly T[]
): FlowerReceiptPage<T>[] {
    const pages: FlowerReceiptPage<T>[] = []
    let current: T[] = []
    const flush = () => {
        if (current.length > 0) pages.push({ receipts: current, half: true })
        current = []
    }
    for (const receipt of receipts) {
        if (receipt.flowers.length > FLOWER_RECEIPT_ROWS) {
            flush()
            pages.push({ receipts: [receipt], half: false })
            continue
        }
        current.push(receipt)
        if (current.length === FLOWER_RECEIPTS_PER_PAGE) flush()
    }
    flush()
    return pages
}
