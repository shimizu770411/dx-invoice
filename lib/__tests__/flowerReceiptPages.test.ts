import { describe, expect, it } from 'vitest'
import { paginateFlowerReceipts, FLOWER_RECEIPT_ROWS } from '@/lib/flowerReceiptPages'

/** 明細が n 行の領収書1枚 */
const receipt = (id: string, n = 1) => ({ id, flowers: Array.from({ length: n }, (_, i) => ({ i })) })
const ids = (pages: ReturnType<typeof paginateFlowerReceipts<ReturnType<typeof receipt>>>) =>
    pages.map((p) => ({ ids: p.receipts.map((r) => r.id), half: p.half }))

describe('paginateFlowerReceipts（供花領収書を1ページに2枚ずつ並べる）', () => {
    it('順番どおり2枚ずつ1ページにする', () => {
        const pages = paginateFlowerReceipts([receipt('a'), receipt('b'), receipt('c'), receipt('d')])
        expect(ids(pages)).toEqual([
            { ids: ['a', 'b'], half: true },
            { ids: ['c', 'd'], half: true },
        ])
    })

    it('奇数枚なら最後のページは上半分の1枚だけ', () => {
        const pages = paginateFlowerReceipts([receipt('a'), receipt('b'), receipt('c'), receipt('d'), receipt('e')])
        expect(ids(pages)).toEqual([
            { ids: ['a', 'b'], half: true },
            { ids: ['c', 'd'], half: true },
            { ids: ['e'], half: true },
        ])
    })

    it('1枚だけでも上半分に置く', () => {
        expect(ids(paginateFlowerReceipts([receipt('a')]))).toEqual([{ ids: ['a'], half: true }])
    })

    it('明細の行数ちょうどの領収書は半分に収める', () => {
        const pages = paginateFlowerReceipts([receipt('a', FLOWER_RECEIPT_ROWS), receipt('b')])
        expect(ids(pages)).toEqual([{ ids: ['a', 'b'], half: true }])
    })

    it('明細の行数を超える領収書は、その1枚だけで1ページを使い、前後の順番は崩さない', () => {
        const pages = paginateFlowerReceipts([
            receipt('a'),
            receipt('big', FLOWER_RECEIPT_ROWS + 1),
            receipt('b'),
            receipt('c'),
        ])
        expect(ids(pages)).toEqual([
            { ids: ['a'], half: true },
            { ids: ['big'], half: false },
            { ids: ['b', 'c'], half: true },
        ])
    })

    it('領収書が無ければページも無い', () => {
        expect(paginateFlowerReceipts([])).toEqual([])
    })
})
