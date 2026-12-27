'use client'

import { useEffect } from 'react'
import { useForm, FormProvider, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { createFlower, updateFlower, Flower } from '@/lib/flowers'
import { buildFlowerLabelText, FLOWER_KIND_DEFAULT, resolveFlowerHonorific, resolveFlowerUnit } from '@/lib/flowerFields'
import { toast } from '@/hooks/use-toast'
import { extractValidationErrorMessage, handleOperationError } from '@/lib/errorHandler'
import { flowerFormSchema, FlowerFormData, DEFAULT_FORM_VALUES } from '../schemas/FlowerFormSchema'
import { FlowerFormFields, BillToOption } from './FlowerFormFields'

type Props = {
    open: boolean
    onOpenChange: (open: boolean) => void
    customerId: string
    flower?: Flower | null
    /** 登録済みの請求先（宛名・住所・連絡先の入力補助） */
    billToOptions: BillToOption[]
    onSuccess: () => void
}

/** 編集で開いたときのフォームの値。仕様変更前のデータは依頼主・連名を名札欄にまとめて出す */
function toFormValues(flower: Flower): FlowerFormData {
    return {
        flowerBillingTargetId: '',
        labelName: buildFlowerLabelText(flower),
        kind: flower.kind || FLOWER_KIND_DEFAULT,
        paymentMethod: flower.paymentMethod,
        billToName: flower.billToName ?? '',
        billToAddress: flower.billToAddress ?? '',
        billToTel: flower.billToTel ?? '',
        billToHonorific: resolveFlowerHonorific(flower.billToHonorific),
        amount: flower.amount,
        unit: resolveFlowerUnit(flower.unit),
        isPaid: flower.isPaid === true,
        receiptNo: flower.receiptNo ?? '',
    }
}

export function FlowerFormDialog({ open, onOpenChange, customerId, flower, billToOptions, onSuccess }: Props) {
    const isEdit = Boolean(flower)

    const methods = useForm<FlowerFormData>({
        resolver: zodResolver(flowerFormSchema),
        defaultValues: DEFAULT_FORM_VALUES,
    })
    const {
        control,
        handleSubmit,
        reset,
        formState: { isSubmitting },
    } = methods
    const isPaidChecked = useWatch({ control, name: 'isPaid' })
    // 入金済みの供花は、領収済みのチェックを外すまで名札・金額などを変えさせない（入金額・領収書と食い違うため）
    const lockedByPayment = flower?.isPaid === true && isPaidChecked

    // ダイアログが開くたびにフォームをリセット
    useEffect(() => {
        if (!open) return
        reset(flower ? toFormValues(flower) : DEFAULT_FORM_VALUES)
    }, [open, flower, reset])

    const onSubmit = async (formValues: FlowerFormData) => {
        try {
            if (isEdit && flower) {
                await updateFlower(flower.id, formValues)
                toast({ title: '更新しました', variant: 'success', duration: 2000 })
            } else {
                await createFlower(customerId, formValues)
                toast({ title: '登録しました', variant: 'success', duration: 2000 })
            }
            onOpenChange(false)
            onSuccess()
        } catch (error) {
            // 振込で請求先が空など、サーバーが理由を返した場合はそれを見せる
            handleOperationError(error, extractValidationErrorMessage(error) ?? '保存に失敗しました')
        }
    }

    if (!open) return null

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center"
            style={{ backgroundColor: 'rgba(1, 8, 62, 0.55)' }}
            onClick={() => onOpenChange(false)}
        >
            <div
                className="w-11/12 max-w-2xl bg-white flex flex-col"
                style={{
                    border: '1px solid var(--brand-border)',
                    borderTop: '4px solid var(--brand-navy)',
                    boxShadow: '0 20px 40px rgba(1, 8, 62, 0.2)',
                    maxHeight: '90vh',
                }}
                onClick={(e) => e.stopPropagation()}
            >
                <div
                    className="shrink-0"
                    style={{
                        padding: '20px 32px 14px',
                        borderBottom: '1px solid var(--brand-border)',
                    }}
                >
                    <h2
                        className="font-mincho"
                        style={{
                            fontSize: '20px',
                            fontWeight: 600,
                            color: 'var(--brand-navy)',
                            letterSpacing: '0.2em',
                        }}
                    >
                        {isEdit ? '供花 編集' : '供花 新規登録'}
                    </h2>
                </div>

                <FormProvider {...methods}>
                    <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col min-h-0 flex-1">
                        <div
                            className="min-h-0 flex-1 overflow-y-auto"
                            style={{ padding: '16px 32px' }}
                        >
                            <FlowerFormFields
                                control={control}
                                billToOptions={billToOptions}
                                lockedByPayment={lockedByPayment}
                            />
                        </div>

                        <div
                            className="shrink-0 flex justify-end gap-3"
                            style={{
                                padding: '14px 32px 18px',
                                borderTop: '1px solid var(--brand-border)',
                                backgroundColor: 'var(--brand-ivory-light)',
                            }}
                        >
                            <button
                                type="button"
                                onClick={() => onOpenChange(false)}
                                className="font-mincho transition-colors"
                                style={{
                                    padding: '10px 28px',
                                    backgroundColor: '#ffffff',
                                    color: 'var(--brand-text-muted)',
                                    border: '1px solid var(--brand-border)',
                                    fontSize: '14px',
                                    letterSpacing: '0.2em',
                                    fontWeight: 500,
                                    cursor: 'pointer',
                                }}
                            >
                                キャンセル
                            </button>
                            <button
                                type="submit"
                                disabled={isSubmitting}
                                className="font-mincho transition-colors text-white"
                                style={{
                                    padding: '10px 28px',
                                    backgroundColor: isSubmitting
                                        ? 'var(--brand-text-muted)'
                                        : 'var(--brand-navy)',
                                    border: 'none',
                                    fontSize: '14px',
                                    letterSpacing: '0.3em',
                                    fontWeight: 500,
                                    cursor: isSubmitting ? 'not-allowed' : 'pointer',
                                }}
                            >
                                {isSubmitting ? '保存中…' : isEdit ? '更　新' : '登　録'}
                            </button>
                        </div>
                    </form>
                </FormProvider>
            </div>
        </div>
    )
}
