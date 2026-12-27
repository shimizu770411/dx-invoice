import { useEffect } from 'react'
import { useFormContext, useWatch } from 'react-hook-form'
import { CaseFormData } from '../schemas/CaseFormSchema'
import { getCaseDateMaxYear } from '../constants/caseDateRange'
import { FormSelect } from '@/components/form/FormSelect'
import { FormEraDateSelect } from '@/components/form/FormEraDateSelect'
import { MEMBERSHIP_STATUS_OPTIONS } from '../constants/casesOptions'
import { ACTIVE_AS_OF_MONTH_OPTIONS, ACTIVE_MEMBERSHIP_STATUS, defaultActiveAsOfMonth } from '@/lib/membershipActiveMonth'

/**
 * 会員タブ（互助会員1・2、けやき）共通の「状況」「現在の月」「完納日」入力欄。
 * 完納日は状況が「完納」のときだけ入力でき、完納以外に切り替えると消す。
 * 現在の月（「〇月現在」の〇。1〜12から選ぶ）は「継続中」のときだけ選べ、継続中以外に切り替えると消す（客先依頼 2026-12-22）。
 * 状況を画面で継続中に切り替えたとき、現在の月が空なら処理日の月を入れる。保存済みの案件を開いただけでは入れない
 * （継続中のまま月が空の古い案件で、開いただけで値が変わり気づかず保存されるのを防ぐ）。
 * 会員タブは2列の並びなので、状況の右の1マスに現在の月と完納日を並べる（どちらか一方しか入力できない）
 */
export function MembershipStatusFields({ index }: { index: number }) {
    const {
        control,
        setValue,
        getValues,
        getFieldState,
        formState: { errors },
    } = useFormContext<CaseFormData>()

    const status = useWatch({ control, name: `memberships.${index}.status` })
    const isCompleted = status === 'COMPLETED'
    const isActive = status === ACTIVE_MEMBERSHIP_STATUS

    useEffect(() => {
        if (!isCompleted && getValues(`memberships.${index}.completedAt`)) {
            // undefined を入れると読み込み時の値に戻って表示されるため、空文字で消す
            setValue(`memberships.${index}.completedAt`, '', { shouldDirty: true })
        }
    }, [isCompleted, index, getValues, setValue])

    useEffect(() => {
        const monthName = `memberships.${index}.activeAsOfMonth` as const
        if (!isActive) {
            if (getValues(monthName)) setValue(monthName, '', { shouldDirty: true })
            return
        }
        // 読み込んだままの状況（画面で変えていない）なら、空のままにしておく
        const changedOnScreen = getFieldState(`memberships.${index}.status`).isDirty
        if (changedOnScreen && !getValues(monthName)) {
            setValue(monthName, defaultActiveAsOfMonth(), { shouldDirty: true })
        }
    }, [isActive, index, getValues, getFieldState, setValue])

    return (
        <>
            {/* 状況 */}
            <FormSelect<CaseFormData>
                name={`memberships.${index}.status`}
                control={control}
                label="状況"
                options={[...MEMBERSHIP_STATUS_OPTIONS]}
                error={errors.memberships?.[index]?.status}
                placeholder="選択してください"
            />

            <div style={{ display: 'grid', gridTemplateColumns: '7rem 1fr', gap: '0.75rem' }}>
                {/* 現在の月（継続中のとき「〇月現在」の〇） */}
                <FormSelect<CaseFormData>
                    name={`memberships.${index}.activeAsOfMonth`}
                    control={control}
                    label="現在の月"
                    options={ACTIVE_AS_OF_MONTH_OPTIONS}
                    disabled={!isActive}
                    error={errors.memberships?.[index]?.activeAsOfMonth}
                    placeholder="選択"
                />

                {/* 完納日 */}
                <FormEraDateSelect<CaseFormData>
                    name={`memberships.${index}.completedAt`}
                    control={control}
                    label="完納日"
                    minYear={1950}
                    maxYear={getCaseDateMaxYear()}
                    disabled={!isCompleted}
                    error={errors.memberships?.[index]?.completedAt}
                />
            </div>
        </>
    )
}
