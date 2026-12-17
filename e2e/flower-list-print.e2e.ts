// 供花一覧印刷の通しテスト（客先依頼 2026-12-17）。
// 紙の一覧表と同じ形（A4横・1ページ20行、21件目から No.2）で、登録済みの供花をすべて出す。
// 合計は最終ページだけに、税抜の合計と税込の計を出す（画面上部の請求額合計と同じ値）
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { prisma } from '@/lib/prisma'
import { calcFlowerTargetTotal } from '@/lib/flowerTotals'
import { BASE_URL, assertLocalEnvironment } from './helpers/env'
import { gotoAndSettle, openSession, type Session } from './helpers/session'
import { cleanupTestCases, createTestCase } from './helpers/testData'

const FLOWER_COUNT = 21

type ListView = {
    pageNos: string[]
    rowsPerPage: number[]
    rows: { label: string; amount: string; collected: string; remark: string }[]
    subtotal: string[]
    totalWithTax: string[]
    deceased: string
}

async function readList(page: Page, customerId: string): Promise<ListView> {
    await gotoAndSettle(page, `/pdf/flower-list/${customerId}`)
    return page.evaluate(() => {
        const text = (root: ParentNode, key: string) => (root.querySelector(`[data-e2e="${key}"]`)?.textContent ?? '').trim()
        const pages = Array.from(document.querySelectorAll('[data-e2e="flower-list-page"]'))
        const rows = Array.from(document.querySelectorAll('[data-e2e="flower-list-row"]'))
        return {
            pageNos: pages.map((p) => text(p, 'flower-list-page-no')),
            rowsPerPage: pages.map((p) => p.querySelectorAll('[data-e2e="flower-list-row"]').length),
            rows: rows.map((r) => ({
                label: text(r, 'flower-list-label'),
                amount: text(r, 'flower-list-amount'),
                collected: text(r, 'flower-list-collected'),
                remark: text(r, 'flower-list-remark'),
            })),
            subtotal: Array.from(document.querySelectorAll('[data-e2e="flower-list-subtotal"]')).map((e) => e.textContent ?? ''),
            totalWithTax: Array.from(document.querySelectorAll('[data-e2e="flower-list-total-with-tax"]')).map(
                (e) => e.textContent ?? ''
            ),
            deceased: text(document, 'flower-list-deceased'),
        }
    })
}

describe('供花一覧印刷', () => {
    let session: Session
    let page: Page
    let customerId = ''
    const createdFlowerIds: string[] = []
    const amounts: number[] = []

    const base = {
        flowerBillingTargetId: '',
        labelName: '',
        paymentMethod: 'VENUE',
        billToName: '',
        billToAddress: '',
        billToTel: '',
        amount: 16500,
        isPaid: true,
        receiptNo: '',
    }
    const create = async (body: Partial<typeof base>) => {
        const res = await session.api('POST', `/flowers/customers/${customerId}/flowers`, { ...base, ...body })
        expect(res.status, `${body.labelName} の登録`).toBe(200)
        createdFlowerIds.push(res.json.id)
        amounts.push(body.amount ?? base.amount)
    }

    beforeAll(async () => {
        assertLocalEnvironment()
        session = await openSession()
        page = await session.newPage()
        customerId = await createTestCase(session, '供花一覧印刷')
        // 1件目: 振込（未入金）、2件目: きよらか（入金済）、3件目: 式場支払い（未入金）、残り: 式場支払い（入金済）
        await create({
            labelName: '一覧テスト振込',
            paymentMethod: 'TRANSFER',
            billToName: '一覧テスト請求先',
            billToAddress: '那覇市',
            amount: 33000,
            isPaid: false,
        })
        await create({ labelName: '一覧テストきよらか', paymentMethod: 'KIYORAKA', receiptNo: '800001' })
        await create({ labelName: '一覧テスト未入金', isPaid: false, amount: 22000 })
        for (let i = 4; i <= FLOWER_COUNT; i++) {
            await create({ labelName: `一覧テスト${i}`, receiptNo: `8000${String(i).padStart(2, '0')}` })
        }
    })

    afterAll(async () => {
        await session?.close()
        // 供花の操作ログは案件と外部キーでつながっておらず、案件を消しても残るので先に消す
        await prisma.operationLog.deleteMany({
            where: { entityType: 'FLOWER', entityId: { in: createdFlowerIds.map((id) => BigInt(id)) } },
        })
        await cleanupTestCases()
    })

    it('21件なら2ページ（No.1・No.2）、各ページ20行で、21件目は2ページ目の先頭', async () => {
        const view = await readList(page, customerId)
        expect(view.pageNos).toEqual(['No.1', 'No.2'])
        expect(view.rowsPerPage).toEqual([20, 20])
        expect(view.rows[0].label).toBe('一覧テスト振込')
        expect(view.rows[20].label).toBe(`一覧テスト${FLOWER_COUNT}`)
        // 2ページ目の残りは空行
        expect(view.rows[21]).toEqual({ label: '', amount: '', collected: '', remark: '' })
        expect(view.deceased).toContain('供花一覧印刷')
    })

    it('備考と集金日は紙と同じ表記（振込=別途請求、きよらか、式場支払いは入金で領収済／未入金）', async () => {
        const view = await readList(page, customerId)
        expect(view.rows.slice(0, 4).map((r) => r.remark)).toEqual(['別途請求', 'きよらか', '未入金', '領収済'])
        expect(view.rows[0].collected).toBe('')
        expect(view.rows[1].collected).toMatch(/^\d{1,2}\/\d{1,2}No\.800001$/)
        expect(view.rows[0].amount).toBe('33,000')
    })

    it('合計は最終ページだけに出て、画面上部の請求額合計（税抜）と一致する', async () => {
        const expected = calcFlowerTargetTotal({ flowers: amounts.map((amount) => ({ amount })) })
        const view = await readList(page, customerId)
        expect(view.subtotal).toEqual([`¥${expected.subtotal.toLocaleString()}`])
        expect(view.totalWithTax).toEqual([`¥${expected.totalWithTax.toLocaleString()}`])

        await gotoAndSettle(page, `/flowers/customer/${customerId}`)
        const screenBilled = await page.evaluate(() => document.body.innerText.match(/請求額合計（税抜）\s*¥([\d,]+)/)?.[1] ?? '')
        expect(screenBilled).toBe(expected.subtotal.toLocaleString())
    })

    it('供花一覧の画面に「供花一覧印刷」ボタンがあり押せる', async () => {
        await gotoAndSettle(page, `/flowers/customer/${customerId}`)
        const button = await page.evaluate(() => {
            const b = Array.from(document.querySelectorAll('button')).find((el) => el.textContent?.trim() === '供花一覧印刷')
            return b ? { disabled: (b as HTMLButtonElement).disabled } : null
        })
        expect(button).toEqual({ disabled: false })
    })

    it('PDFはA4横で2ページ', async () => {
        const res = await fetch(`${BASE_URL}/api/pdf/flower-list/${customerId}`, {
            headers: { cookie: `access_token=${session.token}` },
        })
        expect(res.status).toBe(200)
        expect(res.headers.get('content-type')).toBe('application/pdf')
        const pdf = Buffer.from(await res.arrayBuffer()).toString('latin1')
        const boxes = [...pdf.matchAll(/\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)\s*\]/g)]
        expect(boxes.length, 'ページ数').toBe(2)
        for (const [, width, height] of boxes) expect(Number(width)).toBeGreaterThan(Number(height))
    }, 120_000)
})
