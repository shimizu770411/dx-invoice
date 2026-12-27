import { afterEach, describe, expect, it, vi } from 'vitest'
import { getCaseDateMaxYear } from '../constants/caseDateRange'

// 年末に翌年1月の通夜・葬儀日程を入力できなかった不具合（2026-12-27 客先報告）の再発防止
describe('getCaseDateMaxYear', () => {
    afterEach(() => {
        vi.useRealTimers()
    })

    it('年末でも翌年の日付を選べる（2026年12月27日 → 2027年まで）', () => {
        vi.useFakeTimers()
        vi.setSystemTime(new Date(2026, 11, 27, 9, 0))
        expect(getCaseDateMaxYear()).toBe(2027)
    })

    it('大晦日の夜でも翌年の日付を選べる', () => {
        vi.useFakeTimers()
        vi.setSystemTime(new Date(2026, 11, 31, 23, 59))
        expect(getCaseDateMaxYear()).toBe(2027)
    })

    it('年が明けると上限も1年進む（2027年1月1日 → 2028年まで）', () => {
        vi.useFakeTimers()
        vi.setSystemTime(new Date(2027, 0, 1, 0, 0))
        expect(getCaseDateMaxYear()).toBe(2028)
    })
})
