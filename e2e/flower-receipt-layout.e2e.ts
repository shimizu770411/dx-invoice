// 供花の領収書の配置と日付の通しテスト（客先依頼 2026-12-22）。
// - 1ページに2枚並べるとき、下の1枚だけを6mm下げる（上の1枚はそのままの位置）。
//   そのままだと下の端が印刷範囲から約1.2mmはみ出すので、領収書の枠の中の下の余白を詰める
// - 右上の日付は発行日ではなく支払い日（入金済みにした日）。1枚に複数の供花が載るときは最後に入金された日
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { prisma } from '@/lib/prisma'
import { signToken } from '@/lib/jwt'
import { assertLocalEnvironment, BASE_URL } from './helpers/env'
import { gotoAndSettle, openSession, type Session } from './helpers/session'
import { cleanupTestCases, createTestCase } from './helpers/testData'
import { A4_WIDTH_MM, PX_PER_MM, RENDER_PDF_MARGIN_PX } from '@/app/(protected)/pdf/components/pdfLayoutConstants'

// 下の1枚を下げる幅（客先依頼 2026-12-22）
const LOWER_RECEIPT_SHIFT_MM = 6
// ブラウザの端数の丸め
const SUBPIXEL_TOLERANCE_PX = 1
// 支払い日として入れる日（日本時間 11/21 と 11/23。テスト実行日とは重ならない過去の日）
const PAID_AT_A = new Date('2026-11-21T03:00:00Z')
const PAID_AT_B1 = new Date('2026-11-22T03:00:00Z')
const PAID_AT_B2 = new Date('2026-11-23T03:00:00Z')

// PDFの1ページの幅（A4縦の短い辺から左右の余白を引く）。高さは幅で決まるので、計測もこの幅で行う
const PDF_PORTRAIT_CONTENT_WIDTH_PX = Math.floor(A4_WIDTH_MM * PX_PER_MM) - RENDER_PDF_MARGIN_PX * 2
const DEFAULT_VIEWPORT = { width: 1600, height: 1200 }

const TEST_FAMILY_NAME = '比嘉'

type SlotView = { slotTop: number; boxTop: number; boxBottom: number; slotBottom: number; date: string; name: string }

async function readSlots(page: Page, customerId: string): Promise<SlotView[]> {
    // PDF生成（lib/puppeteer.ts）と同じく、印刷する部分だけを残してPDFの幅で並べる
    await page.setViewport({ ...DEFAULT_VIEWPORT, width: PDF_PORTRAIT_CONTENT_WIDTH_PX })
    await gotoAndSettle(page, `/pdf/flower/${customerId}`)
    await page.evaluate(async () => {
        const content = document.getElementById('flower-pdf-content')!
        document.body.innerHTML = content.outerHTML
        document.body.style.margin = '0'
        document.body.style.padding = '0'
        await document.fonts.ready
    })
    const slots = await page.evaluate(() =>
        Array.from(document.querySelectorAll('[data-e2e="flower-receipt-slot"]')).map((slot) => {
            const box = slot.querySelector('[data-e2e="flower-receipt"]')!
            const s = slot.getBoundingClientRect()
            const b = box.getBoundingClientRect()
            return {
                slotTop: s.top,
                slotBottom: s.bottom,
                boxTop: b.top,
                boxBottom: b.bottom,
                date: (box.querySelector('[data-e2e="flower-receipt-date"]')?.textContent ?? '').replace(/\s/g, ''),
                name: (box.querySelector('[data-e2e="flower-receipt-addressee"]')?.textContent ?? '').trim(),
            }
        })
    )
    await page.setViewport(DEFAULT_VIEWPORT)
    return slots
}

describe('供花の領収書の配置と日付', () => {
    let session: Session
    let page: Page
    let customerId = ''
    const createdFlowerIds: string[] = []

    const base = {
        flowerBillingTargetId: '',
        labelName: '',
        paymentMethod: 'VENUE',
        billToName: '',
        billToAddress: '',
        billToTel: '',
        amount: 15000,
        isPaid: true,
        receiptNo: '',
    }
    const create = async (body: Partial<typeof base>, paidAt: Date) => {
        const res = await session.api('POST', `/flowers/customers/${customerId}/flowers`, { ...base, ...body })
        expect(res.status, `${body.labelName} の登録`).toBe(200)
        createdFlowerIds.push(res.json.id)
        // 入金済みにした日は登録した日時になるので、テスト用の供花だけ過去の日に置き換える
        await prisma.payment.updateMany({ where: { targetType: 'FLOWER', flowerId: BigInt(res.json.id) }, data: { paidAt } })
        return res.json.id as string
    }

    beforeAll(async () => {
        assertLocalEnvironment()
        const clerk = await prisma.user.findFirst({ where: { role: 'CLERK', isActive: true }, orderBy: { id: 'asc' } })
        if (!clerk) throw new Error('E2E: 事務員のユーザーがいません')
        const clerkToken = signToken({ sub: clerk.id.toString(), tel: clerk.tel })
        session = await openSession()
        page = await session.newPage()
        customerId = await createTestCase(session, '供花領収書配置')
        // 明細の「〇〇家 供花代として」は故人の姓から作る。テスト用の長い故人名のままだと2行に折り返して実際より高くなるので、ふだんの長さの姓を入れる
        await prisma.customer.update({ where: { id: BigInt(customerId) }, data: { deceasedLastName: TEST_FAMILY_NAME } })
        // 1枚目: 供花1件。2枚目: 同じ請求先・同じ領収書No.の供花2件（入金日が違う）
        const a = await create({ labelName: '配置テストA', receiptNo: '710001' }, PAID_AT_A)
        const billTo = { paymentMethod: 'TRANSFER', billToName: '株式会社配置テスト', billToAddress: '沖縄県那覇市テスト1-1' }
        const b1 = await create({ ...billTo, labelName: '株式会社配置テスト', receiptNo: '710002' }, PAID_AT_B2)
        const b2 = await create({ ...billTo, labelName: '株式会社配置テスト 2', receiptNo: '710002' }, PAID_AT_B1)
        const res = await fetch(`${BASE_URL}/api/payments/flower-receipt-approval`, {
            method: 'POST',
            headers: { cookie: `access_token=${clerkToken}`, 'content-type': 'application/json' },
            body: JSON.stringify({ flowerIds: [a, b1, b2], approve: true }),
        })
        expect(res.status, '承認').toBe(200)
    })

    afterAll(async () => {
        await session?.close()
        await prisma.operationLog.deleteMany({
            where: { entityType: 'FLOWER', entityId: { in: createdFlowerIds.map((id) => BigInt(id)) } },
        })
        await cleanupTestCases()
    })

    it('下の1枚だけが、上の余白に加えて6mm下がり、下の端が切れない。上の1枚はそのまま', async () => {
        const slots = await readSlots(page, customerId)
        expect(slots).toHaveLength(2)
        const [upper, lower] = slots
        expect(upper.boxTop - upper.slotTop).toBeCloseTo(0, 0)
        expect(lower.boxTop - lower.slotTop).toBeGreaterThan(
            RENDER_PDF_MARGIN_PX + LOWER_RECEIPT_SHIFT_MM * PX_PER_MM - SUBPIXEL_TOLERANCE_PX
        )
        expect(lower.boxTop - lower.slotTop).toBeLessThan(
            RENDER_PDF_MARGIN_PX + LOWER_RECEIPT_SHIFT_MM * PX_PER_MM + SUBPIXEL_TOLERANCE_PX
        )
        expect(lower.boxBottom, '下の1枚の下の端が用紙の半分の枠に収まる').toBeLessThanOrEqual(
            lower.slotBottom + SUBPIXEL_TOLERANCE_PX
        )
    })

    it('右上の日付は支払い日。複数の供花が載る1枚は最後に入金された日', async () => {
        const slots = await readSlots(page, customerId)
        expect(slots.map((s) => s.name)).toEqual(['配置テストA', '株式会社配置テスト'])
        expect(slots[0].date).toMatch(/11月21日$/)
        expect(slots[1].date).toMatch(/11月23日$/)
    })
})
