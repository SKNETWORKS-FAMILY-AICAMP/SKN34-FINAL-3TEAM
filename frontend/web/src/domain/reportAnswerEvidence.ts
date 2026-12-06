import type { Answer, FeedbackElement, PublicAttempt } from './classroom.ts'

export interface ReportAnswerSource {
  childId: string
  attemptId: string
  text: string
  answerId?: string | null
  answerVersion?: number | null
  legacyAnswerIds?: string[]
  excerpt?: boolean
}

/** Keep the original characters; tolerate only whitespace differences in a saved quote. */
export function quoteRanges(text: string, quote: string | null | undefined): { start: number; end: number }[] {
  if (!quote?.trim()) return []
  const pattern = quote.trim().split(/\s+/).map(word => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+')
  return Array.from(text.matchAll(new RegExp(pattern, 'g')), hit => ({ start: hit.index, end: hit.index + hit[0].length }))
}

/** A report must never silently borrow the latest answer or a different child's judgment. */
export function reportAnswer(record: PublicAttempt | undefined, source: ReportAnswerSource): Answer | undefined {
  if (!record || record.studentId !== source.childId || record.attemptId !== source.attemptId || !source.text.trim()) return
  const answers = record.answers.filter(answer => source.answerId
    ? answer.answerId === source.answerId && (source.answerVersion == null || answer.version === source.answerVersion)
    : answer.text === source.text)
  if (answers.length !== 1) return
  const answer = answers[0]
  if (!source.answerId && !source.legacyAnswerIds?.includes(answer.answerId)) return
  if (source.excerpt ? !answer.text.includes(source.text) : answer.text !== source.text) return
  if (answer.feedback.status !== 'DONE' || !answer.feedback.judgment ||
    answer.feedback.judgment.result === 'HELD' || answer.feedback.judgment.corrected ||
    ['CHOICE', 'ORDERING', 'CLASSIFICATION'].includes(answer.inputType)) return
  return answer
}

export interface ReportThought { id: string; label: string; quote: string | null }

/** Snapshot labels remain visible, but only a unique, verified matching criterion is clickable. */
export function reportThoughts(answer: Answer | undefined, text: string, labels?: { label: string; satisfied: boolean }[]): ReportThought[] {
  const elements = (answer?.feedback.judgment?.elements ?? []).filter(element => element.satisfied && element.label.trim())
  const usable = (element: FeedbackElement) => element.sourceType !== 'ANSWER_KEY' &&
    quoteRanges(answer?.text ?? '', element.quote).length > 0 && quoteRanges(text, element.quote).length > 0
  if (labels) return labels.filter(element => element.satisfied && element.label.trim()).map((element, index) => {
    const matches = elements.filter(candidate => candidate.label === element.label)
    return { id: String(index), label: element.label, quote: matches.length === 1 && usable(matches[0]) ? matches[0].quote : null }
  })
  return elements.filter(element => element.sourceType !== 'ANSWER_KEY').map((element, index) => ({
    id: `${element.elementId}:${index}`, label: element.label, quote: usable(element) ? element.quote : null,
  }))
}
