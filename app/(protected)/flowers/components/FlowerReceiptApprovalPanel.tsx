'use client'

import type { Flower } from '@/lib/flowers'
import { calcFlowerTargetTotal, groupFlowersForReceipt } from '@/lib/flowerTotals'
import { getFlowerReceiptApproval } from '@/lib/flowerReceiptApproval'
import { RECEIPT_APPROVAL_ROLE_DENIED_MESSAGE } from '@/lib/paymentPermission'

type Props = {
    flowers: Flower[]
    /** 事務員・決裁者なら true（承認・承認取消ができる） */
    canApprove: boolean
    isPending: boolean
    onToggle: (flowerIds: string[], isApproved: boolean) => void
}

const cellStyle: React.CSSProperties = {
    padding: '10px 14px',
    borderBottom: '1px solid var(--brand-border, #e5e1d4)',
    fontSize: '14px',
    verticalAlign: 'middle',
}

/**
 * 供花の領収書の承認欄（客先回答 2026-12-17: 領収書1枚ごとに承認・承認するまで発行できない）。
 * 領収書と同じまとめ方（groupFlowersForReceipt）で1枚ずつ並べ、1枚に載る供花をまとめて承認する。
 * 承認した人の印影が領収書の取扱者印に出る。一括印刷には承認済みの1枚だけが出る。
 */
export function FlowerReceiptApprovalPanel({ flowers, canApprove, isPending, onToggle }: Props) {
    const receipts = groupFlowersForReceipt(flowers)
    if (receipts.length === 0) return null

    return (
        <div className="mb-6 bg-white" style={{ border: '1px solid var(--brand-border, #e5e1d4)' }}>
            <div
                className="font-mincho flex items-baseline justify-between px-4 py-3"
                style={{ borderBottom: '2px solid var(--brand-gold)' }}
            >
                <span style={{ fontSize: '16px', color: 'var(--brand-navy)', letterSpacing: '0.15em', fontWeight: 600 }}>
                    領収書の承認
                </span>
                <span style={{ fontSize: '12px', color: 'var(--brand-text-muted)', letterSpacing: '0.05em' }}>
                    承認した領収書だけが一括印刷に出ます。取扱者印には承認した人の印影が入ります
                </span>
            </div>
            <table className="w-full border-collapse">
                <thead>
                    <tr className="font-mincho" style={{ backgroundColor: '#f6f4ee', color: 'var(--brand-navy)', fontSize: '13px' }}>
                        <th style={{ ...cellStyle, textAlign: 'left' }}>宛名</th>
                        <th style={{ ...cellStyle, textAlign: 'left', width: '110px' }}>領収№</th>
                        <th style={{ ...cellStyle, textAlign: 'right', width: '80px' }}>供花</th>
                        <th style={{ ...cellStyle, textAlign: 'right', width: '140px' }}>金額（税込）</th>
                        <th style={{ ...cellStyle, textAlign: 'left', width: '200px' }}>承認</th>
                        <th style={{ ...cellStyle, width: '150px' }} />
                    </tr>
                </thead>
                <tbody>
                    {receipts.map((receipt) => {
                        const { isApproved, approver } = getFlowerReceiptApproval(receipt)
                        const flowerIds = receipt.flowers.map((f) => f.id)
                        const disabled = !canApprove || isPending
                        return (
                            <tr key={receipt.id} data-e2e="flower-receipt-approval-row">
                                <td style={cellStyle}>{receipt.billToName}</td>
                                <td style={cellStyle}>{receipt.receiptNo ?? '-'}</td>
                                <td style={{ ...cellStyle, textAlign: 'right' }}>{receipt.flowers.length}件</td>
                                <td style={{ ...cellStyle, textAlign: 'right' }}>
                                    ¥{calcFlowerTargetTotal(receipt).totalWithTax.toLocaleString()}
                                </td>
                                <td style={cellStyle}>
                                    {isApproved ? (
                                        <span style={{ color: 'var(--brand-gold-soft)', fontWeight: 600 }}>承認済（{approver?.name}）</span>
                                    ) : (
                                        <span style={{ color: 'var(--brand-red)', fontWeight: 600 }}>未承認</span>
                                    )}
                                </td>
                                <td style={{ ...cellStyle, textAlign: 'center' }}>
                                    <button
                                        onClick={() => !disabled && onToggle(flowerIds, isApproved)}
                                        disabled={disabled}
                                        title={canApprove ? undefined : RECEIPT_APPROVAL_ROLE_DENIED_MESSAGE}
                                        className="font-mincho"
                                        style={{
                                            fontSize: '14px',
                                            letterSpacing: '0.15em',
                                            padding: '6px 16px',
                                            border: '1px solid var(--brand-navy)',
                                            backgroundColor: isApproved ? '#ffffff' : 'var(--brand-navy)',
                                            color: isApproved ? 'var(--brand-navy)' : '#ffffff',
                                            opacity: disabled ? 0.4 : 1,
                                            cursor: disabled ? 'not-allowed' : 'pointer',
                                            whiteSpace: 'nowrap',
                                        }}
                                    >
                                        {isApproved ? '承認取消' : '領収書承認'}
                                    </button>
                                </td>
                            </tr>
                        )
                    })}
                </tbody>
            </table>
        </div>
    )
}
