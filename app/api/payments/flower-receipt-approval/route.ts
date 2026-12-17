import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireReceiptApprovalRole } from '@/lib/auth-middleware'
import { findLatestFlowerPayment } from '@/lib/flowerPayment'

/**
 * 供花の領収書の承認・承認取消（客先回答 2026-12-17: 領収書1枚ごとに承認・承認するまで発行できない）。
 *
 * 領収書1枚に載る供花をまとめて受け取り、それぞれの今の入金（最新の入金済みの記録）に承認した人と日時を書き込む。
 * 領収書の取扱者印にその人の印影が出る。入金を取り消すと新しい記録（取消）が最新になるため、承認も一緒に外れる。
 * 1件でも入金済みでない供花があれば、どれも書き換えない。
 *
 * body: { flowerIds: string[], approve: boolean }  approve=true で承認、false で承認取消
 */
export async function POST(request: NextRequest) {
    try {
        // JWT認証と、領収書を承認できるロール（事務員・決裁者）かの確認
        const authResult = await requireReceiptApprovalRole(request)
        if (authResult instanceof NextResponse) {
            return authResult
        }

        const data = await request.json()
        const flowerIds: unknown = data?.flowerIds
        if (!Array.isArray(flowerIds) || flowerIds.length === 0 || !flowerIds.every((id) => typeof id === 'string' && /^\d+$/.test(id))) {
            return NextResponse.json({ error: '承認する供花を指定してください' }, { status: 400 })
        }
        const approve = data?.approve === true
        const userId = BigInt(authResult.payload.sub)

        const result = await prisma.$transaction(async (tx) => {
            const latestPayments = await Promise.all(flowerIds.map((id) => findLatestFlowerPayment(tx, BigInt(id))))
            if (latestPayments.some((p) => p?.status !== 'PAID')) {
                return { error: '入金登録されていない供花があるため、領収書を承認できません' } as const
            }
            const updated = await tx.payment.updateMany({
                where: { id: { in: latestPayments.map((p) => p!.id) } },
                data: approve
                    ? { receiptApprovedById: userId, receiptApprovedAt: new Date() }
                    : { receiptApprovedById: null, receiptApprovedAt: null },
            })
            return { count: updated.count } as const
        })

        if ('error' in result) {
            return NextResponse.json({ error: result.error }, { status: 400 })
        }
        return NextResponse.json({ count: result.count })
    } catch (error: any) {
        console.error('Flower receipt approval error:', error)
        return NextResponse.json({ error: 'Internal server error', message: error.message }, { status: 500 })
    }
}
