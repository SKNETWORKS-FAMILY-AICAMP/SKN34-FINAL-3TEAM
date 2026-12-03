import test from 'node:test'
import assert from 'node:assert/strict'
import { adultLoginPath, isAdminPath } from '../src/domain/navigation.ts'
import { draftDisplayTitle, warningItemLabel, warningReasonText, warningText } from '../src/domain/admin/themeDrafts.ts'
import { draftReviewStage, reviewStageLabels } from '../src/domain/admin/themeDraftReviews.ts'

// #1199 관리자 시연 점검 A3·A5·A8·A9. 가상 값만 쓴다.
test('A5: 관리자 화면 주소는 보호자 복귀 표식이 있어도 관리자 로그인으로, 그 밖은 그대로', () => {
  for (const path of ['/admin', '/admin/home', '/admin/theme-drafts']) {
    assert.equal(isAdminPath(path), true)
    assert.equal(adultLoginPath(path), '/admin/login')
  }
  assert.equal(isAdminPath('/administrator'), false)
  assert.equal(adultLoginPath('/administrator'), '/login')
  assert.equal(adultLoginPath('/parent/journal'), '/login')
  assert.equal(adultLoginPath('/student/home'), '/login')
  assert.equal(adultLoginPath('/admin/login'), '/admin/login')
})

test('A3: 경고의 장면·컷·검토 항목 ID를 한국어로 바꾸고 ".,"를 없앤다(저장된 예전 문구 그대로 받음)', () => {
  assert.equal(warningReasonText('OUTRO1 영상 시도1 CONTINUITY 뭉치 발 색이 바뀐다., 움직이는 그림으로 대신함'),
    '종료 장면 1 영상 1차 시도 인물 이어짐 검사: 뭉치 발 색이 바뀐다, 움직이는 그림으로 대신함')
  assert.equal(warningReasonText('MUNGCHI 꼬리 모양이 다르다. , 그 컷은 움직이는 그림으로 대신함'),
    '뭉치 모습 검사: 꼬리 모양이 다르다, 그 컷은 움직이는 그림으로 대신함')
  assert.equal(warningReasonText('다시 찍어 통과, 앞 시도 사유: 시도2 MORPH 얼굴이 바뀐다.'),
    '다시 찍어 통과, 앞 시도 사유: 2차 시도 모양 바뀜 검사: 얼굴이 바뀐다.')
  assert.equal(warningReasonText('INTRO4 그림 VIDEO_CALL LLM_TIMEOUT'), '시작 장면 4 그림 VIDEO_CALL LLM_TIMEOUT')
  assert.equal(warningItemLabel('INTRO5END'), '시작 장면 5 끝 표정')
  assert.equal(warningItemLabel('OUTRO'), '종료 장면')
  assert.equal(warningItemLabel('WED'), '수요일')
  assert.equal(warningItemLabel('ALL'), '')
  assert.equal(warningText({ stage: 'VIDEO', item: 'OUTRO', reason: 'OUTRO3 영상 TEXT 글자가 보인다., 움직이는 그림으로 대신함' }),
    '영상 · 종료 장면 3 영상 글자 들어감 검사: 글자가 보인다, 움직이는 그림으로 대신함')
  assert.equal(warningText({ stage: 'VIDEO', item: 'OUTRO3', reason: '다시 찍어 통과' }), '영상 · 종료 장면 3 · 다시 찍어 통과')
  assert.equal(warningText({ stage: 'VIDEO', item: 'ALL', reason: '영상 설정 꺼짐' }), '영상 · 영상 설정 꺼짐')
  assert.doesNotMatch(warningText({ stage: 'IMAGE', item: 'OUTRO2', reason: 'SCENE_FIT 배경이 다르다., FLOW 이어지지 않는다.' }), /[A-Z]{3,}|\.,/)
})

test('A8: 제목이 없으면 생성 지시문 대신 줄거리 종류만, 그것도 없으면 "제목 없는 초안"', () => {
  assert.equal(draftDisplayTitle('사라진 종', '줄거리: 잃어버린 것 찾기 / 뭉치 역할: 탐정'), '사라진 종')
  assert.equal(draftDisplayTitle(null, '줄거리: 소리 탐정 / 뭉치 역할: 소리 수집가(헤드폰) / 장소: 할머니 댁 / 밝힐 것: 밤에 들린 소리'), '제목 없는 초안 · 소리 탐정')
  assert.equal(draftDisplayTitle('', '도서관에서 사라진 책 이야기로 만들어 줘'), '제목 없는 초안')
  assert.equal(draftDisplayTitle(undefined, null), '제목 없는 초안')
})

test('A9: 상세 단계는 검수 목록 stage와 같은 순서로 고른다', () => {
  const ready = { status: 'READY' as const, weekLocked: false }
  assert.equal(draftReviewStage(ready, null, true), 'pair')
  assert.equal(reviewStageLabels[draftReviewStage(ready, null, true)], '영상 비교 대기')
  assert.equal(draftReviewStage(ready, null, false), 'review')
  assert.equal(draftReviewStage({ ...ready, weekLocked: true }, null, true), 'closed')
  assert.equal(draftReviewStage({ status: 'ADOPTED', weekLocked: false }, 'DRAFT', false), 'adopted')
  assert.equal(draftReviewStage({ status: 'ADOPTED', weekLocked: false }, 'REVIEW_REQUIRED', false), 'ready')
  assert.equal(draftReviewStage({ status: 'ADOPTED', weekLocked: true }, 'PUBLISHED', false), 'published')
  assert.equal(draftReviewStage({ status: 'DISCARDED', weekLocked: true }, null, true), 'discarded')
  assert.equal(draftReviewStage({ status: 'GENERATING', weekLocked: false }, null, false), 'generating')
  assert.equal(draftReviewStage({ status: 'CHECK_FAILED', weekLocked: false }, null, false), 'check_failed')
  assert.equal(draftReviewStage({ status: 'FAILED', weekLocked: false }, null, false), 'failed')
})
