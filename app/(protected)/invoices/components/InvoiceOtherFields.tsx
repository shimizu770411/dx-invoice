'use client'

import { Control, useWatch } from 'react-hook-form'
import { InvoiceFormData } from '../schemas/InvoiceFormSchema'
import { DocumentOtherFields, INVOICE_REMARKS_ROWS } from '@/components/document/DocumentOtherFields'
import { FormCurrencyInput } from '@/components/form/FormCurrencyInput'
import { CurrencyInputUI } from '@/components/form/ui/CurrencyInputUI'
import { INVOICE_FEE_LABELS, calcInvoicePaymentTotal } from '@/lib/separateFees'
import { toNullableAmount } from '@/lib/documentUtils'
import { resolveFlowerFee } from '@/lib/flowerTotals'
import type { DocumentFormData } from '@/components/document/DocumentItemTable'

type Props = {
    control: Control<InvoiceFormData>
    disabled?: boolean
    /** 請求書本体の差引合計。備考欄の「葬儀代金」としてそのまま表示する */
    grandTotal: number
    /** 喪家預けの供花の合計（税込）。生花代が未入力ならこの金額を使う。喪家預けが無ければ null */
    autoFlowerFee: number | null
}

const formatYen = (amount: number) => `${amount.toLocaleString()}円`

export function InvoiceOtherFields({ control, disabled, grandTotal, autoFlowerFee }: Props) {
    // 生花代の入力に合わせて支払合計を即座に追従させる。未入力なら喪家預けの供花の合計を使う（PDFと同じ）
    const flowerFee = useWatch({ control, name: 'flowerFee' })
    const enteredFlowerFee = toNullableAmount(flowerFee)
    const paymentTotal = calcInvoicePaymentTotal(grandTotal, resolveFlowerFee(enteredFlowerFee, autoFlowerFee))
    // 手入力の生花代が喪家預けの供花の合計と違うときだけ注意を出す（保存は止めない）
    const differsFromFlowers =
        autoFlowerFee !== null && enteredFlowerFee !== null && enteredFlowerFee !== autoFlowerFee

    return (
        <DocumentOtherFields
            control={control as unknown as Control<DocumentFormData>}
            disabled={disabled}
            estimateStaffLabel="請求書発行担当"
            // 請求書PDFは備考欄の最下部に振込先を出すため、入力できる行を見積より少なくする
            remarksRows={INVOICE_REMARKS_ROWS}
            remarksHeaderSlot={
                // 請求書PDFの備考欄冒頭に固定出力する支払合計ブロックの金額。
                // 手入力するのは生花代だけで、葬儀代金と支払合計は自動計算の表示専用。
                // いずれも請求書本体の小計・消費税・差引合計には算入しない
                <div className="mb-4">
                    <div className="grid grid-cols-3 gap-3">
                        <CurrencyInputUI
                            value={grandTotal}
                            onChange={() => {}}
                            label={INVOICE_FEE_LABELS.funeralFee}
                            suffix="円"
                            disabled
                        />
                        <FormCurrencyInput<InvoiceFormData>
                            name="flowerFee"
                            control={control}
                            label={INVOICE_FEE_LABELS.flowerFee}
                            // 未入力のときは喪家預けの供花の合計を自動で使うので、その金額を薄く見せる
                            placeholder={autoFlowerFee !== null ? autoFlowerFee.toLocaleString() : undefined}
                            suffix="円"
                            disabled={disabled}
                        />
                        <CurrencyInputUI
                            value={paymentTotal}
                            onChange={() => {}}
                            label={INVOICE_FEE_LABELS.paymentTotal}
                            suffix="円"
                            disabled
                        />
                    </div>
                    {autoFlowerFee !== null && (
                        <p className="mt-2 text-sm text-gray-600">
                            喪家預けの供花の合計: {formatYen(autoFlowerFee)}
                            （生花代が未入力なら、この金額を請求書に出します）
                        </p>
                    )}
                    {differsFromFlowers && (
                        <div className="mt-2 rounded border border-amber-400 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                            生花代が喪家預けの供花の合計 {formatYen(autoFlowerFee)} と違います。
                            供花の合計を使う場合は、生花代を空欄にしてください。
                        </div>
                    )}
                </div>
            }
        />
    )
}
