// 供花の新規登録（2026-12 客先仕様書: 名札・支払い方法・請求先・金額・領収済み・領収№）の通しテスト。
// - 請求先（宛名・住所）は振込のときだけ必須。画面を通さないAPI呼び出しでも断る
// - 領収済みで登録すると入金記録（税込額・領収№）ができ、入金済みのまま保存しても金額などは変わらず領収№だけ変わる
// - 領収済みを外して保存すると入金が取り消され、項目が更新される
// - 請求書PDFには振込の供花だけ、領収書PDFには入金済み（承認済み）の供花が支払い方法に関係なく載る
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { prisma } from '@/lib/prisma'
import { calcFlowerAmountWithTax } from '@/lib/flowerTotals'
import { assertLocalEnvironment } from './helpers/env'
import { gotoAndSettle, openSession, settle, type Session } from './helpers/session'
import { cleanupTestCases, createTestCase } from './helpers/testData'

const latestPayment = (flowerId: string) =>
    prisma.payment.findFirst({
        where: { targetType: 'FLOWER', flowerId: BigInt(flowerId) },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    })

const pageText = (page: Page) => page.evaluate(() => document.body.innerText)

const SAVE_WAIT_TIMEOUT_MS = 30_000
const SAVE_POLL_INTERVAL_MS = 300

// 画面から保存した供花がDBに入るまで待つ（見つからなければ null）
async function waitForSavedFlower(customerId: string, requesterName: string) {
    const deadline = Date.now() + SAVE_WAIT_TIMEOUT_MS
    while (Date.now() < deadline) {
        const found = await prisma.flower.findFirst({ where: { customerId: BigInt(customerId), requesterName } })
        if (found) return found
        await new Promise((r) => setTimeout(r, SAVE_POLL_INTERVAL_MS))
    }
    return null
}

describe('供花の新規登録（支払い方法・領収済み）', () => {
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
        isPaid: false,
        receiptNo: '',
    }

    const create = async (body: Partial<typeof base>) => {
        const res = await session.api('POST', `/flowers/customers/${customerId}/flowers`, { ...base, ...body })
        if (res.status === 200) createdFlowerIds.push(res.json.id)
        return res
    }

    beforeAll(async () => {
        assertLocalEnvironment()
        session = await openSession()
        page = await session.newPage()
        customerId = await createTestCase(session, '供花登録')
    })

    afterAll(async () => {
        await session?.close()
        // 供花の操作ログは案件と外部キーでつながっておらず、案件を消しても残るので先に消す
        await prisma.operationLog.deleteMany({
            where: { entityType: 'FLOWER', entityId: { in: createdFlowerIds.map((id) => BigInt(id)) } },
        })
        await cleanupTestCases()
    })

    it('振込は請求先宛名・住所がないと登録できず、式場支払いは請求先なしで登録できる', async () => {
        const transfer = await create({ labelName: '振込 宛名なし', paymentMethod: 'TRANSFER' })
        expect(transfer.status).toBe(400)
        expect(transfer.json?.error).toContain('請求先')

        const venue = await create({ labelName: '親族一同\n山田 花子、山田 次郎', paymentMethod: 'VENUE', isPaid: true })
        expect(venue.status).toBe(200)
        expect(venue.json.requesterName, '依頼主には名札の1行目').toBe('親族一同')
        expect(venue.json.flowerBillingTargetId, '請求先には紐付かない').toBeNull()
        expect((await latestPayment(venue.json.id))?.status, '領収済みで入金記録ができる').toBe('PAID')
    })

    it('領収済み＋領収№で登録すると税込額・領収№の入金記録ができる', async () => {
        const res = await create({
            labelName: '株式会社テスト\n代表取締役 試験 太郎',
            paymentMethod: 'TRANSFER',
            billToName: '株式会社テスト',
            billToAddress: '沖縄県那覇市テスト1-1',
            amount: 20000,
            isPaid: true,
            receiptNo: '625310',
        })
        expect(res.status).toBe(200)
        expect(res.json.flowerBillingTargetId, '振込は請求先に紐付く').not.toBeNull()
        const payment = await latestPayment(res.json.id)
        expect(payment).toMatchObject({ status: 'PAID', receiptNo: '625310', amount: calcFlowerAmountWithTax(20000) })
    })

    it('入金済みのまま保存すると領収№だけ変わり、金額などは変わらない', async () => {
        const flowerId = createdFlowerIds[createdFlowerIds.length - 1]
        const res = await session.api('PUT', `/flowers/${flowerId}`, {
            ...base,
            labelName: '書き換えようとした名札',
            paymentMethod: 'TRANSFER',
            billToName: '株式会社テスト',
            billToAddress: '沖縄県那覇市テスト1-1',
            amount: 99999,
            isPaid: true,
            receiptNo: '625311',
        })
        expect(res.status).toBe(200)
        const flower = await prisma.flower.findUniqueOrThrow({ where: { id: BigInt(flowerId) } })
        expect(flower.amount).toBe(20000)
        expect(flower.labelName).toBe('株式会社テスト\n代表取締役 試験 太郎')
        expect((await latestPayment(flowerId))?.receiptNo).toBe('625311')
    })

    it('領収済みを外して保存すると入金が取り消され、項目が更新される', async () => {
        const flowerId = createdFlowerIds[createdFlowerIds.length - 1]
        const res = await session.api('PUT', `/flowers/${flowerId}`, {
            ...base,
            labelName: '株式会社テスト\n代表取締役 試験 太郎',
            paymentMethod: 'TRANSFER',
            billToName: '株式会社テスト',
            billToAddress: '沖縄県那覇市テスト1-1',
            amount: 30000,
            isPaid: false,
        })
        expect(res.status).toBe(200)
        expect((await latestPayment(flowerId))?.status).toBe('CANCELLED')
        expect((await prisma.flower.findUniqueOrThrow({ where: { id: BigInt(flowerId) } })).amount).toBe(30000)
    })

    it('請求書PDFには振込の供花だけ、領収書PDFには入金済み（承認済み）の供花が支払い方法に関係なく載る', async () => {
        await gotoAndSettle(page, `/pdf/flower-invoice/${customerId}`)
        const invoiceText = await pageText(page)
        expect(invoiceText, '振込の請求先').toContain('株式会社テスト')
        expect(invoiceText, '式場支払いは請求書に載らない').not.toContain('親族一同')

        // 領収書は承認するまで出ない（承認の確認は flower-receipt-approval.e2e.ts）。ここでは式場支払いの1枚を承認済みにしておく
        const venue = await prisma.flower.findFirstOrThrow({ where: { customerId: BigInt(customerId), requesterName: '親族一同' } })
        const venuePayment = await latestPayment(venue.id.toString())
        const approver = await prisma.user.findFirstOrThrow({ where: { isActive: true }, orderBy: { id: 'asc' } })
        await prisma.payment.update({
            where: { id: venuePayment!.id },
            data: { receiptApprovedById: approver.id, receiptApprovedAt: new Date() },
        })

        await gotoAndSettle(page, `/pdf/flower/${customerId}`)
        const receiptText = await pageText(page)
        expect(receiptText, '請求先の無い式場支払いは名札の1行目宛て').toContain('親族一同')
        expect(receiptText, '入金を取り消した供花は載らない').not.toContain('株式会社テスト')
    })

    it('画面: 名札と支払い方法だけで登録でき、一覧に名札（複数行）・支払い方法・金額が出る', async () => {
        await gotoAndSettle(page, `/flowers/customer/${customerId}`)
        await page.$$eval('button', (buttons) => buttons.find((b) => b.textContent?.includes('供花 新規登録'))?.click())
        await page.waitForSelector('textarea')
        await page.type('textarea', '画面登録 一郎\n画面登録 花子')
        await page.$$eval('button[role="radio"]', (buttons) => buttons.find((b) => b.textContent === 'きよらか')?.click())
        // 金額（税抜き）の入力欄に目印を付けてから入力する
        await page.evaluate(() => {
            const label = Array.from(document.querySelectorAll('label')).find((l) => l.textContent?.startsWith('金額（税抜き）'))
            label?.parentElement?.querySelector('input')?.setAttribute('data-e2e', 'flower-amount')
        })
        await page.click('[data-e2e="flower-amount"]', { clickCount: 3 })
        await page.type('[data-e2e="flower-amount"]', '12000')
        await page.$$eval('button[type="submit"]', (buttons) => (buttons[0] as HTMLButtonElement).click())
        // 保存されるまで待つ（開発サーバーの再コンパイル直後は保存に時間がかかるため、決め打ちの待ち時間にしない）
        const saved = await waitForSavedFlower(customerId, '画面登録 一郎')
        // 一覧の取り直しを待つ
        await page.waitForFunction(() => document.body.innerText.includes('画面登録 花子'))
        expect(saved, '保存された').not.toBeNull()
        createdFlowerIds.push(saved!.id.toString())
        expect(saved).toMatchObject({ paymentMethod: 'KIYORAKA', amount: 12000, labelName: '画面登録 一郎\n画面登録 花子' })

        const listText = await pageText(page)
        expect(listText).toContain('画面登録 花子')
        expect(listText).toContain('きよらか')
        expect(listText).toContain('¥12,000')
    })

    it('画面: 領収済みの供花を開くと、名札は入力不可・領収№は入力できる', async () => {
        await gotoAndSettle(page, `/flowers/customer/${customerId}`)
        // 先頭は最初に登録した式場支払い（領収済み）の供花
        await page.$$eval('button', (buttons) => buttons.find((b) => b.textContent?.trim() === '編集')?.click())
        await page.waitForSelector('textarea')
        await settle(page)
        const state = await page.evaluate(() => {
            const receiptLabel = Array.from(document.querySelectorAll('label')).find((l) => l.textContent?.startsWith('領収№'))
            return {
                labelDisabled: (document.querySelector('textarea') as HTMLTextAreaElement).disabled,
                labelValue: (document.querySelector('textarea') as HTMLTextAreaElement).value,
                receiptNoDisabled: (receiptLabel?.parentElement?.querySelector('input') as HTMLInputElement | null)?.disabled,
            }
        })
        expect(state).toEqual({ labelDisabled: true, labelValue: '親族一同\n山田 花子、山田 次郎', receiptNoDisabled: false })
    })
})
