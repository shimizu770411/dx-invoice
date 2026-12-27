import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireAuth } from '@/lib/auth-middleware'
import { serializeBigInt } from '@/lib/prisma-utils'
import { recordOperationLog } from '@/lib/operationLog'
import { OperationAction, OperationEntityType } from '@phoenix-jpn/db'
import { parseFlowerSaveInput } from '@/lib/flowerFields'
import { relinkFlowerBillingTarget } from '@/lib/flowerBillingTarget'
import { createFlowerPaidRecord, LATEST_FLOWER_PAYMENT_INCLUDE, toFlowerPaymentState } from '@/lib/flowerPayment'

// 供花一覧（請求先でまとめない1つの一覧）。供花一覧画面と、供花の請求書・領収書PDFが使う。
// 並びは登録順（請求書・領収書の請求先の並びもこの順で決まる）
export async function GET(request: NextRequest, props: { params: Promise<{ customerId: string }> }) {
    const params = await props.params
    try {
        const authResult = await requireAuth(request)
        if (authResult instanceof NextResponse) return authResult

        const { customerId } = params

        const flowers = await prisma.flower.findMany({
            where: { customerId: BigInt(customerId) },
            include: {
                billingTargetItems: { take: 1 },
                ...LATEST_FLOWER_PAYMENT_INCLUDE,
            },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        })

        const result = flowers.map(({ billingTargetItems, payments, ...f }) => ({
            ...f,
            id: f.id.toString(),
            customerId: f.customerId.toString(),
            flowerBillingTargetId: billingTargetItems[0]?.flowerBillingTargetId.toString() ?? null,
            ...toFlowerPaymentState(payments),
        }))

        return NextResponse.json(serializeBigInt(result))
    } catch (error: any) {
        console.error('Get flowers error:', error)
        return NextResponse.json({ error: 'Internal server error', message: error.message }, { status: 500 })
    }
}

// 供花の新規登録。宛名と住所があれば請求先に紐付け、領収済みなら入金記録も作る
export async function POST(request: NextRequest, props: { params: Promise<{ customerId: string }> }) {
    const params = await props.params
    try {
        const authResult = await requireAuth(request)
        if (authResult instanceof NextResponse) return authResult

        const customerId = BigInt(params.customerId)
        const parsed = parseFlowerSaveInput(await request.json())
        if ('error' in parsed) {
            return NextResponse.json({ error: parsed.error }, { status: 400 })
        }
        const { input } = parsed

        // 供花の作成・請求先の紐付け・入金記録は必ずまとめて行う。
        // 途中で失敗すると、請求書から漏れる供花や、領収済みにならない供花が残る
        const result = await prisma.$transaction(async (tx) => {
            const created = await tx.flower.create({
                data: {
                    customerId,
                    requesterName: input.requesterName,
                    labelName: input.labelName,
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
                customerId,
                flowerId: created.id,
                billTo: input,
            })
            if (input.isPaid) {
                await createFlowerPaidRecord(tx, {
                    flower: created,
                    userId: authResult.payload.sub,
                    receiptNo: input.receiptNo,
                })
            }
            return { flower: created, targetId }
        })
        const { flower, targetId } = result

        await recordOperationLog({
            userId: authResult.payload.sub,
            action: OperationAction.CREATE,
            entityType: OperationEntityType.FLOWER,
            entityId: flower.id,
        })

        return NextResponse.json(
            serializeBigInt({
                ...flower,
                id: flower.id.toString(),
                customerId: flower.customerId.toString(),
                flowerBillingTargetId: targetId?.toString() ?? null,
            })
        )
    } catch (error: any) {
        console.error('Create flower error:', error)
        return NextResponse.json({ error: 'Internal server error', message: error.message }, { status: 500 })
    }
}
