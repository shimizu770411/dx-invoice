import { describe, it, expect } from 'vitest'
import {
    buildCustomerNumberFromDocNo,
    buildDocNoPrefix,
    buildNextDocNo,
    describeDuplicateDocOwner,
    pickCaseDocNo,
} from '@/lib/documentUtils'

/**
 * 見積番号は「葬儀・告別式の開始日時の年月(yyyymm) + 連番3桁」。
 * 年月は日本時間で決める。本番サーバー(UTC)の時刻のまま年月を取ると、
 * 月初 0〜9時の告別式が前月の番号になってしまう。
 */
describe('見積番号の年月', () => {
    it('日本時間で月初の早朝は、UTCでは前月でもその月として扱う', () => {
        // 2026-10-01 05:00 JST
        expect(buildDocNoPrefix(new Date('2026-09-30T20:00:00Z'))).toBe('202610')
    })

    it('日本時間で月末の夜は、UTCで同日でもその月として扱う', () => {
        // 2026-09-30 23:30 JST
        expect(buildDocNoPrefix(new Date('2026-09-30T14:30:00Z'))).toBe('202609')
    })

    it('年をまたぐ月初の早朝も日本時間の年月になる', () => {
        // 2027-01-01 03:00 JST
        expect(buildDocNoPrefix(new Date('2026-12-31T18:00:00Z'))).toBe('202701')
    })
})

describe('次の見積番号', () => {
    const funeralFrom = new Date('2026-10-05T01:00:00Z') // 2026-10-05 10:00 JST

    it('その月の番号がまだ無ければ 001 から', () => {
        expect(buildNextDocNo(funeralFrom, [])).toBe('202610001')
    })

    it('その月の最大値 + 1', () => {
        expect(buildNextDocNo(funeralFrom, ['202610001', '202610007', '202610003'])).toBe('202610008')
    })

    it('形式が正しくない番号（手入力の桁違いなど）は最大値の判定に使わない', () => {
        expect(buildNextDocNo(funeralFrom, ['202610002', '2026100099', null])).toBe('202610003')
    })
})

/**
 * 番号が重複して保存・作成できないとき、重複相手の書類を一覧から探せるように
 * 一覧に出ている受付No.と故人名を添える。
 */
describe('重複相手の書類の説明', () => {
    it('受付No.と故人名を出す', () => {
        expect(describeDuplicateDocOwner({ receptionNo: '1029', deceasedName: '山田　太郎' })).toBe(
            '受付No. 1029・故人 山田　太郎'
        )
    })

    it('受付No.や故人名が未入力でも文が崩れない', () => {
        expect(describeDuplicateDocOwner({ receptionNo: null, deceasedName: '' })).toBe('受付No. -・故人 -')
        expect(describeDuplicateDocOwner(null)).toBe('受付No. -・故人 -')
    })
})

/**
 * 生花請求書のお客様番号は、受付No.の「月2桁 + その月の何件目か」。
 * 客先確認（2026-12-15）: 年は入れない／1〜9月も月は2桁／100件目以降はそのままつないで5桁にする。
 */
describe('受付No.から作るお客様番号', () => {
    it('月と、先頭の0を除いた連番をつなぐ', () => {
        expect(buildCustomerNumberFromDocNo('202612013')).toBe('1213')
    })

    it('1〜9件目は連番を2桁にして4桁にそろえる', () => {
        expect(buildCustomerNumberFromDocNo('202612001')).toBe('1201')
    })

    it('1〜9月は月の先頭に0を付ける', () => {
        expect(buildCustomerNumberFromDocNo('202701013')).toBe('0113')
    })

    it('100件目以降は下2桁に切らず5桁にする（1件目と重ならない）', () => {
        expect(buildCustomerNumberFromDocNo('202612101')).toBe('12101')
    })

    it('形式の正しくない受付No.や未入力からは作らない', () => {
        expect(buildCustomerNumberFromDocNo('20261213')).toBeNull()
        expect(buildCustomerNumberFromDocNo('2026-12-013')).toBeNull()
        expect(buildCustomerNumberFromDocNo('')).toBeNull()
        expect(buildCustomerNumberFromDocNo(null)).toBeNull()
    })
})

describe('案件の受付No.の選び方', () => {
    it('請求書があれば請求書の番号を使う', () => {
        expect(
            pickCaseDocNo([{ id: '5', docNo: '202612013' }], [{ id: '3', docNo: '202612099', estimateType: 'FORMAL' }])
        ).toBe('202612013')
    })

    it('請求書が無ければ本見積の番号を使う', () => {
        expect(pickCaseDocNo([], [{ id: '3', docNo: '202612013', estimateType: 'FORMAL' }])).toBe('202612013')
    })

    it('事前相談見積の番号は使わない', () => {
        expect(pickCaseDocNo([], [{ id: '1', docNo: '202611001', estimateType: 'PRE_CONSULTATION' }])).toBeNull()
    })

    it('本見積が複数あれば古いものから、正しい形式の番号を選ぶ', () => {
        expect(
            pickCaseDocNo(
                [],
                [
                    { id: '12', docNo: '202612020', estimateType: 'FORMAL' },
                    { id: '9', docNo: '2026120', estimateType: 'FORMAL' },
                    { id: '10', docNo: '202612013', estimateType: 'FORMAL' },
                ]
            )
        ).toBe('202612013')
    })

    it('請求書の番号が正しくなければ本見積の番号で補う', () => {
        expect(
            pickCaseDocNo([{ id: '5', docNo: null }], [{ id: '3', docNo: '202612013', estimateType: 'FORMAL' }])
        ).toBe('202612013')
    })

    it('番号がどこにも無ければ null', () => {
        expect(pickCaseDocNo([], [])).toBeNull()
        expect(pickCaseDocNo(undefined, undefined)).toBeNull()
    })
})
