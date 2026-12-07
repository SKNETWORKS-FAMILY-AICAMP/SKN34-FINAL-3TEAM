import { test, expect } from '@playwright/test'
import type { BrowserContext, Page } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import type { Conversation, ConversationMessage, WeeklyReport } from '../../src/domain/parent.ts'
import type { PublicAttempt } from '../../src/domain/classroom.ts'

const childId = '00000000-0000-4000-8000-000000000001'
const otherId = '00000000-0000-4000-8000-000000000002'

async function parentServer(context: BrowserContext, periodType: 'DAILY' | 'WEEKLY' = 'DAILY', withHighlights = false) {
  const children = [childId, otherId].map((id, index) => ({ id, nickname: index ? '달빛' : '별빛', grade: 3, birthYear: 2017, pinSet: false, pinLocked: false }))
  // 이용권은 /children이 아니라 entitlement로만 내려온다(#602).
  const entitlement = { product: { id: 'premium', code: 'PREMIUM', name: '프리미엄', price: 14900, billingCycle: 'MONTHLY', childLimit: 1, active: true, features: {}, limits: { dailyMissions: 5 } }, status: 'ACTIVE', autoRenew: false, refundPending: false, conversationEnabled: true, narrativeEnabled: true }
  const period = { from: '2026-11-09', to: periodType === 'DAILY' ? '2026-11-09' : '2026-11-15' }
  const report: WeeklyReport = { reportId: 'report-1', childId, period, periodType, revision: 1, status: 'COMPLETED', state: 'OK',
    revisions: [{ revision: 1 }], inclusionRule: '합성 리포트 검증 자료', metrics: [], thinkingTypes: [], changes: [], reflections: [], quotes: [], problems: [], narrative: null, verification: { numbersMatched: true, quotesMatched: true } }
  const controls = { originalVersion: 1, evidenceAvailable: true, evidenceFails: false, evidenceText: '나무가 그늘을 만들어 줍니다.', answerText: '합성 기록으로 확인한 답변입니다.', waitForEvidence: null as Promise<void> | null, latestRevision: 1, omitSources: false, waitForReply: null as Promise<void> | null, extraReports: [] as WeeklyReport[] }
  const ratings = { requested: false, responseStatus: 204 }
  const metric = { label: '답변 제출 시도 수', formula: '집계 대상 시도 수', period, count: 6, numerator: 6, denominator: 6, value: null, sourceType: 'RECORD' as const, state: 'OK' as const }
  if (withHighlights) {
    report.metrics = [metric, { ...metric, label: '다른 활동', formula: '다른 집계 기준' }]
    report.problems = [{ itemId: 'daily-item-1', missionId: 'mission-1', attemptId: 'attempt-1', title: '나무는 어떤 도움을 줄까요?', context: 'EXTRA', judgment: 'CORRECT',
      finalAnswer: '나무가 그늘을 만들어 줍니다.', followups: [], elements: [], reflection: null,
      quotes: [{ answerId: 'answer-1', text: '나무가 그늘을 만들어 줍니다.', verified: true }] }]
    report.quotes = [{ attemptId: 'attempt-1', answerId: 'answer-1', text: '나무가 그늘을 만들어 줍니다.', verified: true }]
  }
  const calls: { path: string; method: string; body: Record<string, unknown> | null; proof?: string }[] = []
  let settings = { items: [{ type: 'REPORT_COMPLETED', enabled: true }] }
  const conversation: Conversation = { conversationId: 'conversation-1', childId, period, title: '학습 질문', createdAt: '2026-11-10T00:00:00Z', messages: [] }
  await context.route(/https:\/\/fonts\.(googleapis|gstatic)\.com\//, route => route.abort())
  await context.route('**/api/v1/**', async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname.replace('/api/v1', '')
    const body = request.postData() ? request.postDataJSON() : null
    calls.push({ path, method: request.method(), body, proof: request.headers()['x-reauth-token'] })
    const json = (value: unknown, status = 200) => route.fulfill({ status, json: value })
    if (path === '/auth/refresh') return json({ role: 'PARENT', accessToken: 'synthetic-parent', expiresIn: 900 })
    if (path === '/me') return json({ role: 'PARENT', authMethod: 'GOOGLE', loginId: 'parent@example.test', name: '합성 보호자', email: 'parent@example.test', nextAction: 'READY', startPath: '/parent/journal' })
    if (path === '/children') return json({ items: children })
    if (path.endsWith('/entitlement')) return json({ ...entitlement, childId: path.split('/')[2] })
    if (path === '/notifications') return json({ items: [{ id: 'notification-1', childId, type: 'REPORT_COMPLETED', title: '리포트가 준비됐어요', link: `/parent/report?childId=${childId}`, readAt: null, createdAt: '2026-11-10T00:00:00Z' }], page: 0, size: 20, hasNext: false })
    if (path === '/notifications/stream') return route.abort('failed')
    if (path === '/notification-settings') {
      if (request.method() === 'PUT') settings = body
      return json(settings)
    }
    if (path === '/student-devices') return json({ items: [] })
    if (path === '/me/guardian-password') return json({ set: false, locked: false })
    if (path.endsWith('/pin') && request.method() === 'PUT') {
      children.find(child => child.id === path.split('/')[2])!.pinSet = true
      return route.fulfill({ status: 204 })
    }
    if (path === '/consent-documents' || path === '/me/consents') return json({ items: [] })
    if (path === `/children/${childId}/reports`) return json({ items: [report, ...controls.extraReports] })
    if (path === '/reports/report-1') return json({ ...report, revision: Number(url.searchParams.get('revision') ?? controls.latestRevision) })
    if (path === '/reports/report-1/evidence/explanation-original') return json({ items: [{ attemptId: 'attempt-explanation', answerId: 'answer-explanation', answerVersion: controls.originalVersion, available: controls.evidenceAvailable, quote: '나무는 그늘을 만들어 줍니다. 더운 날 그늘에서 쉬면 시원합니다. 그래서 나무를 보호해야 합니다.' }] })
    const extraReport = controls.extraReports.find(item => path === `/reports/${item.reportId}`)
    if (extraReport) return json(extraReport)
    if (path === '/conversations') {
      if (request.method() === 'POST' && body.reportId) { conversation.reportId = body.reportId; conversation.reportRevision = controls.latestRevision }
      if (request.method() === 'POST' && body.from && body.to) conversation.period = { from: body.from, to: body.to }
      return json(request.method() === 'POST' ? conversation : { items: conversation.messages.length ? [conversation] : [] })
    }
    if (path.match(/^\/conversations\/conversation-1\/messages\/[^/]+\/evidence$/)) {
      if (controls.waitForEvidence) await controls.waitForEvidence
      return controls.evidenceFails
        ? json({ status: 503, code: 'UNAVAILABLE', title: '현재 답변 근거를 불러오지 못했습니다.' }, 503)
        : json({ items: [{ attemptId: 'attempt-1', answerId: 'answer-1', answerVersion: controls.originalVersion, missionTitle: '나무가 하는 일', kind: 'ANSWER', available: controls.evidenceAvailable, quote: controls.evidenceAvailable ? controls.evidenceText : null }] })
    }
    if (path === '/conversations/conversation-1') return json(conversation)
    const ratingTarget = path.match(/^\/conversations\/conversation-1\/messages\/([^/]+)\/rating$/)
    if (ratingTarget && request.method() === 'PUT') {
      const message = conversation.messages.find(item => item.messageId === ratingTarget[1])
      if (!message?.feedbackRequested || (body.rating !== 'GOOD' && body.rating !== 'BAD'))
        return json({ status: 422, code: 'VALIDATION_FAILED', title: '평가할 수 없는 답변입니다.' }, 422)
      if (ratings.responseStatus !== 204) return json({}, ratings.responseStatus)
      message.rating = body.rating
      return route.fulfill({ status: 204 })
    }
    if (path === '/conversations/conversation-1/messages') {
      if (controls.waitForReply) await controls.waitForReply
      const result: ConversationMessage = { messageId: `message-${conversation.messages.length + 1}`, question: body.question, status: 'COMPLETED', answer: controls.answerText, source: 'LLM',
        scope: { childId, ...conversation.period, changed: false }, recordCount: 6, metrics: withHighlights && !controls.omitSources ? [metric] : [], evidence: withHighlights && !controls.omitSources ? [{ attemptId: 'attempt-1', answerId: 'answer-1', available: false }] : [], verification: { numbersMatched: true, quotesMatched: true, contentAllowed: true } }
      if (ratings.requested) Object.assign(result, { feedbackRequested: true, rating: null })
      conversation.messages.push(result)
      return route.fulfill({ contentType: 'text/event-stream', body: 'event: result\ndata: ' + JSON.stringify(result) + '\n\nevent: done\ndata: {}\n\n' })
    }
    if (path === '/agent/example-questions') return json({ items: [] })
    if (path.endsWith('/summary')) return json({ childId, period, state: 'NO_RECORD', metrics: [] })
    if (path.endsWith('/thinking-types')) return json({ childId, state: 'NO_RECORD', items: [] })
    if (path.endsWith('/attempts')) return json({ childId, period, items: [], page: 0, size: 20, totalElements: 0 })
    return json({ status: 404, code: 'NOT_FOUND', title: '합성 검사에 없는 요청입니다.' }, 404)
  })
  return { calls, period, controls, report, children, entitlement, ratings }
}

test('분석 답변 평가를 저장·변경하고 새로 열 때 저장된 값과 미평가 질문을 표시한다 (#1162)', async ({ page, context }) => {
  const { calls, ratings } = await parentServer(context)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`/parent/report?view=chat&childId=${childId}`)
  const input = page.getByRole('textbox', { name: '기록에 대한 질문' })
  const prompt = '이 답변이 마음에 드시나요?'
  const ratingGroup = (question: string) => page.locator('article').filter({ hasText: question })
  const submit = async (question: string) => {
    await input.fill(question)
    await page.getByRole('button', { name: '질문 보내기' }).click()
    const answer = ratingGroup(question)
    await expect(answer.getByText('합성 기록으로 확인한 답변입니다.')).toBeVisible()
    return answer
  }

  const legacy = await submit('예전 답변이에요')
  await expect(legacy.getByRole('group', { name: '답변 평가' })).toHaveCount(0)
  ratings.requested = true
  const rated = await submit('평가할 답변이에요')
  await expect(rated.getByText(prompt)).toBeVisible()
  await rated.getByRole('button', { name: '도움이 되지 않았어요' }).click()
  await expect(rated.getByText('평가해 주셔서 감사합니다.')).toBeVisible()
  await expect(rated.getByRole('button', { name: '도움이 되지 않았어요' })).toHaveAttribute('aria-pressed', 'true')
  await expect(rated.getByRole('link', { name: '이 결과 오류 신고' })).toBeVisible()
  await rated.getByRole('button', { name: '도움이 됐어요' }).click()
  await expect(rated.getByRole('button', { name: '도움이 됐어요' })).toHaveAttribute('aria-pressed', 'true')
  const unrated = await submit('아직 평가하지 않은 두 번째 답변')
  await expect(unrated.getByText(prompt)).toBeVisible()
  expect(calls.filter(call => call.path.endsWith('/rating')).map(call => [call.path, call.method, call.body])).toEqual([
    ['/conversations/conversation-1/messages/message-2/rating', 'PUT', { rating: 'BAD' }],
    ['/conversations/conversation-1/messages/message-2/rating', 'PUT', { rating: 'GOOD' }],
  ])
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)

  await page.reload({ waitUntil: 'commit' })
  await page.locator('.pc-history-open').filter({ hasText: '학습 질문' }).click() // 휴지통(「학습 질문 대화 삭제」)과 구분 (#1275)
  await expect(rated.getByRole('button', { name: '도움이 됐어요' })).toHaveAttribute('aria-pressed', 'true')
  await expect(unrated.getByText(prompt)).toBeVisible()
  ratings.responseStatus = 200
  await unrated.getByRole('button', { name: '도움이 됐어요' }).click()
  await expect(unrated.getByRole('group', { name: '답변 평가' })).toHaveCount(0)
  await expect(unrated.getByText('합성 기록으로 확인한 답변입니다.')).toBeVisible()
})

for (const tier of ['FREE', 'PREMIUM'] as const) for (const width of [1440, 390]) test(`리포트 0건에도 ${tier} ${width}px에서 주간·일일 화면을 유지한다`, async ({ page, context }, info) => {
  const { calls, entitlement } = await parentServer(context)
  if (tier === 'FREE') Object.assign(entitlement, { status: 'FREE', conversationEnabled: false, narrativeEnabled: false })
  let listRequests = 0
  // All-status requests omit the query string; match the endpoint itself.
  await context.route(url => url.pathname === `/api/v1/children/${childId}/reports`, route => {
    listRequests++
    return route.fulfill({ json: { items: [] } })
  })
  await page.setViewportSize({ width, height: 1000 })
  await page.goto(`/parent/report?childId=${childId}`)
  await expect.poll(() => listRequests).toBeGreaterThan(0)
  const area = page.getByRole('region', { name: '리포트 내용', exact: true })
  await expect(area.getByRole('status')).toContainText('완료된 주간 리포트 0건')
  await expect(area.getByRole('status').locator('p')).toHaveText('아직 볼 수 있는 리포트가 없어요.')
  await expect(area.getByRole('status')).not.toContainText('집계 전 표시예요.')
  await expect(area.getByRole('heading', { name: '한 주의 기록' })).toBeVisible()
  await expect(area.getByRole('heading', { name: '생각 유형별 활동' })).toBeVisible()
  await expect(area.getByRole('heading', { name: '이번 주 테마' })).toBeVisible()
  await expect(area.locator('.weekly-key-metrics strong')).toHaveText(['—', '—', '—'])
  for (const label of ['리포트 전체 보기', '이 리포트로 질문하기', '리포트 다운로드']) await expect(area.getByRole('button', { name: label, exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: '주간 리포트 예시 보기' })).toBeEnabled()
  const periodToggleSizes = () => area.getByRole('group', { name: '리포트 종류' }).getByRole('button').evaluateAll(buttons => buttons.map(button => { const { width, height } = button.getBoundingClientRect(); return `${Math.round(width)}x${Math.round(height)}` }))
  const weeklyToggleSizes = await periodToggleSizes()
  await page.screenshot({ path: info.outputPath('empty-weekly.png'), fullPage: true })
  await area.getByRole('button', { name: '일일', exact: true }).click()
  await expect(area.getByRole('status')).toContainText('완료된 일일 리포트 0건')
  await expect(area.getByRole('status').locator('p')).toHaveText('아직 볼 수 있는 리포트가 없어요.')
  await expect(area.getByRole('status')).not.toContainText('집계 전 표시예요.')
  await expect(area.getByRole('heading', { name: '일일 리포트', exact: true })).toBeVisible()
  await expect(area.locator('.daily-summary-panels > section')).toHaveCount(4)
  await expect(area.locator('.daily-number strong')).toHaveText(['—', '—', '—', '—'])
  await expect(area).not.toContainText('오늘 완료한 활동0')
  await page.screenshot({ path: info.outputPath('empty-daily.png'), fullPage: true })
  // 주간 기간이 일일 날짜보다 길어도 전환 버튼 크기는 그대로다(#1215).
  expect(await periodToggleSizes()).toEqual(weeklyToggleSizes)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await area.getByRole('button', { name: '주간', exact: true }).click()
  await expect(area.getByRole('heading', { name: '주간 리포트', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '주간 리포트 예시 보기' }).click()
  const example = page.getByRole('dialog', { name: '주간 리포트 예시', exact: true })
  await expect(example).toBeVisible()
  await example.getByRole('button', { name: '창 닫기', exact: true }).click()
  await expect(example).toHaveCount(0)
  await expect(page.locator('.report-empty')).toHaveCount(1)
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
  await page.mouse.move(width * 0.65, 600)
  await page.mouse.wheel(0, 500)
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100)
  await expect.poll(() => page.locator('.ws-parent-topbar').evaluate(element => element.getBoundingClientRect().bottom)).toBeLessThan(0)
  const scrollTop = page.getByRole('button', { name: '맨 위로 이동', exact: true })
  await expect(scrollTop).toBeVisible()
  if (width === 390) {
    const arrow = await scrollTop.boundingBox(), bottomNav = await page.getByRole('navigation', { name: '학부모 하단 메뉴' }).boundingBox()
    expect(arrow!.y + arrow!.height).toBeLessThan(bottomNav!.y)
  }
  await page.screenshot({ path: info.outputPath('scrolled-navigation.png') })
  await scrollTop.focus()
  await page.keyboard.press('Enter')
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeLessThan(1)
  await expect(page.locator('#parent-main')).toBeFocused()
  await expect(scrollTop).toHaveCount(0)
  expect(new URL(page.url()).searchParams.get('childId')).toBe(childId)
  expect(calls.filter(call => call.path.startsWith('/reports/') || call.path === '/conversations')).toEqual([])
})

test('리포트 조회 대기·오류를 0건으로 표시하지 않고 실제 리포트가 생기면 기존 화면을 연다', async ({ page, context }) => {
  const { report } = await parentServer(context, 'DAILY', true)
  let release!: () => void
  const waiting = new Promise<void>(resolve => { release = resolve })
  let mode: 'waiting' | 'error' | 'empty' | 'ready' = 'waiting'
  let listRequests = 0
  await context.route(url => url.pathname === `/api/v1/children/${childId}/reports`, async route => {
    listRequests++
    if (mode === 'waiting') await waiting
    return mode === 'error' ? route.fulfill({ status: 503, json: { code: 'UNAVAILABLE', title: '리포트 목록을 불러오지 못했습니다.' } })
      : route.fulfill({ json: { items: mode === 'ready' ? [report] : [] } })
  })
  await page.goto(`/parent/report?childId=${childId}`)
  await expect(page.getByRole('heading', { name: '별빛의 학습 리포트' })).toBeVisible()
  await expect.poll(() => listRequests).toBeGreaterThan(0)
  await expect(page.locator('.report-empty')).toHaveCount(0)
  mode = 'error'; release()
  await expect(page.getByRole('alert').filter({ hasText: '리포트 목록을 불러오지 못했습니다.' })).toBeVisible()
  await expect(page.locator('.report-empty')).toHaveCount(0)
  mode = 'empty'
  await page.reload()
  await expect(page.locator('.report-empty')).toBeVisible()
  mode = 'ready'
  await page.reload()
  await expect(page.locator('.report-empty')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: '일일 리포트', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '리포트 전체 보기', exact: true }).click()
  await expect(page.getByRole('dialog', { name: '일일 리포트 전체 보기', exact: true })).toBeVisible()
})

async function openReport(page: Page) {
  await expect(page.getByRole('region', { name: '리포트 내용', exact: true })).toBeVisible()
}

async function openWeeklyActivity(page: Page, category: string, title: string) {
  await page.getByRole('navigation', { name: '주간 기록 바로가기' }).getByRole('button', { name: new RegExp(`^${category} `) }).click()
  const dialog = page.getByRole('dialog', { name: '주간 리포트 전체 보기', exact: true })
  await dialog.getByRole('list', { name: `${category} 활동 목록` }).getByRole('button').filter({ hasText: title }).click()
}

async function chooseWeeklyActivity(page: Page, title: string) {
  await page.getByLabel('주간 리포트 활동 선택', { exact: true }).click()
  await page.getByRole('list', { name: '활동 선택 목록' }).getByRole('button').filter({ hasText: title }).click()
}
test('일일 리포트가 문제 항목 ID로 해당 답변 근거를 연다', async ({page, context}) => {
  await parentServer(context, 'DAILY', true)
  await context.route('**/reports/report-1/evidence/daily-item-1', route => route.fulfill({json: {items: [{attemptId: 'attempt-1', answerId: 'answer-1', kind: 'ANSWER', available: true, quote: '해당 문제의 원문 근거'}]}}))
  await page.goto(`/parent/report?childId=${childId}`)
  await openReport(page)
  await page.getByRole('button', { name: '전체 1개 보기', exact: true }).click()
  await page.locator('[data-daily-group]:enabled').click()
  await page.locator('[data-daily-problem-link="0"]').click()
  await page.getByRole('button', {name: '내용', exact: true}).click()
  await expect(page.getByText('해당 문제의 원문 근거', {exact: false})).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: '리포트 항목 내용', exact: true })).toHaveCount(0)
  await expect(page.getByRole('dialog', { name: '일일 리포트 전체 보기', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '내용', exact: true })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '전체 1개 보기', exact: true })).toBeFocused()
})

test('문의 응답이 늦어도 신고 초안과 유형을 보존하고 오래된 접수 내역을 연다', async ({page, context}) => {
  await parentServer(context)
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  await context.route(/\/api\/v1\/(inquiries|error-reports)(\?|$)/, async route => {
    if (route.request().method() === 'POST') { await gate; return route.fulfill({status: 201, json: {}}) }
    const url = new URL(route.request().url())
    const index = Number(url.searchParams.get('page') ?? 0)
    const items = Array.from({length: index ? 1 : 20}, (_, n) => ({
      inquiryId: `inq-${index}-${n}`, reportId: `report-${index}-${n}`, status: 'RESOLVED', category: 'OTHER',
      title: `문의 ${20*index+n+1}`, comment: `신고 ${20*index+n+1}`, body: '문의 본문', answer: '처리한 답변', createdAt: '2026-11-19T15:30:00Z',
    }))
    return route.fulfill({json: {items, page:index, size:20, totalElements:21}})
  })
  await page.goto('/parent/support')
  await page.getByRole('textbox',{name:'제목'}).fill('제출할 문의')
  await page.getByRole('textbox',{name:'내용'}).fill('일반 문의 본문')
  await page.getByText('문의 21', {exact:true}).click()
  await expect(page.locator('details[open]').getByText('처리한 답변')).toBeVisible()
  await page.getByRole('button',{name:'접수하기'}).click()
  await page.getByRole('button',{name:'학습 결과가 이상해요'}).click()
  await expect(page.getByRole('textbox',{name:'내용'})).toHaveValue('')
  await page.getByRole('textbox',{name:'내용'}).fill('따로 작성한 신고 초안')
  const response = page.waitForResponse(r => r.request().method() === 'POST' && r.url().endsWith('/inquiries'))
  release()
  await response
  await page.getByRole('button',{name:'이용 중 궁금한 점이 있어요'}).click()
  await expect(page.getByText(/접수했습니다. 아래 목록/)).toBeVisible()
  await page.getByRole('button',{name:'학습 결과가 이상해요'}).click()
  await expect(page.getByRole('textbox',{name:'내용'})).toHaveValue('따로 작성한 신고 초안')
  await expect(page.getByRole('combobox',{name:'유형'})).toHaveValue('OTHER')
  await page.goto('/parent/support/results')
  await expect(page.getByRole('link',{name:/문의 21 ·/})).toBeVisible()
  await expect(page.getByRole('link',{name:/신고 21 ·/})).toBeVisible()
})

test('#1064: 학습 현황·리포트는 학생 공개 설정을 묻지 않고 비공개 안내도 두지 않는다', async ({page,context}) => {
  const { calls } = await parentServer(context)
  await page.goto(`/parent/journal?childId=${childId}`)
  await expect(page.getByRole('region', { name: '학생 답변 공개 상태' })).toHaveCount(0)
  await page.goto(`/parent/report?childId=${childId}`)
  await expect(page.getByRole('region',{name:'리포트 내용',exact:true})).toBeVisible()
  await expect(page.getByText(/비공개/)).toHaveCount(0)
  expect(calls.filter(call => call.path.includes('sharing-preferences'))).toEqual([])
})

test('첫 자녀 생성 후 세션 갱신만 재시도하고 직접 고른 출생연도를 유지한다', async ({page,context}) => {
  await parentServer(context)
  let creates = 0, restored = false
  await context.route('**/api/v1/me', route => {
    if (creates && !restored) return route.fulfill({status:503,json:{status:503,title:'세션 조회 실패'}})
    return route.fulfill({json:{role:'PARENT',name:'보호자',nextAction: restored ? 'READY' : 'CHILD_REGISTRATION_REQUIRED',startPath: restored ? '/parent/journal' : '/parent/children/new'}})
  })
  await context.route('**/api/v1/children', async route => {
    if (route.request().method() !== 'POST') return route.fallback()
    creates++
    expect(route.request().postDataJSON().birthYear).toBe(2018)
    return route.fulfill({status:201,json:{id:childId,nickname:'첫 자녀',grade:4,birthYear:2018}})
  })
  await page.goto('/parent/children/new')
  const name = page.getByRole('textbox',{name:'자녀 별명'})
  await name.fill('가'.repeat(41))
  await expect(name).toHaveValue('가'.repeat(40))
  await page.getByLabel('출생연도',{exact:true}).selectOption('2018')
  await page.getByLabel('자녀 학년',{exact:true}).selectOption('4')
  await expect(page.getByLabel('출생연도',{exact:true})).toHaveValue('2018')
  const submit = page.getByRole('button',{name:'자녀 등록하기'})
  await submit.click()
  await expect(page.getByRole('button',{name:'저장 후 상태 다시 확인'})).toBeVisible()
  await expect(submit).toBeDisabled()
  restored = true
  await page.getByRole('button',{name:'저장 후 상태 다시 확인'}).click()
  await expect(page).toHaveURL(/parent\/journal/)
  expect(creates).toBe(1)
})

test('마지막 미읽음 알림을 읽으면 남은 알림 페이지로 돌아간다', async ({page,context}) => {
  await parentServer(context)
  let count = 21
  await context.route('**/api/v1/notifications?**', route => {
    const p = Number(new URL(route.request().url()).searchParams.get('page'))
    const rows = Array.from({length:count},(_,i) => ({id:String(i),title:`알림 ${i+1}`,readAt:null,createdAt:'2026-11-19T15:30:00Z'}))
    return route.fulfill({json:{items:rows.slice(p*20,(p+1)*20),page:p,size:20,hasNext:(p+1)*20<count}})
  })
  await context.route('**/notifications/20/read', route => { count = 20; return route.fulfill({status:204}) })
  await page.goto('/parent/notifications')
  await page.getByLabel('읽지 않은 알림만').check()
  await page.getByRole('navigation',{name:'알림 페이지'}).getByRole('button',{name:'다음'}).click()
  await expect(page.getByRole('heading',{name:'알림 21',exact:true})).toBeVisible()
  await page.getByRole('button',{name:'읽음으로 표시'}).click()
  await expect(page.getByRole('heading',{name:'알림 1',exact:true})).toBeVisible()
  await expect(page.getByRole('navigation',{name:'알림 페이지'})).toContainText('1쪽')
})

test('프로필 편집 항목 전환 시 초안과 QR 발급 당시 자녀를 보존한다', async ({page,context}) => {
  await parentServer(context)
  await context.route('**/student-devices/pairings', route => route.fulfill({json:{pairingCode:'12345678',expiresAt:new Date(Date.now()+600_000).toISOString()}}))
  await page.goto(`/parent/settings?childId=${otherId}`)
  await page.getByRole('button', { name: '달빛 프로필 설정' }).click()
  const editor = page.getByRole('dialog', { name: '달빛 프로필 설정' })
  await editor.getByRole('button', { name: '자녀 정보', exact: true }).click()
  await page.getByLabel('새 자녀 별명',{exact:true}).fill('작성 중인 별명')
  await editor.getByRole('button', { name: '뭉치 변경', exact: true }).click()
  await editor.getByRole('button', { name: '자녀 정보', exact: true }).click()
  await expect(page.getByLabel('새 자녀 별명',{exact:true})).toHaveValue('작성 중인 별명')
  await editor.getByRole('button', { name: '창 닫기' }).click()
  await page.goto(`/parent/devices?childId=${otherId}`)
  await page.getByRole('button', { name: '기기 연결', exact: true }).click()
  await page.getByRole('button',{name:'등록 코드 만들기'}).click()
  const targets = page.getByText(/이 코드로 등록할 자녀/)
  await expect(targets).toContainText('별빛, 달빛')
  await page.getByRole('checkbox',{name:/별빛/}).uncheck()
  await expect(targets).toContainText('별빛, 달빛')
  await page.getByRole('button',{name:'변경한 대상으로 새 코드 발급'}).click()
  await expect(targets).toHaveText('이 코드로 등록할 자녀 · 달빛')
})

test('모바일 지원 메뉴는 선택한 본문으로 초점을 옮긴다', async ({page,context}) => {
  await parentServer(context)
  await page.setViewportSize({width:390,height:844})
  await page.goto(`/parent/journal?childId=${childId}`)
  for (const [name,path] of [['도움말','help'],['문의·오류 신고','support'],['공지','notices']]) {
    await page.getByRole('button',{name:'학부모 메뉴 열기'}).click()
    await page.getByRole('dialog').getByRole('link',{name,exact:true}).click()
    await expect(page).toHaveURL(new RegExp('/parent/'+path))
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.locator('#parent-main')).toBeFocused()
  }
})

test('일일 기록이 더 최신이어도 홈에는 주간 기록을 연결하고 공지 검색은 21번째까지 찾는다', async ({page,context}) => {
  const {report,controls} = await parentServer(context)
  controls.extraReports.push({...report,reportId:'weekly-previous',periodType:'WEEKLY',period:{from:'2026-11-02',to:'2026-11-08'}})
  await page.goto(`/parent/journal?childId=${childId}`)
  const card = page.getByRole('region',{name:'최근 주간 리포트'})
  await expect(card).toContainText('2026-11-02 ~ 2026-11-08')
  await card.getByRole('button',{name:'리포트 보기'}).click()
  await expect(page).toHaveURL(/reportId=weekly-previous/)
  await context.route(/\/api\/v1\/notices(\?|$)/, route => {
    const p = Number(new URL(route.request().url()).searchParams.get('page'))
    const items = Array.from({length:p ? 1 : 20},(_,i)=>({noticeId:`notice-${p}-${i}`,title:`확인할 공지 ${p*20+i+1}`,body:'공지 본문',kind:'NOTICE',visibleFrom:'2026-11-19T15:30:00Z'}))
    return route.fulfill({json:{items,page:p,size:20,totalElements:21}})
  })
  await page.goto('/parent/notices')
  await page.getByLabel('공지 제목 검색').fill('공지 21')
  await page.getByText('확인할 공지 21',{exact:true}).click()
  await expect(page.getByText('공지 본문',{exact:true})).toBeVisible()
})

async function startReportConversation(page: Page) {
  await page.getByRole('button', { name: '이 리포트로 질문하기', exact: true }).click()
  // URL 전환과 모달 정리가 끝나기 전에는 배경 입력창에 포커스를 줄 수 없다.
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('#parent-ai-conversation')).toHaveJSProperty('inert', false)
  await expect(page.getByRole('button', { name: '전체 기록으로 질문하기', exact: true })).toBeVisible()
}
async function capture(page: Page, name: string) {
  const out = 'test-results/parent-navigation'
  await mkdir(out, { recursive: true })
  await page.evaluate(async () => Promise.all([...document.images].filter(img => new URL(img.src).origin === location.origin).map(async img => {
    const blob = await (await fetch(img.src)).blob()
    img.src = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(reader.error); reader.readAsDataURL(blob) })
  })))
  const css = await page.evaluate(async () => Promise.all([...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].filter(link => new URL(link.href).origin === location.origin).map(async link => (await fetch(link.href)).text())))
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 900 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false)
    const html = (await page.content()).replace(/<script\b[\s\S]*?<\/script>/gi, '').replace(/<link\b[^>]*rel="stylesheet"[^>]*>/gi, '').replace('<head>', '<head>' + css.map(value => '<style>' + value + '</style>').join(''))
    await writeFile(`${out}/${name}-${width}.html`, html)
    await page.screenshot({ path: `${out}/${name}-${width}.png`, fullPage: true })
  }
}

test('학습 기록이 없으면 실제 기기·PIN 진입 경로를 안내한다 (#715)', async ({ page, context }) => {
  await parentServer(context)
  await page.goto(`/parent/journal?childId=${childId}`)
  const status = page.locator('[data-query-state="NO_RECORD"]')
  await expect(status).toContainText('선택한 기간에 답변을 제출한 활동이 없습니다.')
  await status.getByRole('button', { name: '조회 기간 바꾸기' }).click()
  await expect(page.getByLabel('조회 시작일')).toBeFocused()
  await expect(page.getByText('이 자녀로 학습 시작', { exact: false })).toHaveCount(0)
  await status.getByRole('link', { name: /기기·PIN 설정/ }).click()
  await expect(page).toHaveURL(/\/parent\/devices/)
  expect(new URL(page.url()).searchParams.get('childId')).toBe(childId)
})

test('로고는 홈으로 연결하고 자녀 추가는 계정·자녀 설정에서만 연다', async ({ page, context }) => {
  await parentServer(context)
  await page.goto(`/parent/settings?childId=${childId}&from=2026-11-01&to=2026-11-09`)
  await expect(page.locator('.ws-header').getByRole('button', { name: '자녀 추가 등록', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: /자녀 추가 등록/ }).click()
  await expect(page.getByRole('dialog', { name: '자녀 프로필 등록' })).toBeVisible()
  await page.getByRole('button', { name: '창 닫기' }).click()
  await page.getByRole('link', { name: '사고뭉치 홈', exact: true }).filter({ visible: true }).click()
  await expect(page).toHaveURL(/\/parent\/journal/)
  expect(new URL(page.url()).searchParams.get('from')).toBe('2026-11-01')
})

test('자녀별 PIN 관리에서 한 명만 편집하고 Google 없이 해당 자녀에게 저장한다', async ({ page, context }) => {
  const state = await parentServer(context)
  await page.goto(`/parent/devices?childId=${childId}`)
  const picker = page.getByRole('combobox', { name: '현재 자녀' })
  await expect(page.getByRole('group', { name: '자녀 선택' })).toHaveCount(0)
  await expect(page.getByRole('form', { name: / PIN$/ })).toHaveCount(0)
  await page.getByRole('button', { name: '별빛 PIN 관리', exact: true }).click()
  await expect(page.getByRole('form', { name: / PIN$/ })).toHaveCount(1)
  await page.getByLabel('별빛 새 PIN', { exact: true }).fill('5090')
  await page.getByRole('dialog').getByRole('button', { name: '창 닫기' }).click()
  await picker.selectOption(otherId)
  await page.getByRole('button', { name: '달빛 PIN 관리', exact: true }).click()
  await expect(page.getByLabel('달빛 새 PIN', { exact: true })).toHaveValue('')
  const form = page.getByRole('form', { name: '달빛 PIN', exact: true })
  await form.getByLabel('달빛 새 PIN', { exact: true }).fill('4831')
  await form.getByLabel('달빛 새 PIN 확인', { exact: true }).fill('4831')
  await form.getByRole('button', { name: 'PIN 정하기', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('status')).toContainText('달빛의 PIN을 저장했습니다.')
  await expect(page.getByRole('button', { name: '달빛 PIN 관리', exact: true })).toBeFocused()
  const write = state.calls.find(call => call.path.endsWith('/pin') && call.method === 'PUT')!
  expect(write.path).toBe(`/children/${otherId}/pin`); expect(write.proof).toBeUndefined()
  expect(state.calls.some(call => call.path.includes('/reauth'))).toBe(false)
  await capture(page, 'pin')
})

test('상단 오른쪽 알림과 로그아웃 순서를 유지하고 수신 설정을 저장한다', async ({ page, context }) => {
  const state = await parentServer(context)
  await page.goto(`/parent/settings?childId=${childId}`)
  const bell = page.getByRole('button', { name: '알림 열기', exact: true })
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 900 })
    const box = await bell.boundingBox()
    const logout = await page.locator('.ws-header .ws-logout').boundingBox()
    if (width > 600) expect(box!.x + box!.width).toBeLessThanOrEqual(logout!.x)
    else { await expect(page.locator('.ws-header .ws-logout')).toBeHidden(); expect(box!.x + box!.width).toBeLessThanOrEqual(width) }
  }
  await bell.click()
  const dialog = page.getByRole('dialog', { name: '알림', exact: true })
  await dialog.getByRole('button', { name: '수신 설정', exact: true }).click()
  await dialog.getByRole('checkbox', { name: '리포트 생성 완료', exact: true }).uncheck()
  await dialog.getByRole('button', { name: '설정 저장', exact: true }).click()
  await expect(dialog.getByRole('status')).toHaveText('수신 설정을 저장했습니다.')
  expect(state.calls.find(call => call.path === '/notification-settings' && call.method === 'PUT')?.body).toEqual({ items: [{ type: 'REPORT_COMPLETED', enabled: false }] })
  await capture(page, 'notifications')
  await page.keyboard.press('Escape'); await expect(dialog).toHaveCount(0); await expect(bell).toBeFocused()
  await bell.click()
  await dialog.getByRole('button', { name: '수신 설정', exact: true }).click()
  await expect(dialog.getByRole('checkbox', { name: '리포트 생성 완료', exact: true })).not.toBeChecked()
  await dialog.getByRole('button', { name: '알림 목록', exact: true }).click()
  await dialog.getByRole('link', { name: '관련 내용 열기', exact: true }).click()
  await expect(dialog).toHaveCount(0); await expect(page).toHaveURL(/\/parent\/report/)
})

for (const periodType of ['DAILY', 'WEEKLY'] as const) test(`${periodType} 리포트에서 같은 챗봇에 자녀·기간을 연결하고 답변을 확인한다`, async ({ page, context }) => {
  const state = await parentServer(context, periodType)
  await page.goto(`/parent/report?childId=${childId}`)
  await expect(page.getByRole('link', { name: 'AI 챗봇', exact: true })).toHaveCount(0)
  await openReport(page)
  await startReportConversation(page)
  await expect(page.getByLabel('기록에 대한 질문', { exact: true })).toBeVisible()
  await page.getByLabel('기록에 대한 질문', { exact: true }).fill('어떤 활동을 했나요?')
  await expect(page.getByLabel('기록에 대한 질문', { exact: true })).toHaveValue('어떤 활동을 했나요?')
  await page.getByRole('button', { name: '질문 보내기', exact: true }).click()
  await expect(page.getByText('합성 기록으로 확인한 답변입니다.', { exact: true })).toBeVisible()
  const request = state.calls.find(call => call.path === '/conversations' && call.method === 'POST')!
  expect(request.body).toEqual(periodType === 'DAILY' ? { childId, reportId: 'report-1' } : { childId, ...state.period })
  await expect(page.getByRole('heading', { name: '질문에 연결한 리포트' })).toBeVisible()
  if (periodType === 'DAILY') {
    await expect(page.getByRole('button', { name: /^질문 기간 변경/ })).toHaveCount(0)
    await page.getByRole('button', { name: '전체 기록으로 질문하기' }).click()
    await expect(page.getByRole('button', { name: /^질문 기간 변경/ })).toBeVisible()
  }
  await page.getByRole('link', { name: '학부모 대시보드로 돌아가기' }).click()
  await expect(page).toHaveURL(/\/parent\/journal/)
})

async function askReport(page: Page, expectedAnswer = '합성 기록으로 확인한 답변입니다.') {
  await page.goto(`/parent/report?childId=${childId}`)
  await openReport(page)
  await startReportConversation(page)
  await page.getByLabel('기록에 대한 질문', { exact: true }).fill('어떤 활동을 했나요?')
  await page.getByRole('button', { name: '질문 보내기', exact: true }).click()
  await expect(page.locator('.pc-assistant-message > p')).toHaveText(expectedAnswer)
}

for (const periodType of ['DAILY', 'WEEKLY'] as const) test(`${periodType} 챗봇은 답변에 연결된 원문만 근거 모달에 표시한다`, async ({ page, context }) => {
  const { calls } = await parentServer(context, periodType, true)
  await askReport(page)
  await expect(page.getByText(/출처 LLM/)).toHaveCount(0)
  await page.getByRole('button', { name: '원문 보기', exact: true }).click()
  const evidence = page.getByRole('dialog', { name: '원문 보기', exact: true })
  await expect(evidence.getByText('나무가 그늘을 만들어 줍니다.', { exact: true })).toBeVisible()
  await expect(evidence.getByText('다른 활동', { exact: true })).toHaveCount(0)
  expect(calls.filter(call => call.path.endsWith('/message-1/evidence')).length).toBeGreaterThan(0)
  await evidence.getByRole('button', { name: '창 닫기' }).click()
  await expect(evidence).toHaveCount(0)
})

test('현재 열람할 수 없는 답변 원문은 근거 모달에서 숨긴다', async ({ page, context }) => {
  const { controls } = await parentServer(context, 'DAILY', true)
  controls.evidenceAvailable = false
  await askReport(page)
  await page.getByRole('button', { name: '원문 보기', exact: true }).click()
  const evidence = page.getByRole('dialog', { name: '원문 보기', exact: true })
  await expect(evidence).toBeVisible()
  await expect(evidence.getByText('나무가 그늘을 만들어 줍니다.', { exact: true })).toHaveCount(0)
})

test('근거가 없는 후속 답변에는 근거 버튼을 추가하지 않는다', async ({ page, context }) => {
  const { controls } = await parentServer(context, 'DAILY', true)
  await askReport(page)
  controls.omitSources = true
  await page.getByLabel('기록에 대한 질문', { exact: true }).fill('그밖에 확인할 내용은?')
  await page.getByRole('button', { name: '질문 보내기' }).click()
  await expect(page.getByText('합성 기록으로 확인한 답변입니다.', { exact: true })).toHaveCount(2)
  await expect(page.getByRole('button', { name: '원문 보기', exact: true })).toHaveCount(1)
})

for (const width of [1440, 390]) test(`60자 발췌된 챗봇 원문도 ${width}px에서 전체 내용과 줄바꿈을 보존한다`, async ({ page, context }) => {
  await page.setViewportSize({ width, height: 900 })
  const { controls } = await parentServer(context, 'DAILY', true)
  const original = '나무가 그늘을 만들어 줍니다.\n\n' + '친구들과 어떤 나무를 심을지 함께 생각하고 싶습니다. '.repeat(60) + '\n마지막 생각도 확인해 주세요.'
  controls.evidenceText = original
  controls.answerText = `아이가 쓴 글:\n- 나무가 하는 일: 「${original.slice(0, 60)}」`
  await askReport(page, controls.answerText)
  const trigger = page.getByRole('button', { name: '원문 보기', exact: true })
  await trigger.click()
  const dialog = page.getByRole('dialog', { name: '원문 보기', exact: true })
  const quote = dialog.locator('blockquote')
  await expect(quote).toHaveText(original)
  expect(await quote.textContent()).toBe(original)
  await expect(quote).toHaveCSS('white-space', 'pre-wrap')
  const body = dialog.locator('.cj-modal-body')
  await body.focus()
  await page.keyboard.press('Control+End')
  await expect.poll(() => body.evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop)).toBeLessThan(2)
  expect(await dialog.evaluate(el => {
    const bounds = el.getBoundingClientRect()
    return el.scrollWidth <= el.clientWidth && bounds.left >= 0 && bounds.right <= innerWidth && bounds.top >= 0 && bounds.bottom <= innerHeight
  })).toBe(true)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(trigger).toBeFocused()
})

test('챗봇 원문 재조회 중과 실패 뒤에는 이전 원문을 숨기고 다시 시도한다', async ({ page, context }) => {
  const { controls } = await parentServer(context, 'DAILY', true)
  await askReport(page)
  const trigger = page.getByRole('button', { name: '원문 보기', exact: true })
  const dialog = page.getByRole('dialog', { name: '원문 보기', exact: true })
  await trigger.click()
  await expect(dialog.locator('blockquote')).toHaveText(controls.evidenceText)
  await page.keyboard.press('Escape')
  let release!: () => void
  controls.waitForEvidence = new Promise<void>(resolve => { release = resolve })
  controls.evidenceFails = true
  await trigger.click()
  await expect(dialog.getByRole('status')).toHaveText('원문을 불러오고 있어요.')
  await expect(dialog.locator('blockquote')).toHaveCount(0)
  release()
  await expect(dialog.getByRole('button', { name: '다시 시도', exact: true })).toBeVisible()
  await expect(dialog.locator('blockquote')).toHaveCount(0)
  controls.waitForEvidence = null
  controls.evidenceFails = false
  controls.evidenceAvailable = false
  await dialog.getByRole('button', { name: '다시 시도', exact: true }).click()
  await expect(dialog.getByText('삭제되었거나 현재 열람할 수 없는 기록이에요.')).toBeVisible()
  await expect(dialog.locator('blockquote')).toHaveCount(0)
})

const explanation = { itemId: 'explanation-original', attemptId: 'attempt-explanation', answerId: 'answer-explanation', answerVersion: 1, missionTitle: '나무가 하는 일',
  thinkingType: 'ANALYZE' as const, quote: '나무가 그늘을 만들어 줍니다.', text: '나무의 역할을 그늘이라는 구체적인 예로 설명했습니다.' }

const thinkingOriginal = '나무는 그늘을 만들어 줍니다.\n더운 날 그늘에서 쉬면 시원합니다.\n그래서 나무를 보호해야 합니다.'
const thinkingReason = '더운 날 그늘에서 쉬면 시원합니다.'
const thinkingClaim = '그래서 나무를 보호해야 합니다.'

async function thinkingEvidenceServer(context: BrowserContext, periodType: 'DAILY' | 'WEEKLY', legacy = false) {
  const server = await parentServer(context, periodType, true)
  const attemptId = periodType === 'DAILY' ? 'attempt-1' : explanation.attemptId
  const answerId = periodType === 'DAILY' ? 'answer-1' : explanation.answerId
  const source: PublicAttempt = {
    attemptId, studentId: childId, status: 'COMPLETED', helped: false, context: 'EXTRA', completedAt: '2026-11-09T10:00:00Z',
    mission: { id: 'mission-1', title: explanation.missionTitle, subject: '국어', grade: 3, thinkingType: 'ANALYZE', inputType: 'NARRATIVE',
      question: '나무가 하는 일과 나무를 보호해야 하는 까닭을 써 보세요.', hint: '나무 아래에서 쉰 경험을 떠올려 보세요.', scene: 'korean' },
    answers: [{ answerId, version: 1, submittedAt: '2026-11-09T09:00:00Z', inputType: 'NARRATIVE', text: thinkingOriginal,
      feedback: { status: 'DONE', nextActions: ['FINISH'], judgment: { judgmentId: 'thinking-judgment', result: 'CORRECT', trial: false, corrected: false,
        elements: [
          { elementId: 'reason', label: '근거', satisfied: true, quote: thinkingReason, sourceType: 'AI_OBSERVATION' },
          { elementId: 'claim', label: '주장', satisfied: true, quote: thinkingClaim, sourceType: 'AI_OBSERVATION' },
          { elementId: 'experience', label: '경험 연결', satisfied: true, quote: null, sourceType: null },
          { elementId: 'comparison', label: '비교', satisfied: true, quote: '원문에 없는 비교 구절입니다.', sourceType: 'AI_OBSERVATION' },
          { elementId: 'unlabelled', label: '', satisfied: true, quote: thinkingReason, sourceType: 'AI_OBSERVATION' },
        ] } } }],
  }
  const controls = { status: 200, requests: 0 }
  await context.route(`**/api/v1/children/${childId}/attempts/${attemptId}*`, route => {
    controls.requests += 1
    return route.fulfill(controls.status === 200
      ? { json: { ...source, state: 'OK', period: server.period } }
      : { status: controls.status, json: { code: 'UNAVAILABLE', title: '기록 조회 실패' } })
  })
  const problem = server.report.problems![0]
  problem.finalAnswer = thinkingOriginal
  problem.elements = source.answers[0].feedback.judgment!.elements!.filter(element => element.label)
    .map(({ label, satisfied }) => ({ label, satisfied }))
  problem.quotes = [{ answerId, text: thinkingOriginal, verified: true }]
  if (!legacy) Object.assign(problem, { finalAnswerId: answerId, finalAnswerVersion: 1 })
  server.report.quotes = [{ attemptId, answerId, text: thinkingOriginal, verified: true }]
  if (periodType === 'WEEKLY') {
    server.report.problems = []
    server.report.explanations = { state: 'INCLUDED', items: [explanation] }
    await context.route('**/api/v1/reports/report-1/evidence/explanation-original', route => route.fulfill({ json: {
      items: [{ attemptId, answerId, answerVersion: 1, available: true, quote: thinkingOriginal }],
    } }))
  }
  return { ...server, source, sourceControls: controls }
}

async function openDailyThinkingProblem(page: Page, count = 1) {
  await page.goto(`/parent/report?childId=${childId}`)
  await openReport(page)
  await page.getByRole('button', { name: `전체 ${count}개 보기`, exact: true }).click()
  await page.locator('[data-daily-group]:enabled').click()
  await page.locator('[data-daily-problem-link="0"]').click()
  return page.getByRole('dialog', { name: '일일 리포트 전체 보기', exact: true })
}

for (const periodType of ['DAILY', 'WEEKLY'] as const)
  test(`${periodType} 문제 원문은 답변 위에 펼쳐지고 실제 배경·보기와 접힌 풀이 예시를 보여 준다`, async ({ page, context }) => {
    const { source } = await thinkingEvidenceServer(context, periodType)
    source.themeScene = { dialogue: [{ speaker: '하린', text: '운동장에 나무를 더 심으면 어떨까?' }], videoUrl: null }
    source.mission.choices = [{ id: 'shade', label: '그늘을 만든다' }, { id: 'wind', label: '바람을 막는다' }]
    source.reveal = '나무 그늘에서 더위를 피할 수 있다는 경험을 근거로 설명할 수 있어요.'
    source.revealKind = 'EXAMPLE'
    const area = periodType === 'DAILY' ? await openDailyThinkingProblem(page) : await (async () => {
      await page.goto(`/parent/report?childId=${childId}`)
      await openReport(page)
      await openWeeklyActivity(page, '대표 답변 설명', explanation.missionTitle)
      return page.getByRole('region', { name: '대표 답변 설명', exact: true })
    })()
    const original = area.locator('.report-mission-original')
    await expect(original).toHaveCount(1)
    await expect(original).toHaveAttribute('data-report-mission-state', 'ready')
    await expect(original).toHaveAttribute('open', '')
    await expect(original.locator('.report-mission-question')).toHaveText(source.mission.question)
    await expect(original.getByRole('region', { name: '문제 배경' })).toContainText('하린운동장에 나무를 더 심으면 어떨까?')
    await expect(original.getByRole('region', { name: '문제 보기' }).getByRole('listitem')).toHaveText(['그늘을 만든다', '바람을 막는다'])
    const answer = area.locator('blockquote').first()
    expect(await original.evaluate((node, answerNode) => !!(node.compareDocumentPosition(answerNode as Node) & Node.DOCUMENT_POSITION_FOLLOWING), await answer.elementHandle())).toBe(true)
    const reveal = original.locator('.report-mission-reveal')
    await expect(reveal).not.toHaveAttribute('open', '')
    await reveal.locator('summary').click()
    await expect(reveal.getByText(source.reveal, { exact: true })).toBeVisible()
    await original.locator(':scope > summary').click()
    await expect(original.locator('.report-mission-question')).not.toBeVisible()
    await expect(answer).toBeVisible()
    await original.locator(':scope > summary').click()
    await expect(original.locator('.report-mission-question')).toBeVisible()
  })

test('일일 원문 조회 실패는 저장된 답변을 유지하고 재시도하면 복구한다', async ({ page, context }) => {
  const { source, sourceControls } = await thinkingEvidenceServer(context, 'DAILY')
  sourceControls.status = 500
  const dialog = await openDailyThinkingProblem(page)
  const original = dialog.locator('.report-mission-original')
  await expect(original).toHaveAttribute('data-report-mission-state', 'error')
  await expect(dialog.locator('.report-final-answer blockquote')).toHaveText(thinkingOriginal)
  sourceControls.status = 200
  await original.getByRole('button', { name: '문제 원문 다시 불러오기', exact: true }).click()
  await expect(original).toHaveAttribute('data-report-mission-state', 'ready')
  await expect(original.locator('.report-mission-question')).toHaveText(source.mission.question)
  await expect(dialog.getByRole('button', { name: '근거 — 답변에서 근거 보기', exact: true })).toBeVisible()
})

test('일일 문제 원문은 답변 연결 정보 없이도 보이고 다른 활동의 문제는 사용하지 않는다', async ({ page, context }) => {
  const { report, source } = await thinkingEvidenceServer(context, 'DAILY', true)
  report.problems![0].quotes = []
  report.problems![0].finalAnswer = ''
  source.answers = []
  const dialog = await openDailyThinkingProblem(page)
  await expect(dialog.locator('.report-mission-question')).toHaveText(source.mission.question)
  await expect(dialog.getByRole('button', { name: /답변에서 근거 보기/ })).toHaveCount(0)
  source.attemptId = 'different-attempt'
  await page.reload()
  await openReport(page)
  await page.getByRole('button', { name: '전체 1개 보기', exact: true }).click()
  await page.locator('[data-daily-group]:enabled').click()
  await page.locator('[data-daily-problem-link="0"]').click()
  await expect(dialog.locator('.report-mission-original')).toHaveAttribute('data-report-mission-state', 'unavailable')
  await expect(dialog.locator('.report-mission-question')).toHaveCount(0)
})

test('일일 생각 요소는 확인한 구절만 강조하고 키보드로 해제하며 문제 전환 때 초기화한다 @responsive', async ({ page, context }, info) => {
  const { report } = await thinkingEvidenceServer(context, 'DAILY')
  report.problems!.push({ ...report.problems![0], itemId: null, missionId: 'another-mission', attemptId: 'another-attempt', title: '다른 문제',
    finalAnswer: '다른 문제에 쓴 답변입니다.', elements: [], quotes: [] })
  const dialog = await openDailyThinkingProblem(page, 2)
  const answer = dialog.locator('.report-final-answer blockquote')
  const reason = dialog.getByRole('button', { name: '근거 — 답변에서 근거 보기', exact: true })
  const claim = dialog.getByRole('button', { name: '주장 — 답변에서 근거 보기', exact: true })
  await expect(reason).toHaveAttribute('aria-pressed', 'false')
  await expect(dialog.getByRole('button', { name: /답변에서 근거 보기/ })).toHaveCount(2)
  for (const label of ['경험 연결', '비교']) {
    await expect(dialog.getByText(label, { exact: true })).toBeVisible()
    await expect(dialog.getByRole('button', { name: `${label} — 답변에서 근거 보기`, exact: true })).toHaveCount(0)
  }
  await reason.click()
  await expect(reason).toHaveAttribute('aria-pressed', 'true')
  await expect(answer.locator('mark.report-answer-mark')).toHaveText(thinkingReason)
  await expect(answer).toHaveText(thinkingOriginal)
  await reason.focus()
  await page.keyboard.press('Enter')
  await expect(reason).toHaveAttribute('aria-pressed', 'false')
  await expect(answer.locator('mark')).toHaveCount(0)
  await page.keyboard.press('Space')
  await expect(answer.locator('mark.report-answer-mark')).toHaveText(thinkingReason)
  await claim.click()
  await expect(reason).toHaveAttribute('aria-pressed', 'false')
  await expect(answer.locator('mark.report-answer-mark')).toHaveText(thinkingClaim)
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await answer.scrollIntoViewIfNeeded()
    await expect(answer.locator('mark.report-answer-mark')).toBeVisible()
    expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
    await page.screenshot({ path: info.outputPath(`daily-thinking-evidence-${width}.png`) })
  }
  await dialog.getByRole('navigation', { name: '문제 탐색 경로' }).getByRole('button').nth(1).click()
  await page.locator('[data-daily-problem-link="1"]').click()
  await expect(dialog.locator('.report-final-answer blockquote')).toHaveText('다른 문제에 쓴 답변입니다.')
  await expect(dialog.locator('mark.report-answer-mark')).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: /답변에서 근거 보기/ })).toHaveCount(0)
})

test('이전 일일 리포트도 검증 인용과 유일한 동일 답변이 있으면 생각 구절을 연결한다', async ({ page, context }) => {
  await thinkingEvidenceServer(context, 'DAILY', true)
  const dialog = await openDailyThinkingProblem(page)
  await dialog.getByRole('button', { name: '근거 — 답변에서 근거 보기', exact: true }).click()
  await expect(dialog.locator('.report-final-answer mark.report-answer-mark')).toHaveText(thinkingReason)
  await expect(dialog.locator('.report-final-answer blockquote')).toHaveText(thinkingOriginal)
})

for (const mode of ['snapshot', 'failure', 'corrected', 'held', 'version', 'text', 'ambiguous-legacy'] as const)
  test(`일일 생각 요소는 ${mode} 불일치에서 원래 라벨만 남기고 구절을 연결하지 않는다`, async ({ page, context }) => {
    const { report, source, sourceControls } = await thinkingEvidenceServer(context, 'DAILY', mode === 'ambiguous-legacy')
    const problem = report.problems![0], answer = source.answers[0], judgment = answer.feedback.judgment!
    problem.elements = [{ label: '근거', satisfied: true }]
    judgment.elements = [judgment.elements![0]]
    if (mode === 'snapshot') judgment.elements[0].label = '나중에 변경된 요소'
    if (mode === 'failure') sourceControls.status = 500
    if (mode === 'corrected') judgment.corrected = true
    if (mode === 'held') judgment.result = 'HELD'
    if (mode === 'version') answer.version = 2
    if (mode === 'text') answer.text = `${thinkingOriginal}\n나중에 추가된 문장입니다.`
    if (mode === 'ambiguous-legacy') source.answers.push({ ...answer, answerId: 'same-text-second-answer', version: 2 })
    const dialog = await openDailyThinkingProblem(page)
    await expect.poll(() => sourceControls.requests).toBeGreaterThan(0)
    await expect(dialog.locator('.report-final-answer [data-report-evidence-state]'))
      .toHaveAttribute('data-report-evidence-state', mode === 'snapshot' ? 'ready' : 'unavailable')
    await expect(dialog.getByText('근거', { exact: true })).toBeVisible()
    await expect(dialog.getByText('나중에 변경된 요소', { exact: true })).toHaveCount(0)
    await expect(dialog.getByRole('button', { name: /답변에서 근거 보기/ })).toHaveCount(0)
    await expect(dialog.locator('mark.report-answer-mark')).toHaveCount(0)
    await expect(dialog.locator('.report-final-answer blockquote')).toHaveText(thinkingOriginal)
  })

test('주간 설명의 생각 요소는 요약 검증과 독립적으로 원문 구절을 강조하고 줄바꿈을 보존한다 @responsive', async ({ page, context }, info) => {
  const { report } = await thinkingEvidenceServer(context, 'WEEKLY')
  report.verification = { numbersMatched: false, quotesMatched: false }
  report.explanations!.items![0] = { ...explanation, quote: null }
  report.explanations!.items!.push({ ...explanation, itemId: null, attemptId: 'another-weekly-attempt', answerId: 'another-weekly-answer',
    missionTitle: '다른 활동', quote: null })
  await page.goto(`/parent/report?childId=${childId}`)
  await openReport(page)
  await openWeeklyActivity(page, '대표 답변 설명', explanation.missionTitle)
  const area = page.getByRole('region', { name: '대표 답변 설명', exact: true })
  const answer = area.locator('blockquote').first()
  const reason = area.getByRole('button', { name: '근거 — 답변에서 근거 보기', exact: true })
  await reason.click()
  await expect(reason).toHaveAttribute('aria-pressed', 'true')
  await expect(answer.locator('mark.report-answer-mark')).toHaveText(thinkingReason)
  await expect(answer).toHaveText(thinkingOriginal)
  await expect(area.getByRole('button', { name: /답변에서 근거 보기/ })).toHaveCount(2)
  await expect(area.getByText('경험 연결', { exact: true })).toBeVisible()
  await reason.focus()
  await page.keyboard.press('Enter')
  await expect(answer.locator('mark')).toHaveCount(0)
  await page.keyboard.press('Space')
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await answer.scrollIntoViewIfNeeded()
    await expect(answer.locator('mark.report-answer-mark')).toBeVisible()
    expect(await area.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
    await page.screenshot({ path: info.outputPath(`weekly-thinking-evidence-${width}.png`) })
    if (width === 1440) await area.locator('.report-explanation-card').first().screenshot({ path: info.outputPath('weekly-thinking-card.png') })
  }
  await chooseWeeklyActivity(page, '다른 활동')
  await expect(area.getByRole('button', { name: /답변에서 근거 보기/ })).toHaveCount(0)
  await expect(area.locator('mark.report-answer-mark')).toHaveCount(0)
})

test('주간 설명이 없어도 확인된 답변 인용의 생각 구절을 연결한다', async ({ page, context }) => {
  const { report, source } = await thinkingEvidenceServer(context, 'WEEKLY')
  report.explanations = { state: 'NOT_INCLUDED', items: [] }
  report.thinkingTypes = [{ type: 'ANALYZE', state: 'OK', missions: [{ attemptId: explanation.attemptId, title: explanation.missionTitle }] }]
  await page.goto(`/parent/report?childId=${childId}`)
  await openReport(page)
  await page.getByRole('button', { name: '분석하기 1개 활동 보기', exact: true }).click()
  await page.getByRole('dialog', { name: '주간 리포트 전체 보기', exact: true })
    .getByRole('list', { name: '분석하기 활동 목록', exact: true }).getByRole('button').filter({ hasText: explanation.missionTitle }).click()
  const area = page.getByRole('region', { name: '활동별 기록', exact: true })
  await expect(area.locator('.report-mission-original')).toHaveCount(1)
  await expect(area.locator('.report-mission-original')).toHaveAttribute('open', '')
  await expect(area.locator('.report-mission-question')).toHaveText(source.mission.question)
  await area.getByRole('button', { name: '근거 — 답변에서 근거 보기', exact: true }).click()
  await expect(area.locator('blockquote mark.report-answer-mark')).toHaveText(thinkingReason)
  await expect(area.locator('blockquote')).toHaveText(thinkingOriginal)
})

test('주간 수학은 돌아보기 전에도 마무리한 기록의 원문과 서버 풀이 예시를 보여 준다', async ({ page, context }) => {
  const { report, source } = await thinkingEvidenceServer(context, 'WEEKLY')
  source.status = 'IN_PROGRESS'
  source.finishedAt = '2026-11-09T10:00:00Z'
  source.completedAt = undefined
  source.mission.inputType = 'SOLUTION_STEPS'
  source.mission.question = '의자 24개를 4줄에 똑같이 놓으면 한 줄에 몇 개씩 놓아야 할까요?'
  Object.assign(source.mission, { inputTemplate: ['나눗셈 식', '곱셈으로 확인하기'], answerUnit: '개' })
  source.reveal = '24 ÷ 4 = 6이므로 한 줄에 6개씩 놓습니다.'
  source.revealKind = 'EXAMPLE'
  source.answers[0].inputType = 'SOLUTION_STEPS'
  source.answers[0].text = '24 ÷ 4 = 6\n답: 6개'
  source.answers[0].feedback.judgment!.elements = []
  report.quotes = [{ attemptId: source.attemptId, answerId: source.answers[0].answerId, text: source.answers[0].text, verified: true }]
  report.explanations = { state: 'NO_TARGET', items: [] }
  report.thinkingTypes = [{ type: 'SOLVE', state: 'OK', missions: [{ attemptId: source.attemptId, title: '의자 나누기' }] }]
  await page.goto(`/parent/report?childId=${childId}`)
  await openReport(page)
  await page.getByRole('button', { name: '문제 해결하기 1개 활동 보기', exact: true }).click()
  await page.getByRole('dialog', { name: '주간 리포트 전체 보기', exact: true })
    .getByRole('list', { name: '문제 해결하기 활동 목록', exact: true }).getByRole('button').filter({ hasText: '의자 나누기' }).click()
  const area = page.getByRole('region', { name: '활동별 기록', exact: true })
  await expect(area.locator('.report-mission-question')).toHaveText(source.mission.question)
  await expect(area.getByRole('region', { name: '답변 작성 항목' }).getByRole('listitem')).toHaveText(['나눗셈 식', '곱셈으로 확인하기'])
  await expect(area.locator('.report-mission-unit')).toHaveText('답 단위 개')
  await expect(area.locator('.report-mission-reveal')).not.toHaveAttribute('open', '')
  await area.locator('.report-mission-reveal summary').click()
  await expect(area.getByText(source.reveal, { exact: true })).toBeVisible()
  await expect(area.locator('blockquote')).toHaveText(source.answers[0].text)
  await expect(area.locator('.report-explanation-card')).toHaveCount(0)
})

for (const mode of ['failure', 'corrected', 'version'] as const)
  test(`주간 생각 구절은 ${mode} 기록을 사용하지 않고 전체 원문과 설명을 유지한다`, async ({ page, context }) => {
    const { source, sourceControls } = await thinkingEvidenceServer(context, 'WEEKLY')
    if (mode === 'failure') sourceControls.status = 500
    if (mode === 'corrected') source.answers[0].feedback.judgment!.corrected = true
    if (mode === 'version') source.answers[0].version = 2
    await page.goto(`/parent/report?childId=${childId}`)
    await openReport(page)
    await openWeeklyActivity(page, '대표 답변 설명', explanation.missionTitle)
    const area = page.getByRole('region', { name: '대표 답변 설명', exact: true })
    await expect.poll(() => sourceControls.requests).toBeGreaterThan(0)
    await expect(area.locator('[data-report-evidence-state]')).toHaveAttribute('data-report-evidence-state', 'unavailable')
    await expect(area.locator('blockquote')).toHaveText(thinkingOriginal)
    await expect(area.getByText(explanation.text, { exact: true })).toBeVisible()
    await expect(area.getByRole('button', { name: /답변에서 근거 보기/ })).toHaveCount(0)
    await expect(area.locator('mark.report-answer-mark')).toHaveCount(0)
  })

for (const width of [1440, 390]) test(`주간 달력은 ${width}px에서 초기 표시·월 경계·주소·질문 기간을 월~일로 맞춘다`, async ({ page, context }, info) => {
  await page.setViewportSize({ width, height: 900 })
  const { calls } = await parentServer(context)
  await page.goto(`/parent/report?view=chat&childId=${childId}&from=2026-11-24&to=2026-11-30`)
  const trigger = page.getByRole('button', { name: /^질문 기간 변경/ })
  await expect(trigger).toHaveText('2026-11-23 ~ 2026-11-29')
  await expect(page).toHaveURL(/from=2026-11-23&to=2026-11-29/)
  await trigger.click()
  const calendar = page.getByRole('dialog', { name: '질문 기간 선택' })
  await expect(calendar.locator('.pd-calendar-grid > span')).toHaveText(['일', '월', '화', '수', '목', '금', '토'])
  await expect(calendar.getByLabel('시작 날짜', { exact: true })).toHaveValue('2026-11-23')
  await expect(calendar.getByLabel('종료 날짜', { exact: true })).toHaveValue('2026-11-29')
  await expect(calendar.locator('.pd-calendar-grid button[aria-pressed=true]')).toHaveCount(7)
  // 일요일이 다음 행에 놓여도 월요일~일요일 7일을 고른다.
  await expect(calendar.getByRole('button', { name: '2026-12-01', exact: true })).toHaveAttribute('data-outside-month', 'true')
  await expect(calendar.getByRole('button', { name: '2026-12-01', exact: true }).locator('.pd-calendar-month-marker')).toHaveText('12월')
  await calendar.getByRole('button', { name: '2026-12-01', exact: true }).click()
  await expect(calendar.getByLabel('시작 날짜', { exact: true })).toHaveValue('2026-11-30')
  await expect(calendar.getByLabel('종료 날짜', { exact: true })).toHaveValue('2026-12-06')
  await expect(calendar.locator('.pd-calendar-grid button[aria-pressed=true]')).toHaveCount(7)
  await page.screenshot({ path: info.outputPath(`weekly-calendar-${width}.png`) })
  await calendar.getByRole('button', { name: '취소', exact: true }).click()
  await expect(trigger).toHaveText('2026-11-23 ~ 2026-11-29')
  await trigger.click()
  await calendar.getByRole('button', { name: '2026-12-01', exact: true }).click()
  await calendar.getByRole('button', { name: '확인', exact: true }).click()
  await expect(trigger).toHaveText('2026-11-30 ~ 2026-12-06')
  await expect(page).toHaveURL(/from=2026-11-30&to=2026-12-06/)
  await page.reload()
  await expect(trigger).toHaveText('2026-11-30 ~ 2026-12-06')
  await trigger.click()
  await expect(calendar.locator('.pd-calendar-grid button[aria-pressed=true]')).toHaveCount(7)
  expect(await calendar.evaluate(el => el.getBoundingClientRect().right <= innerWidth)).toBe(true)
  await page.keyboard.press('Escape')
  await page.getByLabel('기록에 대한 질문', { exact: true }).fill('이번 주 활동은?')
  await page.getByRole('button', { name: '질문 보내기' }).click()
  await expect(page.locator('.pc-assistant-message > p')).toBeVisible()
  expect(calls.find(call => call.path === '/conversations' && call.method === 'POST')?.body).toEqual({ childId, from: '2026-11-30', to: '2026-12-06' })
})

test('주간 달력은 날짜 없는 첫 진입과 직접 입력·연도 경계를 처리한다', async ({ page, context }) => {
  await page.clock.setFixedTime(new Date('2026-12-01T01:00:00Z'))
  await parentServer(context)
  await page.goto(`/parent/report?view=chat&childId=${childId}`)
  const trigger = page.getByRole('button', { name: /^질문 기간 변경/ })
  await expect(trigger).toHaveText('2026-11-30 ~ 2026-12-06')
  await trigger.click()
  const calendar = page.getByRole('dialog', { name: '질문 기간 선택' })
  await calendar.getByLabel('시작 날짜', { exact: true }).fill('2027-01-01')
  await expect(calendar.getByLabel('시작 날짜', { exact: true })).toHaveValue('2026-12-28')
  await expect(calendar.getByLabel('종료 날짜', { exact: true })).toHaveValue('2027-01-03')
  await expect(calendar.locator('.pd-calendar-grid button[aria-pressed=true]')).toHaveCount(7)
  await calendar.getByLabel('시작 날짜', { exact: true }).fill('')
  await calendar.getByRole('button', { name: '확인', exact: true }).click()
  await expect(calendar.getByRole('status')).toHaveText('시작 날짜를 입력하세요.')
  await calendar.getByLabel('시작 날짜', { exact: true }).fill('2027-01-03')
  await calendar.getByRole('button', { name: '확인', exact: true }).click()
  await expect(trigger).toHaveText('2026-12-28 ~ 2027-01-03')
})

test('리포트 제목에서 완료된 일일 리포트 날짜를 고른다 @responsive', async ({ page, context }) => {
  const { report, controls } = await parentServer(context, 'WEEKLY')
  controls.extraReports.push({ ...report, reportId: 'daily-report', periodType: 'DAILY', period: { from: '2026-11-09', to: '2026-11-09' } })
  await page.goto(`/parent/report?childId=${childId}`)
  await openReport(page)
  const period = page.locator('.report-period-picker > summary')
  await expect(period).toHaveText('주간 리포트')
  await period.click()
  await page.getByRole('button', { name: '일일', exact: true }).click()
  await page.getByRole('button', { name: '2026-11-09', exact: true }).click()
  await expect(period).toHaveText('일일 리포트')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.goBack()
  await expect(period).toHaveText('주간 리포트')
})

test('일일·주간 리포트에서 돌아보기 난이도를 화면 문구로 표시한다 (#860)', async ({ page, context }) => {
  const { report, controls } = await parentServer(context, 'DAILY', true)
  const problem = report.problems![0]
  const reflection = { written: true, difficulty: 'NORMAL', text: '까닭을 한 문장 더 적었어요.' }
  problem.reflection = reflection
  report.problems!.push({ ...problem, missionId: 'legacy', attemptId: 'legacy', title: '이전 형식',
    reflection: { ...reflection, difficulty: 'UNKNOWN_LEVEL', text: '다시 생각했어요.' } })
  controls.extraReports.push({ ...report, reportId: 'weekly-report', periodType: 'WEEKLY',
    period: { from: '2026-11-09', to: '2026-11-15' }, problems: [],
    reflections: [{ ...reflection, attemptId: 'weekly-1' },
      { ...reflection, difficulty: '쉬웠어요', text: '이유가 떠올랐어요.', attemptId: 'weekly-2' }] })

  await page.goto(`/parent/report?childId=${childId}&view=reports&reportId=report-1`)
  await page.getByRole('button', { name: '전체 2개 보기', exact: true }).click()
  await page.locator('[data-daily-group]:enabled').click()
  await page.locator('[data-daily-problem-link="0"]').click()
  await expect(page.locator('article.report-answer-comparison').getByText('보통', { exact: true })).toBeVisible()
  await expect(page.getByText('까닭을 한 문장 더 적었어요.', { exact: true })).toBeVisible()
  await page.getByRole('navigation', { name: '문제 탐색 경로' }).getByRole('button').nth(1).click()
  await page.locator('[data-daily-problem-link="1"]').click()
  await expect(page.getByText('다시 생각했어요.', { exact: true })).toBeVisible()
  await expect(page.getByText(/NORMAL|UNKNOWN_LEVEL/)).toHaveCount(0)
  await page.getByRole('dialog', { name: '일일 리포트 전체 보기', exact: true }).getByRole('button', { name: '창 닫기', exact: true }).click()
  await page.locator('.report-period-picker > summary').click()
  await page.getByRole('button', { name: '주간', exact: true }).click()
  await page.getByRole('button', { name: '2026-11-09 ~ 2026-11-15', exact: true }).click()
  await openWeeklyActivity(page, '돌아보기 기록', '활동 1')
  await expect(page.getByText('보통', { exact: true })).toBeVisible()
  await expect(page.getByText('까닭을 한 문장 더 적었어요.', { exact: true })).toBeVisible()
  await chooseWeeklyActivity(page, '활동 2')
  await expect(page.getByText('쉬웠어요', { exact: true })).toBeVisible()
  await expect(page.getByText('이유가 떠올랐어요.', { exact: true })).toBeVisible()
  await expect(page.getByText(/NORMAL/)).toHaveCount(0)
})

test('상세 설명 구역과 개선 목록을 화면 폭에 맞춰 읽고 보완점이 없으면 생략한다 @responsive', async ({ page, context }, info) => {
  const { report } = await parentServer(context, 'WEEKLY')
  const content = { analysis: '나무가 그늘을 만든다는 구체적인 역할을 설명했어요.\n\n그늘에서 어떤 활동을 할 수 있는지 덧붙이면 생각을 더 자세히 전달할 수 있어요.',
    improvement_points: '그늘이 필요한 상황을 조금 더 풀어 볼 수 있어요.',
    next_steps: ['그늘에서 쉬었던 경험을 함께 이야기해 보세요.', '그 경험을 글의 이유와 연결하는 문장을 써 보세요.'] }
  report.explanations = { state: 'INCLUDED', items: [{ ...explanation, text: JSON.stringify(content) },
    { ...explanation, answerId: 'no-difficulty', attemptId: 'no-difficulty', missionTitle: '이유를 연결한 글', text: JSON.stringify({ ...content, improvement_points: null }) }] }
  await page.goto(`/parent/report?childId=${childId}`)
  await openReport(page)
  await openWeeklyActivity(page, '대표 답변 설명', explanation.missionTitle)
  const area = page.getByRole('region', { name: '대표 답변 설명', exact: true })
  const first = area.getByRole('article').first()
  await expect(first.getByRole('heading', { name: '상세 분석', exact: true })).toBeVisible()
  await expect(first.getByRole('heading', { name: '보완할 지점', exact: true })).toBeVisible()
  await expect(first.getByRole('heading', { name: '개선 방안', exact: true })).toBeVisible()
  await expect(first.getByRole('listitem')).toHaveText(content.next_steps)
  await expect(first.getByRole('list')).toHaveCSS('list-style-type', 'disc')
  await expect(first.locator('blockquote')).toBeVisible()
  await expect(first.locator('.report-explanation-section').first().locator('p')).toHaveCount(2)
  expect(parseFloat(await first.locator('.report-explanation-copy').first().evaluate(el => getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(16)
  await chooseWeeklyActivity(page, '이유를 연결한 글')
  await expect(area.getByRole('heading', { name: '보완할 지점', exact: true })).toHaveCount(0)
  await chooseWeeklyActivity(page, explanation.missionTitle)
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await first.scrollIntoViewIfNeeded()
    await expect(first.getByRole('heading', { name: '개선 방안', exact: true })).toBeVisible()
    expect(await first.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    await page.getByRole('dialog').locator('.report-reader-heading').scrollIntoViewIfNeeded()
    await page.screenshot({ path: info.outputPath(`explanation-reader-${width}.png`) })
  }
})

test('#479: 인용 없는 검증 설명은 요약 검증 실패와 독립적으로 표시한다', async ({ page, context }) => {
  const { report } = await parentServer(context, 'WEEKLY')
  report.explanations = { state: 'INCLUDED', items: [{ ...explanation, quote: null }] }
  report.verification = { numbersMatched: false, quotesMatched: false }
  await page.goto(`/parent/report?childId=${childId}`)
  await openReport(page)
  await openWeeklyActivity(page, '대표 답변 설명', explanation.missionTitle)
  const area = page.getByRole('region', { name: '대표 답변 설명', exact: true })
  await expect(area.getByRole('article')).toHaveCount(1)
  await expect(area.locator('blockquote')).toHaveText('나무는 그늘을 만들어 줍니다. 더운 날 그늘에서 쉬면 시원합니다. 그래서 나무를 보호해야 합니다.')
  await expect(area.getByText(explanation.text, { exact: true })).toBeVisible()
})

test('#481: 주간 대표 답변 설명 카드의 미션·유형·인용·설명을 표시한다', async ({ page, context }) => {
  const { report, children } = await parentServer(context, 'WEEKLY')
  children[0].grade = 5
  report.explanations = { state: 'INCLUDED', items: [explanation, { ...explanation, answerId: 'answer-two', attemptId: 'answer-two', thinkingType: 'CREATE', missionTitle: '새로운 나무집' }] }
  await page.goto(`/parent/report?childId=${childId}`)
  await openReport(page)
  await openWeeklyActivity(page, '대표 답변 설명', explanation.missionTitle)
  const area = page.getByRole('region', { name: '대표 답변 설명', exact: true })
  await expect(page.getByRole('list', { name: '활동 선택 목록', includeHidden: true }).getByRole('button', { includeHidden: true })).toHaveCount(2)
  await expect(area.getByRole('article')).toHaveCount(1)
  await expect(page.getByRole('dialog').locator('.report-reader-heading')).toContainText(explanation.missionTitle)
  await expect(area.getByRole('heading', { name: '대표 답변 설명', exact: true })).toBeVisible()
  await expect(page.getByRole('dialog').locator('.report-reader-heading')).toContainText('[분석하기]')
  await expect(area.getByRole('heading', { name: '학생 글 전체', exact: true })).toHaveCount(1)
  await expect(area.locator('blockquote').first()).toHaveText('나무는 그늘을 만들어 줍니다. 더운 날 그늘에서 쉬면 시원합니다. 그래서 나무를 보호해야 합니다.')
  await expect(area.getByText(explanation.text, { exact: true })).toHaveCount(1)
  await chooseWeeklyActivity(page, '새로운 나무집')
  await expect(page.getByRole('dialog').locator('.report-reader-heading')).toContainText('새로운 나무집')
  await capture(page, 'report-explanations')
})

for (const [state, notice] of [
  ['NOT_INCLUDED', '설명이 포함되지 않았습니다'], ['NO_TARGET', '해당하는 답변 기록이 없습니다'], [null, '설명 정보가 제공되지 않았습니다.'], [undefined, '설명 정보가 제공되지 않았습니다.'],
] as const) test(`#481: 설명 상태 ${String(state)}는 수치 리포트 실패와 구분한다`, async ({ page, context }, info) => {
  const { report } = await parentServer(context, 'WEEKLY', true)
  report.explanations = state == null ? state : { state, items: [] }
  await page.goto(`/parent/report?childId=${childId}`)
  await openReport(page)
  const area = page.getByRole('region', { name: '대표 답변 설명', exact: true })
  await expect(area.getByRole('note')).toContainText(notice)
  await expect(area.getByRole('article')).toHaveCount(0)
  await expect(page.getByRole('region', { name: '이번 주 주요 수치' }).getByText('답변 제출 시도 수', { exact: true })).toBeVisible()
  await expect(page.getByText('리포트 생성에 실패했습니다. 기록 없음과는 다릅니다.')).toHaveCount(0)
  if (state === 'NO_TARGET') for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await area.scrollIntoViewIfNeeded()
    await page.screenshot({ path: info.outputPath(`explanation-empty-${width}.png`) })
  }
})

for (const kind of ['FREE', 'DAILY', 'INVALID'] as const) test(`#481: ${kind} 응답에서는 설명 원문을 표시하지 않는다`, async ({ page, context }) => {
  const { report, entitlement } = await parentServer(context, kind === 'DAILY' ? 'DAILY' : 'WEEKLY')
  report.explanations = { state: 'INCLUDED', items: [explanation] }
  // 무료: 서버는 설명을 null로 보내고(api-spec 766행) entitlement로 프리미엄 안내를 고른다.
  if (kind === 'FREE') {
    Object.assign(entitlement, { status: 'FREE', conversationEnabled: false, narrativeEnabled: false })
    report.explanations = null as never
  }
  if (kind === 'INVALID') report.explanations.items = []
  await page.goto(`/parent/report?childId=${childId}`)
  await openReport(page)
  await expect(page.getByText(explanation.quote, { exact: true })).toHaveCount(0)
  await expect(page.getByText(explanation.text, { exact: true })).toHaveCount(0)
  const area = page.getByRole('region', { name: '대표 답변 설명', exact: true })
  if (kind === 'DAILY') await expect(area).toHaveCount(0)
  else if (kind === 'FREE') await expect(page.getByRole('region', { name: '프리미엄에서 더 볼 수 있어요' })).toBeVisible()
  else await expect(area.getByRole('note')).toContainText('확인하지 못했습니다.')
})

// #998 무료·프리미엄 비교: 상품은 공개 API GET /products, 이용권 변경 카드는 #plan-compare 한 곳에서 연다.
const compareProducts = [
  { id: 'free', code: 'FREE', name: '무료', price: 0, billingCycle: 'NONE', childLimit: 1, active: true, features: { memoryBook: false, sundayTheme: false, extraMissions: false }, limits: { dailyConversations: 0, dailyMemoryBooks: 3 } },
  { id: 'premium', code: 'PREMIUM', name: '프리미엄', price: 14900, billingCycle: 'MONTHLY', childLimit: 1, active: true, features: { memoryBook: true, sundayTheme: true, extraMissions: true }, limits: { dailyConversations: 30, dailyMemoryBooks: 3 } },
]
async function billingServer(context: BrowserContext) {
  await context.route('**/api/v1/products', route => route.fulfill({ json: { items: compareProducts } }))
  await context.route('**/api/v1/subscriptions', route => route.fulfill({ json: { items: [] } }))
  await context.route(/\/api\/v1\/payments\?/, route => route.fulfill({ json: { items: [], hasNext: false } }))
}
const compareHref = `/parent/billing?childId=${childId}#plan-compare`
async function expectComparison(page: Page) {
  const compare = page.locator('section#plan-compare')
  const heading = compare.getByRole('heading', { name: '이용권 변경', exact: true })
  const free = compare.getByRole('region', { name: '무료 이용권', exact: true })
  const premium = compare.getByRole('region', { name: '프리미엄 이용권', exact: true })
  await expect(compare).toHaveCount(1)
  await expect(heading).toBeVisible()
  await expect(compare.getByRole('region')).toHaveCount(2)
  await expect(free).toBeVisible()
  await expect(premium).toBeVisible()
  await expect(compare.getByRole('table')).toHaveCount(0)
  await expect(compare).toBeInViewport()
  // 붙어 있는 위쪽 머리글이 이용권 변경 제목을 가리지 않는다.
  await expect.poll(async () => {
    const title = await heading.boundingBox(), bar = await page.locator('.ws-parent-topbar').boundingBox()
    return !!title && !!bar && title.y >= bar.y + bar.height
  }).toBe(true)
  const freeRows = free.getByRole('listitem'), premiumRows = premium.getByRole('listitem')
  await expect(freeRows.filter({ hasText: '대표 답변 설명' })).toHaveCount(1)
  await expect(freeRows.filter({ hasText: '대표 답변 설명' })).toHaveAttribute('data-availability', 'unavailable')
  await expect(freeRows.filter({ hasText: '대표 답변 설명' })).toHaveAttribute('aria-label', '대표 답변 설명: 미포함')
  await expect(premiumRows.filter({ hasText: '대표 답변 설명' })).toHaveCount(1)
  await expect(premiumRows.filter({ hasText: '대표 답변 설명' })).not.toContainText('미포함')
  await expect(freeRows.filter({ hasText: '추억 그림책' })).toContainText('표지만 · 최근 4주')
  await expect(premiumRows.filter({ hasText: '추억 그림책' })).toContainText(`전체 보기 + 발급 하루 ${compareProducts[1].limits.dailyMemoryBooks}권`)
  await expect(freeRows.filter({ hasText: '기록에 물어보기' })).toHaveAttribute('data-availability', 'unavailable')
  await expect(freeRows.filter({ hasText: '기록에 물어보기' })).toHaveAttribute('aria-label', '기록에 물어보기: 미포함')
  await expect(premiumRows.filter({ hasText: '기록에 물어보기' })).toContainText(`하루 ${compareProducts[1].limits.dailyConversations}회`)
  await expect(freeRows.filter({ hasText: '주간 테마' })).toContainText('월~토')
  await expect(premiumRows.filter({ hasText: '주간 테마' })).toContainText('월~일')
  await expect(free.locator('.premium-price')).toContainText(`${compareProducts[0].price.toLocaleString('ko-KR')}원`)
  await expect(premium.locator('.premium-price')).toContainText(`${compareProducts[1].price.toLocaleString('ko-KR')}원`)
  await expect(premium.locator('.premium-price')).toContainText('/ 1개월')
  await expect(compare.getByRole('link', { name: '예시 그림책 보기(PDF)', exact: false })).toBeVisible()
  await expect(page.getByText(/AI 관찰|생각 노트/)).toHaveCount(0)
  expect(await compare.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
}

test('#998: 무료 주간 리포트는 프리미엄 칸 제목·한 줄 설명만 보이고 이용권 변경 카드로 간다', async ({ page, context }) => {
  const { report, entitlement, calls } = await parentServer(context, 'WEEKLY', true)
  Object.assign(entitlement, { status: 'FREE', conversationEnabled: false, narrativeEnabled: false })
  report.explanations = null as never
  await billingServer(context)
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto(`/parent/report?childId=${childId}`)
    await openReport(page)
    const preview = page.getByRole('region', { name: '프리미엄에서 더 볼 수 있어요', exact: true })
    await expect(preview.getByText('한 주의 기록', { exact: true })).toBeVisible()
    await expect(preview.getByText('이번 주 저녁 질문', { exact: true })).toBeVisible()
    await expect(page.locator('.report-narrative-text')).toHaveCount(0)
    await expect(preview.getByText('대표 답변 설명', { exact: true })).toBeVisible()
    await expect(preview.getByRole('link')).toHaveCount(4)
    for (const link of await preview.getByRole('link').all()) await expect(link).toHaveAttribute('href', compareHref)
    expect(await preview.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    if (width === 390) await preview.screenshot({ path: 'test-results/parent-navigation/report-premium-preview-390.png' })
    await preview.getByRole('link', { name: '무료와 프리미엄 비교 보기', exact: true }).click()
    await expect(page).toHaveURL(new RegExp(`/parent/billing\\?childId=${childId}#plan-compare$`))
    await expectComparison(page)
  }
  // 미리보기는 내용을 요청하지 않는다: 리포트 본문 외 근거·원문 조회가 없다.
  expect(calls.filter(call => call.path.includes('/evidence'))).toEqual([])
})

for (const kind of ['PREMIUM', 'DAILY'] as const) test(`#998: ${kind} 리포트에는 프리미엄 칸 미리보기를 두지 않는다`, async ({ page, context }) => {
  const { entitlement } = await parentServer(context, kind === 'DAILY' ? 'DAILY' : 'WEEKLY', true)
  if (kind !== 'PREMIUM') Object.assign(entitlement, { status: 'FREE', conversationEnabled: false, narrativeEnabled: false })
  await page.goto(`/parent/report?childId=${childId}`)
  await openReport(page)
  await expect(page.getByRole('region', { name: kind === 'DAILY' ? '일일 학습 요약' : '이번 주 주요 수치', exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: '프리미엄에서 더 볼 수 있어요' })).toHaveCount(0)
  await expect(page.locator(`a[href="${compareHref}"]`)).toHaveCount(0)
  if (kind !== 'DAILY') {
    await page.getByRole('button', { name: /학습 수치 전체 보기 2\s*항목/ }).click()
    const dialog = page.getByRole('dialog', { name: '주간 리포트 전체 보기', exact: true })
    await expect(dialog.getByRole('heading', { name: '학습 수치', exact: true })).toBeVisible()
    await expect(dialog.getByText('답변 제출 시도 수', { exact: true })).toBeVisible()
    await expect(dialog.getByText('다른 활동', { exact: true })).toBeVisible()
  }
})

test('#998: 이용권·결제 #plan-compare 주소로 들어오면 이용권 변경 카드를 연다', async ({ page, context }) => {
  await parentServer(context)
  await billingServer(context)
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 900 })
    // 같은 해시 주소로 다시 goto하면 페이지가 새로 열리지 않고 창 크기만 바뀐다(CI browser-prod 실패). 너비마다 새로 연다.
    await page.goto('about:blank')
    await page.goto(compareHref)
    await expectComparison(page)
    await page.screenshot({ path: `test-results/parent-navigation/plan-compare-${width}.png` })
  }
})

for (const mode of ['unavailable', 'version', 'failure'] as const) test(`원문 전체는 ${mode} 상태에서 발췌문으로 대체하지 않는다`, async ({ page, context }) => {
  const { report, controls } = await parentServer(context, 'WEEKLY')
  report.explanations = { state: 'INCLUDED', items: [explanation] }
  if (mode === 'unavailable') controls.evidenceAvailable = false
  if (mode === 'version') controls.originalVersion = 99
  if (mode === 'failure') await context.route('**/reports/report-1/evidence/explanation-original', route => route.fulfill({ status: 503, json: { code: 'UNAVAILABLE', title: '원문 조회 실패' } }))
  await page.goto(`/parent/report?childId=${childId}`)
  await openReport(page)
  await openWeeklyActivity(page, '대표 답변 설명', explanation.missionTitle)
  const area = page.getByRole('region', { name: '대표 답변 설명', exact: true })
  await expect(area.getByText('이 설명에 연결된 원문 전체를 확인할 수 없습니다.')).toBeVisible()
  await expect(area.locator('blockquote')).toHaveCount(0)
  await expect(area.getByText(explanation.text, { exact: true })).toBeVisible()
})

test('Google 이메일 아이디를 계정 관리에 표시한다 (#683)', async ({ page, context }) => {
  await parentServer(context)
  await page.goto(`/parent/settings?childId=${childId}&section=account`)
  const card = page.getByRole('region', { name: '로그인 아이디', exact: true })
  await expect(card.getByText('parent@example.test', { exact: true })).toBeVisible()
  await expect(card.getByText('Google 계정으로 로그인합니다. 아이디는 Google 이메일입니다.')).toBeVisible()
})
