/**
 * 供花の入力項目まわりの共通処理（画面・API・PDFで使う。DBやAPIクライアントには依存しない）。
 * 2026-12 の客先仕様書（供花新規登録画面.xlsx）で、依頼主・連名の欄は名札（複数行）に統合し、支払い方法を追加した。
 */

import { isValidReceiptNo, normalizeReceiptNo, RECEIPT_NO_INVALID_MESSAGE } from './receiptNo'

export const FLOWER_PAYMENT_METHODS = ['VENUE', 'TRANSFER', 'FAMILY_HOLD', 'KIYORAKA'] as const
export type FlowerPaymentMethod = (typeof FLOWER_PAYMENT_METHODS)[number]

/** 請求書を発行する支払い方法（振込の分だけ請求書を出す） */
export const INVOICED_PAYMENT_METHOD: FlowerPaymentMethod = 'TRANSFER'

/** 葬儀の請求書の「生花代」に入れる支払い方法（喪家預け。客先確認 2026-12-17） */
export const FUNERAL_INVOICE_PAYMENT_METHOD: FlowerPaymentMethod = 'FAMILY_HOLD'

/** 仕様書の並び順 */
export const FLOWER_PAYMENT_METHOD_LABELS: Record<FlowerPaymentMethod, string> = {
    VENUE: '式場支払い',
    TRANSFER: '振込',
    FAMILY_HOLD: '喪家預け',
    KIYORAKA: 'きよらか',
}

/** 名札（連名を含む）の最大文字数。DBの label_name と同じ */
export const FLOWER_LABEL_MAX_LENGTH = 255
/** 依頼主の最大文字数。DBの requester_name と同じ（名札の1行目を入れる） */
export const FLOWER_REQUESTER_MAX_LENGTH = 100

/** 振込なら請求先（宛名・住所）が必須 */
export function requiresBillTo(paymentMethod: string | null | undefined): boolean {
    return paymentMethod === INVOICED_PAYMENT_METHOD
}

type LabelSource = {
    requesterName?: string | null
    labelName?: string | null
    jointNames?: string | null
}

/**
 * 名札欄に出す文字列。仕様変更前のデータは依頼主・名札・連名が分かれているので、
 * 名札（空なら依頼主）と連名を改行でつなぐ。新しいデータは連名が空なので名札そのまま。
 */
export function buildFlowerLabelText(flower: LabelSource): string {
    const label = flower.labelName?.trim() || flower.requesterName?.trim() || ''
    const joint = flower.jointNames?.trim() ?? ''
    return [label, joint].filter((s) => s !== '').join('\n')
}

/** 種類（生花・花輪など）。未入力なら生花（2026-12-17 客先ヒアリング）。最大文字数はDBの kind と同じ */
export const FLOWER_KIND_DEFAULT = '生花'
export const FLOWER_KIND_MAX_LENGTH = 20

/** 請求書・領収書の宛名の敬称。団体宛ては御中（2026-12-27 客先要望）。既存データと未指定は様 */
export const FLOWER_HONORIFICS = ['様', '御中'] as const
export type FlowerHonorific = (typeof FLOWER_HONORIFICS)[number]
export const FLOWER_HONORIFIC_DEFAULT: FlowerHonorific = '様'

/** 数量の単位。数量は常に1で「1基」「1対」と出す（2026-12-27 客先要望）。既存データと未指定は基 */
export const FLOWER_UNITS = ['基', '対'] as const
export type FlowerUnit = (typeof FLOWER_UNITS)[number]
export const FLOWER_UNIT_DEFAULT: FlowerUnit = '基'
/** 供花1件の数量（請求書・領収書の数量欄に単位を付けて出す） */
export const FLOWER_QUANTITY = 1

/** 保存値の敬称。DBの値が想定外でも書類には様を出す */
export function resolveFlowerHonorific(value: string | null | undefined): FlowerHonorific {
    return FLOWER_HONORIFICS.find((h) => h === value) ?? FLOWER_HONORIFIC_DEFAULT
}

/** 保存値の単位。DBの値が想定外でも書類には基を出す */
export function resolveFlowerUnit(value: string | null | undefined): FlowerUnit {
    return FLOWER_UNITS.find((u) => u === value) ?? FLOWER_UNIT_DEFAULT
}

/** 請求書・領収書の数量欄の文字（例: 1基） */
export function formatFlowerQuantity(unit: string | null | undefined): string {
    return `${FLOWER_QUANTITY}${resolveFlowerUnit(unit)}`
}

/** 金額（税抜）の下限。0円の供花は登録させない */
export const FLOWER_MIN_AMOUNT = 1

/** 保存APIが受け取って保存する値（前後の空白を除き、空欄は null にしたもの） */
export type FlowerSaveInput = {
    labelName: string
    requesterName: string
    paymentMethod: FlowerPaymentMethod
    billToName: string | null
    billToAddress: string | null
    billToTel: string | null
    billToHonorific: FlowerHonorific
    amount: number
    unit: FlowerUnit
    isPaid: boolean
    receiptNo: string | null
    kind: string
}

const toNullableText = (value: unknown): string | null => {
    const text = typeof value === 'string' ? value.trim() : ''
    return text === '' ? null : text
}

/**
 * 保存APIの入力を検査して保存用の値にする。画面のフォーム検査（FlowerFormSchema）と同じ条件を、
 * 画面を通らない呼び出しにも効かせるためにサーバーでも確かめる。
 */
export function parseFlowerSaveInput(data: any): { input: FlowerSaveInput } | { error: string } {
    const labelName = typeof data?.labelName === 'string' ? data.labelName.trim() : ''
    if (labelName === '') return { error: '名札は必須です' }
    if (labelName.length > FLOWER_LABEL_MAX_LENGTH) return { error: `名札は${FLOWER_LABEL_MAX_LENGTH}文字以内で入力してください` }

    const paymentMethod = data?.paymentMethod
    if (!FLOWER_PAYMENT_METHODS.includes(paymentMethod)) return { error: '支払い方法を選択してください' }

    const billToName = toNullableText(data?.billToName)
    const billToAddress = toNullableText(data?.billToAddress)
    if (requiresBillTo(paymentMethod) && (!billToName || !billToAddress)) {
        return { error: '振込の場合は請求先宛名と請求先住所が必須です' }
    }

    const amount = Number(data?.amount)
    if (!Number.isInteger(amount) || amount < FLOWER_MIN_AMOUNT) return { error: '金額は1以上で入力してください' }

    if (!isValidReceiptNo(data?.receiptNo)) return { error: RECEIPT_NO_INVALID_MESSAGE }

    const kind = toNullableText(data?.kind) ?? FLOWER_KIND_DEFAULT
    if (kind.length > FLOWER_KIND_MAX_LENGTH) return { error: `種類は${FLOWER_KIND_MAX_LENGTH}文字以内で入力してください` }

    // 敬称・単位は項目ごと省略されたら既定値（様・基）。選択肢に無い値は受け付けない
    const billToHonorific = data?.billToHonorific ?? FLOWER_HONORIFIC_DEFAULT
    if (!FLOWER_HONORIFICS.includes(billToHonorific)) return { error: '敬称を選択してください' }
    const unit = data?.unit ?? FLOWER_UNIT_DEFAULT
    if (!FLOWER_UNITS.includes(unit)) return { error: '単位を選択してください' }

    return {
        input: {
            labelName,
            requesterName: firstLabelLine(labelName),
            paymentMethod,
            billToName,
            billToAddress,
            billToTel: toNullableText(data?.billToTel),
            billToHonorific,
            amount,
            unit,
            isPaid: data?.isPaid === true,
            receiptNo: normalizeReceiptNo(data?.receiptNo),
            kind,
        },
    }
}

/** 名札の1行目（依頼主の列に入れる値。請求先の無い領収書の宛名にも使う） */
export function firstLabelLine(labelText: string | null | undefined): string {
    const line = (labelText ?? '').split(/\r?\n/).find((s) => s.trim() !== '') ?? ''
    return line.trim().slice(0, FLOWER_REQUESTER_MAX_LENGTH)
}
