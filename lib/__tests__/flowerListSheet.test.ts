import { describe, expect, it } from 'vitest'
import {
    FLOWER_LIST_ROWS_PER_PAGE,
    flowerListCollectedText,
    flowerListRemark,
    formatMonthDayJst,
    paginateFlowerList,
} from '@/lib/flowerListSheet'

const flowers = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `f${i + 1}` }))
const rowIds = (rows: { no: number; flower: { id: string } | null }[]) => rows.map((r) => [r.no, r.flower?.id ?? null])

describe('paginateFlowerList（供花一覧を1ページ20行で並べる）', () => {
    it('20件までは1ページ。足りない行は空行で埋め、通し番号は1〜20', () => {
        const pages = paginateFlowerList(flowers(3))
        expect(FLOWER_LIST_ROWS_PER_PAGE).toBe(20)
        expect(pages).toHaveLength(1)
        expect(pages[0].pageNo).toBe(1)
        expect(pages[0].isLast).toBe(true)
        expect(pages[0].rows).toHaveLength(FLOWER_LIST_ROWS_PER_PAGE)
        expect(rowIds(pages[0].rows).slice(0, 4)).toEqual([
            [1, 'f1'],
            [2, 'f2'],
            [3, 'f3'],
            [4, null],
        ])
        expect(pages[0].rows[19].no).toBe(20)
    })

    it('ちょうど20件なら1ページで空行なし', () => {
        const pages = paginateFlowerList(flowers(20))
        expect(pages).toHaveLength(1)
        expect(pages[0].rows.every((r) => r.flower !== null)).toBe(true)
    })

    it('21件目からは2ページ目（No.2）に続き、番号は21から。最後のページだけ isLast', () => {
        const pages = paginateFlowerList(flowers(21))
        expect(pages.map((p) => [p.pageNo, p.isLast])).toEqual([
            [1, false],
            [2, true],
        ])
        expect(rowIds(pages[1].rows).slice(0, 2)).toEqual([
            [21, 'f21'],
            [22, null],
        ])
        expect(pages[1].rows).toHaveLength(FLOWER_LIST_ROWS_PER_PAGE)
        expect(pages[1].rows[19].no).toBe(40)
    })

    it('0件ならページなし', () => {
        expect(paginateFlowerList([])).toEqual([])
    })
})

describe('flowerListRemark（備考欄。紙の一覧と同じ表記）', () => {
    it.each([
        ['VENUE', true, '領収済'],
        ['VENUE', false, ''],
        ['TRANSFER', false, '別途請求'],
        ['TRANSFER', true, '別途請求'],
        ['KIYORAKA', true, 'きよらか'],
        ['KIYORAKA', false, 'きよらか'],
        ['FAMILY_HOLD', false, '喪家預け'],
        ['FAMILY_HOLD', true, '喪家預け'],
    ])('%s・入金%s → %s', (paymentMethod, isPaid, expected) => {
        expect(flowerListRemark({ paymentMethod, isPaid })).toBe(expected)
    })
})

describe('flowerListCollectedText（集金日欄の「済」の前に書く文字）', () => {
    it('入金済なら 月/日No.領収№（日付は日本時間）', () => {
        // 日本時間 2026-12-09 08:00
        expect(flowerListCollectedText({ isPaid: true, paidAt: '2026-12-08T23:00:00.000Z', receiptNo: '11483' })).toBe(
            '12/9No.11483'
        )
    })

    it('領収№が無ければ日付だけ', () => {
        expect(flowerListCollectedText({ isPaid: true, paidAt: '2026-12-10T03:00:00.000Z', receiptNo: '' })).toBe(
            '12/10'
        )
    })

    it('未入金なら空', () => {
        expect(flowerListCollectedText({ isPaid: false, paidAt: null, receiptNo: null })).toBe('')
    })
})

describe('formatMonthDayJst', () => {
    it('日本時間の M月D日 の数字を M/D で返す', () => {
        expect(formatMonthDayJst('2026-12-31T15:30:00.000Z')).toBe('1/1')
    })
})
