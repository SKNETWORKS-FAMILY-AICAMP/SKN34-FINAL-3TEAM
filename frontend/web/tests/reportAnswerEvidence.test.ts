import test from 'node:test'
import assert from 'node:assert/strict'
import type { Answer, PublicAttempt } from '../src/domain/classroom.ts'
import { quoteRanges, reportAnswer, reportThoughts, type ReportAnswerSource } from '../src/domain/reportAnswerEvidence.ts'

const text = '나무는 그늘을 만들어요.\n친구와 함께 쉴 수 있어요.'
function record(): PublicAttempt {
  return { attemptId: 'attempt', studentId: 'child', status: 'COMPLETED', helped: false,
    mission: { id: 'mission', title: '나무', grade: 3, subject: '국어', inputType: 'NARRATIVE', thinkingType: 'ANALYZE', question: '나무가 왜 필요할까요?', hint: '', scene: 'korean' },
    answers: [{ answerId: 'answer', version: 2, text, inputType: 'NARRATIVE', submittedAt: '2026-11-15T12:00:00Z',
      feedback: { status: 'DONE', nextActions: [], judgment: { judgmentId: 'judgment', result: 'CORRECT', trial: false,
        elements: [{ elementId: 'reason', label: '까닭', satisfied: true, sourceType: 'AI_OBSERVATION', quote: '친구와 함께 쉴 수 있어요.' }] } } }],
  }
}
const source: ReportAnswerSource = { childId: 'child', attemptId: 'attempt', answerId: 'answer', answerVersion: 2, text }

test('report answer matching requires the saved identity, version and unchanged text', () => {
  const value = record()
  assert.equal(reportAnswer(value, source), value.answers[0])
  for (const patch of [{ childId: 'other' }, { attemptId: 'other' }, { answerId: 'other' }, { answerVersion: 1 }, { text: '다른 글' }]) {
    assert.equal(reportAnswer(value, { ...source, ...patch }), undefined)
  }
  assert.equal(reportAnswer(value, { ...source, text: '친구와 함께', excerpt: true }), value.answers[0])
  assert.equal(reportAnswer(value, { ...source, text: '친구와 함께' }), undefined)
})

test('legacy daily reports need a verified answer reference and an unambiguous full answer', () => {
  const value = record(), legacy = { ...source, answerId: undefined, answerVersion: undefined, legacyAnswerIds: ['answer'] }
  assert.equal(reportAnswer(value, legacy), value.answers[0])
  assert.equal(reportAnswer(value, { ...legacy, legacyAnswerIds: [] }), undefined)
  value.answers.unshift({ ...value.answers[0], answerId: 'old', version: 1 })
  assert.equal(reportAnswer(value, legacy), undefined)
  assert.equal(reportAnswer(value, source), value.answers[1])
})

test('held, corrected, pending and closed-type answers cannot supply thought highlights', () => {
  for (const modify of [
    (a: Answer) => { a.feedback.judgment!.corrected = true },
    (a: Answer) => { a.feedback.judgment!.result = 'HELD' },
    (a: Answer) => { a.feedback.status = 'PENDING' },
    (a: Answer) => { a.inputType = 'CHOICE' },
    (a: Answer) => { a.feedback.judgment = null },
  ]) {
    const value = record(); modify(value.answers[0])
    assert.equal(reportAnswer(value, source), undefined)
  }
})

test('thought labels stay readable when quotes are missing, ambiguous or outside the visible excerpt', () => {
  const answer = record().answers[0]
  const labels = [{ label: '까닭', satisfied: true }, { label: '예시', satisfied: true }]
  assert.deepEqual(reportThoughts(answer, text, labels).map(item => item.quote), ['친구와 함께 쉴 수 있어요.', null])
  assert.equal(reportThoughts(answer, '나무는 그늘을 만들어요.', labels)[0].quote, null)
  answer.feedback.judgment!.elements!.push({ ...answer.feedback.judgment!.elements![0], elementId: 'another' })
  assert.equal(reportThoughts(answer, text, labels)[0].quote, null)
  assert.deepEqual(reportThoughts(undefined, text, labels).map(item => item.label), ['까닭', '예시'])
})

test('quote ranges preserve whitespace and punctuation and never treat a quote as a regex', () => {
  const original = '가[1].\n  나 + 다? 가[1]. 나 + 다?'
  const ranges = quoteRanges(original, '가[1]. 나 + 다?')
  assert.deepEqual(ranges.map(range => original.slice(range.start, range.end)), ['가[1].\n  나 + 다?', '가[1]. 나 + 다?'])
  assert.deepEqual(quoteRanges(original, '.*'), [])
  assert.deepEqual(quoteRanges(original, '   '), [])
})
