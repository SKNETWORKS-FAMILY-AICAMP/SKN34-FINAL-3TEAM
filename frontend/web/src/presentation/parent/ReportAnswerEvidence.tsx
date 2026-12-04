import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import type { WeeklyReport } from '../../domain/parent.ts'
import { quoteRanges, reportAnswer, reportThoughts, type ReportAnswerSource } from '../../domain/reportAnswerEvidence.ts'
import { ReportMissionOriginal } from './ReportMissionOriginal.tsx'
import { useReportAttempt } from './useReportAttempt.ts'

/** Mounted only for the activity being read. Old reports without a reliable answer link stay readable. */
export function ReportAnswerEvidence({ report, source, labels, children }: {
  report: WeeklyReport
  source: Omit<ReportAnswerSource, 'childId'>
  labels?: { label: string; satisfied: boolean }[]
  children: (content: { answer: ReactNode; thoughts: ReactNode; mission: ReactNode }) => ReactNode
}) {
  const enabled = report.status === 'COMPLETED' &&
    !!source.attemptId && !!source.text.trim() && !!(source.answerId || source.legacyAnswerIds?.length)
  const attempt = useReportAttempt(report, source.attemptId)
  const matched = enabled && attempt.state === 'ready'
    ? reportAnswer(attempt.record, { ...source, childId: report.childId }) : undefined
  const thoughts = reportThoughts(matched, source.text, labels)
  const [selected, setSelected] = useState<{ key: string; id: string } | null>(null)
  const key = JSON.stringify([report.reportId, report.revision, source.attemptId, source.answerId, source.answerVersion, source.text])
  const active = selected?.key === key ? thoughts.find(thought => thought.id === selected.id && thought.quote) : undefined
  const ranges = quoteRanges(source.text, active?.quote)
  const activeId = active?.id, activeQuote = active?.quote
  const answerRef = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!activeQuote) return
    const mark = answerRef.current?.querySelector('mark')
    // Also reveal text clipped by the report dialog's own scroll container.
    mark?.scrollIntoView({ block: 'nearest', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
  }, [key, activeId, activeQuote])
  const answer = <span ref={answerRef} data-report-evidence-state={enabled && attempt.state === 'loading' ? 'loading' : matched ? 'ready' : 'unavailable'}>{ranges.map((range, index) =>
    <Fragment key={range.start}>{source.text.slice(ranges[index - 1]?.end ?? 0, range.start)}<mark className="report-answer-mark">{source.text.slice(range.start, range.end)}</mark></Fragment>
  )}{source.text.slice(ranges.at(-1)?.end ?? 0)}</span>
  const clickable = thoughts.some(thought => thought.quote)
  const controls = thoughts.length > 0 ? <section className="report-answer-thoughts" aria-label="확인된 생각 요소">
    <h4>확인된 생각 요소</h4>
    {clickable && <p className="report-thought-help">생각 요소를 누르면 답변의 근거 구절이 표시돼요.</p>}
    <ul className="report-reader-elements">{thoughts.map(thought => <li key={thought.id}>
      {thought.quote ? <button type="button" className="report-thought-button" aria-pressed={active?.id === thought.id}
        aria-label={`${thought.label} — 답변에서 근거 보기`}
        onClick={() => setSelected(active?.id === thought.id ? null : { key, id: thought.id })}>{thought.label}</button>
        : <span>{thought.label}</span>}
    </li>)}</ul>
    <p className="report-thought-status" role="status">{active ? `${active.label}의 근거 구절을 표시했어요. 다시 누르면 해제돼요.`
      : enabled && attempt.state === 'loading' ? '답변의 근거 구절을 확인하고 있어요.'
      : !clickable ? '이 기록에서는 연결된 근거 구절을 확인할 수 없어요.' : ''}</p>
  </section> : null
  return children({ answer, thoughts: controls, mission: <ReportMissionOriginal key={`${report.reportId}-${report.revision}-${source.attemptId}`} source={attempt} /> })
}

/** Quotes and before/after answers can have saved judgments even without an AI explanation. */
export function ReportQuotedAnswer({ report, attemptId, answerId, text, excerpt = false }: {
  report: WeeklyReport; attemptId: string; answerId?: string; text: string; excerpt?: boolean
}) {
  return <ReportAnswerEvidence report={report} source={{ attemptId, answerId, text, excerpt }}>
    {({ answer, thoughts }) => <div className="report-quoted-answer"><blockquote>{answer}</blockquote>{thoughts}</div>}
  </ReportAnswerEvidence>
}
