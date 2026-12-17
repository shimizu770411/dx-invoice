import { Prisma } from '@phoenix-jpn/db'
import { calcFlowerAmountWithTax } from './flowerTotals'

/**
 * 供花1件ごとの入金状況（サーバー側）。
 * 入金は追記式の記録（入金済み PAID / 取消 CANCELLED）で、その供花の最新の記録が PAID なら入金済み。
 * 旧方式の請求先単位の記録（FLOWER_TARGET）は 2026-10 に供花単位へ移行済みのため見ない。
 */

// 供花を読み込むときに include へ足すと、最新の入金記録が1件付く
export const LATEST_FLOWER_PAYMENT_INCLUDE = {
    payments: {
        where: { targetType: 'FLOWER' },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 1,
        // 領収書を承認した人（取扱者印に印影を出す。lib/flowerReceiptApproval.ts）
        include: { receiptApprovedBy: { select: { name: true, sealImageUrl: true } } },
    },
} satisfies Prisma.FlowerInclude

type ApprovedBy = { name: string; sealImageUrl: string | null }

type LatestPayment = {
    status: string
    paidAt: Date
    receiptNo?: string | null
    receiptApprovedAt?: Date | null
    receiptApprovedBy?: ApprovedBy | null
}

export function toFlowerPaymentState(payments: LatestPayment[] | undefined): {
    isPaid: boolean
    paidAt: Date | null
    receiptNo: string | null
    receiptApprovedBy: ApprovedBy | null
    receiptApprovedAt: Date | null
} {
    const latest = payments?.[0]
    const isPaid = latest?.status === 'PAID'
    // 承認は入金済みのときだけ意味を持つ（入金を取り消すと取消の記録が最新になり、承認も外れる）
    const approvedBy = isPaid ? (latest!.receiptApprovedBy ?? null) : null
    return {
        isPaid,
        paidAt: isPaid ? latest!.paidAt : null,
        receiptNo: isPaid ? (latest!.receiptNo ?? null) : null,
        receiptApprovedBy: approvedBy,
        receiptApprovedAt: approvedBy ? (latest!.receiptApprovedAt ?? null) : null,
    }
}

/** 供花の最新の入金記録（無ければ null） */
export function findLatestFlowerPayment(db: Prisma.TransactionClient, flowerId: bigint) {
    return db.payment.findFirst({
        where: { targetType: 'FLOWER', flowerId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    })
}

/** 供花が入金済みか（編集・削除・入金の可否の判定用） */
export async function isFlowerPaid(db: Prisma.TransactionClient, flowerId: bigint): Promise<boolean> {
    const latest = await findLatestFlowerPayment(db, flowerId)
    return latest?.status === 'PAID'
}

const toUserId = (userId: string | undefined | null) => (userId ? BigInt(userId) : null)

/** 入金済みの記録を追加する。金額は供花の税込額（請求書・領収書・画面と同じ計算） */
export function createFlowerPaidRecord(
    db: Prisma.TransactionClient,
    params: { flower: { id: bigint; customerId: bigint; amount: number }; userId?: string | null; receiptNo?: string | null }
) {
    return db.payment.create({
        data: {
            customerId: params.flower.customerId,
            targetType: 'FLOWER',
            status: 'PAID',
            flowerId: params.flower.id,
            paidAt: new Date(),
            amount: calcFlowerAmountWithTax(params.flower.amount),
            receiptNo: params.receiptNo ?? null,
            createdById: toUserId(params.userId),
        },
    })
}

/** 入金取消の記録を追加する。入金記録は消さず、最新の入金済みの記録と同じ金額で取消を積む */
export function createFlowerCancelRecord(
    db: Prisma.TransactionClient,
    params: { latestPaid: { customerId: bigint; flowerId: bigint | null; amount: number }; userId?: string | null }
) {
    return db.payment.create({
        data: {
            customerId: params.latestPaid.customerId,
            targetType: 'FLOWER',
            status: 'CANCELLED',
            flowerId: params.latestPaid.flowerId,
            paidAt: new Date(),
            amount: params.latestPaid.amount,
            memo: '入金取消',
            createdById: toUserId(params.userId),
        },
    })
}
