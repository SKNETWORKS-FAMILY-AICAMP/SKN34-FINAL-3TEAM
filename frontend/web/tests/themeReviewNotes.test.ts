import test from 'node:test'
import assert from 'node:assert/strict'
import { noteSummary, reviewNoteOf, sortNotes } from '../src/domain/admin/themeReviewNotes.ts'
import { reviewNotesWarnings } from '../src/mocks/fixtures/admin/themeReviewNotes.ts'

test('검수 메모: 앞머리 코드를 떼어 검사 이름·대상·심각도로 나눈다', () => {
  assert.deepEqual(reviewNoteOf({ stage: 'IMAGE', item: 'INTRO2', reason: 'SCENE_FIT 숲길과 천은 보인다.' }),
    { group: 'IMAGE', level: 'INFO', scene: 'INTRO', target: '시작 장면 · 2컷', check: '장면 어울림', outcome: '', text: '숲길과 천은 보인다.', raw: 'SCENE_FIT 숲길과 천은 보인다.' })
  const mission = reviewNoteOf({ stage: 'MISSION', item: 'THU', reason: 'MISSION_REVIEW EXAMPLE_COMPLETE 두 까닭으로 인정할지 확인이 필요합니다.' })
  assert.equal(mission.group, 'STORY'); assert.equal(mission.level, 'CHECK'); assert.equal(mission.scene, 'THU')
  assert.equal(mission.check, '예시 답 완성'); assert.equal(mission.text, '두 까닭으로 인정할지 확인이 필요합니다.')
})

test('검수 메모: ai 처리 문구는 결과 태그로, 미통과 대체는 확인 필요로', () => {
  const safe = reviewNoteOf({ stage: 'VIDEO', item: 'OUTRO1', reason: '안전한 영상으로 대신함: 시도1 MUNGCHI 뭉치가 커진다.' })
  assert.deepEqual([safe.level, safe.check, safe.outcome, safe.text], ['INFO', '뭉치 모습', '1차 시도 뒤 안전한 버전으로 다시 찍음', '뭉치가 커진다.'])
  const still = reviewNoteOf({ stage: 'VIDEO', item: 'OUTRO', reason: 'OUTRO3 영상 TEXT 글자가 보인다., 움직이는 그림으로 대신함' })
  assert.deepEqual([still.level, still.target, still.check, still.outcome, still.text], ['CHECK', '종료 장면 · 3컷', '글자 들어감', '움직이는 그림으로 대신함', '글자가 보인다.'])
  const flag = reviewNoteOf({ stage: 'REVIEW', item: 'PLAN_FLAG', reason: '한 주 설계 확인 필요: 큰 질문' })
  assert.deepEqual([flag.level, flag.target, flag.check], ['CHECK', '전체', '한 주 설계'])
  const off = reviewNoteOf({ stage: 'VIDEO', item: 'ALL', reason: '영상 설정 꺼짐' })
  assert.deepEqual([off.group, off.text, off.scene], ['SETUP', '영상 설정 꺼짐', null])
})

test('검수 메모: 화면에 코드가 남지 않고, 확인 필요가 먼저 온다', () => {
  const notes = sortNotes(reviewNotesWarnings.map(reviewNoteOf))
  for (const n of notes) assert.doesNotMatch(n.text + n.check + n.target + n.outcome, /[A-Z]{3,}|시도\d/)
  assert.equal(notes[0].level, 'CHECK')
  assert.deepEqual(noteSummary(notes), { check: 1, info: 12, groups: [{ group: 'STORY', count: 1 }, { group: 'IMAGE', count: 6 }, { group: 'VIDEO', count: 6 }] })
})
