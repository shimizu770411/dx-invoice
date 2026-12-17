import { describe, expect, it } from 'vitest'
import { getFlowerReceiptApproval, filterApprovedFlowerReceipts } from '@/lib/flowerReceiptApproval'

const yamada = { name: '山田', sealImageUrl: '/seal/yamada.png' }
const suzuki = { name: '鈴木', sealImageUrl: null }
const approved = (by: typeof yamada | typeof suzuki, at: string) => ({ receiptApprovedBy: by, receiptApprovedAt: at })
const unapproved = () => ({ receiptApprovedBy: null, receiptApprovedAt: null })

describe('getFlowerReceiptApproval（供花の領収書1枚の承認状態）', () => {
    it('1枚に載る供花が全部承認済みなら承認済みで、承認した人の印影を出す', () => {
        const result = getFlowerReceiptApproval({ flowers: [approved(yamada, '2026-12-17T01:00:00Z')] })
        expect(result).toEqual({ isApproved: true, approver: yamada })
    })

    it('1件でも未承認の供花があれば、1枚全体が未承認（承認後に同じ1枚へ入金された供花がある場合）', () => {
        const result = getFlowerReceiptApproval({ flowers: [approved(yamada, '2026-12-17T01:00:00Z'), unapproved()] })
        expect(result).toEqual({ isApproved: false, approver: null })
    })

    it('承認した人が違うときは、最後に承認した人の印影を出す', () => {
        const result = getFlowerReceiptApproval({
            flowers: [approved(suzuki, '2026-12-17T03:00:00Z'), approved(yamada, '2026-12-17T01:00:00Z')],
        })
        expect(result).toEqual({ isApproved: true, approver: suzuki })
    })

    it('供花が無い1枚は承認済みにしない', () => {
        expect(getFlowerReceiptApproval({ flowers: [] })).toEqual({ isApproved: false, approver: null })
    })
})

describe('filterApprovedFlowerReceipts（一括印刷に出す領収書）', () => {
    it('承認済みの1枚だけを順番どおり残す', () => {
        const a = { id: 'a', flowers: [approved(yamada, '2026-12-17T01:00:00Z')] }
        const b = { id: 'b', flowers: [unapproved()] }
        const c = { id: 'c', flowers: [approved(suzuki, '2026-12-17T02:00:00Z')] }
        expect(filterApprovedFlowerReceipts([a, b, c]).map((r) => r.id)).toEqual(['a', 'c'])
    })
})
