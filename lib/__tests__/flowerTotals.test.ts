import { describe, it, expect } from 'vitest'
import {
    calcFlowerAmountWithTax,
    calcFlowerTargetTotal,
    countFlowers,
    filterFlowerTargets,
    summarizeFlowerTargets,
    groupFlowersForInvoice,
    groupFlowersForReceipt,
    calcFamilyHoldFlowerFee,
    listBillToOptions,
    resolveFlowerFee,
} from '../flowerTotals'
import {
    buildFlowerLabelText,
    firstLabelLine,
    FLOWER_REQUESTER_MAX_LENGTH,
    formatFlowerQuantity,
    parseFlowerSaveInput,
    requiresBillTo,
    resolveFlowerHonorific,
} from '../flowerFields'

describe('供花の敬称・単位の書類への出し方', () => {
    it('数量欄は「1基」「1対」。単位が無い既存データや想定外の値は1基', () => {
        expect(formatFlowerQuantity('基')).toBe('1基')
        expect(formatFlowerQuantity('対')).toBe('1対')
        expect(formatFlowerQuantity(undefined)).toBe('1基')
        expect(formatFlowerQuantity('台')).toBe('1基')
    })

    it('敬称が無い既存データや想定外の値は様', () => {
        expect(resolveFlowerHonorific('御中')).toBe('御中')
        expect(resolveFlowerHonorific(null)).toBe('様')
        expect(resolveFlowerHonorific('殿')).toBe('様')
    })
})

const flower = (amount: number, isPaid = false) => ({ amount, isPaid })

describe('calcFlowerTargetTotal', () => {
    it('請求先ごとに税抜合計の10%を四捨五入して税込にする（PDFと同じ計算）', () => {
        expect(calcFlowerTargetTotal({ flowers: [flower(15000), flower(20000)] })).toEqual({
            subtotal: 35000,
            tax: 3500,
            totalWithTax: 38500,
        })
        expect(calcFlowerTargetTotal({ flowers: [flower(12345)] })).toEqual({ subtotal: 12345, tax: 1235, totalWithTax: 13580 })
    })

    it('供花が無い請求先は0円', () => {
        expect(calcFlowerTargetTotal({ flowers: [] })).toEqual({ subtotal: 0, tax: 0, totalWithTax: 0 })
    })
})

describe('calcFlowerAmountWithTax', () => {
    it('供花1件の税込額（入金記録の金額）', () => {
        expect(calcFlowerAmountWithTax(15000)).toBe(16500)
        expect(calcFlowerAmountWithTax(12345)).toBe(13580)
    })
})

describe('summarizeFlowerTargets', () => {
    it('画面の合計は明細に合わせて税抜。入金額は入金済みの供花だけ（一部入金）', () => {
        const summary = summarizeFlowerTargets([
            { flowers: [flower(15000, true), flower(20000, false)] }, // 請求 35,000 / 入金 15,000
            { flowers: [flower(10000, false)] }, // 請求 10,000 / 入金 0
        ])
        expect(summary).toEqual({ billed: 45000, paid: 15000, unpaid: 30000 })
    })

    it('請求先の供花を全部入金すると未入金は0になる', () => {
        const summary = summarizeFlowerTargets([{ flowers: [flower(12345, true), flower(12345, true)] }])
        expect(summary).toEqual({ billed: 24690, paid: 24690, unpaid: 0 })
    })

    it('請求先が無ければすべて0', () => {
        expect(summarizeFlowerTargets([])).toEqual({ billed: 0, paid: 0, unpaid: 0 })
    })
})

describe('明細単位の絞り込み', () => {
    const targets = [
        { id: 'a', flowers: [flower(10000, true), flower(20000, false)] },
        { id: 'b', flowers: [flower(30000, true)] },
        { id: 'c', flowers: [flower(40000, false)] },
        { id: 'd', flowers: [] as { amount: number; isPaid: boolean }[] },
    ]

    it('すべて: 請求先も供花もそのまま（供花の無い請求先も残す）', () => {
        expect(filterFlowerTargets(targets, 'ALL').map((t) => t.id)).toEqual(['a', 'b', 'c', 'd'])
    })

    it('入金済み: 入金済みの供花だけを残し、それが無い請求先は出さない', () => {
        const result = filterFlowerTargets(targets, 'PAID')
        expect(result.map((t) => [t.id, t.flowers.map((f) => f.amount)])).toEqual([
            ['a', [10000]],
            ['b', [30000]],
        ])
    })

    it('未入金: 未入金の供花だけを残す', () => {
        const result = filterFlowerTargets(targets, 'UNPAID')
        expect(result.map((t) => [t.id, t.flowers.map((f) => f.amount)])).toEqual([
            ['a', [20000]],
            ['c', [40000]],
        ])
    })

    it('ボタンの件数は供花の件数', () => {
        expect(countFlowers(targets, 'ALL')).toBe(4)
        expect(countFlowers(targets, 'PAID')).toBe(2)
        expect(countFlowers(targets, 'UNPAID')).toBe(2)
    })

    it('元の一覧は書き換えない', () => {
        filterFlowerTargets(targets, 'PAID')
        expect(targets[0].flowers).toHaveLength(2)
    })
})

describe('請求書・領収書のまとめ方（2026-12 支払い方法の追加）', () => {
    type F = Parameters<typeof groupFlowersForInvoice>[0][number]
    const f = (id: string, over: Partial<F> = {}): F => ({
        id,
        amount: 10000,
        isPaid: false,
        paymentMethod: 'TRANSFER',
        flowerBillingTargetId: null,
        billToName: null,
        billToAddress: null,
        billToTel: null,
        requesterName: null,
        labelName: `名札${id}`,
        jointNames: null,
        ...over,
    })

    it('請求書は振込の供花だけを載せ、同じ請求先は1枚にまとめる', () => {
        const groups = groupFlowersForInvoice([
            f('1', { flowerBillingTargetId: 't1', billToName: '山田', billToAddress: '那覇市' }),
            f('2', { paymentMethod: 'VENUE' }),
            f('3', { flowerBillingTargetId: 't1', billToName: '山田', billToAddress: '那覇市' }),
            f('4', { paymentMethod: 'FAMILY_HOLD', flowerBillingTargetId: 't2', billToName: '佐藤', billToAddress: '浦添市' }),
            f('5', { paymentMethod: 'KIYORAKA' }),
        ])
        // 敬称を指定していない（既存データ）供花は様で1枚にまとまる
        expect(groups.map((g) => [g.billToName, g.billToHonorific, g.flowers.map((x) => x.id)])).toEqual([
            ['山田', '様', ['1', '3']],
        ])
    })

    it('同じ請求先でも敬称が違えば別の1枚にする（食い違いに書類で気付けるよう、どちらかに寄せない）', () => {
        const groups = groupFlowersForInvoice([
            f('1', { flowerBillingTargetId: 't1', billToName: '沖縄労働組合', billToAddress: '那覇市', billToHonorific: '御中' }),
            f('2', { flowerBillingTargetId: 't1', billToName: '沖縄労働組合', billToAddress: '那覇市', billToHonorific: '様' }),
            f('3', { flowerBillingTargetId: 't1', billToName: '沖縄労働組合', billToAddress: '那覇市', billToHonorific: '御中' }),
        ])
        expect(groups.map((g) => [g.billToHonorific, g.flowers.map((x) => x.id)])).toEqual([
            ['御中', ['1', '3']],
            ['様', ['2']],
        ])
    })

    it('領収書の宛名にも敬称が付く（請求先の無い供花は名札の1行目＋その供花の敬称）', () => {
        const [group] = groupFlowersForReceipt([
            f('1', { isPaid: true, paymentMethod: 'VENUE', labelName: '株式会社○○\n代表 山田', billToHonorific: '御中' }),
        ])
        expect([group.billToName, group.billToHonorific]).toEqual(['株式会社○○', '御中'])
    })

    it('登録済みの請求先の候補は敬称も持つ（選ぶと敬称も入る）', () => {
        const options = listBillToOptions([
            f('1', { flowerBillingTargetId: 't1', billToName: '沖縄労働組合', billToAddress: '那覇市', billToHonorific: '御中' }),
        ])
        expect(options.map((o) => [o.billToName, o.billToHonorific])).toEqual([['沖縄労働組合', '御中']])
    })

    it('領収書は支払い方法に関係なく入金済みだけ。請求先の無い供花は1件ずつで、宛名は名札の1行目', () => {
        const groups = groupFlowersForReceipt([
            f('1', { isPaid: true, flowerBillingTargetId: 't1', billToName: '山田', billToAddress: '那覇市' }),
            f('2', { isPaid: true, paymentMethod: 'VENUE', labelName: '株式会社○○\n代表取締役 △△' }),
            f('3', { isPaid: false, flowerBillingTargetId: 't1', billToName: '山田', billToAddress: '那覇市' }),
            f('4', { isPaid: true, paymentMethod: 'VENUE', labelName: '親族一同' }),
        ])
        expect(groups.map((g) => [g.billToName, g.flowers.map((x) => x.id)])).toEqual([
            ['山田', ['1']],
            ['株式会社○○', ['2']],
            ['親族一同', ['4']],
        ])
        // 請求先の無い供花どうしを1枚にまとめない
        expect(new Set(groups.map((g) => g.id)).size).toBe(3)
    })

    it('請求先の無い供花でも宛名が入力されていれば宛名を使う', () => {
        const [group] = groupFlowersForReceipt([f('1', { isPaid: true, paymentMethod: 'VENUE', billToName: '田中 一郎' })])
        expect(group.billToName).toBe('田中 一郎')
    })
})

/**
 * 供花の領収書は領収書No.ごとに1枚（客先確認 2026-12-17 の 3-A）。
 * 同じ請求先でも番号が違えば別の1枚にし、その1枚の番号を領収書に印字する。
 */
describe('領収書を領収書No.ごとに分ける', () => {
    type F = Parameters<typeof groupFlowersForReceipt>[0][number]
    const paid = (id: string, over: Partial<F> = {}): F => ({
        id,
        amount: 10000,
        isPaid: true,
        paymentMethod: 'TRANSFER',
        flowerBillingTargetId: 't1',
        billToName: '山田',
        billToAddress: '那覇市',
        billToTel: null,
        requesterName: null,
        labelName: `名札${id}`,
        jointNames: null,
        receiptNo: null,
        ...over,
    })

    it('同じ請求先でも番号が違えば別の1枚にし、同じ番号はまとめる', () => {
        const groups = groupFlowersForReceipt([
            paid('1', { receiptNo: '000123' }),
            paid('2', { receiptNo: '000124' }),
            paid('3', { receiptNo: '000123' }),
        ])
        expect(groups.map((g) => [g.receiptNo, g.flowers.map((x) => x.id)])).toEqual([
            ['000123', ['1', '3']],
            ['000124', ['2']],
        ])
        expect(new Set(groups.map((g) => g.id)).size).toBe(2)
    })

    it('番号が未入力の供花は、今どおり請求先ごとにまとめ、番号は出さない', () => {
        const groups = groupFlowersForReceipt([paid('1'), paid('2', { receiptNo: '' }), paid('3', { receiptNo: '000123' })])
        expect(groups.map((g) => [g.receiptNo, g.flowers.map((x) => x.id)])).toEqual([
            [null, ['1', '2']],
            ['000123', ['3']],
        ])
    })

    it('請求書のまとめ方は番号で分けない', () => {
        const groups = groupFlowersForInvoice([
            paid('1', { receiptNo: '000123' }),
            paid('2', { receiptNo: '000124' }),
        ])
        expect(groups.map((g) => g.flowers.map((x) => x.id))).toEqual([['1', '2']])
    })
})

/**
 * 喪家預けの供花は、葬儀の請求書の「生花代」に入れる（客先確認 2026-12-17 の 1-A）。
 * 生花代が未入力なら自動でこの合計を使い、手入力があればそちらを優先する。
 */
describe('葬儀の請求書の生花代（喪家預けの供花の合計）', () => {
    const fh = (amount: number, paymentMethod = 'FAMILY_HOLD') => ({ amount, paymentMethod })

    it('喪家預けの供花だけを、1件ごとに税込にして足す（入金記録の金額とそろえる）', () => {
        // 12,345 → 13,580（1件ごとに四捨五入）。まとめて税を付けると 24,690 → 27,159 で1円ずれる
        expect(calcFamilyHoldFlowerFee([fh(12345), fh(12345)])).toBe(27160)
    })

    it('喪家預け以外の支払い方法は含めない', () => {
        expect(
            calcFamilyHoldFlowerFee([fh(15000), fh(20000, 'TRANSFER'), fh(30000, 'VENUE'), fh(40000, 'KIYORAKA')])
        ).toBe(16500)
    })

    it('喪家預けの供花が無ければ null（0円とは出さない）', () => {
        expect(calcFamilyHoldFlowerFee([fh(20000, 'TRANSFER')])).toBeNull()
        expect(calcFamilyHoldFlowerFee([])).toBeNull()
    })

    it('生花代は手入力（0円も含む）を優先し、未入力なら自動の値', () => {
        expect(resolveFlowerFee(40000, 36300)).toBe(40000)
        expect(resolveFlowerFee(0, 36300)).toBe(0)
        expect(resolveFlowerFee(null, 36300)).toBe(36300)
        expect(resolveFlowerFee(undefined, null)).toBeNull()
    })
})

describe('名札の表示（依頼主・連名を名札に統合）', () => {
    it('仕様変更前のデータは名札と連名を改行でつなぐ。名札が空なら依頼主を使う', () => {
        expect(buildFlowerLabelText({ requesterName: '依頼', labelName: '山田 太郎', jointNames: '山田 花子、山田 次郎' })).toBe(
            '山田 太郎\n山田 花子、山田 次郎'
        )
        expect(buildFlowerLabelText({ requesterName: '依頼主 一郎', labelName: '', jointNames: null })).toBe('依頼主 一郎')
        expect(buildFlowerLabelText({ requesterName: '依頼', labelName: '名札\n二行目', jointNames: null })).toBe('名札\n二行目')
    })

    it('依頼主に入れる1行目は空行を飛ばし、前後の空白を除いて100文字までにする', () => {
        expect(firstLabelLine('\n  株式会社○○  \r\n代表')).toBe('株式会社○○')
        expect(firstLabelLine('')).toBe('')
        expect(firstLabelLine('あ'.repeat(150))).toHaveLength(FLOWER_REQUESTER_MAX_LENGTH)
    })

    it('振込のときだけ請求先が必須', () => {
        expect(requiresBillTo('TRANSFER')).toBe(true)
        expect(['VENUE', 'FAMILY_HOLD', 'KIYORAKA'].map(requiresBillTo)).toEqual([false, false, false])
    })
})

describe('保存APIの入力検査 parseFlowerSaveInput', () => {
    const base = {
        labelName: '株式会社○○\n代表 山田',
        paymentMethod: 'VENUE',
        billToName: '',
        billToAddress: '',
        billToTel: '',
        amount: 15000,
        isPaid: false,
        receiptNo: '',
    }

    it('振込以外は請求先が空でも保存でき、空欄は null、依頼主には名札の1行目が入る', () => {
        const result = parseFlowerSaveInput(base)
        expect(result).toEqual({
            input: {
                labelName: '株式会社○○\n代表 山田',
                requesterName: '株式会社○○',
                paymentMethod: 'VENUE',
                billToName: null,
                billToAddress: null,
                billToTel: null,
                // 敬称・単位を送らない呼び出し（古い画面など）は様・基になる
                billToHonorific: '様',
                amount: 15000,
                unit: '基',
                isPaid: false,
                receiptNo: null,
                kind: '生花',
            },
        })
    })

    it('種類は前後の空白を除いて保存し、空欄・未指定なら「生花」、20文字を超えるとはじく', () => {
        expect(parseFlowerSaveInput({ ...base, kind: ' 花輪 ' })).toMatchObject({ input: { kind: '花輪' } })
        expect(parseFlowerSaveInput({ ...base, kind: '  ' })).toMatchObject({ input: { kind: '生花' } })
        expect(parseFlowerSaveInput({ ...base, kind: 'あ'.repeat(20) })).toHaveProperty('input')
        expect(parseFlowerSaveInput({ ...base, kind: 'あ'.repeat(21) })).toEqual({ error: '種類は20文字以内で入力してください' })
    })

    it('敬称は様・御中、単位は基・対を保存し、それ以外の値ははじく', () => {
        expect(parseFlowerSaveInput({ ...base, billToHonorific: '御中', unit: '対' })).toMatchObject({
            input: { billToHonorific: '御中', unit: '対' },
        })
        expect(parseFlowerSaveInput({ ...base, billToHonorific: '殿' })).toEqual({ error: '敬称を選択してください' })
        expect(parseFlowerSaveInput({ ...base, unit: '台' })).toEqual({ error: '単位を選択してください' })
    })

    it('振込は請求先宛名・住所がないとはじく', () => {
        expect(parseFlowerSaveInput({ ...base, paymentMethod: 'TRANSFER' })).toEqual({
            error: '振込の場合は請求先宛名と請求先住所が必須です',
        })
        expect(
            parseFlowerSaveInput({ ...base, paymentMethod: 'TRANSFER', billToName: '山田', billToAddress: '那覇市' })
        ).toHaveProperty('input')
    })

    it('名札が空・支払い方法が不正・金額0・領収№の桁違いははじく', () => {
        expect(parseFlowerSaveInput({ ...base, labelName: '  \n ' })).toHaveProperty('error')
        expect(parseFlowerSaveInput({ ...base, paymentMethod: 'CASH' })).toHaveProperty('error')
        expect(parseFlowerSaveInput({ ...base, amount: 0 })).toHaveProperty('error')
        expect(parseFlowerSaveInput({ ...base, receiptNo: '12345' })).toHaveProperty('error')
        expect(parseFlowerSaveInput({ ...base, isPaid: true, receiptNo: ' 625310 ' })).toMatchObject({
            input: { isPaid: true, receiptNo: '625310' },
        })
    })
})
