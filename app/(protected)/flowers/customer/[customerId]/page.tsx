'use client'

import { useState, useEffect, useCallback } from 'react'
import { useParams } from 'next/navigation'
import { getFlowerList, deleteFlower, Flower } from '@/lib/flowers'
import { getCustomer } from '@/lib/customers'
import { toast } from '@/hooks/use-toast'
import { extractValidationErrorMessage, handleLoadError, handleOperationError } from '@/lib/errorHandler'
import { useDateFormat } from '@/hooks/useDateFormat'
import { FlowerCustomerInfo } from '../../components/FlowerCustomerInfo'
import { FlowerFormDialog } from '../../components/FlowerFormDialog'
import { DataTable } from '@/components/table/DataTable'
import { PageHeader } from '@/components/layout/PageHeader'
import { CaseNavBar } from '@/components/case/CaseNavBar'
import {
    countFlowers,
    filterFlowerTargets,
    groupFlowersForReceipt,
    listBillToOptions,
    summarizeFlowerTargets,
    type FlowerPaymentFilter,
} from '@/lib/flowerTotals'
import { buildFlowerLabelText, FLOWER_PAYMENT_METHOD_LABELS } from '@/lib/flowerFields'
import { useQuery } from '@tanstack/react-query'
import { getMe } from '@/lib/auth'
import { canApproveReceipt } from '@/lib/paymentPermission'
import { useFlowerReceiptApproval } from '@/hooks/usePayment'
import { filterApprovedFlowerReceipts } from '@/lib/flowerReceiptApproval'
import { FlowerReceiptApprovalPanel } from '../../components/FlowerReceiptApprovalPanel'

// 承認済みの領収書が無いときの一括印刷ボタンの説明（承認するまで発行できない。客先回答 2026-12-17）
const NO_APPROVED_RECEIPT_MESSAGE = '承認済みの領収書がありません。下の「領収書の承認」で承認してください'
// 供花が1件も無いときの供花一覧印刷ボタンの説明
const NO_FLOWER_MESSAGE = '供花が登録されていません'

// 供花の入金状況での絞り込み（CUSTOMER INFO と一覧の間に出す）
const PAYMENT_FILTER_OPTIONS: { value: FlowerPaymentFilter; label: string }[] = [
    { value: 'ALL', label: 'すべて' },
    { value: 'PAID', label: '入金済み' },
    { value: 'UNPAID', label: '未入金' },
]

// 領収済みの表示（領収済=金、未入金=赤）
function paymentBadgeStyle(isPaid: boolean): React.CSSProperties {
    const colors = isPaid
        ? { border: 'var(--brand-gold)', text: 'var(--brand-gold-soft)', bg: 'rgba(196, 174, 106, 0.1)' }
        : { border: 'var(--brand-red)', text: 'var(--brand-red)', bg: 'rgba(154, 31, 40, 0.08)' }
    return {
        letterSpacing: '0.15em',
        fontWeight: 500,
        borderWidth: '1px',
        borderStyle: 'solid',
        borderColor: colors.border,
        color: colors.text,
        backgroundColor: colors.bg,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        whiteSpace: 'nowrap',
    }
}

type ActionVariant = 'navy' | 'gold' | 'alert' | 'done' | 'accent'

function actionButtonStyle(variant: ActionVariant, disabled = false): React.CSSProperties {
    const base: React.CSSProperties = {
        fontSize: '14px',
        letterSpacing: '0.15em',
        fontWeight: 500,
        borderWidth: '1px',
        borderStyle: 'solid',
        borderColor: 'transparent',
        padding: '8px 18px',
        transition: 'all 0.15s ease',
        cursor: disabled ? 'not-allowed' : 'pointer',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontFamily: 'var(--font-mincho)',
    }
    if (disabled) {
        return {
            ...base,
            backgroundColor: '#f0eee8',
            color: '#c4bfb0',
            borderColor: '#e0dbcc',
            borderStyle: 'dashed',
            opacity: 0.7,
        }
    }
    const activeShadow = '0 2px 4px rgba(1, 8, 62, 0.12)'
    switch (variant) {
        case 'navy':
            return { ...base, backgroundColor: 'var(--brand-navy)', color: '#ffffff', boxShadow: activeShadow }
        case 'gold':
            return { ...base, backgroundColor: 'var(--brand-gold)', color: 'var(--brand-navy-dark)', boxShadow: activeShadow }
        case 'alert':
            return {
                ...base,
                backgroundColor: 'var(--brand-red)',
                color: '#ffffff',
                borderColor: 'var(--brand-red)',
                boxShadow: '0 2px 4px rgba(154, 31, 40, 0.25)',
            }
        case 'done':
            return {
                ...base,
                backgroundColor: '#ffffff',
                color: 'var(--brand-navy)',
                borderColor: 'var(--brand-navy)',
                boxShadow: '0 1px 2px rgba(1, 8, 62, 0.08)',
            }
        case 'accent':
            return {
                ...base,
                backgroundColor: '#ffffff',
                color: 'var(--brand-gold-soft)',
                borderColor: 'var(--brand-gold)',
                boxShadow: '0 1px 2px rgba(196, 174, 106, 0.2)',
            }
        default:
            return base
    }
}

const emptyMessageStyle: React.CSSProperties = {
    color: 'var(--brand-text-muted)',
    letterSpacing: '0.15em',
    padding: '32px 0',
    textAlign: 'center',
}

export default function FlowersListPage() {
    const params = useParams()
    const customerId = params.customerId as string
    const [loading, setLoading] = useState(true)
    const [customer, setCustomer] = useState<any>(null)
    const [flowers, setFlowers] = useState<Flower[]>([])
    const [dialogState, setDialogState] = useState<{ open: boolean; flower: Flower | null }>({
        open: false,
        flower: null,
    })
    const [paymentFilter, setPaymentFilter] = useState<FlowerPaymentFilter>('ALL')
    const formatDate = useDateFormat()

    const loadData = useCallback(async () => {
        try {
            const [customerData, flowerList] = await Promise.all([getCustomer(customerId), getFlowerList(customerId)])
            setCustomer(customerData)
            setFlowers(flowerList)
        } catch (error) {
            handleLoadError(error)
        } finally {
            setLoading(false)
        }
    }, [customerId])

    useEffect(() => {
        loadData()
    }, [loadData])

    // 領収書の承認（事務員・決裁者だけ）。承認・取消のあとは一覧を取り直す
    const { data: currentUser } = useQuery({ queryKey: ['me'], queryFn: getMe })
    const canApprove = canApproveReceipt(currentUser?.role)
    const receiptApproval = useFlowerReceiptApproval(loadData)
    const hasApprovedReceipt = filterApprovedFlowerReceipts(groupFlowersForReceipt(flowers)).length > 0
    const hasFlowers = flowers.length > 0

    const handleDeleteFlower = async (id: string) => {
        if (!confirm('削除してもよろしいですか？')) return
        try {
            await deleteFlower(id)
            toast({ title: '削除しました', variant: 'success', duration: 2000 })
            loadData()
        } catch (error) {
            handleOperationError(error, extractValidationErrorMessage(error) ?? '削除に失敗しました')
        }
    }

    // 請求先でまとめない1つの一覧。合計・絞り込みの計算は請求先単位の関数に「全体で1つ」として渡す
    const wholeCase = [{ flowers }]
    const totals = summarizeFlowerTargets(wholeCase)
    const visibleFlowers = filterFlowerTargets(wholeCase, paymentFilter)[0]?.flowers ?? []

    if (loading) {
        return (
            <div
                className="p-10"
                style={{ fontFamily: 'var(--font-mincho)', color: 'var(--brand-text-muted)', letterSpacing: '0.15em' }}
            >
                読み込み中…
            </div>
        )
    }

    return (
        <div className="px-10 py-8" style={{ backgroundColor: '#fbfaf7', minHeight: 'calc(100vh - 68px)' }}>
            {/* 案件内の画面切替。一覧に戻らずに案件情報・見積・請求書へ移れる */}
            <CaseNavBar customerId={customerId} current="flowers" />

            {/* ページヘッダー */}
            <PageHeader
                title="供花一覧"
                actions={
                    <>
                        {/* 登録済みの供花をすべて一覧にする（紙の一覧表と同じ形。入金・承認の状態は問わない） */}
                        <button
                            onClick={() => hasFlowers && window.open(`/api/pdf/flower-list/${customerId}`, '_blank')}
                            disabled={!hasFlowers}
                            title={hasFlowers ? undefined : NO_FLOWER_MESSAGE}
                            style={{ ...actionButtonStyle('accent', !hasFlowers), padding: '10px 22px', fontSize: '15px' }}
                        >
                            供花一覧印刷
                        </button>
                        {/* 請求書は振込の供花だけ */}
                        <button
                            onClick={() => window.open(`/api/pdf/flower-invoice/${customerId}`, '_blank')}
                            style={{ ...actionButtonStyle('accent'), padding: '10px 22px', fontSize: '15px' }}
                        >
                            請求書一括印刷
                        </button>
                        {/* 承認済みの領収書だけを印刷する。1枚も無ければ押せない */}
                        <button
                            onClick={() => hasApprovedReceipt && window.open(`/api/pdf/flower/${customerId}`, '_blank')}
                            disabled={!hasApprovedReceipt}
                            title={hasApprovedReceipt ? undefined : NO_APPROVED_RECEIPT_MESSAGE}
                            style={{ ...actionButtonStyle('gold', !hasApprovedReceipt), padding: '10px 22px', fontSize: '15px' }}
                        >
                            領収書一括印刷
                        </button>
                        <button
                            onClick={() => setDialogState({ open: true, flower: null })}
                            style={{ ...actionButtonStyle('navy'), padding: '10px 22px', fontSize: '15px' }}
                        >
                            ＋ 供花 新規登録
                        </button>
                    </>
                }
            />

            {/* 顧客情報サマリー */}
            {customer && <FlowerCustomerInfo customer={customer} totals={totals} />}

            {/* 領収書の承認（領収書1枚ごと） */}
            <FlowerReceiptApprovalPanel
                flowers={flowers}
                canApprove={canApprove}
                isPending={receiptApproval.isPending}
                onToggle={(flowerIds, isApproved) => void receiptApproval.toggle(flowerIds, isApproved)}
            />

            {/* 入金状況での絞り込み（案件一覧のクイックフィルターと同じ見た目） */}
            {flowers.length > 0 && (
                <div className="mb-4 flex items-center justify-end gap-3">
                    <span
                        className="font-mincho"
                        style={{
                            fontSize: '12px',
                            color: 'var(--brand-gold-soft)',
                            letterSpacing: '0.15em',
                            marginRight: '4px',
                        }}
                    >
                        絞り込み
                    </span>
                    {PAYMENT_FILTER_OPTIONS.map(({ value, label }) => {
                        const active = paymentFilter === value
                        return (
                            <button
                                key={value}
                                onClick={() => setPaymentFilter(value)}
                                className="px-6 py-2 transition-colors font-mincho"
                                style={{
                                    fontSize: '15px',
                                    letterSpacing: '0.15em',
                                    fontWeight: 500,
                                    border: active ? '1px solid var(--brand-navy)' : '1px solid var(--brand-navy-light)',
                                    backgroundColor: active ? 'var(--brand-navy)' : '#ffffff',
                                    color: active ? '#ffffff' : 'var(--brand-navy)',
                                }}
                            >
                                {label}（{countFlowers(wholeCase, value)}）
                            </button>
                        )
                    })}
                </div>
            )}

            {/* 供花一覧（名札・金額・領収済み） */}
            {flowers.length > 0 && visibleFlowers.length === 0 ? (
                <p className="font-mincho" style={emptyMessageStyle}>
                    {paymentFilter === 'PAID' ? '領収済みの供花はありません' : '未入金の供花はありません'}
                </p>
            ) : (
                <div
                    style={{
                        border: '1px solid var(--brand-border)',
                        backgroundColor: '#ffffff',
                        boxShadow: '0 1px 2px rgba(1, 8, 62, 0.04)',
                        padding: '8px 16px 16px',
                    }}
                >
                    <DataTable<Flower>
                        // 名札・請求先宛名は幅を指定せず、残りを分ける
                        fixedLayout
                        columns={[
                            {
                                key: 'labelName',
                                label: '名札',
                                // 連名を含む複数行をそのまま出す
                                render: (f) => <span className="whitespace-pre-line">{buildFlowerLabelText(f) || '-'}</span>,
                            },
                            {
                                key: 'paymentMethod',
                                label: '支払い方法',
                                width: '130px',
                                render: (f) => FLOWER_PAYMENT_METHOD_LABELS[f.paymentMethod] ?? '-',
                            },
                            {
                                key: 'billToName',
                                label: '請求先宛名',
                                render: (f) => f.billToName || '-',
                            },
                            {
                                key: 'amount',
                                label: '金額（税抜）',
                                // ¥9,999,999（百万円の単位）まで1行に収まる幅
                                width: '140px',
                                render: (f) => `¥${f.amount.toLocaleString()}`,
                            },
                            {
                                key: 'isPaid',
                                label: '領収済み',
                                width: '130px',
                                render: (f) => (
                                    <div className="flex flex-col items-start gap-1">
                                        <span
                                            className="font-mincho"
                                            style={{ ...paymentBadgeStyle(f.isPaid === true), padding: '4px 12px', fontSize: '13px' }}
                                        >
                                            {f.isPaid ? '領収済' : '未入金'}
                                        </span>
                                        {f.isPaid && f.paidAt && (
                                            <span style={{ fontSize: '12px', color: 'var(--brand-text-muted)' }}>
                                                {formatDate(f.paidAt)}
                                            </span>
                                        )}
                                    </div>
                                ),
                            },
                            {
                                key: 'receiptNo',
                                label: '領収№',
                                width: '110px',
                                render: (f) => f.receiptNo || '-',
                            },
                        ]}
                        actionColumn={{
                            key: 'actions',
                            label: '操作',
                            width: '190px',
                            render: (flower) => (
                                <div className="flex justify-center gap-2 [&>button]:whitespace-nowrap [&>button]:!px-3">
                                    {/* 領収済みの供花も開ける（領収済み・領収№だけ変えられる。チェックを外すと入金取消） */}
                                    <button
                                        onClick={() => setDialogState({ open: true, flower })}
                                        style={actionButtonStyle('done')}
                                    >
                                        編集
                                    </button>
                                    {/* 領収済みの供花は、入金・領収書と食い違わないよう削除不可 */}
                                    <button
                                        onClick={() => !flower.isPaid && handleDeleteFlower(flower.id)}
                                        disabled={flower.isPaid}
                                        title={flower.isPaid ? '領収済みの供花は削除できません' : undefined}
                                        style={actionButtonStyle('alert', flower.isPaid)}
                                    >
                                        削除
                                    </button>
                                </div>
                            ),
                        }}
                        data={visibleFlowers}
                        itemsPerPage={50}
                        emptyMessage="供花が登録されていません"
                        rowKey={(f) => f.id}
                    />
                </div>
            )}

            {/* 供花 新規登録 / 編集ダイアログ */}
            <FlowerFormDialog
                open={dialogState.open}
                onOpenChange={(open) => setDialogState((prev) => ({ ...prev, open }))}
                customerId={customerId}
                flower={dialogState.flower}
                billToOptions={listBillToOptions(flowers)}
                onSuccess={loadData}
            />
        </div>
    )
}
