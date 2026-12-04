import test from 'node:test'
import assert from 'node:assert/strict'
import { conversationRating, reduceAnalysis, metricText, validPeriod, changeCounts } from '../src/domain/parent.ts'
import type { StreamState, MessageResult } from '../src/domain/parent.ts'
import type { AdminMission } from '../src/domain/admin/operations.ts'
import { hasPermission, missingMissionFields, jobRetryMessage } from '../src/domain/admin/operations.ts'
import { createDemoGateway, demoMissions } from '../src/data/classroom/demoGateway.ts'
import { parentApi } from '../src/data/parent/api.ts'
import { adminApi } from '../src/data/admin/api.ts'
import { setAccessToken } from '../src/data/apiClient.ts'
const scope = { childId: 's1', from: '2026-10-19', to: '2026-10-25' }
const result: MessageResult = {
  messageId: 'm1',
  answer: '확정 답변',
  scope,
  metrics: [],
  evidence: [],
  recordCount: 0,
  source: 'TEMPLATE',
  fallback: { reason: 'AI_UNAVAILABLE', draftVerification: null },
  verification: { numbersMatched: true, quotesMatched: true, contentAllowed: true },
}
test('답변 평가는 지정된 AI 답변의 올바른 값만 표시한다', () => {
  const sampled = { source: 'LLM', feedbackRequested: true }
  assert.equal(conversationRating(sampled), null)
  assert.equal(conversationRating({ ...sampled, rating: null }), null)
  assert.equal(conversationRating({ ...sampled, rating: 'GOOD' }), 'GOOD')
  assert.equal(conversationRating({ ...sampled, source: 'LLM_RETRY', rating: 'BAD' }), 'BAD')
  assert.equal(conversationRating({ source: 'LLM' }), undefined)
  assert.equal(conversationRating({ ...sampled, feedbackRequested: false }), undefined)
  assert.equal(conversationRating({ ...sampled, feedbackRequested: 'true' }), undefined)
  assert.equal(conversationRating({ ...sampled, rating: 'INVALID' }), undefined)
  assert.equal(conversationRating({ ...sampled, source: 'TEMPLATE' }), undefined)
})

test('답변 평가는 PUT JSON으로 저장하고 204만 저장 완료로 처리한다', async (t) => {
  let status = 204
  const calls: { path: string; method?: string; body?: BodyInit | null }[] = []
  t.mock.method(globalThis, 'fetch', async (path: string, init: RequestInit) => {
    calls.push({ path, method: init.method, body: init.body })
    return new Response(status === 204 ? null : '{}', { status })
  })
  await parentApi.rateMessage('c/id', 'm/id', 'BAD')
  assert.deepEqual(calls, [{ path: '/api/v1/conversations/c%2Fid/messages/m%2Fid/rating', method: 'PUT', body: '{"rating":"BAD"}' }])
  status = 200
  await assert.rejects(parentApi.rateMessage('c/id', 'm/id', 'GOOD'), { problem: { code: 'CONTRACT_NOT_READY', status: 502, title: '답변 평가 응답을 확인하지 못했습니다.' } })
})

test('분석 delta는 임시·result로 교체·error/clarification에서 폐기', () => {
  const initial: StreamState = { phase: 'IDLE', temporary: '' }
  const running = reduceAnalysis(initial, { event: 'delta', data: { text: '검증 전 문장' } })
  assert.equal(running.temporary, '검증 전 문장')
  assert.equal(running.result, undefined)
  const done = reduceAnalysis(running, { event: 'result', data: result })
  assert.equal(done.temporary, '')
  assert.equal(done.result?.answer, '확정 답변')
  assert.equal(reduceAnalysis(running, { event: 'error', data: {} }).temporary, '')
  assert.equal(
    reduceAnalysis(running, { event: 'clarification', data: { question: '기간?', options: [] } })
      .temporary,
    '',
  )
  assert.throws(() =>
    reduceAnalysis(running, {
      event: 'result',
      data: { ...result, verification: { numbersMatched: false, quotesMatched: true } },
    }),
  )
})
test('Metric null은 개수만 표시·허용 권한 없는 상태는 fail closed', () => {
  assert.equal(
    metricText({
      label: '활동',
      value: null,
      count: 2,
      numerator: 2,
      denominator: 3,
      formula: 'a/b',
      period: scope,
      sourceType: 'RECORD',
      state: 'INSUFFICIENT_SAMPLE',
    }),
    '2건',
  )
  assert.equal(hasPermission(undefined, 'SERVICE_OPS'), false)
  assert.equal(hasPermission(['CONTENT'], 'SERVICE_OPS'), false)
  assert.equal(hasPermission(['CONTENT'], 'CONTENT'), true)
})
test('범위 검증·전후 변화는 글자/문장/고정 연결어만 센다', () => {
  assert.ok(validPeriod(scope))
  assert.equal(validPeriod({ ...scope, from: '2026-10-26' }), false)
  assert.equal(validPeriod({ ...scope, from: 'invalid' }), false)
  assert.deepEqual(changeCounts('왜냐하면 A.\n그래서 B!'), {
    chars: 14,
    sentences: 2,
    reasonConnectives: 2,
  })
})
const complete = (): AdminMission => ({
  missionId: 'm',
  status: 'REVIEW_REQUIRED',
  demoOnly: true,
  currentVersion: 1,
  currentRubricVersion: 1,
  publishedVersion: null,
          publishedRubricVersion: null,
  versions: [
    {
      version: 1,
      title: '자체 문항',
      subject: '국어',
      gradeMin: 3,
      gradeMax: 4,
      thinkingType: 'EVALUATE',
      inputType: 'NARRATIVE',
      question: '까닭을 설명해 주세요.',
      guide: '',
      answerUnit: null,
      inputTemplate: [],
      sceneUri: '',
      staticSceneUri: '',
      achievementStandards: ['자체 기준'],
      createdAt: '2026-10-26T10:00:00+09:00',
    },
  ],
  rubrics: [
    {
      version: 1,
      elements: [
        {
          code: 'e1',
          label: '까닭',
          description: '',
          points: 1,
          commonErrors: [],
          goodThought: true,
          judgeVerified: false,
        },
      ],
      exampleAnswer: '자체 예시 답',
      forbiddenTerms: [],
      hints: [],
    },
  ],
  reviews: [
    {
      missionVersion: 1,
      rubricVersion: 1,
      result: 'APPROVED',
      comment: '확인',
      createdAt: '2026-10-26T10:00:00+09:00',
    },
  ],
})
test('게시 필수 누락·현재 버전 승인·논술 학년·정답 키 검증', () => {
  const m = complete()
  assert.deepEqual(missingMissionFields(m), [])
  m.currentVersion = 2
  m.versions.push({ ...m.versions[0], version: 2 })
  assert.ok(missingMissionFields(m).includes('review'))
  m.versions.at(-1)!.inputType = 'ESSAY'
  assert.ok(missingMissionFields(m).includes('grade'))
  m.versions.at(-1)!.inputType = 'CHOICE'
  assert.ok(missingMissionFields(m).includes('choices'))
  assert.ok(missingMissionFields(m).includes('answerKey'))
})
test('게시본 변경·중단은 진행 중 시도의 문항 스냅샷을 바꾸지 않음', async () => {
  const api = createDemoGateway()
  await api.login('parent@example.test', 'demo-only')
  const c = (await api.children())[0]
  await api.enterStudent(c)
  const old = { ...demoMissions(3)[0], id: 'new-content', title: '게시본 v1' }
  api.publishCatalog(old.id, old)
  const attempt = await api.start(old, c)
  api.publishCatalog(old.id, { ...old, title: '수정 게시본 v2' })
  assert.equal((await api.attempt(attempt.attemptId)).mission.title, '게시본 v1')
  api.publishCatalog(old.id, null)
  assert.equal(
    (await api.missions(c)).some((m) => m.id === old.id),
    false,
  )
  assert.equal((await api.attempt(attempt.attemptId)).mission.title, '게시본 v1')
})
test('학부모 API의 다른 자녀 응답 거부·실제 응답 기간 허용', async (t) => {
  t.mock.method(
    globalThis,
    'fetch',
    async () =>
      new Response(JSON.stringify({ childId: 'other', period: scope, state: 'OK', metrics: [] })),
  )
  await assert.rejects(parentApi.summary(scope), /자녀/)
  t.mock.method(
    globalThis,
    'fetch',
    async () =>
      new Response(
        JSON.stringify({
          childId: 's1',
          period: { from: '2026-10-01', to: '2026-10-02' },
          state: 'OK',
          metrics: [],
        }),
      ),
  )
  assert.equal((await parentApi.summary(scope)).period.from, '2026-10-01')
})
test('관리자 재처리 키 유지·자녀 정보 수정은 재확인 헤더 없이 (#97)', async (t) => {
  const calls: { url: string; init: RequestInit }[] = []
  setAccessToken('memory-test-token')
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    return new Response('{}')
  })
  await adminApi.retry('job1', 'stable-key')
  await adminApi.retry('job1', 'stable-key')
  await parentApi.updateChild('s1', { nickname: '예시', grade: 3 })
  assert.equal(new Headers(calls[0].init.headers).get('Idempotency-Key'), 'stable-key')
  assert.equal(new Headers(calls[1].init.headers).get('Idempotency-Key'), 'stable-key')
  assert.equal(new Headers(calls[2].init.headers).get('X-Reauth-Token'), null) // core 계약에 없는 헤더
  setAccessToken(null)
})
test('SSE 실패 재시도 경로·임시 출력 폐기·AbortSignal 전달', async (t) => {
  const states: StreamState[] = []
  let url = '',
    signal: AbortSignal | undefined,
    sentBody: BodyInit | null | undefined,
    sentHeaders: Headers | undefined
  t.mock.method(globalThis, 'fetch', async (path: string, init: RequestInit) => {
    url = path
    signal = init.signal as AbortSignal
    sentBody = init.body
    sentHeaders = new Headers(init.headers)
    return new Response(
      'event: delta\ndata: {"text":"임시"}\n\nevent: error\ndata: {"status":503,"code":"VERIFICATION_FAILED","title":"대조 실패","retryable":true}\n\nevent: done\ndata: {}\n\n',
      { headers: { 'Content-Type': 'text/event-stream' } },
    )
  })
  const controller = new AbortController()
  await assert.rejects(
    parentApi.message('c1', '질문', scope, (s) => states.push(s), controller.signal, 'msg1'),
  )
  assert.equal(url, '/api/v1/conversations/c1/messages/msg1/retry')
  assert.equal(signal, controller.signal)
  assert.equal(sentBody, undefined) // 재시도는 서버에 저장된 원래 질문·범위를 사용한다.
  assert.equal(sentHeaders?.get('Content-Type'), null)
  assert.equal(states.at(-1)?.temporary, '')
  assert.equal(states.at(-1)?.result, undefined)
})


test('관리자 접수·실행·완료를 구분하고 REPORT와 CONVERSATION 결과 ID로 조회한다', async (t) => {
  assert.match(jobRetryMessage('QUEUED'), /접수/)
  assert.doesNotMatch(jobRetryMessage('QUEUED'), /완료를 확인/)
  assert.match(jobRetryMessage('RUNNING'), /아직 완료되지/)
  assert.match(jobRetryMessage('COMPLETED'), /완료를 확인/)
  assert.match(jobRetryMessage('FAILED'), /실패/)
  setAccessToken('memory-test-token')
  const calls: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    calls.push(url)
    const jobId = url.includes('report-original') ? 'report-new' : 'conversation-original'
    return new Response(JSON.stringify({ jobId, type: jobId === 'report-new' ? 'REPORT' : 'CONVERSATION', status: 'QUEUED' }), { status: url.endsWith('/retry') ? 202 : 200 })
  })
  try {
    for (const id of ['report-original', 'conversation-original']) {
      const accepted = await adminApi.retry(id, 'stable-key')
      assert.equal(accepted.status, 'QUEUED')
      await adminApi.job(accepted.jobId)
    }
    assert.deepEqual(calls, ['/api/v1/admin/jobs/report-original/retry', '/api/v1/admin/jobs/report-new', '/api/v1/admin/jobs/conversation-original/retry', '/api/v1/admin/jobs/conversation-original'])
  } finally { setAccessToken(null) }
})
