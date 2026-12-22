import { describe, expect, it } from 'vitest'
import { ACTIVE_AS_OF_MONTH_OPTIONS, activeAsOfMonthText, defaultActiveAsOfMonth, toActiveAsOfMonth } from '@/lib/membershipActiveMonth'

describe('会員の「〇月現在」（継続中のときの月）', () => {
    it('選択肢は1月〜12月の12個', () => {
        expect(ACTIVE_AS_OF_MONTH_OPTIONS.map((o) => o.label)).toEqual([
            '1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月',
        ])
        expect(ACTIVE_AS_OF_MONTH_OPTIONS[11].value).toBe('12')
    })

    it('継続中なら1〜12の月をそのまま保存する（画面からは文字列で届く）', () => {
        expect(toActiveAsOfMonth('ACTIVE', '12')).toBe(12)
        expect(toActiveAsOfMonth('ACTIVE', 1)).toBe(1)
    })

    it('継続中以外（保留・完納・未設定）は月が送られてきても保存しない', () => {
        expect(toActiveAsOfMonth('ON_HOLD', '12')).toBeNull()
        expect(toActiveAsOfMonth('COMPLETED', 12)).toBeNull()
        expect(toActiveAsOfMonth('', 12)).toBeNull()
        expect(toActiveAsOfMonth(undefined, 12)).toBeNull()
    })

    it('空・範囲外・整数でない値は保存しない', () => {
        expect(toActiveAsOfMonth('ACTIVE', '')).toBeNull()
        expect(toActiveAsOfMonth('ACTIVE', null)).toBeNull()
        expect(toActiveAsOfMonth('ACTIVE', 0)).toBeNull()
        expect(toActiveAsOfMonth('ACTIVE', 13)).toBeNull()
        expect(toActiveAsOfMonth('ACTIVE', '1.5')).toBeNull()
        expect(toActiveAsOfMonth('ACTIVE', 'abc')).toBeNull()
    })

    it('初期値は処理日（日本時間）の月。選択欄の値の形（文字列）で返す', () => {
        expect(defaultActiveAsOfMonth(new Date('2026-12-22T03:00:00Z'))).toBe('12')
        // 日本時間では翌月1日になる時刻（UTCでは前月末）
        expect(defaultActiveAsOfMonth(new Date('2026-12-31T15:30:00Z'))).toBe('1')
        expect(defaultActiveAsOfMonth(new Date('2026-03-31T14:59:00Z'))).toBe('3')
    })

    it('会員表に続けて出す文字は「12月現在」。出さないときは空', () => {
        expect(activeAsOfMonthText('ACTIVE', 12)).toBe('12月現在')
        expect(activeAsOfMonthText('ACTIVE', null)).toBe('')
        expect(activeAsOfMonthText('ON_HOLD', 12)).toBe('')
    })
})
