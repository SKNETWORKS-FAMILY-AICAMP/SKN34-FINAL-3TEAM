import { callTypeLabels, labelOf, usageGroupByLabels } from '../../domain/admin/operations.ts'
import type { UsageGroupBy, UsageItem } from '../../domain/admin/operations.ts'

/** AI 사용량 표 열(#1051). 첫 열 제목만 묶음 기준을 따른다 */
export function usageColumns(groupBy: UsageGroupBy) {
  return [groupBy === 'DAY' ? '날짜 (KST)' : usageGroupByLabels[groupBy], '호출 / 실패', '실패율', '평균 지연', 'p50 지연', 'p95 지연', '입력 / 출력 토큰', '비용 (USD)']
}

const weekdays = ['일', '월', '화', '수', '목', '금', '토']

/** 묶음 값 표시. 값이 기록되지 않은 묶음(null)은 무엇이 비었는지 말로 적는다 */
export function usageKeyLabel(groupBy: UsageGroupBy, key: string | null) {
  if (key == null) return groupBy === 'ERROR_CODE' ? '오류 코드 없음 (성공 포함)' : '기록 없음'
  if (groupBy === 'CALL_TYPE') return labelOf(callTypeLabels, key)
  if (groupBy === 'DAY' && /^\d{4}-\d{2}-\d{2}$/.test(key)) return `${key} (${weekdays[new Date(key + 'T00:00:00Z').getUTCDay()]})`
  return key
}

/** 실패율은 응답에 없고 failures / calls로 계산한다 (api-spec #1051) */
export const failureRate = (u: Pick<UsageItem, 'calls' | 'failures'>) =>
  u.calls ? `${(Math.round((u.failures / u.calls) * 1000) / 10).toFixed(1)}%` : '미측정'

export const latency = (ms: number) => `${Math.round(ms).toLocaleString('ko-KR')}ms`

/**
 * 입력 / 출력 토큰 칸 (#1179). 기록된 호출만 더한 합계를 보이고, 빠진 호출 수는 따로 적는다.
 * 합계가 없고 빠진 호출도 없으면 토큰 개념이 없는 종류(M2·테마 영상 등)라 「해당 없음」이다
 */
export function usageTokens(u: Pick<UsageItem, 'inputTokens' | 'outputTokens' | 'unmeasuredTokenCalls'>) {
  const n = (v: number) => v.toLocaleString('ko-KR')
  const note = u.unmeasuredTokenCalls ? `토큰 미측정 ${n(u.unmeasuredTokenCalls)}건` : null
  if (u.inputTokens == null && u.outputTokens == null) return { value: note ? '미측정' : '해당 없음', note }
  return { value: `${u.inputTokens == null ? '미측정' : n(u.inputTokens)} / ${u.outputTokens == null ? '미측정' : n(u.outputTokens)}`, note }
}
