import { useQuery } from '@tanstack/react-query'
import { parentApi } from '../../data/parent/api.ts'
import { ApiError } from '../../data/apiClient.ts'
import { QueryFeedback } from '../common/Workspace.tsx'
import { formatKoreanDateTime } from '../common/dateTime.ts'

/** 요약 문자열을 복원하지 않고, 이 메시지가 인용한 답변 판의 원문을 조회한다. */
export function ConversationOriginals({ childId, conversationId, messageId }: {
  childId: string
  conversationId: string
  messageId: string
}) {
  const query = useQuery({
    queryKey: ['parent', 'conversation-originals', childId, conversationId, messageId],
    queryFn: ({ signal }) => parentApi.messageEvidence(conversationId, messageId, signal),
    retry: false,
    staleTime: 0,
    gcTime: 0,
  })
  return <div className="pc-originals">
    <p className="pc-originals-intro">이 답변에 인용된 아이의 글을 전체 내용으로 보여 드려요.</p>
    {query.isFetching ? <p role="status">원문을 불러오고 있어요.</p> : <>
      <QueryFeedback query={query} />
      {query.error instanceof ApiError && query.error.problem.status === 410 &&
        <p role="status">삭제된 기록이라 원문을 볼 수 없어요.</p>}
      {query.data && !query.error && <>
        {!query.data.items.length && <p>연결된 원문이 없어요.</p>}
        {query.data.items.map((item, index) => <article className="pc-original" key={index}>
          <h3>{item.missionTitle ?? '관련 미션'}</h3>
          <p className="pc-original-meta">
            {item.kind === 'REFLECTION' ? '돌아보기' : '아이의 답변'}
            {item.kind !== 'REFLECTION' && item.answerVersion != null && ` · ${item.answerVersion}차 답변`}
            {item.submittedAt && ` · ${formatKoreanDateTime(item.submittedAt)}`}
          </p>
          {item.available
            ? <blockquote>{item.quote ?? '원문 정보가 없어요.'}</blockquote>
            : <p role="status">삭제되었거나 현재 열람할 수 없는 기록이에요.</p>}
        </article>)}
      </>}
    </>}
  </div>
}
