// 供花の領収書の承認の通しテスト（客先回答 2026-12-17）。
// - 領収書1枚ごとに、事務員・決裁者が承認する。取扱者印に承認した人の印影（未登録なら名前）が出る
// - 承認するまで発行できない: 一括印刷（領収書PDF）には承認済みの1枚だけが出る
// - 領収№を変えた供花と、承認後に同じ1枚へ入金された供花は未承認に戻る
// - 社名の所に社判（会社設定の角印）が出る
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { prisma } from '@/lib/prisma'
import { signToken } from '@/lib/jwt'
import { assertLocalEnvironment, BASE_URL } from './helpers/env'
import { gotoAndSettle, openSession, type Session } from './helpers/session'
import { cleanupTestCases, createTestCase } from './helpers/testData'

const tokenFor = async (role: 'CLERK') => {
    const user = await prisma.user.findFirst({ where: { role, isActive: true }, orderBy: { id: 'asc' } })
    return user ? { user, token: signToken({ sub: user.id.toString(), tel: user.tel }) } : null
}

type ReceiptView = { names: string[]; stamp: { img: string | null; text: string }[]; companySeal: boolean; empty: boolean }

// 領収書PDFのページに出た領収書（宛名）と、各1枚の取扱者印のマスの中身
async function readReceipts(page: Page, customerId: string): Promise<ReceiptView> {
    await gotoAndSettle(page, `/pdf/flower/${customerId}`)
    return page.evaluate(() => {
        const boxes = Array.from(document.querySelectorAll('[data-e2e="flower-receipt"]'))
        const stampOf = (box: Element) => {
            const header = Array.from(box.querySelectorAll('td')).find((td) => td.textContent?.trim() === '取扱者印')
            const row = header?.parentElement
            const index = row ? Array.from(row.children).indexOf(header!) : -1
            const cell = row?.nextElementSibling?.children[index] as HTMLElement | undefined
            return { img: cell?.querySelector('img')?.getAttribute('src') ?? null, text: (cell?.textContent ?? '').trim() }
        }
        return {
            names: boxes.map((box) => (box.querySelector('[data-e2e="flower-receipt-addressee"]')?.textContent ?? '').trim()),
            stamp: boxes.map(stampOf),
            companySeal: boxes.some((box) => box.querySelector('img[alt="角印"]') !== null),
            empty: document.body.innerText.includes('承認済みの領収書がありません'),
        }
    })
}

describe('供花の領収書の承認', () => {
    let session: Session
    let page: Page
    let customerId = ''
    let clerk: NonNullable<Awaited<ReturnType<typeof tokenFor>>>
    const createdFlowerIds: string[] = []
    const ids: Record<string, string> = {}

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
    const create = async (key: string, body: Partial<typeof base>) => {
        const res = await session.api('POST', `/flowers/customers/${customerId}/flowers`, { ...base, ...body })
        expect(res.status, `${key} の登録`).toBe(200)
        createdFlowerIds.push(res.json.id)
        ids[key] = res.json.id
    }
    const approve = async (token: string, flowerIds: string[], value: boolean) => {
        const res = await fetch(`${BASE_URL}/api/payments/flower-receipt-approval`, {
            method: 'POST',
            headers: { cookie: `access_token=${token}`, 'content-type': 'application/json' },
            body: JSON.stringify({ flowerIds, approve: value }),
        })
        return { status: res.status, json: await res.json().catch(() => null) }
    }
    const approvedById = async (flowerId: string) =>
        (
            await prisma.payment.findFirst({
                where: { targetType: 'FLOWER', flowerId: BigInt(flowerId) },
                orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            })
        )?.receiptApprovedById ?? null
    const clerkStamp = () => (clerk.user.sealImageUrl ? { img: clerk.user.sealImageUrl, text: '' } : { img: null, text: clerk.user.name })

    beforeAll(async () => {
        assertLocalEnvironment()
        const found = await tokenFor('CLERK')
        if (!found) throw new Error('E2E: 事務員のユーザーがいません')
        clerk = found
        session = await openSession()
        page = await session.newPage()
        customerId = await createTestCase(session, '供花領収書承認')
        await create('a', { labelName: '承認テストA', receiptNo: '700001' })
        await create('b', { labelName: '承認テストB', receiptNo: '700002' })
        await create('unpaid', { labelName: '承認テスト未入金', isPaid: false })
    })

    afterAll(async () => {
        await session?.close()
        // 供花の操作ログは案件と外部キーでつながっておらず、案件を消しても残るので先に消す
        await prisma.operationLog.deleteMany({
            where: { entityType: 'FLOWER', entityId: { in: createdFlowerIds.map((id) => BigInt(id)) } },
        })
        await cleanupTestCases()
    })

    it('承認する前は、入金済みでも領収書PDFに出ない', async () => {
        const view = await readReceipts(page, customerId)
        expect(view.names).toEqual([])
        expect(view.empty, '承認済みが無い旨を出す').toBe(true)
    })

    it('経理など事務員・決裁者以外は承認できない', async () => {
        const accounting = await prisma.user.create({
            data: { name: 'E2E経理', tel: `e2e-acc-${Date.now()}`, password: 'x', role: 'ACCOUNTING' },
        })
        try {
            const token = signToken({ sub: accounting.id.toString(), tel: accounting.tel })
            expect((await approve(token, [ids.a], true)).status).toBe(403)
        } finally {
            await prisma.user.delete({ where: { id: accounting.id } })
        }
    })

    it('入金済みでない供花を含むと承認できず、どの供花も書き換えない', async () => {
        expect((await approve(clerk.token, [ids.a, ids.unpaid], true)).status).toBe(400)
        expect(await approvedById(ids.a)).toBeNull()
    })

    it('事務員が承認した1枚だけが領収書PDFに出て、取扱者印にその人の印影（未登録なら名前）が出る', async () => {
        expect((await approve(clerk.token, [ids.a], true)).status).toBe(200)
        const view = await readReceipts(page, customerId)
        expect(view.names).toEqual(['承認テストA'])
        expect(view.stamp).toEqual([clerkStamp()])
    })

    it('宛名は下線の中央に出る（葬儀の領収書と同じ）', async () => {
        await gotoAndSettle(page, `/pdf/flower/${customerId}`)
        const offset = await page.evaluate(() => {
            const el = document.querySelector('[data-e2e="flower-receipt-addressee"]')
            const line = el?.parentElement
            if (!el || !line) return null
            // 文字が実際に描かれた範囲の中心と、下線を引いている枠の中心の左右のずれ
            const range = document.createRange()
            range.selectNodeContents(el)
            const t = range.getBoundingClientRect()
            const l = line.getBoundingClientRect()
            return Math.abs((t.left + t.right) / 2 - (l.left + l.right) / 2)
        })
        expect(offset).not.toBeNull()
        expect(offset!).toBeLessThan(2)
    })

    it('社名の所に社判が出る（会社設定に角印が登録されている場合）', async () => {
        const company = await prisma.companyProfile.findFirst()
        const view = await readReceipts(page, customerId)
        expect(view.companySeal).toBe(Boolean(company?.sealImageUrl))
    })

    it('入金済みのまま領収№を変えると、別の1枚になるので承認が外れる', async () => {
        const res = await session.api('PUT', `/flowers/${ids.a}`, { ...base, labelName: '承認テストA', receiptNo: '700009' })
        expect(res.status).toBe(200)
        expect(await approvedById(ids.a)).toBeNull()
        expect((await readReceipts(page, customerId)).names).toEqual([])
    })

    it('領収№を変えずに保存しても承認は外れない', async () => {
        expect((await approve(clerk.token, [ids.a], true)).status).toBe(200)
        const res = await session.api('PUT', `/flowers/${ids.a}`, { ...base, labelName: '承認テストA', receiptNo: '700009' })
        expect(res.status).toBe(200)
        expect(await approvedById(ids.a)).toBe(clerk.user.id)
    })

    it('承認したあとで同じ1枚に別の供花が入金されると、その1枚は未承認に戻る', async () => {
        const billTo = { paymentMethod: 'TRANSFER', billToName: '株式会社承認テスト', billToAddress: '沖縄県那覇市テスト1-1' }
        await create('t1', { ...billTo, labelName: '株式会社承認テスト', receiptNo: '700100' })
        expect((await approve(clerk.token, [ids.t1], true)).status).toBe(200)
        expect((await readReceipts(page, customerId)).names).toContain('株式会社承認テスト')

        await create('t2', { ...billTo, labelName: '株式会社承認テスト 2', receiptNo: '700100' })
        expect((await readReceipts(page, customerId)).names).not.toContain('株式会社承認テスト')
    })

    it('承認を取り消すと領収書PDFに出なくなる', async () => {
        expect((await approve(clerk.token, [ids.a], false)).status).toBe(200)
        expect((await readReceipts(page, customerId)).names).not.toContain('承認テストA')
    })

    it('画面: 供花一覧の「領収書の承認」で1枚ずつ承認でき、押すと「承認取消」に変わる', async () => {
        const clerkPage = await session.newPage()
        await clerkPage.setCookie({ name: 'access_token', value: clerk.token, domain: new URL(BASE_URL).hostname, path: '/' })
        await gotoAndSettle(clerkPage, `/flowers/customer/${customerId}`)
        const clickInRow = (name: string, label: string) =>
            clerkPage.evaluate(
                (n, l) => {
                    const row = Array.from(document.querySelectorAll('[data-e2e="flower-receipt-approval-row"]')).find((r) =>
                        r.textContent?.includes(n)
                    )
                    const button = Array.from(row?.querySelectorAll('button') ?? []).find((b) => b.textContent?.includes(l))
                    ;(button as HTMLButtonElement | undefined)?.click()
                    return Boolean(button)
                },
                name,
                label
            )
        const rowHas = (name: string, text: string) =>
            clerkPage.waitForFunction(
                (n, t) =>
                    Array.from(document.querySelectorAll('[data-e2e="flower-receipt-approval-row"]')).some(
                        (r) => r.textContent?.includes(n) && r.textContent?.includes(t)
                    ),
                { timeout: 15_000 },
                name,
                text
            )

        expect(await clickInRow('承認テストB', '領収書承認'), '承認ボタンがある').toBe(true)
        await rowHas('承認テストB', '承認取消')
        expect(await approvedById(ids.b)).toBe(clerk.user.id)

        // 承認取消は確認を出してから行う（テスト用のページは確認に自動で「OK」を返す）
        expect(await clickInRow('承認テストB', '承認取消')).toBe(true)
        await rowHas('承認テストB', '領収書承認')
        expect(await approvedById(ids.b)).toBeNull()
        await clerkPage.close()
    })
})
