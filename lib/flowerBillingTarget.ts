import * as crypto from 'crypto'
import { Prisma } from '@phoenix-jpn/db'

/**
 * 供花と請求先（請求書の宛名単位）の紐付け（サーバー側）。
 * 請求書は請求先ごとに1枚なので、宛名・住所・電話が同じ供花は同じ請求先にまとめる。
 * 2026-12 から請求先は振込のときだけ必須になったため、宛名と住所の両方がある供花だけを紐付ける。
 */

/** 請求先を見分けるキー（宛名・住所・電話）。既存の請求先（flower_billing_targets.bill_to_key）と同じ作り方 */
export function generateBillToKey(name: string, address: string, tel?: string | null): string {
    const data = `${name}|${address}|${tel || ''}`
    return crypto.createHash('sha256').update(data).digest('hex')
}

type BillTo = { billToName: string | null; billToAddress: string | null; billToTel: string | null }

/**
 * 供花の請求先を付け直す。今の紐付けを外し、宛名と住所があれば同じキーの請求先（無ければ作る）へ紐付ける。
 * 戻り値は紐付けた請求先のID（紐付けなければ null）。必ずトランザクションの中で呼ぶこと
 * （外してから付けるので、途中で失敗するとどの請求先にも属さない供花が残る）。
 */
export async function relinkFlowerBillingTarget(
    tx: Prisma.TransactionClient,
    params: { customerId: bigint; flowerId: bigint; billTo: BillTo }
): Promise<bigint | null> {
    const { customerId, flowerId, billTo } = params
    await tx.flowerBillingTargetItem.deleteMany({ where: { flowerId } })

    if (!billTo.billToName || !billTo.billToAddress) return null

    const billToKey = generateBillToKey(billTo.billToName, billTo.billToAddress, billTo.billToTel)
    const target = await tx.flowerBillingTarget.upsert({
        where: { customerId_billToKey: { customerId, billToKey } },
        update: {},
        create: {
            customerId,
            billToName: billTo.billToName,
            billToAddress: billTo.billToAddress,
            billToTel: billTo.billToTel,
            billToKey,
        },
    })
    await tx.flowerBillingTargetItem.create({ data: { flowerBillingTargetId: target.id, flowerId } })
    return target.id
}
