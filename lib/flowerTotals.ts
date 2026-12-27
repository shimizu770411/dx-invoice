/**
 * 供花の金額計算と入金状況の判定。消費税は請求先ごとに「供花金額の合計 × 10%（四捨五入）」で求める。
 * 供花一覧画面・供花の請求書PDF・領収書PDF・入金の記録がすべてこれを使い、金額をそろえている。
 * 入金は供花1件ごと（Flower.isPaid）。
 */

import {
    buildFlowerLabelText,
    firstLabelLine,
    FUNERAL_INVOICE_PAYMENT_METHOD,
    requiresBillTo,
    resolveFlowerHonorific,
    type FlowerHonorific,
} from './flowerFields'

export const FLOWER_TAX_RATE = 0.1

type FlowerLike = { amount: number; isPaid?: boolean }
type TargetLike = { flowers: FlowerLike[] }

const withTax = (subtotal: number) => subtotal + Math.round(subtotal * FLOWER_TAX_RATE)

/** 請求先1件の税抜合計・消費税・税込合計 */
export function calcFlowerTargetTotal(target: TargetLike) {
    const subtotal = target.flowers.reduce((sum, f) => sum + (f.amount ?? 0), 0)
    const totalWithTax = withTax(subtotal)
    return { subtotal, tax: totalWithTax - subtotal, totalWithTax }
}

/** 供花1件の税込額（入金記録の金額） */
export function calcFlowerAmountWithTax(amount: number): number {
    return withTax(amount ?? 0)
}

/**
 * 葬儀の請求書の「生花代」に入れる、喪家預けの供花の税込合計。
 * 税は1件ごとに付けてから足す（喪家預けは請求先なしで1件ずつ領収書・入金記録になるため、その金額と1円単位でそろえる）。
 * 喪家預けの供花が無ければ null（生花代は空欄のまま。0円とは出さない）
 */
export function calcFamilyHoldFlowerFee(flowers: { amount: number; paymentMethod: string }[]): number | null {
    const familyHold = flowers.filter((f) => f.paymentMethod === FUNERAL_INVOICE_PAYMENT_METHOD)
    if (familyHold.length === 0) return null
    return familyHold.reduce((sum, f) => sum + calcFlowerAmountWithTax(f.amount), 0)
}

/** 生花代の値: 手入力（0円も含む）があればそれ、未入力なら喪家預けの供花の合計（自動） */
export function resolveFlowerFee(saved: number | null | undefined, auto: number | null): number | null {
    return saved ?? auto
}

/**
 * 案件全体の請求額・入金額・未入金額（いずれも税抜）。
 * 供花一覧画面は明細の金額に合わせて税抜で統一している（税込は請求書・領収書PDFで出す）。
 */
export function summarizeFlowerTargets(targets: TargetLike[]) {
    let billed = 0
    let paid = 0
    for (const target of targets) {
        billed += calcFlowerTargetTotal(target).subtotal
        paid += calcFlowerTargetTotal({ flowers: target.flowers.filter((f) => f.isPaid === true) }).subtotal
    }
    return { billed, paid, unpaid: billed - paid }
}

export type FlowerPaymentFilter = 'ALL' | 'PAID' | 'UNPAID'

const matchesFilter = (flower: FlowerLike, filter: FlowerPaymentFilter) =>
    filter === 'ALL' || (filter === 'PAID' ? flower.isPaid === true : flower.isPaid !== true)

/**
 * 供花（明細）単位で絞り込む。各請求先の供花を条件に合うものだけにし、
 * 「入金済み」「未入金」では条件に合う供花が無い請求先を除く（「すべて」は供花の無い請求先も残す）。
 */
export function filterFlowerTargets<T extends TargetLike>(targets: T[], filter: FlowerPaymentFilter): T[] {
    if (filter === 'ALL') return targets
    return targets
        .map((t) => ({ ...t, flowers: t.flowers.filter((f) => matchesFilter(f, filter)) }))
        .filter((t) => t.flowers.length > 0)
}

/** 絞り込みボタンに出す供花の件数 */
export function countFlowers(targets: TargetLike[], filter: FlowerPaymentFilter): number {
    return targets.reduce((sum, t) => sum + t.flowers.filter((f) => matchesFilter(f, filter)).length, 0)
}

/** 請求書・領収書の1枚分に必要な供花の項目 */
export type GroupableFlower = FlowerLike & {
    id: string
    paymentMethod: string
    flowerBillingTargetId?: string | null
    billToName?: string | null
    billToAddress?: string | null
    billToTel?: string | null
    /** 宛名の敬称（様・御中）。未設定は様 */
    billToHonorific?: string | null
    requesterName?: string | null
    labelName?: string | null
    jointNames?: string | null
    /** 領収書No.（入金記録のもの）。領収書は番号ごとに1枚にする */
    receiptNo?: string | null
}

/** 請求書・領収書の1枚分（宛名と、そこに載せる供花） */
export type FlowerDocumentGroup<F> = {
    id: string
    /** 領収書に印字する番号（領収書のまとめ方のときだけ入る。番号未入力の1枚は null） */
    receiptNo: string | null
    billToName: string
    billToAddress: string
    billToTel: string | null
    billToHonorific: FlowerHonorific
    flowers: F[]
}

// 請求先の無い供花は1件で1枚にする（キーが請求先と重ならないよう接頭辞を付ける）
const NO_TARGET_KEY_PREFIX = 'flower-'
// 領収書を番号ごとに分けるときの、請求先のキーと番号の区切り
const RECEIPT_NO_KEY_SEPARATOR = '#'
// 請求先のキーと敬称の区切り
const HONORIFIC_KEY_SEPARATOR = '@'

/**
 * 同じ請求先の供花を1枚にまとめる。並びは渡された順（最初に出てきた順）のまま。
 * 同じ請求先でも敬称（様・御中）が違えば別の1枚にする（1枚に2つの敬称は出せないため。食い違いに書類で気付けるよう、
 * どちらかに寄せずに分ける。客先確認 2026-12-27）。
 * byReceiptNo のときは、同じ請求先でも領収書No.が違えば別の1枚にする（番号未入力の供花は請求先ごと）
 */
function groupByBillingTarget<F extends GroupableFlower>(flowers: F[], byReceiptNo = false): FlowerDocumentGroup<F>[] {
    const groups = new Map<string, FlowerDocumentGroup<F>>()
    for (const flower of flowers) {
        const honorific = resolveFlowerHonorific(flower.billToHonorific)
        const targetKey = `${flower.flowerBillingTargetId || `${NO_TARGET_KEY_PREFIX}${flower.id}`}${HONORIFIC_KEY_SEPARATOR}${honorific}`
        const receiptNo = byReceiptNo ? flower.receiptNo?.trim() || null : null
        const key = receiptNo ? `${targetKey}${RECEIPT_NO_KEY_SEPARATOR}${receiptNo}` : targetKey
        const group = groups.get(key)
        if (group) {
            group.flowers.push(flower)
            continue
        }
        groups.set(key, {
            id: key,
            receiptNo,
            // 請求先の無い供花（振込以外）の宛名は名札の1行目
            billToName: flower.billToName?.trim() || firstLabelLine(buildFlowerLabelText(flower)),
            billToAddress: flower.billToAddress ?? '',
            billToTel: flower.billToTel ?? null,
            billToHonorific: honorific,
            flowers: [flower],
        })
    }
    return [...groups.values()]
}

/** 登録画面の「登録済みの請求先から入力」の候補。請求先に紐付いた供花から、請求先（と敬称）ごとに1件ずつ */
export function listBillToOptions(flowers: GroupableFlower[]) {
    return groupByBillingTarget(flowers.filter((f) => f.flowerBillingTargetId)).map(
        ({ id, billToName, billToAddress, billToTel, billToHonorific }) => ({
            id,
            billToName,
            billToAddress,
            billToTel,
            billToHonorific,
        })
    )
}

/** 請求書に載せる分: 振込の供花だけを請求先ごとにまとめる（振込の分だけ請求書を発行する） */
export function groupFlowersForInvoice<F extends GroupableFlower>(flowers: F[]): FlowerDocumentGroup<F>[] {
    return groupByBillingTarget(flowers.filter((f) => requiresBillTo(f.paymentMethod)))
}

/**
 * 領収書に載せる分: 支払い方法に関係なく入金済みの供花を請求先ごとにまとめる。請求先の無い供花は1件ずつ。
 * 同じ請求先でも領収書No.が違えば別の1枚にする（客先確認 2026-12-17）
 */
export function groupFlowersForReceipt<F extends GroupableFlower>(flowers: F[]): FlowerDocumentGroup<F>[] {
    return groupByBillingTarget(
        flowers.filter((f) => f.isPaid === true),
        true
    )
}
