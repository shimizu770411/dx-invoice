import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireAuth } from '@/lib/auth-middleware'
import { serializeBigInt } from '@/lib/prisma-utils'
import { recordOperationLog } from '@/lib/operationLog'
import {
    createFlowerCancelRecord,
    createFlowerPaidRecord,
    findLatestFlowerPayment,
    isFlowerPaid,
} from '@/lib/flowerPayment'
import { parseFlowerSaveInput } from '@/lib/flowerFields'
import { relinkFlowerBillingTarget } from '@/lib/flowerBillingTarget'
import { OperationAction, OperationEntityType } from '@phoenix-jpn/db'

export async function GET(request: NextRequest, props: { params: Promise<{ id: string }> }) {
    const params = await props.params
    try {
        // JWT認証
        const authResult = await requireAuth(request)
        if (authResult instanceof NextResponse) {
            return authResult
        }

        const { id } = params

        // 供花を取得
        const flower = await prisma.flower.findUnique({
            where: { id: BigInt(id) },
        })

        if (!flower) {
            return NextResponse.json({ error: '供花が見つかりません' }, { status: 404 })
        }

        // レスポンスを返す
        return NextResponse.json(
            serializeBigInt({
                ...flower,
                id: flower.id.toString(),
                customerId: flower.customerId.toString(),
            })
        )
    } catch (error: any) {
        console.error('Get flower error:', error)
        return NextResponse.json({ error: 'Internal server error', message: error.message }, { status: 500 })
    }
}

export async function PUT(request: NextRequest, props: { params: Promise<{ id: string }> }) {
    const params = await props.params
    try {
        // JWT認証
        const authResult = await requireAuth(request)
        if (authResult instanceof NextResponse) {
            return authResult
        }

        const flowerId = BigInt(params.id)
        const parsed = parseFlowerSaveInput(await request.json())
        if ('error' in parsed) {
            return NextResponse.json({ error: parsed.error }, { status: 400 })
        }
        const { input } = parsed
        const userId = authResult.payload.sub

        // 入金状態の切り替え・供花の更新・請求先の付け直しは必ずまとめて行う。
        // 途中で失敗すると、入金額と供花の金額が食い違ったり、どの請求先にも属さない供花が残る
        const result = await prisma.$transaction(async (tx) => {
            const flower = await tx.flower.findUnique({ where: { id: flowerId } })
            if (!flower) return { error: '供花が見つかりません', status: 404 } as const

            const latest = await findLatestFlowerPayment(tx, flowerId)
            const wasPaid = latest?.status === 'PAID'

            // 入金済みのまま: 領収№と種類だけ変える。金額・請求先（敬称を含む）・単位は入金額・領収書と食い違うので変えない
            // （種類は金額・領収書に関係しないので、入金済みでも直せる）
            if (wasPaid && input.isPaid) {
                // 領収№が変わると別の領収書（1枚）へ移るので、領収書の承認を外す（移った先で承認し直す）
                const receiptNoChanged = (latest!.receiptNo ?? null) !== (input.receiptNo ?? null)
                await tx.payment.update({
                    where: { id: latest!.id },
                    data: receiptNoChanged
                        ? { receiptNo: input.receiptNo, receiptApprovedById: null, receiptApprovedAt: null }
                        : { receiptNo: input.receiptNo },
                })
                const kept = await tx.flower.update({ where: { id: flowerId }, data: { kind: input.kind } })
                return { flower: kept, targetId: undefined }
            }
            // 領収済みを外した: 先に入金を取り消してから項目を更新する
            if (wasPaid) {
                await createFlowerCancelRecord(tx, { latestPaid: latest!, userId })
            }

            const saved = await tx.flower.update({
                where: { id: flowerId },
                data: {
                    requesterName: input.requesterName,
                    labelName: input.labelName,
                    // 連名は名札に統合済み（読み込み時に名札欄へつないで出している）
                    jointNames: null,
                    billToName: input.billToName,
                    billToAddress: input.billToAddress,
                    billToTel: input.billToTel,
                    billToHonorific: input.billToHonorific,
                    amount: input.amount,
                    unit: input.unit,
                    paymentMethod: input.paymentMethod,
                    kind: input.kind,
                },
            })
            const targetId = await relinkFlowerBillingTarget(tx, {
                customerId: saved.customerId,
                flowerId,
                billTo: input,
            })
            // 領収済みにした: 更新後の金額で入金記録を作る
            if (input.isPaid) {
                await createFlowerPaidRecord(tx, { flower: saved, userId, receiptNo: input.receiptNo })
            }
            return { flower: saved, targetId }
        })

        if ('error' in result) {
            return NextResponse.json({ error: result.error }, { status: result.status })
        }
        const updated = result.flower

        await recordOperationLog({
            userId: authResult.payload.sub,
            action: OperationAction.UPDATE,
            entityType: OperationEntityType.FLOWER,
            entityId: updated.id,
        })

        // レスポンスを返す
        return NextResponse.json(
            serializeBigInt({
                ...updated,
                id: updated.id.toString(),
                customerId: updated.customerId.toString(),
                // 入金済みのまま（領収№だけ変更）の場合は紐付けを変えていないので返さない
                ...(result.targetId !== undefined && { flowerBillingTargetId: result.targetId?.toString() ?? null }),
            })
        )
    } catch (error: any) {
        console.error('Update flower error:', error)
        return NextResponse.json({ error: 'Internal server error', message: error.message }, { status: 500 })
    }
}

export async function DELETE(request: NextRequest, props: { params: Promise<{ id: string }> }) {
    const params = await props.params
    try {
        // JWT認証
        const authResult = await requireAuth(request)
        if (authResult instanceof NextResponse) {
            return authResult
        }

        const { id } = params

        // 供花を取得
        const flower = await prisma.flower.findUnique({
            where: { id: BigInt(id) },
        })

        if (!flower) {
            return NextResponse.json({ error: '供花が見つかりません' }, { status: 404 })
        }
        if (await isFlowerPaid(prisma, flower.id)) {
            return NextResponse.json({ error: '入金済みの供花は削除できません。先に入金を取り消してください' }, { status: 400 })
        }

        // 紐付けの削除と供花の削除は必ずまとめて行う。
        // 紐付けだけ消えて供花が残ると、どの請求先にも属さない供花になり請求から漏れる
        await prisma.$transaction(async (tx) => {
            await tx.flowerBillingTargetItem.deleteMany({
                where: { flowerId: BigInt(id) },
            })
            await tx.flower.delete({
                where: { id: BigInt(id) },
            })
        })

        // レスポンスを返す
        return NextResponse.json({ success: true })
    } catch (error: any) {
        console.error('Delete flower error:', error)
        return NextResponse.json({ error: 'Internal server error', message: error.message }, { status: 500 })
    }
}
