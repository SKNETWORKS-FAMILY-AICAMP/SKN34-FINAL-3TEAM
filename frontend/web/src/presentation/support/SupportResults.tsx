import { Link, useSearchParams } from 'react-router'
import { useSupportResults } from '../../data/support/queries.ts'
import { useSession } from '../auth/sessionContext.ts'
import { ErrorNotice } from '../shared/ClassroomParts.tsx'
import { formatKoreanDateTime } from '../common/dateTime.ts'
import { supportCategoryLabel, supportStatusLabel } from './supportLabels.ts'

export function SupportResults() {
  const [params] = useSearchParams(), { session } = useSession()
  const reportId = params.get('reportId'), inquiryId = params.get('inquiryId')
  function detailLink(key: 'reportId' | 'inquiryId', id: string) {
    const next = new URLSearchParams(params); next.delete('reportId'); next.delete('inquiryId'); next.set(key, id)
    return '?' + next
  }
  const { reports, inquiries, detail } = useSupportResults(session, reportId, inquiryId)
  // 돌아가기(#1243): 상세를 보고 있으면 처리 결과 목록으로, 목록이면 문의 화면으로(예전엔 홈·학습 현황으로 감).
  // 학부모 화면의 자녀·기간 조건(childId·from·to)은 그대로 들고 간다
  const student = session?.role === 'STUDENT'
  const rest = new URLSearchParams(params); rest.delete('reportId'); rest.delete('inquiryId')
  const scope = rest.toString() ? '?' + rest : ''
  const back = reportId || inquiryId
    ? { to: (student ? '/student/support/results' : '/parent/support/results') + scope, label: '목록으로 돌아가기' }
    : { to: student ? '/student/help' : '/parent/support' + scope, label: '돌아가기' }
  return <section className="ws-card">
    <h1>내 신고·문의 처리 결과</h1>
    <p>본인이 접수한 신고·문의의 처리 결과를 확인합니다. 신고 접수만으로 판정은 바뀌지 않습니다.</p>
    {(reports.isPending || inquiries.isPending || (detail.isEnabled && detail.isPending)) && <p role="status">불러오는 중입니다.</p>}
    <ErrorNotice error={reports.error ?? inquiries.error ?? detail.error} />
    {detail.data && <section aria-label="처리 결과">
      <p>{supportStatusLabel(detail.data.status)}</p>
      {'reviewReason' in detail.data ? <p>{detail.data.reviewReason ?? '아직 처리 결과가 없습니다.'}</p>
        : <><h2>{detail.data.title}</h2><p>{detail.data.body}</p><p>{detail.data.answer ?? '답변을 기다리고 있습니다.'}</p></>}
    </section>}
    <h2>내 신고</h2>
    {reports.data?.items.map(r => <p key={r.reportId}><Link to={detailLink('reportId', r.reportId)}>{r.comment || '신고'} · {supportCategoryLabel(r.category)} · {supportStatusLabel(r.status)} · {formatKoreanDateTime(r.createdAt)}</Link></p>)}
    {reports.data && reports.data.items.length === 0 && <p>아직 접수한 신고가 없습니다.</p>}
    <h2>내 문의</h2>
    {inquiries.data?.items.map(i => <p key={i.inquiryId}><Link to={detailLink('inquiryId', i.inquiryId)}>{i.title} · {supportCategoryLabel(i.category)} 문의 · {supportStatusLabel(i.status)} · {formatKoreanDateTime(i.createdAt)}</Link></p>)}
    {inquiries.data && inquiries.data.items.length === 0 && <p>아직 접수한 문의가 없습니다.</p>}
    <Link className="ws-text-link" to={back.to}>{back.label}</Link>
  </section>
}
