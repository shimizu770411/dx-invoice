import {
    calcDocumentItemAmount,
    sumMembershipPaidAmount,
    clearNoChargeSnapshot,
    resolveNoChargeScope,
    resolveNoChargeReason,
} from '@/lib/documentTotals'
import { EXECUTION_SURCHARGE_NAME, EXECUTION_SURCHARGE_AMOUNT } from '@/lib/documentFixedRows'

export {
    MATURITY_SERVICE_NAME,
    CANCELLATION_FEE_NAME,
    EXECUTION_SURCHARGE_NAME,
    EXECUTION_SURCHARGE_AMOUNT,
} from '@/lib/documentFixedRows'

type DocumentFreeItemBase = {
    parentProductItemId?: string | null
    productItemName: string
    description?: string
    unitPriceGeneral: number
    unitPriceMember: number
    qty: number
    amount: number
    sortNo?: number
}

const FIXED_FREE_ROW_COUNT = 5

// フリー行を 5 行に揃え、末尾に fixedRowNames の固定行を順番に追加する。
// 既存データがあれば引き継ぎ、なければ初期値で生成。摘要は固定行では常に空にする。
export function padDocumentFreeItems<T extends DocumentFreeItemBase>(
    arr: T[],
    fixedRowNames: string[]
): T[] {
    const fixedSet = new Set(fixedRowNames)
    const others = arr.filter((it) => !fixedSet.has(it.productItemName))

    const padded: T[] = others.slice()
    while (padded.length < FIXED_FREE_ROW_COUNT) {
        padded.push({ productItemName: '', description: '', unitPriceGeneral: 0, unitPriceMember: 0, qty: 0, amount: 0, sortNo: padded.length } as T)
    }

    fixedRowNames.forEach((name, idx) => {
        const existing = arr.find((it) => it.productItemName === name)
        // 施行割増券は金額固定・編集不可のため、既存データがあっても常に規定額で上書きする
        const forcedUnitPrice = name === EXECUTION_SURCHARGE_NAME ? EXECUTION_SURCHARGE_AMOUNT : undefined
        padded.push(
            existing
                ? {
                      ...existing,
                      description: '',
                      sortNo: FIXED_FREE_ROW_COUNT + idx,
                      ...(forcedUnitPrice !== undefined ? { unitPriceGeneral: forcedUnitPrice } : {}),
                  }
                : {
                      productItemName: name,
                      description: '',
                      unitPriceGeneral: forcedUnitPrice ?? 0,
                      unitPriceMember: 0,
                      qty: 0,
                      amount: 0,
                      sortNo: FIXED_FREE_ROW_COUNT + idx,
                  } as T
        )
    })

    return padded
}

export function sortByProductItemId<T extends { productItemId?: string | null }>(arr: T[]): T[] {
    return arr.slice().sort((a, b) => {
        if (a.productItemId == null) return 1
        if (b.productItemId == null) return -1
        return Number(a.productItemId) - Number(b.productItemId)
    })
}

// EACH モード（isMultiSelect=true, multiSelectMerge=false）の明細行を
// バリアントごとに複数行へ展開し、sortNo を振り直して返す
export function expandEachModeItems<T extends { qty: number; multiSelectVariantIds?: string | null; [key: string]: any }>(
    activeItems: T[],
    isMember: boolean
): T[] {
    return activeItems.flatMap((item) => {
        const pi = item.productItem
        if (!pi?.isMultiSelect || pi.multiSelectMerge !== false) return [item]
        if (!item.multiSelectVariantIds) return [item]
        try {
            const ids: string[] = JSON.parse(item.multiSelectVariantIds)
            if (ids.length === 0) return [item]
            return ids.flatMap((variantId: string) => {
                const v = (pi.variants || []).find((v: any) => String(v.id) === variantId)
                if (!v) return []
                // セット扱い・サービス扱いの判定は展開後に選ばれている種類で行う。
                // 親行の控えは別の種類のものなので、必ず外してから作り直す
                const expanded = clearNoChargeSnapshot({ ...item, productVariantId: String(v.id), productVariant: v,
                    unitPriceGeneral: v.priceGeneral, unitPriceMember: v.priceMember,
                    multiSelectVariantIds: null, description: v.name })
                return [{
                    ...expanded,
                    amount: calcDocumentItemAmount(expanded, item.qty, isMember),
                    noChargeScope: resolveNoChargeScope(expanded),
                    noChargeReason: resolveNoChargeReason(expanded, isMember),
                }]
            })
        } catch { return [item] }
    }).map((item, i) => ({ ...item, sortNo: i }))
}

// グループ商品（重箱等、基本セット＋追加オプションのグループ構成）の代表行を、
// グループごとの選択結果（groupSelections: JSON文字列 { [groupId]: variantId[] }）に基づいて
// 実際の明細行（グループ選択1つにつき1行）へ展開し、sortNo を振り直して返す
export function expandVariantGroupItems<T extends { qty: number; groupSelections?: string | null; [key: string]: any }>(
    activeItems: T[],
    isMember: boolean
): T[] {
    return activeItems.flatMap((item) => {
        const pi = item.productItem
        if (!pi?.hasVariantGroups) return [item]
        if (!item.groupSelections) return [item]
        try {
            const selections: Record<string, string[]> = JSON.parse(item.groupSelections)
            const groups = pi.variantGroups || []
            // 画面で入れた数量を各行に引き継ぐ（以前は常に1にしていて、画面の合計だけが多くなっていた）
            const groupQty = Number(item.qty) > 0 ? Number(item.qty) : 1
            const rows: T[] = []
            for (const group of groups) {
                const selectedIds = selections[String(group.id)] || []
                if (selectedIds.length === 0) continue
                // MULTI選択グループで合算表示（mergeDisplay、デフォルトtrue）かつ2件以上選択時は1行に合算する
                const isMergedGroup = group.selectionType === 'MULTI' && group.mergeDisplay !== false
                if (isMergedGroup && selectedIds.length > 1) {
                    const selectedVariants = (group.variants || []).filter((vv: any) =>
                        selectedIds.includes(String(vv.id))
                    )
                    if (selectedVariants.length === 0) continue
                    const totalGeneral = selectedVariants.reduce((s: number, v: any) => s + v.priceGeneral, 0)
                    const totalMember = selectedVariants.reduce((s: number, v: any) => s + v.priceMember, 0)
                    const mergedRow = clearNoChargeSnapshot({
                        ...item,
                        productVariantId: String(selectedVariants[0].id),
                        productVariant: selectedVariants[0],
                        productVariantGroupId: String(group.id),
                        multiSelectVariantIds: JSON.stringify(selectedIds),
                        unitPriceGeneral: totalGeneral,
                        unitPriceMember: totalMember,
                        qty: groupQty,
                        description: selectedVariants.map((v: any) => v.name).join('、'),
                        groupSelections: null,
                    })
                    rows.push({
                        ...mergedRow,
                        amount: calcDocumentItemAmount(mergedRow, groupQty, isMember),
                        noChargeScope: resolveNoChargeScope(mergedRow),
                        noChargeReason: resolveNoChargeReason(mergedRow, isMember),
                    })
                    continue
                }
                for (const variantId of selectedIds) {
                    const v = (group.variants || []).find((vv: any) => String(vv.id) === variantId)
                    if (!v) continue
                    const groupRow = clearNoChargeSnapshot({
                        ...item,
                        productVariantId: String(v.id),
                        productVariant: v,
                        productVariantGroupId: String(group.id),
                        unitPriceGeneral: v.priceGeneral,
                        unitPriceMember: v.priceMember,
                        qty: groupQty,
                        description: v.name,
                        groupSelections: null,
                    })
                    rows.push({
                        ...groupRow,
                        amount: calcDocumentItemAmount(groupRow, groupQty, isMember),
                        noChargeScope: resolveNoChargeScope(groupRow),
                        noChargeReason: resolveNoChargeReason(groupRow, isMember),
                    })
                }
            }
            return rows.length > 0 ? rows : []
        } catch {
            return [item]
        }
    }).map((item, i) => ({ ...item, sortNo: i }))
}

// フリー行を親付き/親なしに分離し、パディング・自動生成を行って結合して返す
// fixedRowNames: 末尾に固定配置する行名（見積: [満期サービス]、請求書: [満期サービス, 解約手数料]）
export function buildDocumentFreeItems<T extends DocumentFreeItemBase>(
    loadedFreeItems: T[],
    mergedItems: Array<{ qty?: number | null; productItem?: any }>,
    fixedRowNames: string[]
): T[] {
    const standaloneFreeItems = loadedFreeItems.filter((fi) => !fi.parentProductItemId)
    const parentLinkedFreeItems = loadedFreeItems.filter((fi) => fi.parentProductItemId)

    const paddedStandaloneFreeItems = padDocumentFreeItems(standaloneFreeItems, fixedRowNames)

    const existingParentIds = new Set(
        parentLinkedFreeItems.map((fi) => String(fi.parentProductItemId))
    )
    // canAddFreeRow=ON の商品には、チェックの有無に関わらず親リンク行を用意する。
    // 親リンク行が作られるのは画面を開いた時点だけで、チェックを入れる操作では作られない。
    // チェック済みの商品だけに絞ると、未チェックで開いた商品は後からチェックしてもフリー行が出せない。
    // 空のまま（品目名なし・数量0）の行は保存対象から外れるため、行数が増えても書類には残らない。
    const autoGeneratedFreeItems: T[] = []
    for (const item of mergedItems) {
        const product = item.productItem as any
        if (!product?.canAddFreeRow) continue
        const pid = String(product.id)
        if (existingParentIds.has(pid)) continue
        autoGeneratedFreeItems.push({
            parentProductItemId: pid,
            productItemName: '',
            description: '',
            unitPriceGeneral: 0,
            unitPriceMember: 0,
            qty: 0,
            amount: 0,
            sortNo: 9999,
        } as T)
    }

    return [
        ...paddedStandaloneFreeItems,
        ...parentLinkedFreeItems,
        ...autoGeneratedFreeItems,
    ]
}

// docNo 採番の年月は日本時間で決める。サーバー(本番はUTC)の時刻のまま年月を取ると、
// 月初 0〜9時の日時が前月扱いになる。
const DOC_NO_TIME_ZONE = 'Asia/Tokyo'
const docNoYearMonthFormatter = new Intl.DateTimeFormat('en-US', {
    timeZone: DOC_NO_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
})

// docNo 採番: 日時の年月（yyyymm、日本時間）プレフィックスを返す
export function buildDocNoPrefix(date: Date | string | null | undefined): string {
    const parts = docNoYearMonthFormatter.formatToParts(date ? new Date(date) : new Date())
    const yyyy = parts.find((p) => p.type === 'year')?.value ?? ''
    const mm = parts.find((p) => p.type === 'month')?.value ?? ''
    return `${yyyy}${mm}`
}

// 番号が重複したときに、重複相手の書類を一覧から探せるよう案件の受付No.と故人名を添える。
// 例: 「受付No. 1029・故人 山田太郎」
export function describeDuplicateDocOwner(
    customer: { receptionNo?: string | null; deceasedName?: string | null } | null | undefined
): string {
    const receptionNo = customer?.receptionNo || '-'
    const deceasedName = customer?.deceasedName || '-'
    return `受付No. ${receptionNo}・故人 ${deceasedName}`
}

// 見積番号の採番: 葬儀・告別式の開始日時の年月 + その年月の既存番号の最大値+1（無ければ001）。
// existingDocNos には同じ年月で始まる既存番号を渡す（形式の正しくない番号は無視する）。
export function buildNextDocNo(funeralFrom: Date | string, existingDocNos: (string | null | undefined)[]): string {
    const prefix = buildDocNoPrefix(funeralFrom)
    const latest = pickLatestValidDocNo(existingDocNos.filter((d) => d?.startsWith(prefix)))
    return buildDocNo(prefix, latest)
}

// docNo 採番: プレフィックスと最新 docNo から次の連番 docNo を返す
export function buildDocNo(prefix: string, latestDocNo: string | null | undefined): string {
    const nextSeq = latestDocNo ? parseInt(latestDocNo.slice(6)) + 1 : 1
    return `${prefix}${String(nextSeq).padStart(3, '0')}`
}

// docNo の形式チェック: yyyymm(6桁) + 連番(3桁) の9桁数字のみを正とする
export const DOC_NO_LENGTH = 9
const DOC_NO_PATTERN = new RegExp(`^\\d{${DOC_NO_LENGTH}}$`)
export function isValidDocNo(docNo: string): boolean {
    return DOC_NO_PATTERN.test(docNo)
}

// 同一プレフィックスの docNo 群から、正しい形式のもののみを対象に最新（数値最大）の値を選ぶ。
// 文字列ソートでは桁数の異なる不正値（例: 手入力の "20260714"）が誤って最新扱いされるため、数値比較する。
export function pickLatestValidDocNo(docNos: (string | null | undefined)[]): string | null {
    const valid = docNos.filter((d): d is string => !!d && isValidDocNo(d))
    if (valid.length === 0) return null
    return valid.reduce((max, cur) => (Number(cur) > Number(max) ? cur : max))
}

// 受付No.(yyyymm + 連番3桁) のうち、月と連番が始まる位置
const DOC_NO_MONTH_START = 4
const DOC_NO_SEQ_START = 6
// お客様番号の連番部分の最低桁数（1〜9件目は 01〜09 にして、月と合わせて4桁にする）
const CUSTOMER_NUMBER_SEQ_MIN_DIGITS = 2

// 生花請求書のお客様番号（振込名義人の前に入れてもらう番号）を受付No.から作る。
// 「月2桁 + その月の何件目か（先頭の0を除き最低2桁）」。年は入れない（客先確認済み 2026-12-15）。
// 例: 202612013 → 1213、202701013 → 0113、100件目以降は 202612101 → 12101 と5桁になる。
// 形式の正しくない受付No.（手入力の桁違いなど）からは作らず null を返す。
export function buildCustomerNumberFromDocNo(docNo: string | null | undefined): string | null {
    if (!docNo || !isValidDocNo(docNo)) return null
    const month = docNo.slice(DOC_NO_MONTH_START, DOC_NO_SEQ_START)
    const seq = String(Number(docNo.slice(DOC_NO_SEQ_START))).padStart(CUSTOMER_NUMBER_SEQ_MIN_DIGITS, '0')
    return `${month}${seq}`
}

type CaseDocNoSource = { id: string | number | bigint; docNo?: string | null }

// 案件の受付No.を選ぶ。請求書の番号を優先し、請求書が無ければ本見積の番号を使う
// （請求書は本見積の番号をそのまま引き継ぐので、どちらも同じ番号になる）。
// 本見積が複数あるときは古い順（案件の進捗で「本見積」とみなすものと同じ並び）で最初の正しい番号。
// 事前相談見積の番号は本見積に引き継がれない別の番号なので使わない。
export function pickCaseDocNo(
    invoices: CaseDocNoSource[] | null | undefined,
    estimates: (CaseDocNoSource & { estimateType?: string | null })[] | null | undefined
): string | null {
    const byIdAsc = (a: CaseDocNoSource, b: CaseDocNoSource) => {
        const diff = BigInt(String(a.id)) - BigInt(String(b.id))
        return diff === 0n ? 0 : diff < 0n ? -1 : 1
    }
    const firstValid = (docs: CaseDocNoSource[]) =>
        [...docs].sort(byIdAsc).find((d) => !!d.docNo && isValidDocNo(d.docNo))?.docNo ?? null
    const formalEstimates = (estimates ?? []).filter((e) => e.estimateType === 'FORMAL')
    return firstValid(invoices ?? []) ?? firstValid(formalEstimates)
}

// 金額入力欄の値をDB保存用に変換する。空文字・未入力は null、数値として解釈できない値も null にする。
// 0 は「0円」として有効な入力なので null にはしない。
export function toNullableAmount(value: unknown): number | null {
    if (value === null || value === undefined || value === '') return null
    const normalized = typeof value === 'string' ? value.replace(/,/g, '').trim() : value
    if (normalized === '') return null
    const num = Number(normalized)
    return Number.isFinite(num) ? Math.trunc(num) : null
}

/**
 * 会費入金があるのに会員区分が「一般」のまま保存しようとしたときの確認メッセージ。
 *
 * 会費を入金した時点で互助会員になるため、この組み合わせは運用上ありえない。
 * 区分の設定漏れに気づかないまま保存すると、会費入金が差し引かれない金額で請求額が確定する。
 * 問題が無ければ null を返す。
 */
export function buildMembershipMismatchWarning(
    customer: { memberships?: { paymentAmount?: number | null }[] } | null | undefined,
    isMember: boolean,
    actionLabel: string
): string | null {
    if (isMember) return null
    const paidAmount = sumMembershipPaidAmount(customer?.memberships)
    if (paidAmount <= 0) return null
    return (
        `この案件には会費入金 ¥${paidAmount.toLocaleString()} が登録されていますが、会員区分が「一般」になっています。\n\n` +
        '一般のままでは会費入金が差し引かれません。区分の設定漏れでないか確認してください。\n\n' +
        `このまま${actionLabel}してよろしいですか？`
    )
}

/**
 * 自由入力行（控室管理費の追加行・下部の自由入力行・固定行）を保存するか。
 * 数量が入っていて、品目名か金額のどちらかがあれば保存する。
 */
export function isFreeItemToSave(item: {
    productItemName?: string | null
    unitPriceGeneral?: number | null
    unitPriceMember?: number | null
    qty?: number | null
}): boolean {
    if ((item.qty ?? 0) <= 0) return false
    const hasName = (item.productItemName ?? '').trim().length > 0
    const hasPrice = (item.unitPriceGeneral ?? 0) !== 0 || (item.unitPriceMember ?? 0) !== 0
    return hasName || hasPrice
}

/**
 * 明細にチェックを入れたときに入れる数量。
 * 複数行構成商品（霊柩車の「車種」「10㎞毎に」など）は行ごとの規定数量、返品行は常に0、
 * それ以外の商品は1。商品そのもののチェックでも、親祭壇から子商品をまとめてチェックするときでも、
 * 同じ数量にならないと、親祭壇経由のときだけ距離加算行に数量が入ってしまう。
 */
export function defaultQtyOnCheck(item: {
    sign?: number | null
    productRow?: { defaultQty?: number | null } | null
} | null | undefined): number {
    if ((item?.sign ?? 1) === -1) return 0
    return item?.productRow?.defaultQty ?? 1
}
