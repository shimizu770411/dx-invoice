// 備考欄の下の押印欄の見出し（手書きの領収証と同じ並び）
const RECEIPT_STAMP_LABELS = ['承認印', '主帳印', '取扱者印'] as const

export type ReceiptStampApprover = { name: string; sealImageUrl?: string | null }

type Props = {
    /** 領収書を承認した人（事務員・決裁者）。未承認なら null */
    approver: ReceiptStampApprover | null
}

/**
 * 領収書の押印欄（承認印・主帳印・取扱者印）。手書きの領収証と同じく備考欄の下端に置く。
 * 取扱者印には領収書を承認した人の印影を出す。承認印・主帳印は手で押すため空欄。
 * 葬儀の領収書（PdfReceiptLayout）と供花の領収書（pdf/flower）で共通に使う。
 */
export function PdfReceiptStampTable({ approver }: Props) {
    return (
        <table className="w-full table-fixed border-collapse text-[0.75rem]">
            <tbody>
                <tr>
                    {RECEIPT_STAMP_LABELS.map((label, i) => (
                        <td
                            key={label}
                            className={`border border-black py-0.5 text-center tracking-[0.1em] ${i === 0 ? 'border-l-0' : ''} ${i === RECEIPT_STAMP_LABELS.length - 1 ? 'border-r-0' : ''}`}
                        >
                            {label}
                        </td>
                    ))}
                </tr>
                <tr>
                    {RECEIPT_STAMP_LABELS.map((label, i) => (
                        <td
                            key={label}
                            className={`h-[4.5rem] border border-b-0 border-black p-0.5 text-center align-middle ${i === 0 ? 'border-l-0' : ''} ${i === RECEIPT_STAMP_LABELS.length - 1 ? 'border-r-0' : ''}`}
                        >
                            {label === '取扱者印' && approver ? (
                                approver.sealImageUrl ? (
                                    // PDFはサーバーのChromeで作るため、遅延読み込みされない通常の img で読み込む
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img
                                        src={approver.sealImageUrl}
                                        alt={`${approver.name}の印影`}
                                        className="mx-auto h-[2.75rem] w-[2.75rem] object-contain"
                                    />
                                ) : (
                                    // 印影が未登録の人が承認した場合は、承認済みと分かるよう名前を出す（請求書PDFの押印欄と同じ）
                                    <span className="break-all text-[0.625rem]">{approver.name}</span>
                                )
                            ) : null}
                        </td>
                    ))}
                </tr>
            </tbody>
        </table>
    )
}
