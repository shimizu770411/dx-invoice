// 供花の請求書・領収書の宛名・敬称・数量の通しテスト（客先要望 2026-12-27）。
// - 長い宛名（団体名）は文字を縮めて1行に収め、敬称と重ならない。短い宛名は今までどおりの大きさ
// - 宛名の敬称は様・御中から選べる。同じ請求先でも敬称が違えば別の1枚になる
// - 数量は「1基」「1対」から選べる。指定しない（既存データ）は様・1基
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { prisma } from '@/lib/prisma'
import { signToken } from '@/lib/jwt'
import { assertLocalEnvironment, BASE_URL } from './helpers/env'
import { gotoAndSettle, openSession, type Session } from './helpers/session'
import { cleanupTestCases, createTestCase } from './helpers/testData'
import { A4_WIDTH_MM, PX_PER_MM, RENDER_PDF_MARGIN_PX } from '@/app/(protected)/pdf/components/pdfLayoutConstants'

// PDFの1ページの幅（A4縦の短い辺から左右の余白を引く）。PDF生成と同じ幅で並べて計測する
const PDF_PORTRAIT_CONTENT_WIDTH_PX = Math.floor(A4_WIDTH_MM * PX_PER_MM) - RENDER_PDF_MARGIN_PX * 2
const DEFAULT_VIEWPORT = { width: 1600, height: 1200 }
// ブラウザの端数の丸め
const SUBPIXEL_TOLERANCE_PX = 1
// 宛名の文字の大きさ（収まるときの大きさ）。請求書は1.2rem、領収書は text-2xl
const INVOICE_ADDRESSEE_BASE_PX = 19.2
const RECEIPT_ADDRESSEE_BASE_PX = 24

const TEST_FAMILY_NAME = '城間'
// 客先から報告のあった、収まらなかった宛名
const LONG_NAME = '沖縄トヨタグループ労働組合'
const SHORT_NAME = '山田 太郎'

type SheetView = {
    name: string
    honorific: string
    quantities: string[]
    fontPx: number
    /** 宛名が「…」で切れている */
    truncated: boolean
    /** 宛名の右端が敬称の左端より右にある（重なっている） */
    overlapsHonorific: boolean
}

async function readSheets(
    page: Page,
    path: string,
    contentId: string,
    prefix: 'flower-invoice' | 'flower-receipt'
): Promise<SheetView[]> {
    // PDF生成（lib/puppeteer.ts）と同じく、印刷する部分だけを残してPDFの幅で並べる
    await page.setViewport({ ...DEFAULT_VIEWPORT, width: PDF_PORTRAIT_CONTENT_WIDTH_PX })
    await gotoAndSettle(page, path)
    await page.evaluate(async (id) => {
        const content = document.getElementById(id)!
        document.body.innerHTML = content.outerHTML
        document.body.style.margin = '0'
        document.body.style.padding = '0'
        await document.fonts.ready
    }, contentId)
    const sheets = await page.evaluate(
        (p, tolerance) =>
            Array.from(document.querySelectorAll(`[data-e2e="${p}"]`)).map((sheet) => {
                const addressee = sheet.querySelector(`[data-e2e="${p}-addressee"]`)!
                const honorific = sheet.querySelector(`[data-e2e="${p}-honorific"]`)!
                // 自動縮小部品の中の、文字そのものを持つ要素
                const text = addressee.querySelector(':scope > div > div') as HTMLElement
                const textRect = text.getBoundingClientRect()
                // 文字が実際に占める幅（中央寄せのときは要素の幅より狭い）
                const range = document.createRange()
                range.selectNodeContents(text)
                const glyphRight = range.getBoundingClientRect().right
                return {
                    name: (text.textContent ?? '').trim(),
                    honorific: (honorific.textContent ?? '').trim(),
                    quantities: Array.from(sheet.querySelectorAll(`[data-e2e="${p}-quantity"]`)).map((q) =>
                        (q.textContent ?? '').trim()
                    ),
                    fontPx: parseFloat(getComputedStyle(text).fontSize),
                    truncated: text.scrollWidth > text.clientWidth + tolerance,
                    overlapsHonorific:
                        Math.min(glyphRight, textRect.right) > honorific.getBoundingClientRect().left + tolerance,
                }
            }),
        prefix,
        SUBPIXEL_TOLERANCE_PX
    )
    await page.setViewport(DEFAULT_VIEWPORT)
    return sheets
}

describe('供花の請求書・領収書の宛名・敬称・数量', () => {
    let session: Session
    let page: Page
    let customerId = ''
    const createdFlowerIds: string[] = []

    const billTo = { paymentMethod: 'TRANSFER', billToAddress: '沖縄県那覇市テスト1-1', billToTel: '' }
    const create = async (body: Record<string, unknown>) => {
        const res = await session.api('POST', `/flowers/customers/${customerId}/flowers`, {
            flowerBillingTargetId: '',
            kind: '生花',
            amount: 15000,
            isPaid: false,
            receiptNo: '',
            ...billTo,
            ...body,
        })
        expect(res.status, `${body.labelName} の登録`).toBe(200)
        createdFlowerIds.push(res.json.id)
        return res.json.id as string
    }

    beforeAll(async () => {
        assertLocalEnvironment()
        const clerk = await prisma.user.findFirst({ where: { role: 'CLERK', isActive: true }, orderBy: { id: 'asc' } })
        if (!clerk) throw new Error('E2E: 事務員のユーザーがいません')
        const clerkToken = signToken({ sub: clerk.id.toString(), tel: clerk.tel })
        session = await openSession()
        page = await session.newPage()
        customerId = await createTestCase(session, '供花敬称数量')
        await prisma.customer.update({ where: { id: BigInt(customerId) }, data: { deceasedLastName: TEST_FAMILY_NAME } })

        // 1枚目: 長い団体名・御中・1対。2枚目: 同じ請求先で敬称だけ様（別の1枚になる）。どちらも領収済み
        const a = await create({
            labelName: LONG_NAME,
            billToName: LONG_NAME,
            billToHonorific: '御中',
            unit: '対',
            isPaid: true,
            receiptNo: '720001',
        })
        const b = await create({
            labelName: `${LONG_NAME} 2`,
            billToName: LONG_NAME,
            billToHonorific: '様',
            unit: '基',
            isPaid: true,
            receiptNo: '720001',
        })
        // 3枚目: 短い個人名。敬称・単位を送らない（既存データと同じ扱いになる）。未入金なので請求書だけ
        await create({ labelName: SHORT_NAME, billToName: SHORT_NAME })

        const res = await fetch(`${BASE_URL}/api/payments/flower-receipt-approval`, {
            method: 'POST',
            headers: { cookie: `access_token=${clerkToken}`, 'content-type': 'application/json' },
            body: JSON.stringify({ flowerIds: [a, b], approve: true }),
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

    it('請求書: 敬称ごとに1枚。数量は選んだ単位。長い宛名は縮めて1行に収まり、敬称と重ならない', async () => {
        const sheets = await readSheets(
            page,
            `/pdf/flower-invoice/${customerId}`,
            'flower-invoice-pdf-content',
            'flower-invoice'
        )
        expect(sheets.map((s) => [s.name, s.honorific, s.quantities])).toEqual([
            [LONG_NAME, '御中', ['1対']],
            [LONG_NAME, '様', ['1基']],
            [SHORT_NAME, '様', ['1基']],
        ])
        for (const s of sheets) {
            expect(s.truncated, `${s.name} が切れていない`).toBe(false)
            expect(s.overlapsHonorific, `${s.name} が敬称と重ならない`).toBe(false)
        }
        expect(sheets[0].fontPx, '長い宛名は縮む').toBeLessThan(INVOICE_ADDRESSEE_BASE_PX)
        expect(sheets[2].fontPx, '短い宛名は今までどおりの大きさ').toBeCloseTo(INVOICE_ADDRESSEE_BASE_PX, 1)
    })

    it('領収書: 敬称・数量が請求書と同じに出る。長い宛名も1行に収まり、敬称と重ならない', async () => {
        const sheets = await readSheets(page, `/pdf/flower/${customerId}`, 'flower-pdf-content', 'flower-receipt')
        expect(sheets.map((s) => [s.name, s.honorific, s.quantities])).toEqual([
            [LONG_NAME, '御中', ['1対']],
            [LONG_NAME, '様', ['1基']],
        ])
        for (const s of sheets) {
            expect(s.truncated, `${s.name} が切れていない`).toBe(false)
            expect(s.overlapsHonorific, `${s.name} が敬称と重ならない`).toBe(false)
            expect(s.fontPx).toBeLessThanOrEqual(RECEIPT_ADDRESSEE_BASE_PX)
        }
    })
})
