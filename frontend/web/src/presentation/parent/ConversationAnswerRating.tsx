import { ApiError } from '../../data/apiClient.ts'
import { useConversationRating } from '../../data/parent/queries.ts'
import { conversationRating } from '../../domain/parent.ts'
import type { ConversationMessage } from '../../domain/parent.ts'

const options = [
  { value: 'GOOD', emoji: '👍', label: '도움이 됐어요' },
  { value: 'BAD', emoji: '👎', label: '도움이 되지 않았어요' },
] as const

export function ConversationAnswerRating({ childId, conversationId, message }: {
  childId: string
  conversationId: string
  message: ConversationMessage
}) {
  const save = useConversationRating(childId, conversationId, message.messageId)
  const rating = conversationRating(message)
  if (rating === undefined || save.error instanceof ApiError &&
      (save.error.problem.code === 'CONTRACT_NOT_READY' || [403, 404, 405, 422].includes(save.error.problem.status))) {
    return null
  }

  return <span className="pc-answer-rating" role="group" aria-label="답변 평가" aria-busy={save.isPending}>
    <span aria-live="polite">{rating ? '평가해 주셔서 감사합니다.' : '이 답변이 마음에 드시나요?'}</span>
    {options.map(({ value, emoji, label }) => <button
      key={value}
      type="button"
      aria-label={label}
      aria-pressed={rating === value}
      disabled={save.isPending}
      onClick={() => {
        if (rating !== value && !save.isPending) save.mutate(value)
      }}
    ><span aria-hidden="true">{emoji}</span></button>)}
    {save.isError && <span role="status">평가를 저장하지 못했어요. 다시 시도해 주세요.</span>}
  </span>
}
