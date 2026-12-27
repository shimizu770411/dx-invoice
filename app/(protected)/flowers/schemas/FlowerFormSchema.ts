import { z } from 'zod'
import {
    FLOWER_HONORIFIC_DEFAULT,
    FLOWER_HONORIFICS,
    FLOWER_KIND_DEFAULT,
    FLOWER_KIND_MAX_LENGTH,
    FLOWER_LABEL_MAX_LENGTH,
    FLOWER_MIN_AMOUNT,
    FLOWER_PAYMENT_METHODS,
    FLOWER_UNIT_DEFAULT,
    FLOWER_UNITS,
    INVOICED_PAYMENT_METHOD,
    requiresBillTo,
} from '@/lib/flowerFields'
import { isValidReceiptNo, RECEIPT_NO_INVALID_MESSAGE } from '@/lib/receiptNo'

// 供花フォームスキーマ（2026-12 客先仕様書: 名札・支払い方法・請求先・金額・領収済み・領収№）
// 同じ条件をサーバーでも確かめている（lib/flowerFields.ts の parseFlowerSaveInput）
export const flowerFormSchema = z
    .object({
        // 登録済みの請求先から宛名・住所・連絡先を埋めるための選択（保存はしない。紐付けは宛名・住所・電話で決まる）
        flowerBillingTargetId: z.string(),
        labelName: z
            .string()
            .trim()
            .min(1, '名札は必須です')
            .max(FLOWER_LABEL_MAX_LENGTH, `名札は${FLOWER_LABEL_MAX_LENGTH}文字以内で入力してください`),
        // 種類（生花・花輪など）。空欄で保存すると生花になる
        kind: z.string().max(FLOWER_KIND_MAX_LENGTH, `種類は${FLOWER_KIND_MAX_LENGTH}文字以内で入力してください`),
        paymentMethod: z.enum(FLOWER_PAYMENT_METHODS, { errorMap: () => ({ message: '支払い方法を選択してください' }) }),
        billToName: z.string(),
        billToAddress: z.string(),
        billToTel: z.string(),
        // 宛名の敬称（様・御中）と数量の単位（基・対）。請求書・領収書に出す
        billToHonorific: z.enum(FLOWER_HONORIFICS, { errorMap: () => ({ message: '敬称を選択してください' }) }),
        amount: z.coerce
            .number({ invalid_type_error: '金額を入力してください' })
            .min(FLOWER_MIN_AMOUNT, '金額は1以上で入力してください'),
        unit: z.enum(FLOWER_UNITS, { errorMap: () => ({ message: '単位を選択してください' }) }),
        isPaid: z.boolean(),
        receiptNo: z.string().refine(isValidReceiptNo, RECEIPT_NO_INVALID_MESSAGE),
    })
    .superRefine((data, ctx) => {
        // 振込の分だけ請求書を出すので、請求先が必須なのは振込のときだけ
        if (!requiresBillTo(data.paymentMethod)) return
        if (!data.billToName.trim()) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['billToName'], message: '振込の場合は請求先宛名が必須です' })
        }
        if (!data.billToAddress.trim()) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['billToAddress'], message: '振込の場合は請求先住所が必須です' })
        }
    })

export type FlowerFormData = z.infer<typeof flowerFormSchema>

export const DEFAULT_FORM_VALUES: FlowerFormData = {
    flowerBillingTargetId: '',
    labelName: '',
    kind: FLOWER_KIND_DEFAULT,
    paymentMethod: INVOICED_PAYMENT_METHOD,
    billToName: '',
    billToAddress: '',
    billToTel: '',
    billToHonorific: FLOWER_HONORIFIC_DEFAULT,
    amount: 0,
    unit: FLOWER_UNIT_DEFAULT,
    isPaid: false,
    receiptNo: '',
}
