'use client'

import { useEffect } from 'react'
import { Control, Controller, useFormContext, useWatch } from 'react-hook-form'
import { FlowerFormData } from '../schemas/FlowerFormSchema'
import { FormInput } from '@/components/form/FormInput'
import { FormTextarea } from '@/components/form/FormTextarea'
import { FormCurrencyInput } from '@/components/form/FormCurrencyInput'
import { FormSelect } from '@/components/form/FormSelect'
import { FormCheckbox } from '@/components/form/FormCheckbox'
import { FormInputWithPostalSearch } from '@/components/form/FormInputWithPostalSearch'
import {
    FLOWER_HONORIFICS,
    FLOWER_KIND_DEFAULT,
    FLOWER_KIND_MAX_LENGTH,
    FLOWER_LABEL_MAX_LENGTH,
    FLOWER_PAYMENT_METHODS,
    FLOWER_PAYMENT_METHOD_LABELS,
    FLOWER_UNITS,
    firstLabelLine,
    formatFlowerQuantity,
    requiresBillTo,
    type FlowerHonorific,
} from '@/lib/flowerFields'
import { RECEIPT_NO_LENGTH } from '@/lib/receiptNo'

/** 登録済みの請求先（宛名・住所・連絡先を埋めるための候補） */
export type BillToOption = {
    id: string
    billToName: string
    billToAddress: string
    billToTel: string | null
    billToHonorific: FlowerHonorific
}

type Props = {
    control: Control<FlowerFormData>
    billToOptions: BillToOption[]
    /** 入金済みの供花で領収済みのチェックが付いている間は、領収済み・領収№以外を変えさせない */
    lockedByPayment: boolean
}

// 名札の入力欄の行数（連名を含めて数行入る大きさ。仕様書の名札欄に合わせる）
const LABEL_TEXTAREA_ROWS = 4

export function FlowerFormFields({ control, billToOptions, lockedByPayment }: Props) {
    const { setValue } = useFormContext<FlowerFormData>()
    const selectedTargetId = useWatch({ control, name: 'flowerBillingTargetId' })
    const labelName = useWatch({ control, name: 'labelName' })
    const paymentMethod = useWatch({ control, name: 'paymentMethod' })
    const isPaid = useWatch({ control, name: 'isPaid' })
    const billToRequired = requiresBillTo(paymentMethod)

    // 登録済みの請求先を選んだら宛名・住所・連絡先を埋める。選択を外しても入力済みの値は消さない
    // （開いたときの選択は常に空なので、開いただけで入力済みの値が書き換わることはない）
    useEffect(() => {
        const target = billToOptions.find((t) => t.id === selectedTargetId)
        if (!target) return
        setValue('billToName', target.billToName, { shouldValidate: true, shouldDirty: true })
        setValue('billToAddress', target.billToAddress, { shouldValidate: true, shouldDirty: true })
        setValue('billToTel', target.billToTel ?? '', { shouldDirty: true })
        setValue('billToHonorific', target.billToHonorific, { shouldDirty: true })
    }, [selectedTargetId, billToOptions, setValue])

    // 名札は連名を含む複数行なので、宛名には1行目だけを写す
    const handleCopyLabelNameToBillToName = () => {
        setValue('billToName', firstLabelLine(labelName), { shouldValidate: true, shouldDirty: true })
    }

    return (
        <div>
            {lockedByPayment && (
                <p
                    className="font-mincho mb-3"
                    style={{
                        fontSize: '13px',
                        color: 'var(--brand-red)',
                        letterSpacing: '0.05em',
                        padding: '8px 12px',
                        border: '1px solid var(--brand-red)',
                        backgroundColor: 'rgba(154, 31, 40, 0.05)',
                    }}
                >
                    領収済みの供花です。名札・金額などを直すときは「領収済み」のチェックを外してください（保存すると入金が取り消されます）。
                </p>
            )}
            <div className="grid grid-cols-2 gap-x-4 gap-y-3">
                <div className="col-span-2">
                    <FormTextarea
                        name="labelName"
                        control={control}
                        label="名札"
                        placeholder={'例: 株式会社○○\n代表取締役 山田 太郎（連名は改行して入力）'}
                        rows={LABEL_TEXTAREA_ROWS}
                        maxLength={FLOWER_LABEL_MAX_LENGTH}
                        required
                        disabled={lockedByPayment}
                    />
                </div>

                {/* 種類は金額・領収書に関係しないので、領収済みでも直せる */}
                <FormInput
                    name="kind"
                    control={control}
                    label="種類"
                    placeholder={`例: ${FLOWER_KIND_DEFAULT}・花輪`}
                    maxLength={FLOWER_KIND_MAX_LENGTH}
                />
                <div />

                <div className="col-span-2">
                    <PaymentMethodSelector control={control} disabled={lockedByPayment} />
                    {!billToRequired && (
                        <p style={{ fontSize: '12px', color: 'var(--brand-text-muted)', marginTop: '4px' }}>
                            振込以外は請求書を発行しないため、請求先の入力は任意です
                        </p>
                    )}
                </div>

                {billToOptions.length > 0 && (
                    <div className="col-span-2">
                        <FormSelect
                            name="flowerBillingTargetId"
                            control={control}
                            label="登録済みの請求先から入力"
                            options={billToOptions.map((t) => ({
                                value: t.id,
                                label: `${t.billToName} ${t.billToHonorific}　${t.billToAddress}`,
                            }))}
                            placeholder="選択すると宛名・敬称・住所・連絡先を入力します"
                            disabled={lockedByPayment}
                        />
                    </div>
                )}
                <div className="col-span-2">
                    <FormInputWithPostalSearch
                        name="billToAddress"
                        control={control}
                        label="請求先住所"
                        placeholder="例: 沖縄県那覇市○○1-1-1（郵便番号から検索）"
                        required={billToRequired}
                        disabled={lockedByPayment}
                    />
                </div>
                {/* 会社名など長い宛名が切れないよう、宛名は1行まるごとの幅にする（「名札をコピー」ボタンが横に並ぶため） */}
                <div className="col-span-2">
                    <FormInput
                        name="billToName"
                        control={control}
                        label="請求先宛名"
                        placeholder="例: 山田 太郎"
                        required={billToRequired}
                        disabled={lockedByPayment}
                        suffix={
                            <button
                                type="button"
                                onClick={handleCopyLabelNameToBillToName}
                                disabled={lockedByPayment || !labelName?.trim()}
                                className="inline-flex items-center justify-center gap-1 whitespace-nowrap font-mincho bg-white text-[var(--brand-gold-soft)] transition-colors enabled:hover:bg-[var(--brand-gold)] enabled:hover:text-[var(--brand-navy-dark)] disabled:cursor-not-allowed disabled:opacity-40"
                                style={{
                                    // 入力欄(text-xl + py-2 + border)と縦幅を揃える: 1.75rem(line-height) + 0.5rem*2(padding) + 1px*2(border)
                                    height: '2.875rem',
                                    padding: '0 14px',
                                    fontSize: '12px',
                                    letterSpacing: '0.1em',
                                    border: '1px solid var(--brand-gold)',
                                }}
                            >
                                <span className="material-symbols-outlined" style={{ fontSize: '14px' }}>
                                    content_copy
                                </span>
                                名札をコピー
                            </button>
                        }
                    />
                </div>
                {/* 敬称・単位は領収書にも出るので、金額・請求先と同じく領収済みの間は変えさせない */}
                <ChoiceButtons
                    name="billToHonorific"
                    control={control}
                    label="敬称"
                    choices={FLOWER_HONORIFICS.map((h) => ({ value: h, label: h }))}
                    disabled={lockedByPayment}
                />
                <FormInput
                    name="billToTel"
                    control={control}
                    label="連絡先"
                    placeholder="例: 090-1234-5678"
                    disabled={lockedByPayment}
                />

                <FormCurrencyInput
                    name="amount"
                    control={control}
                    label="金額（税抜き）"
                    suffix="円"
                    disabled={lockedByPayment}
                />
                <ChoiceButtons
                    name="unit"
                    control={control}
                    label="数量"
                    choices={FLOWER_UNITS.map((u) => ({ value: u, label: formatFlowerQuantity(u) }))}
                    disabled={lockedByPayment}
                />

                <div className="flex items-end pb-2">
                    <FormCheckbox name="isPaid" control={control} label="領収済み" />
                </div>
                <FormInput
                    name="receiptNo"
                    control={control}
                    label="領収№"
                    placeholder={`例: 625310（${RECEIPT_NO_LENGTH}桁・空欄可）`}
                    maxLength={RECEIPT_NO_LENGTH}
                    disabled={!isPaid}
                />
            </div>
        </div>
    )
}

/** 支払い方法の選択 */
function PaymentMethodSelector({ control, disabled }: { control: Control<FlowerFormData>; disabled: boolean }) {
    return (
        <ChoiceButtons
            name="paymentMethod"
            control={control}
            label="支払い方法"
            choices={FLOWER_PAYMENT_METHODS.map((method) => ({ value: method, label: FLOWER_PAYMENT_METHOD_LABELS[method] }))}
            disabled={disabled}
        />
    )
}

/**
 * 選択肢から1つだけ選ぶ欄。タブレットで押しやすいよう、一覧の絞り込みボタンと同じ見た目のボタンにする
 * （支払い方法・敬称・単位で使う）
 */
function ChoiceButtons({
    name,
    control,
    label,
    choices,
    disabled,
}: {
    name: 'paymentMethod' | 'billToHonorific' | 'unit'
    control: Control<FlowerFormData>
    label: string
    choices: { value: string; label: string }[]
    disabled: boolean
}) {
    return (
        <Controller
            name={name}
            control={control}
            render={({ field, fieldState }) => (
                <div>
                    <label className="brand-label">
                        {label}
                        <span className="brand-label-required">*</span>
                    </label>
                    <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={label}>
                        {choices.map((choice) => {
                            const active = field.value === choice.value
                            return (
                                <button
                                    key={choice.value}
                                    type="button"
                                    role="radio"
                                    aria-checked={active}
                                    disabled={disabled}
                                    onClick={() => field.onChange(choice.value)}
                                    className="px-5 py-2 transition-colors font-mincho disabled:cursor-not-allowed disabled:opacity-50"
                                    style={{
                                        fontSize: '15px',
                                        letterSpacing: '0.15em',
                                        fontWeight: 500,
                                        border: active
                                            ? '1px solid var(--brand-navy)'
                                            : '1px solid var(--brand-navy-light)',
                                        backgroundColor: active ? 'var(--brand-navy)' : '#ffffff',
                                        color: active ? '#ffffff' : 'var(--brand-navy)',
                                    }}
                                >
                                    {choice.label}
                                </button>
                            )
                        })}
                    </div>
                    {fieldState.error && (
                        <div style={{ color: '#dc3545', fontSize: '1.25rem', marginTop: '0.25rem' }}>
                            {fieldState.error.message}
                        </div>
                    )}
                </div>
            )}
        />
    )
}
