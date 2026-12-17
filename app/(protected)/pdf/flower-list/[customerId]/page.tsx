'use client'

import { useState, useEffect } from 'react'
import { useRouter, useParams } from 'next/navigation'
import { getFlowerList, Flower } from '@/lib/flowers'
import { calcFlowerTargetTotal } from '@/lib/flowerTotals'
import { buildFlowerLabelText, FLOWER_KIND_DEFAULT } from '@/lib/flowerFields'
import { getCustomer } from '@/lib/customers'
import { CreateButton } from '@/components/button/CreateButton'
import { ResetButton } from '@/components/button/ResetButton'
import { SearchButton } from '@/components/button/SearchButton'
import { handleLoadError, handleOperationError } from '@/lib/errorHandler'
import { toJapanDateInputValue } from '@/lib/dateUtils'
import { flowerListCollectedText, flowerListRemark, formatMonthDayJst, paginateFlowerList } from '@/lib/flowerListSheet'
import { AutoFitOneLineText } from '@/app/(protected)/pdf/components/AutoFitOneLineText'
import { A4_WIDTH_MM, RENDER_PDF_MARGIN_PX } from '@/app/(protected)/pdf/components/pdfLayoutConstants'

// A4横の1ページに使える高さ（用紙の短い辺から余白を引く）。端数の丸めで次のページへ押し出されないよう1px引く
const LANDSCAPE_PAGE_HEIGHT = `calc(${A4_WIDTH_MM}mm - ${RENDER_PDF_MARGIN_PX * 2}px - 1px)`
// 明細1行の高さ（FLOWER_LIST_ROWS_PER_PAGE 行が見出し・合計と一緒に1ページに収まる高さ）
const ROW_HEIGHT_PX = 27
// 左で綴じるため、用紙の余白に加えて左端に足す余白（客先依頼 2026-12-18）。表の幅が縮むだけで、高さ（行数）は変わらない
const BINDING_MARGIN_LEFT_MM = 5
// 供花名の文字の大きさ（長い連名は1行に収まるまで縮める）
const LABEL_FONT_PX = 15
// 集金日欄の右端に印字する文字（紙の一覧表と同じく空行にも出す）
const COLLECTED_MARK = '済'
const CONTENT_ELEMENT_ID = 'flower-list-pdf-content'

interface CustomerInfo {
    deceasedName: string
    funeralFrom: string | null
}

const yen = (n: number) => `¥${n.toLocaleString()}`

export default function FlowerListPdfPage() {
    const router = useRouter()
    const params = useParams()
    const customerId = params.customerId as string
    const [loading, setLoading] = useState(true)
    const [flowers, setFlowers] = useState<Flower[]>([])
    const [customer, setCustomer] = useState<CustomerInfo | null>(null)
    const [pdfUrl, setPdfUrl] = useState<string | null>(null)
    const [generating, setGenerating] = useState(false)

    useEffect(() => {
        loadData()
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [customerId])

    const loadData = async () => {
        try {
            const [flowersData, customerData] = await Promise.all([getFlowerList(customerId), getCustomer(customerId)])
            setFlowers(flowersData)
            setCustomer(customerData)
        } catch (error) {
            handleLoadError(error)
        } finally {
            setLoading(false)
        }
    }

    const fetchPdf = async (download: boolean) => {
        const res = await fetch(`/api/pdf/flower-list/${customerId}${download ? '?download' : ''}`)
        if (!res.ok) throw new Error(await res.text())
        return URL.createObjectURL(await res.blob())
    }

    const handleGeneratePDF = async () => {
        setGenerating(true)
        try {
            const url = await fetchPdf(true)
            const a = document.createElement('a')
            a.href = url
            a.download = `供花一覧_${customerId}_${toJapanDateInputValue()}.pdf`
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
            setPdfUrl(await fetchPdf(false))
        } catch (error) {
            handleOperationError(error, 'PDFの生成に失敗しました')
        } finally {
            setGenerating(false)
        }
    }

    if (loading) {
        return <div className="p-8">読み込み中...</div>
    }

    if (flowers.length === 0) {
        return (
            <div className="p-8">
                <p className="mb-4 text-gray-500">供花が登録されていません</p>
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

    const pages = paginateFlowerList(flowers)
    const { subtotal, totalWithTax } = calcFlowerTargetTotal({ flowers })
    // 日付は告別式日（客先ヒアリング 2026-12-17）。未入力なら月日を空けて出す
    const [funeralMonth, funeralDay] = customer?.funeralFrom
        ? formatMonthDayJst(customer.funeralFrom).split('/')
        : ['', '']

    return (
        <div className="mx-auto max-w-6xl p-8">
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

            {/* PDF生成用コンテンツ（Puppeteer がこの id を参照）。紙の一覧表と同じ A4横・1ページ20行 */}
            <div
                id={CONTENT_ELEMENT_ID}
                className="bg-white text-black"
                style={{ fontFamily: '"Noto Serif JP", serif' }}
            >
                {pages.map((page) => (
                    <div
                        key={page.pageNo}
                        data-e2e="flower-list-page"
                        className="flex flex-col"
                        style={{
                            height: LANDSCAPE_PAGE_HEIGHT,
                            paddingLeft: `${BINDING_MARGIN_LEFT_MM}mm`,
                            overflow: 'hidden',
                            pageBreakAfter: page.isLast ? 'auto' : 'always',
                        }}
                    >
                        <div className="mb-2 flex items-end justify-between">
                            <div className="flex items-end gap-6 text-lg">
                                <span data-e2e="flower-list-page-no">No.{page.pageNo}</span>
                                <span className="border-b border-black px-1">
                                    日付　
                                    <span data-e2e="flower-list-date">
                                        {funeralMonth || '　'}月{funeralDay || '　'}日
                                    </span>
                                </span>
                            </div>
                            <div className="flex items-end gap-6 text-2xl">
                                <span>故</span>
                                <span className="border-b border-black px-2" data-e2e="flower-list-deceased">
                                    {customer?.deceasedName ?? ''}　様
                                </span>
                            </div>
                        </div>

                        <table className="w-full table-fixed border-collapse border-2 border-black text-[15px]">
                            <colgroup>
                                <col style={{ width: '44px' }} />
                                <col style={{ width: '64px' }} />
                                <col style={{ width: '100px' }} />
                                <col />
                                <col style={{ width: '180px' }} />
                                <col style={{ width: '130px' }} />
                            </colgroup>
                            <thead>
                                <tr className="text-center" style={{ height: ROW_HEIGHT_PX }}>
                                    <th className="border border-black font-normal" />
                                    <th className="border border-black font-normal">種類</th>
                                    <th className="border border-black font-normal">金　額</th>
                                    <th className="border border-black font-normal">供花名</th>
                                    <th className="border border-black font-normal">集金日</th>
                                    <th className="border border-black font-normal">備考</th>
                                </tr>
                            </thead>
                            <tbody>
                                {page.rows.map(({ no, flower }) => (
                                    <tr key={no} data-e2e="flower-list-row" style={{ height: ROW_HEIGHT_PX }}>
                                        <td className="border border-black text-center">{no}</td>
                                        <td className="border border-black text-center" data-e2e="flower-list-kind">
                                            {flower ? flower.kind || FLOWER_KIND_DEFAULT : ''}
                                        </td>
                                        <td
                                            className="border border-black px-2 text-right"
                                            data-e2e="flower-list-amount"
                                        >
                                            {flower ? flower.amount.toLocaleString() : ''}
                                        </td>
                                        <td className="border border-black px-2" data-e2e="flower-list-label">
                                            {flower && (
                                                <AutoFitOneLineText
                                                    text={buildFlowerLabelText(flower).replace(/\n/g, '　')}
                                                    basePx={LABEL_FONT_PX}
                                                />
                                            )}
                                        </td>
                                        <td className="border border-black px-2">
                                            <div className="flex items-center justify-between gap-1 text-[13px]">
                                                <span data-e2e="flower-list-collected">
                                                    {flower ? flowerListCollectedText(flower) : ''}
                                                </span>
                                                <span>{COLLECTED_MARK}</span>
                                            </div>
                                        </td>
                                        <td
                                            className="border border-black px-1 text-center"
                                            data-e2e="flower-list-remark"
                                        >
                                            {flower ? flowerListRemark(flower) : ''}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>

                        {/* 合計は最後のページだけ（紙の一覧表と同じく、税抜の合計と税込の計） */}
                        {page.isLast && (
                            <div className="mt-2 flex items-end justify-between text-lg">
                                <span className="border-b-4 border-double border-black px-2">
                                    合計　<span data-e2e="flower-list-subtotal">{yen(subtotal)}</span>（税抜き）
                                </span>
                                <span className="flex items-end gap-4">
                                    <span className="text-base">税込 計</span>
                                    <span
                                        className="border-b-4 border-double border-black px-2"
                                        data-e2e="flower-list-total-with-tax"
                                    >
                                        {yen(totalWithTax)}
                                    </span>
                                </span>
                            </div>
                        )}
                    </div>
                ))}
            </div>
        </div>
    )
}
