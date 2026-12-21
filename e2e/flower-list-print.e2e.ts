// 供花一覧印刷の通しテスト（客先依頼 2026-12-17）。
// 紙の一覧表と同じ形（A4横・1ページ20行、21件目から No.2（客先依頼 2026-12-22））で、登録済みの供花をすべて出す。
// 日付は告別式日、種類は供花ごとの入力（未入力なら生花）、式場支払いの未入金は備考を空ける（客先ヒアリング 2026-12-17）
// 合計は最終ページだけに、税抜の合計と税込の計を出す（画面上部の請求額合計と同じ値）
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { prisma } from '@/lib/prisma'
import { calcFlowerTargetTotal } from '@/lib/flowerTotals'
import { BASE_URL, assertLocalEnvironment } from './helpers/env'
import { gotoAndSettle, openSession, type Session } from './helpers/session'
import { cleanupTestCases, createTestCase } from './helpers/testData'
import { A4_HEIGHT_MM, PX_PER_MM, RENDER_PDF_MARGIN_PX } from '@/app/(protected)/pdf/components/pdfLayoutConstants'

// 左で綴じるため、用紙の余白に加えて左端に足す余白（客先依頼 2026-12-18）
const BINDING_MARGIN_LEFT_MM = 5
// ブラウザの端数の丸め
const SUBPIXEL_TOLERANCE_PX = 0.5

const FLOWER_COUNT = 21
// 長い連名（客先の印刷サンプルの1行目と同じ長さ）。1行に縮めると読めないので枠の中で2行に折り返す（客先依頼 2026-12-22）
const LONG_LABEL_INDEX = 4
const LONG_LABEL = '(株)ナーサリープラットフォーム　きゃんぱす浦添西原保育園　代表取締役　土屋はるか　園長　島袋ありさ'
// 2行に折り返したときに読める文字の大きさの下限
const LONG_LABEL_MIN_FONT_PX = 11
// 短い供花名の文字の大きさ（明細の基本の大きさ）
const SHORT_LABEL_FONT_PX = 17
// PDFの1ページの幅（A4横の長い辺から左右の余白を引く）。折り返しはこの幅で決まるので、計測もこの幅で行う
const PDF_LANDSCAPE_CONTENT_WIDTH_PX = Math.floor(A4_HEIGHT_MM * PX_PER_MM) - RENDER_PDF_MARGIN_PX * 2
const DEFAULT_VIEWPORT = { width: 1600, height: 1200 }

type ListView = {
    pageNos: string[]
    rowsPerPage: number[]
    rows: { label: string; kind: string; amount: string; collected: string; remark: string }[]
    date: string
    subtotal: string[]
    totalWithTax: string[]
    deceased: string
}

async function readList(page: Page, customerId: string): Promise<ListView> {
    await gotoAndSettle(page, `/pdf/flower-list/${customerId}`)
    return page.evaluate(() => {
        const text = (root: ParentNode, key: string) =>
            (root.querySelector(`[data-e2e="${key}"]`)?.textContent ?? '').trim()
        const pages = Array.from(document.querySelectorAll('[data-e2e="flower-list-page"]'))
        const rows = Array.from(document.querySelectorAll('[data-e2e="flower-list-row"]'))
        return {
            pageNos: pages.map((p) => text(p, 'flower-list-page-no')),
            rowsPerPage: pages.map((p) => p.querySelectorAll('[data-e2e="flower-list-row"]').length),
            rows: rows.map((r) => ({
                label: text(r, 'flower-list-label'),
                kind: text(r, 'flower-list-kind'),
                amount: text(r, 'flower-list-amount'),
                collected: text(r, 'flower-list-collected'),
                remark: text(r, 'flower-list-remark'),
            })),
            subtotal: Array.from(document.querySelectorAll('[data-e2e="flower-list-subtotal"]')).map(
                (e) => e.textContent ?? ''
            ),
            totalWithTax: Array.from(document.querySelectorAll('[data-e2e="flower-list-total-with-tax"]')).map(
                (e) => e.textContent ?? ''
            ),
            deceased: text(document, 'flower-list-deceased'),
            date: text(document, 'flower-list-date'),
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
    const ids: string[] = []
    // 種類は送らない供花もある（サーバーで生花になる）ので base には入れない
    const create = async (body: Partial<typeof base> & { kind?: string }) => {
        const res = await session.api('POST', `/flowers/customers/${customerId}/flowers`, { ...base, ...body })
        expect(res.status, `${body.labelName} の登録`).toBe(200)
        createdFlowerIds.push(res.json.id)
        ids.push(res.json.id)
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
        // 種類は2件目だけ「花輪」。ほかは送らない（サーバーで生花になる）
        await create({
            labelName: '一覧テストきよらか',
            paymentMethod: 'KIYORAKA',
            receiptNo: '800001',
            kind: '花輪',
        })
        await create({ labelName: '一覧テスト未入金', isPaid: false, amount: 22000 })
        for (let i = 4; i <= FLOWER_COUNT; i++) {
            const labelName = i === LONG_LABEL_INDEX + 1 ? LONG_LABEL : `一覧テスト${i}`
            await create({ labelName, receiptNo: `8000${String(i).padStart(2, '0')}` })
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
        // 2ページ目の残りは空行（種類も空ける）
        expect(view.rows[21]).toEqual({ label: '', kind: '', amount: '', collected: '', remark: '' })
        // 日付は告別式日（テスト案件の告別式は日本時間 11/20）
        expect(view.date).toBe('11月20日')
        expect(view.deceased).toContain('供花一覧印刷')
    })

    it('種類は入力どおり（未入力は生花）。備考は振込=別途請求、きよらか、式場支払いは入金済なら領収済・未入金なら空', async () => {
        const view = await readList(page, customerId)
        expect(view.rows.slice(0, 4).map((r) => r.kind)).toEqual(['生花', '花輪', '生花', '生花'])
        expect(view.rows.slice(0, 4).map((r) => r.remark)).toEqual(['別途請求', 'きよらか', '', '領収済'])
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
        const screenBilled = await page.evaluate(
            () => document.body.innerText.match(/請求額合計（税抜）\s*¥([\d,]+)/)?.[1] ?? ''
        )
        expect(screenBilled).toBe(expected.subtotal.toLocaleString())
    })

    it('供花一覧の画面に「供花一覧印刷」ボタンがあり押せる', async () => {
        await gotoAndSettle(page, `/flowers/customer/${customerId}`)
        const button = await page.evaluate(() => {
            const b = Array.from(document.querySelectorAll('button')).find(
                (el) => el.textContent?.trim() === '供花一覧印刷'
            )
            return b ? { disabled: (b as HTMLButtonElement).disabled } : null
        })
        expect(button).toEqual({ disabled: false })
    })

    it('入金済みの供花でも種類は直せて、入金は取り消されない', async () => {
        const flowerId = ids[3]
        const before = await session.api('GET', `/flowers/customers/${customerId}/flowers`)
        const target = before.json.find((f: any) => f.id === flowerId)
        expect(target.isPaid).toBe(true)
        const res = await session.api('PUT', `/flowers/${flowerId}`, {
            ...base,
            labelName: target.labelName,
            receiptNo: target.receiptNo,
            kind: 'アレンジ',
        })
        expect(res.status).toBe(200)
        const after = (await session.api('GET', `/flowers/customers/${customerId}/flowers`)).json.find(
            (f: any) => f.id === flowerId
        )
        expect(after).toMatchObject({ kind: 'アレンジ', isPaid: true, receiptNo: target.receiptNo })
        const payments = await prisma.payment.count({ where: { targetType: 'FLOWER', flowerId: BigInt(flowerId) } })
        expect(payments, '入金の取消記録が増えていない').toBe(1)
        const view = await readList(page, customerId)
        expect(view.rows[3].kind).toBe('アレンジ')
    })

    it('長い連名は枠の中で2行に折り返して読める大きさで載り、短い供花名は1行のまま大きい文字で載る', async () => {
        // PDF生成（lib/puppeteer.ts）と同じく、印刷する部分だけを残してPDFの幅で並べる
        await page.setViewport({ ...DEFAULT_VIEWPORT, width: PDF_LANDSCAPE_CONTENT_WIDTH_PX })
        await gotoAndSettle(page, `/pdf/flower-list/${customerId}`)
        await page.evaluate(async () => {
            const content = document.getElementById('flower-list-pdf-content')!
            document.body.innerHTML = content.outerHTML
            document.body.style.margin = '0'
            document.body.style.padding = '0'
            await document.fonts.ready
        })
        const labels = await page.evaluate(() =>
            Array.from(document.querySelectorAll('[data-e2e="flower-list-label"]'))
                .slice(0, 6)
                .map((cell) => {
                    const box = cell.firstElementChild as HTMLElement | null
                    const text = box?.firstElementChild as HTMLElement | null
                    if (!box || !text) return null
                    const style = getComputedStyle(text)
                    const lineHeight = parseFloat(style.lineHeight)
                    return {
                        fontPx: parseFloat(style.fontSize),
                        lines: Math.round(text.scrollHeight / lineHeight),
                        // 明朝体は字の上下の余白が行の高さより少し大きく、欠けていなくても数pxはみ出して測れるので、半行以上隠れていたら切れているとみなす
                        clipped:
                            text.scrollHeight - text.clientHeight > lineHeight / 2 ||
                            text.scrollWidth > text.clientWidth + 1,
                        cellOverflow: box.getBoundingClientRect().bottom > cell.getBoundingClientRect().bottom + 1,
                    }
                })
        )
        const long = labels[LONG_LABEL_INDEX]!
        expect(long.lines, '長い連名の行数').toBe(2)
        expect(long.fontPx).toBeGreaterThanOrEqual(LONG_LABEL_MIN_FONT_PX)
        expect(long.clipped, '長い連名が切れていない').toBe(false)
        expect(long.cellOverflow, '長い連名が枠からはみ出していない').toBe(false)
        const short = labels[0]!
        expect(short).toEqual({ fontPx: SHORT_LABEL_FONT_PX, lines: 1, clipped: false, cellOverflow: false })
        await page.setViewport(DEFAULT_VIEWPORT)
    })

    it('どのページも中身が用紙の高さに収まっている（行を高くしても次のページへ押し出されない）', async () => {
        await gotoAndSettle(page, `/pdf/flower-list/${customerId}`)
        const overflows = await page.evaluate(() =>
            Array.from(document.querySelectorAll('[data-e2e="flower-list-page"]')).map(
                (p) => (p as HTMLElement).scrollHeight - (p as HTMLElement).clientHeight
            )
        )
        expect(overflows).toEqual([0, 0])
        // 長い種類（「アレンジ」など）や長い連名があっても、その行だけ高くならない
        const rowHeights = await page.evaluate(() =>
            Array.from(document.querySelectorAll('[data-e2e="flower-list-row"]')).map((r) =>
                Math.round(r.getBoundingClientRect().height)
            )
        )
        expect(new Set(rowHeights).size, `行の高さ ${[...new Set(rowHeights)].join(', ')}`).toBe(1)
    })

    it('左で綴じられるよう、どのページも表と見出しが左端から5mm内側に入る', async () => {
        await gotoAndSettle(page, `/pdf/flower-list/${customerId}`)
        const offsets = await page.evaluate(() =>
            Array.from(document.querySelectorAll('[data-e2e="flower-list-page"]')).map((p) => {
                const left = p.getBoundingClientRect().left
                const table = p.querySelector('table')!.getBoundingClientRect().left
                const pageNo = p.querySelector('[data-e2e="flower-list-page-no"]')!.getBoundingClientRect().left
                return { table: table - left, pageNo: pageNo - left }
            })
        )
        expect(offsets).toHaveLength(2)
        for (const o of offsets) {
            expect(o.table).toBeCloseTo(BINDING_MARGIN_LEFT_MM * PX_PER_MM, 0)
            expect(o.pageNo).toBeGreaterThanOrEqual(BINDING_MARGIN_LEFT_MM * PX_PER_MM - SUBPIXEL_TOLERANCE_PX)
        }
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
