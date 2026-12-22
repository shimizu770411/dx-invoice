import { NextRequest, NextResponse } from 'next/server'
import { requireAdmin, requireAuth } from '@/lib/auth-middleware'
import { serializeBigInt } from '@/lib/prisma-utils'
import { prisma } from '@/lib/prisma'
import { deleteCaseWithArchive } from '@/lib/caseDeletion'
import { toActiveAsOfMonth } from '@/lib/membershipActiveMonth'

// 関連データの保存（テーブルごとにJSON化）と削除を1トランザクションで行うため、既定の5秒では足りない場合がある
const CASE_DELETION_TX_TIMEOUT_MS = 30_000

export async function GET(request: NextRequest, props: { params: Promise<{ id: string }> }) {
    const params = await props.params
    try {
        const { id } = params

        // 顧客を取得
        const customer = await prisma.customer.findUnique({
            where: { id: BigInt(id) },
            include: {
                chiefMournerCity: true,
                chiefMournerTown: true,
                store: true,
                memberships: {
                    orderBy: { rowNo: 'asc' },
                },
                estimates: {
                    include: {
                        items: {
                            include: {
                                productItem: true,
                                productVariant: true,
                            },
                            orderBy: { sortNo: 'asc' },
                        },
                    },
                },
                invoices: {
                    include: {
                        items: {
                            include: {
                                productItem: true,
                                productVariant: true,
                            },
                            orderBy: { sortNo: 'asc' },
                        },
                    },
                },
            },
        })

        if (!customer) {
            return NextResponse.json({ error: '顧客が見つかりません' }, { status: 404 })
        }

        // レスポンスを返す
        return NextResponse.json(
            serializeBigInt({
                ...customer,
                id: customer.id.toString(),
                chiefMournerCityId: customer.chiefMournerCityId?.toString(),
                chiefMournerTownId: customer.chiefMournerTownId?.toString(),
                storeId: customer.storeId?.toString(),
                memberships: customer.memberships.map((m: any) => ({
                    ...m,
                    id: m.id.toString(),
                    customerId: m.customerId.toString(),
                })),
            })
        )
    } catch (error: any) {
        console.error('Get customer error:', error)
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

        const { id } = params
        const data = await request.json()

        // バリデーション: 必須フィールド
        if (!data.receptionAt || typeof data.receptionAt !== 'string') {
            return NextResponse.json({ error: '受付日は必須です' }, { status: 400 })
        }

        if (!data.deceasedName || typeof data.deceasedName !== 'string' || data.deceasedName.trim() === '') {
            return NextResponse.json({ error: '故人名は必須です' }, { status: 400 })
        }

        // 空文字列をnullに変換するヘルパー関数
        const toNullIfEmpty = (value: any) => {
            if (value === '' || value === undefined) return null
            return value
        }

        // 数値に変換するヘルパー関数
        const toIntOrNull = (value: any) => {
            if (value === '' || value === undefined || value === null) return null
            const num = parseInt(value, 10)
            return isNaN(num) ? null : num
        }

        // Gender enumの値を検証
        const validGenders = ['MALE', 'FEMALE', 'OTHER']
        const gender = data.gender && validGenders.includes(data.gender) ? data.gender : null

        // 顧客データを準備
        const customerData: any = {
            deceasedName: data.deceasedName || '',
            deceasedLastName: toNullIfEmpty(data.deceasedLastName),
            deceasedFirstName: toNullIfEmpty(data.deceasedFirstName),
            gender: gender,
            age: toIntOrNull(data.age),
            religion: toNullIfEmpty(data.religion),
            estimateDisplayName: toNullIfEmpty(data.estimateDisplayName),
            receptionAt: data.receptionAt ? new Date(data.receptionAt) : null,
            diedAt: data.diedAt ? new Date(data.diedAt) : null,
            diedAtTimeUnspecified: Boolean(data.diedAtTimeUnspecified),
            storeId: data.storeId ? BigInt(data.storeId) : null,
            chiefMournerName: toNullIfEmpty(data.chiefMournerName),
            chiefMournerLastName: toNullIfEmpty(data.chiefMournerLastName),
            chiefMournerFirstName: toNullIfEmpty(data.chiefMournerFirstName),
            chiefMournerRelation: toNullIfEmpty(data.chiefMournerRelation),
            chiefMournerCityId: data.chiefMournerCityId ? BigInt(data.chiefMournerCityId) : null,
            chiefMournerTownId: data.chiefMournerTownId ? BigInt(data.chiefMournerTownId) : null,
            chiefMournerAddress: toNullIfEmpty(data.chiefMournerAddress),
            chiefMournerTel: toNullIfEmpty(data.chiefMournerTel),
            payerName: toNullIfEmpty(data.payerName),
            payerRelation: toNullIfEmpty(data.payerRelation),
            payerAddress: toNullIfEmpty(data.payerAddress),
            payerTel: toNullIfEmpty(data.payerTel),
            pickupPlace: toNullIfEmpty(data.pickupPlace),
            wakeAt: data.wakeAt ? new Date(data.wakeAt) : null,
            wakeAtTimeUnspecified: Boolean(data.wakeAtTimeUnspecified),
            wakePlace: toNullIfEmpty(data.wakePlace),
            departureAt: data.departureAt ? new Date(data.departureAt) : null,
            departureAtTimeUnspecified: Boolean(data.departureAtTimeUnspecified),
            departurePlace: toNullIfEmpty(data.departurePlace),
            funeralFrom: data.funeralFrom ? new Date(data.funeralFrom) : null,
            funeralTo: data.funeralTo ? new Date(data.funeralTo) : null,
            funeralPlace: toNullIfEmpty(data.funeralPlace),
            returnAt: data.returnAt ? new Date(data.returnAt) : null,
            returnAtTimeUnspecified: Boolean(data.returnAtTimeUnspecified),
            returnPlace: toNullIfEmpty(data.returnPlace),
            // 会員証欄（memberCardNote）は案件編集画面の項目ではなく、
            // 見積・請求書の保存（PUT /api/estimates/[id] 等）でのみ更新する
        }

        // 顧客本体と会員情報は必ずまとめて更新する。
        // 会員情報は「全削除してから作り直す」作りなので、削除が済んだあとに作成が失敗すると
        // その案件の会員情報が消えたまま残る。会員情報は会費入金額の元データなので、
        // 消えるとそれ以降その案件の見積・請求書が会費入金を控除しない金額で計算される。
        const customer = await prisma.$transaction(async (tx) => {
            const updated = await tx.customer.update({
                where: { id: BigInt(id) },
                data: customerData,
                include: {
                    chiefMournerCity: true,
                    chiefMournerTown: true,
                },
            })

            if (data.memberships) {
                await tx.customerMembership.deleteMany({
                    where: { customerId: BigInt(id) },
                })

                // トランザクション内は1件ずつ順に流す（並行実行すると接続を奪い合う）
                const rows = data.memberships.filter((m: any) => m.rowNo >= 1 && m.rowNo <= 3)
                for (const membership of rows) {
                    await tx.customerMembership.create({
                        data: {
                            customerId: BigInt(id),
                            rowNo: membership.rowNo,
                            memberNo: toNullIfEmpty(membership.memberNo),
                            joinedAt: membership.joinedAt ? new Date(membership.joinedAt) : null,
                            memberName: toNullIfEmpty(membership.memberName),
                            courseUnits: toIntOrNull(membership.courseUnits),
                            maturityAmount: toIntOrNull(membership.maturityAmount),
                            paymentAmountOnce: toIntOrNull(membership.paymentAmountOnce),
                            paymentTimes: toIntOrNull(membership.paymentTimes),
                            paymentAmount: toIntOrNull(membership.paymentAmount),
                            salesStaffName: toNullIfEmpty(membership.salesStaffName),
                            relationToDeceased: toNullIfEmpty(membership.relationToDeceased),
                            status: toNullIfEmpty(membership.status),
                            // 完納日は「完納」のときだけ保存する
                            completedAt:
                                membership.status === 'COMPLETED' && membership.completedAt
                                    ? new Date(membership.completedAt)
                                    : null,
                            // 現在の月は「継続中」のときだけ保存する（1〜12）
                            activeAsOfMonth: toActiveAsOfMonth(membership.status, membership.activeAsOfMonth),
                        },
                    })
                }
            }

            return updated
        })

        // レスポンスを返す
        return NextResponse.json(
            serializeBigInt({
                ...customer,
                id: customer.id.toString(),
                chiefMournerCityId: customer.chiefMournerCityId?.toString(),
                chiefMournerTownId: customer.chiefMournerTownId?.toString(),
            })
        )
    } catch (error: any) {
        console.error('Update customer error:', error)
        return NextResponse.json({ error: 'Internal server error', message: error.message }, { status: 500 })
    }
}

// 案件の削除（管理者のみ）。関連データ一式を削除済みテーブルへ保存してから消す（lib/caseDeletion.ts）
export async function DELETE(request: NextRequest, props: { params: Promise<{ id: string }> }) {
    const params = await props.params
    try {
        const authResult = await requireAdmin(request)
        if (authResult instanceof NextResponse) return authResult

        const result = await prisma.$transaction(
            (tx) => deleteCaseWithArchive(tx, BigInt(params.id), authResult.payload.sub),
            { timeout: CASE_DELETION_TX_TIMEOUT_MS }
        )
        if (!result) {
            return NextResponse.json({ error: '案件が見つかりません' }, { status: 404 })
        }
        return NextResponse.json(serializeBigInt(result))
    } catch (error: any) {
        console.error('Delete customer error:', error)
        return NextResponse.json({ error: 'Internal server error', message: error.message }, { status: 500 })
    }
}
