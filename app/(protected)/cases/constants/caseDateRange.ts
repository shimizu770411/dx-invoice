/**
 * 案件画面の日付欄で、今年から何年先まで選べるようにするか。
 * 上限を「今年」にしていたため、年末に翌年1月の通夜・葬儀日程を入力できない不具合があった。
 * 上限そのものは残し、年の打ち間違い（2207年など）は引き続き防ぐ。
 */
const CASE_DATE_YEARS_AHEAD = 1

/** 案件画面の日付欄で選べる最後の年（西暦）。描画のたびに今日の日付から求める */
export function getCaseDateMaxYear(): number {
    return new Date().getFullYear() + CASE_DATE_YEARS_AHEAD
}
