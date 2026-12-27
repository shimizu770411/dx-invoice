'use client'

import { useState, useEffect } from 'react'
import { useRouter, useParams } from 'next/navigation'
import { getFlowerList, Flower, getFamilyName } from '@/lib/flowers'
import { calcFlowerTargetTotal, groupFlowersForReceipt, type FlowerDocumentGroup } from '@/lib/flowerTotals'
import { getCompanyProfile, CompanyProfile } from '@/lib/company'
import { getCustomer } from '@/lib/customers'
import { CreateButton } from '@/components/button/CreateButton'
import { ResetButton } from '@/components/button/ResetButton'
import { SearchButton } from '@/components/button/SearchButton'
import { handleLoadError, handleOperationError } from '@/lib/errorHandler'
import { PdfCompanyProfile } from '@/app/(protected)/pdf/components/PdfCompanyProfile'
import { PdfReceiptStampTable } from '@/app/(protected)/pdf/components/PdfReceiptStampTable'
import { filterApprovedFlowerReceipts, getFlowerReceiptApproval } from '@/lib/flowerReceiptApproval'
import { useDateFormat } from '@/hooks/useDateFormat'
import { toJapanDateInputValue } from '@/lib/dateUtils'
import { paginateFlowerReceipts, FLOWER_RECEIPT_ROWS } from '@/lib/flowerReceiptPages'
import { A4_HEIGHT_MM, RENDER_PDF_MARGIN_PX } from '@/app/(protected)/pdf/components/pdfLayoutConstants'
import { AutoFitOneLineText } from '@/app/(protected)/pdf/components/AutoFitOneLineText'
import { formatFlowerQuantity } from '@/lib/flowerFields'

// 宛名の文字の大きさ（収まるときの大きさ。text-2xl と同じ）。長い宛名はここから縮める
const RECEIPT_ADDRESSEE_BASE_PX = 24
// 宛名の左右の列の幅。右に敬称（2文字の「御中」まで）が入り、左は宛名を中央に寄せるため同じ幅の空き
const RECEIPT_HONORIFIC_COL_WIDTH = '3.2rem'

// 領収書1枚に使える高さ（用紙の余白を除いた高さの半分）。端数の丸めで次のページへ押し出されないよう1px引く
const HALF_SLOT_HEIGHT = `calc((${A4_HEIGHT_MM}mm - ${RENDER_PDF_MARGIN_PX * 2}px) / 2 - 1px)`
// 下の1枚だけを、用紙の余白と同じ幅に加えてさらに下げる幅（客先依頼 2026-12-22: 下が空きすぎるので6mm下げる。上の1枚はそのまま）
const LOWER_RECEIPT_EXTRA_TOP_MM = 6
const LOWER_RECEIPT_PADDING_TOP = `calc(${RENDER_PDF_MARGIN_PX}px + ${LOWER_RECEIPT_EXTRA_TOP_MM}mm)`
// 領収書の枠の中の下の余白。下の1枚を6mm下げると下の端が印刷範囲から約1.2mmはみ出すため、16px から詰めた（2026-12-22）
const RECEIPT_PADDING_BOTTOM_PX = 10

/** 右上に出す支払い日（客先依頼 2026-12-22: 発行日ではなく支払い日）。1枚に複数の供花が載るときは最後に入金された日 */
function latestPaidAt(flowers: readonly Pick<Flower, 'paidAt'>[]): string | null {
    return flowers.reduce<string | null>((latest, f) => {
        if (!f.paidAt) return latest
        return !latest || new Date(f.paidAt).getTime() > new Date(latest).getTime() ? f.paidAt : latest
    }, null)
}

interface CustomerInfo {
    funeralFrom: string | null
    estimateDisplayName: string | null
    deceasedLastName: string | null
    deceasedName: string
}

export default function FlowerPdfPage() {
    const router = useRouter()
    const params = useParams()
    const customerId = params.customerId as string
    const [loading, setLoading] = useState(true)
    const [targets, setTargets] = useState<FlowerDocumentGroup<Flower>[]>([])
    const [company, setCompany] = useState<CompanyProfile | null>(null)
    const [customer, setCustomer] = useState<CustomerInfo | null>(null)
    const [pdfUrl, setPdfUrl] = useState<string | null>(null)
    const [generating, setGenerating] = useState(false)
    const formatDate = useDateFormat()

    useEffect(() => {
        loadData()
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [customerId])

    const loadData = async () => {
        try {
            const [flowersData, companyData, customerData] = await Promise.all([
                getFlowerList(customerId),
                getCompanyProfile(),
                getCustomer(customerId),
            ])
            // 領収書は入金済みの供花だけ（支払い方法は問わない）。請求先ごと・領収書No.ごとに1枚、請求先の無い供花は1件で1枚
            // 承認するまで発行できない（客先回答 2026-12-17）ため、承認済みの1枚だけを出す
            setTargets(filterApprovedFlowerReceipts(groupFlowersForReceipt(flowersData)))
            setCompany(companyData)
            setCustomer(customerData)
        } catch (error) {
            handleLoadError(error)
        } finally {
            setLoading(false)
        }
    }

    const handleGeneratePDF = async () => {
        setGenerating(true)
        try {
            const res = await fetch(`/api/pdf/flower/${customerId}?download`)
            if (!res.ok) throw new Error(await res.text())
            const blob = await res.blob()
            const url = URL.createObjectURL(blob)
            const a = document.createElement('a')
            a.href = url
            a.download = `供花領収書_${customerId}_${toJapanDateInputValue()}.pdf`
            a.click()
            URL.revokeObjectURL(url)
        } catch (error) {
            handleOperationError(error, 'PDFの生成に失敗しました')
        } finally {
            setGenerating(false)
        }
    }

    const handlePreviewPDF = async () => {
        setGenerating(true)
        try {
            const res = await fetch(`/api/pdf/flower/${customerId}`)
            if (!res.ok) throw new Error(await res.text())
            const blob = await res.blob()
            const url = URL.createObjectURL(blob)
            setPdfUrl(url)
        } catch (error) {
            handleOperationError(error, 'PDFの生成に失敗しました')
        } finally {
            setGenerating(false)
        }
    }

    if (loading) {
        return <div className="p-8">読み込み中...</div>
    }

    if (targets.length === 0) {
        return (
            <div className="p-8">
                <p className="mb-4 text-gray-500">承認済みの領収書がありません（供花一覧の「領収書の承認」で承認すると印刷できます）</p>
                <ResetButton onClick={() => router.back()}>戻る</ResetButton>
            </div>
        )
    }

    // PDFプレビュー表示
    if (pdfUrl) {
        return (
            <div className="flex h-screen flex-col p-8">
                <div className="mb-4 flex justify-end gap-3">
                    <ResetButton
                        onClick={() => {
                            URL.revokeObjectURL(pdfUrl)
                            setPdfUrl(null)
                        }}
                    >
                        閉じる
                    </ResetButton>
                    <SearchButton isLoading={generating} onClick={handleGeneratePDF}>
                        PDFダウンロード
                    </SearchButton>
                </div>
                <iframe src={pdfUrl} className="h-[calc(100vh-100px)] w-full rounded border border-gray-300" />
            </div>
        )
    }

    const familyName = customer ? getFamilyName(customer) : ''
    const pages = paginateFlowerReceipts(targets)

    return (
        <div className="mx-auto max-w-3xl p-8">
            {generating && (
                <div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-white/80 backdrop-blur-sm">
                    <div className="h-10 w-10 animate-spin rounded-full border-4 border-gray-300 border-t-gray-700" />
                    <p className="text-sm text-gray-600">PDF を生成しています...</p>
                </div>
            )}
            <div className="mb-8 flex justify-end gap-3">
                <SearchButton isLoading={generating} onClick={handlePreviewPDF}>
                    PDFプレビュー
                </SearchButton>
                <CreateButton disabled={generating} onClick={handleGeneratePDF}>
                    {generating ? '生成中...' : 'PDFダウンロード'}
                </CreateButton>
                <ResetButton onClick={() => router.back()}>閉じる</ResetButton>
            </div>

            {/* PDF生成用コンテンツ（Puppeteer がこの id を参照） */}
            <div
                id={'flower-pdf-content'}
                className="bg-white text-black"
                style={{ fontFamily: '"Noto Serif JP", serif' }}
            >
                {/* 1ページに2枚（上半分・下半分）ずつ並べる（客先指示 2026-12-17）。並べ方は lib/flowerReceiptPages.ts */}
                {pages.map((receiptPage, pageIndex) => (
                    <div
                        key={receiptPage.receipts.map((r) => r.id).join('_')}
                        style={{ pageBreakAfter: pageIndex < pages.length - 1 ? 'always' : 'auto' }}
                    >
                        {receiptPage.receipts.map((target, slotIndex) => (
                            <div
                                key={target.id}
                                data-e2e="flower-receipt-slot"
                                style={
                                    receiptPage.half
                                        ? {
                                              height: HALF_SLOT_HEIGHT,
                                              overflow: 'hidden',
                                              // 上の1枚は用紙の真ん中との間に用紙の余白と同じ幅を空けて置く。
                                              // 下の1枚は真ん中から、用紙の余白と同じ幅に6mm足して空けて置く
                                              ...(slotIndex === 0
                                                  ? { paddingBottom: RENDER_PDF_MARGIN_PX }
                                                  : { paddingTop: LOWER_RECEIPT_PADDING_TOP }),
                                          }
                                        : undefined
                                }
                            >
                                {renderReceipt(target)}
                            </div>
                        ))}
                    </div>
                ))}
            </div>
        </div>
    )

    function renderReceipt(target: FlowerDocumentGroup<Flower>) {
        const { subtotal: total, tax, totalWithTax } = calcFlowerTargetTotal(target)
        const docTitle = '領収証'
        return (
            <div
                data-e2e="flower-receipt"
                className="bg-white px-8 pt-4 border border-gray-600"
                style={{ borderRadius: '8px', paddingBottom: RECEIPT_PADDING_BOTTOM_PX }}
            >
                {/* 2枚並べるため、表題を宛名・金額の列に、日付を会社情報の列に入れて上下を詰める */}
                <div className="mb-2 flex items-start justify-between gap-2">
                    <div className="w-[60%]">
                        <h1
                            className="flex w-[12rem] justify-between border-b-2 border-black px-2 text-left text-2xl font-bold"
                            style={{ fontFamily: '"Noto Sans JP", sans-serif', letterSpacing: '-0.1rem' }}
                        >
                            {docTitle.split('').map((char, i) => (
                                <span key={i} className="text-center">
                                    {char}
                                </span>
                            ))}
                        </h1>
                        <div className="mb-2 mt-3 w-[90%]">
                            {/* 宛名は下線の中央に置き、敬称（様・御中）は右端（客先要望 2026-12-17。葬儀の領収書 PdfReceiptLayout と同じ）。
                                左右の列を同じ幅にして名前を中央に寄せる。長い宛名は文字を縮めて1行に収める（請求書と同じ。2026-12-27） */}
                            <div
                                className="text-bold grid items-end border-b border-black text-center text-2xl"
                                style={{
                                    gridTemplateColumns: `${RECEIPT_HONORIFIC_COL_WIDTH} minmax(0, 1fr) ${RECEIPT_HONORIFIC_COL_WIDTH}`,
                                }}
                            >
                                <span />
                                <div data-e2e="flower-receipt-addressee">
                                    <AutoFitOneLineText text={target.billToName} basePx={RECEIPT_ADDRESSEE_BASE_PX} />
                                </div>
                                <span className="justify-self-end whitespace-nowrap" data-e2e="flower-receipt-honorific">
                                    {target.billToHonorific}
                                </span>
                            </div>
                        </div>
                        {/* 金額 */}
                        <div className="w-[90%] rounded border border-black px-4 py-1">
                            <div className="flex items-center gap-2 justify-between">
                                <span className="text-md font-bold">金額</span>
                                <span className="text-3xl font-black">¥{totalWithTax.toLocaleString()} −</span>
                            </div>
                        </div>
                    </div>

                    {/* 日付・会社情報 */}
                    <div className="w-[40%] text-center">
                        <div className="text-right tracking-[0.4em]" data-e2e="flower-receipt-date">
                            {formatDate(latestPaidAt(target.flowers))}
                        </div>
                        {/* 社名の所に社判（会社設定の角印）を重ねる（客先指示 2026-12-17。葬儀の領収書と同じ） */}
                        {company && <PdfCompanyProfile company={company} showSeal />}
                    </div>
                </div>

                <div className="flex justify-between gap-0">
                    {/* 明細ブロック */}
                    <div className="w-[70%] border-0 border-black">
                        <table className="w-full border-collapse border text-sm">
                            <thead>
                                <tr>
                                    <th className="w-[12rem] border border-l-0 border-t-0 border-black px-2 text-center">
                                        <div className="mx-auto flex w-[6rem] justify-between">
                                            {'品名'.split('').map((char, i) => (
                                                <span key={i} className="text-center">
                                                    {char}
                                                </span>
                                            ))}
                                        </div>
                                    </th>
                                    <th className="w-[2rem] border border-l-0 border-t-0 border-black px-2 text-center">
                                        {'数　量'}
                                    </th>
                                    <th className="w-[4rem] border border-l-0 border-t-0 border-black px-2 text-center">
                                        <div className="mx-auto flex w-[4rem] justify-between">
                                            {'金額'.split('').map((char, i) => (
                                                <span key={i} className="text-center">
                                                    {char}
                                                </span>
                                            ))}
                                        </div>
                                    </th>
                                </tr>
                            </thead>
                            <tbody>
                                {target.flowers.map((flower, index) => (
                                    <tr key={index}>
                                        <td className="border border-l-0 border-black px-2 py-0 text-left">
                                            {`${familyName}家　供花代として`}
                                        </td>
                                        <td className="whitespace-nowrap border border-l-0 border-black px-2 text-right" data-e2e="flower-receipt-quantity">
                                            {formatFlowerQuantity(flower.unit)}
                                        </td>
                                        <td className="border border-l-0 border-black px-2 text-right">
                                            ¥{flower.amount.toLocaleString()}
                                        </td>
                                    </tr>
                                ))}
                                {Array.from({ length: Math.max(0, FLOWER_RECEIPT_ROWS - target.flowers.length) }).map(
                                    (_, i) => (
                                        <tr key={`empty-${i}`}>
                                            <td className="border border-l-0 border-black px-2 py-0">&nbsp;</td>
                                            <td className="border border-l-0 border-black px-2">&nbsp;</td>
                                            <td className="border border-l-0 border-black px-2">&nbsp;</td>
                                        </tr>
                                    )
                                )}
                            </tbody>
                            {/* 金額合計 */}
                            <tfoot className="border-0 border-t-2 border-black">
                                <tr>
                                    <th className="border border-l-0 border-black py-0 text-center">
                                        <div className="mx-auto flex w-[6rem] justify-between">
                                            {'小計'.split('').map((char, i) => (
                                                <span key={i} className="text-center">
                                                    {char}
                                                </span>
                                            ))}
                                        </div>
                                    </th>
                                    <td className="border border-black py-0 text-center">&nbsp;</td>
                                    <td className="border border-black px-2 py-0 text-right">
                                        ¥{total.toLocaleString()}
                                    </td>
                                </tr>
                                <tr>
                                    <th className="border border-l-0 border-black py-0 text-center">
                                        <div className="mx-auto flex w-[6rem] justify-between">
                                            {'消費税 10%'.split('').map((char, i) => (
                                                <span key={i} className="text-center">
                                                    {char}
                                                </span>
                                            ))}
                                        </div>
                                    </th>
                                    <td className="border border-black py-0 text-center">&nbsp;</td>
                                    <td className="border border-black px-2 py-0 text-right">
                                        ¥{tax.toLocaleString()}
                                    </td>
                                </tr>
                                <tr>
                                    <th className="border border-l-0 border-black py-0 text-center">
                                        <div className="mx-auto flex w-[6rem] justify-between">
                                            {'合計'.split('').map((char, i) => (
                                                <span key={i} className="text-center">
                                                    {char}
                                                </span>
                                            ))}
                                        </div>
                                    </th>
                                    <td className="border border-black py-0 text-center">&nbsp;</td>
                                    <td className="border border-black px-2 py-0 text-right">
                                        ¥{totalWithTax.toLocaleString()}
                                    </td>
                                </tr>
                            </tfoot>
                        </table>
                    </div>
                    {/* 右ブロック */}
                    <div className="flex w-[30%] flex-col text-sm">
                        {/* 施行日ブロック */}
                        <table className="w-full border-collapse border border-black">
                            <tbody>
                                <tr className="border-b border-black">
                                    <th className="border border-l-0 border-t-0 border-black px-2 text-center">
                                        <div className="mx-auto flex w-[6rem] justify-between">
                                            {'施行日'.split('').map((char, i) => (
                                                <span key={i} className="text-center">
                                                    {char}
                                                </span>
                                            ))}
                                        </div>
                                    </th>
                                </tr>
                                <tr className="border border-black">
                                    <td className="px-2 py-0.5 text-right tracking-[0.25em]">
                                        {customer?.funeralFrom ? formatDate(customer.funeralFrom) : '-'}
                                    </td>
                                </tr>
                            </tbody>
                        </table>
                        {/* 備考: 可変エリア */}
                        <div className="flex min-h-0 flex-1 flex-col overflow-hidden border border-t-0 border-black text-sm">
                            <div className="min-h-0 flex-1 overflow-hidden px-1">
                                <div>備考</div>
                            </div>
                            {/* 押印欄（客先回答 2026-12-17）。取扱者印に領収書を承認した人の印影を出す */}
                            <PdfReceiptStampTable approver={getFlowerReceiptApproval(target).approver} />
                        </div>
                    </div>
                </div>
                {/* 文言と領収書No.（右下。客先指示 2026-12-17）。番号の書式は葬儀の領収書（PdfReceiptLayout）と同じ */}
                <div className="mt-1 flex items-end justify-between gap-2">
                    <span>上記金額正に領収致しました。</span>
                    {target.receiptNo && (
                        <div className="flex min-w-[9rem] items-end justify-center gap-2 border-b border-black pb-0.5">
                            <span>No.</span>
                            <span className="tracking-[0.15em]">{target.receiptNo}</span>
                        </div>
                    )}
                </div>
            </div>
        )
    }
}
