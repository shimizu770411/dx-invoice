/**
 * 供花の領収書1枚の承認（客先回答 2026-12-17: 1枚ごとに承認・承認するまで発行できない）。
 *
 * 承認は供花1件ごとの入金記録に書く（葬儀の領収書と同じ欄 receipt_approved_by / receipt_approved_at）。
 * 画面からは1枚に載る供花をまとめて承認するので、ふだんは全件同じ人になる。
 * 承認したあとで同じ1枚に別の供花が入金されると、その供花は未承認なので1枚全体が未承認に戻る（承認し直しが要る）。
 */

export type FlowerReceiptApprover = { name: string; sealImageUrl?: string | null }

type ApprovableFlower = {
    receiptApprovedBy?: FlowerReceiptApprover | null
    receiptApprovedAt?: string | Date | null
}

const toTime = (value: string | Date | null | undefined) => (value ? new Date(value).getTime() : 0)

/** 1枚に載る供花が全部承認済みなら承認済み。取扱者印には最後に承認した人の印影を出す */
export function getFlowerReceiptApproval(receipt: { flowers: readonly ApprovableFlower[] }): {
    isApproved: boolean
    approver: FlowerReceiptApprover | null
} {
    const { flowers } = receipt
    if (flowers.length === 0 || flowers.some((f) => !f.receiptApprovedBy)) {
        return { isApproved: false, approver: null }
    }
    const latest = flowers.reduce((a, b) => (toTime(b.receiptApprovedAt) > toTime(a.receiptApprovedAt) ? b : a))
    return { isApproved: true, approver: latest.receiptApprovedBy ?? null }
}

/** 一括印刷に出す領収書（承認済みの1枚だけ。順番はそのまま） */
export function filterApprovedFlowerReceipts<T extends { flowers: readonly ApprovableFlower[] }>(receipts: readonly T[]): T[] {
    return receipts.filter((r) => getFlowerReceiptApproval(r).isApproved)
}
