import { useQuery } from '@tanstack/react-query'
import { parentApi } from '../../data/parent/api.ts'
import type { PublicAttempt } from '../../domain/classroom.ts'
import type { WeeklyReport } from '../../domain/parent.ts'

export interface ReportAttemptSource {
  record: PublicAttempt | undefined
  state: 'loading' | 'ready' | 'unavailable' | 'error'
  linked: boolean
  retry: () => void
}

/** Share the exact attempt lookup with answer evidence; a missing answer link does not hide the question. */
export function useReportAttempt(report: WeeklyReport, attemptId: string): ReportAttemptSource {
  const enabled = report.status === 'COMPLETED' && !!report.childId.trim() && !!attemptId.trim()
  const query = useQuery({
    queryKey: ['parent', 'report-answer-evidence', report.childId, report.reportId, report.revision, attemptId],
    queryFn: ({ signal }) => parentApi.record(report.childId, attemptId, signal),
    enabled, retry: false, staleTime: 0, gcTime: 0,
  })
  const record = enabled && !query.isFetching && !query.error &&
    query.data?.studentId === report.childId && query.data.attemptId === attemptId ? query.data : undefined
  const state: ReportAttemptSource['state'] = !enabled ? 'unavailable' : query.isFetching ? 'loading' : query.error ? 'error' : record ? 'ready' : 'unavailable'
  return { record, state, linked: enabled, retry: () => { void query.refetch() } }
}
