import { test, expect, type Locator, type Page } from '@playwright/test'

const childId = 'demo-seoyun'
const ids = {
  failed: 'issue1181-failed', completed: 'issue1181-completed',
  running: 'issue1181-running', queued: 'issue1181-queued', daily: 'issue1181-daily',
  latest: 'issue1181-latest-revision',
}
const completedText = '이전 주에 완료된 리포트의 고유한 기록입니다.'

async function navigate(page: Page, path: string) {
  // Keep the in-memory MSW fixture while exercising the application's router.
  await page.evaluate(path => {
    history.pushState(null, '', path)
    window.dispatchEvent(new PopStateEvent('popstate'))
  }, path)
}

async function prepare(page: Page, options: { omitFailedFromList?: boolean; notification?: boolean; latestRevision?: boolean } = {}) {
  const requests: URL[] = []
  page.on('request', request => {
    if (request.url().includes('/api/v1/') && request.method() === 'GET') requests.push(new URL(request.url()))
  })
  await page.goto('/login')
  await page.getByRole('button', { name: '시연 계정으로 로그인', exact: true }).click()
  await expect(page).toHaveURL(/\/parent\/journal/)
  await page.evaluate(async ({ childId, ids, completedText, options }) => {
    const { reports, makeWeekly, makeDaily } = await import('/src/mocks/fixtures/parent.ts' as string)
    const { fixtureStore } = await import('/src/mocks/fixtures/student.ts' as string)
    const child = fixtureStore.snapshot().children.find((item: { id: string }) => item.id === childId)
    if (!child) throw new Error('The demo child was not initialized')
    const completed = {
      ...makeWeekly(child, { from: '2026-11-16', to: '2026-11-22' }),
      reportId: ids.completed, status: 'COMPLETED',
      narrative: { text: completedText, source: 'TEMPLATE', modelExplanation: null },
    }
    const failed = {
      ...makeWeekly(child, { from: '2026-11-23', to: '2026-11-29' }),
      reportId: ids.failed, status: 'FAILED',
    }
    const running = { ...makeDaily(child, '2026-11-28'), reportId: ids.running, status: 'RUNNING' }
    const queued = { ...makeDaily(child, '2026-11-27'), reportId: ids.queued, status: 'QUEUED' }
    const daily = { ...makeDaily(child, '2026-11-26'), reportId: ids.daily, status: 'COMPLETED', state: 'OK' }
    daily.problems = ['CORRECT', 'PARTIAL', 'RETHINK', 'HELD'].map((judgment, index) => ({
      missionId: `verdict-${index}`, attemptId: `verdict-attempt-${index}`,
      title: `판정 확인 활동 ${index + 1}`, context: 'EXTRA', judgment,
      theme: null, followups: [], elements: [], reflection: null, quotes: [],
      finalAnswer: `아이의 답변 ${index + 1}`,
    }))
    for (const report of [completed, failed, running, queued, daily]) reports.set(report.reportId, [report])
    if (options.latestRevision) reports.set(ids.latest, [{
      ...failed, reportId: ids.latest, status: 'COMPLETED', revision: 2,
      revisions: [{ revision: 2, generatedAt: '2026-11-30T01:00:00Z' }],
      narrative: { text: '재생성 완료된 최신 리포트입니다.', source: 'TEMPLATE', modelExplanation: null },
      metrics: [{ ...completed.metrics[0], itemId: 'issue1181-latest-only-metric',
        label: '답을 남긴 활동', state: 'OK', numerator: 1, denominator: 1, count: 1 }],
    }])

    // Retain the real mock endpoint's status filtering. Limit the visible list
    // to this test's rows, and optionally simulate an ID outside the list page.
    const originalFetch = window.fetch.bind(window)
    window.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input), location.href)
      const response = await originalFetch(input, init)
      if (url.pathname === `/api/v1/children/${childId}/reports` && response.ok) {
        const data = await response.json()
        data.items = data.items.filter((item: { reportId: string }) => item.reportId.startsWith('issue1181-')
          && (!options.omitFailedFromList || item.reportId !== ids.failed)
          && (!options.latestRevision || item.reportId !== ids.latest))
        return new Response(JSON.stringify(data), { status: response.status, headers: response.headers })
      }
      if (options.latestRevision && url.pathname === `/api/v1/reports/${ids.failed}` && response.ok) {
        // The list still contains A. The server resolves A without a pinned
        // revision to completed B, whose evidence and download IDs must be used.
        return new Response(JSON.stringify(reports.get(ids.latest)!.at(-1)), { status: 200, headers: response.headers })
      }
      if (options.notification && url.pathname === '/api/v1/notifications' && response.ok) {
        return new Response(JSON.stringify({ items: [{
          id: 'issue1181-notification', childId, type: 'REPORT_FAILED',
          title: '주간 리포트 생성에 실패했습니다', readAt: null, createdAt: '2026-11-29T15:00:00Z',
          link: `/parent/report?childId=${childId}&reportId=${ids.failed}`,
        }], page: 0, size: 20, hasNext: false }), { status: 200, headers: response.headers })
      }
      return response
    }
  }, { childId, ids, completedText, options })
  return requests
}

async function expectUnavailable(detail: Locator, state: string) {
  await expect(detail.getByRole('heading', { name: state, exact: true })).toBeVisible()
  await expect(detail.getByRole('button', { name: '리포트 다운로드', exact: true })).toHaveCount(0)
  await expect(detail.getByRole('button', { name: '리포트 전체 보기', exact: true })).toHaveCount(0)
  await expect(detail.getByRole('button', { name: '이 리포트로 질문하기', exact: true })).toHaveCount(0)
  await expect(detail.locator('.report-body')).toHaveCount(0)
  await expect(detail).not.toContainText(completedText)
  await expect(detail).not.toContainText('이 기간에 볼 수 있는 리포트가 없습니다.')
}

test('requests all report statuses and shows the newest failed period instead of an older completed report @responsive', async ({ page }, info) => {
  const requests = await prepare(page)
  await navigate(page, `/parent/report?childId=${childId}`)
  await expect.poll(() => requests.filter(url => url.pathname === `/api/v1/children/${childId}/reports`).length).toBeGreaterThan(0)
  const lists = requests.filter(url => url.pathname === `/api/v1/children/${childId}/reports`)
  expect(lists.every(url => !url.searchParams.has('status'))).toBe(true)
  const detail = page.getByRole('region', { name: '리포트 내용', exact: true })
  await expectUnavailable(detail, '생성 실패')
  await expect(detail.locator('.report-period-heading > p')).toHaveText('2026-11-23 ~ 2026-11-29')
  await page.screenshot({ path: info.outputPath('failed-report-state.png'), fullPage: true })
})

test('date picker keeps failed and completed periods selectable without reusing completed content @responsive', async ({ page }, info) => {
  await prepare(page)
  await navigate(page, `/parent/report?childId=${childId}&reportId=${ids.failed}`)
  const detail = page.getByRole('region', { name: '리포트 내용', exact: true })
  await expectUnavailable(detail, '생성 실패')
  const picker = detail.locator('.report-period-picker > summary')
  await picker.click()
  const dates = detail.getByRole('list', { name: '리포트 일자' })
  await expect(dates.getByRole('button', { name: '2026-11-23 ~ 2026-11-29 · 생성 실패', exact: true })).toBeVisible()
  await page.screenshot({ path: info.outputPath('mixed-report-date-picker.png') })
  await dates.getByRole('button', { name: '2026-11-16 ~ 2026-11-22', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`reportId=${ids.completed}`))
  await expect(detail.locator('.report-narrative-text')).toHaveText(completedText)
  await expect(detail.getByRole('button', { name: '리포트 다운로드', exact: true })).toBeEnabled()
  await expect(detail.getByRole('button', { name: '리포트 전체 보기', exact: true })).toBeEnabled()
  await picker.click()
  await dates.getByRole('button', { name: '2026-11-23 ~ 2026-11-29 · 생성 실패', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`reportId=${ids.failed}`))
  await expectUnavailable(detail, '생성 실패')
})

test('an explicit failed report outside the list is fetched by its exact ID @responsive', async ({ page }) => {
  const requests = await prepare(page, { omitFailedFromList: true })
  await navigate(page, `/parent/report?childId=${childId}&reportId=${ids.failed}`)
  const detail = page.getByRole('region', { name: '리포트 내용', exact: true })
  await expectUnavailable(detail, '생성 실패')
  expect(requests.some(url => url.pathname === `/api/v1/reports/${ids.failed}`)).toBe(true)
  expect(requests.some(url => url.pathname === `/api/v1/reports/${ids.completed}`)).toBe(false)
  await expect(detail.locator('.report-period-heading > p')).toHaveText('2026-11-23 ~ 2026-11-29')
})

test('an unknown explicit report ID shows an error and requires a deliberate return to the list @responsive', async ({ page }) => {
  const requests = await prepare(page)
  await navigate(page, `/parent/report?childId=${childId}&reportId=issue1181-unknown`)
  await expect(page.getByRole('button', { name: '리포트 목록 보기', exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: '리포트 내용', exact: true })).toHaveCount(0)
  await expect(page.getByText(completedText, { exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '리포트 다운로드', exact: true })).toHaveCount(0)
  expect(requests.some(url => url.pathname === '/api/v1/reports/issue1181-unknown')).toBe(true)
  expect(requests.some(url => url.pathname === `/api/v1/reports/${ids.completed}`)).toBe(false)
  await expect(page).toHaveURL(/reportId=issue1181-unknown/)
  await page.getByRole('button', { name: '리포트 목록 보기', exact: true }).click()
  expect(new URL(page.url()).searchParams.has('reportId')).toBe(false)
  await expectUnavailable(page.getByRole('region', { name: '리포트 내용', exact: true }), '생성 실패')
})

test('running and queued daily reports retain distinct states and poll until completed @responsive', async ({ page }) => {
  await prepare(page)
  await navigate(page, `/parent/report?childId=${childId}&reportId=${ids.failed}`)
  const detail = page.getByRole('region', { name: '리포트 내용', exact: true })
  await expectUnavailable(detail, '생성 실패')
  for (const [id, date, state] of [[ids.running, '2026-11-28', '생성 중'], [ids.queued, '2026-11-27', '생성 대기']]) {
    await detail.locator('.report-period-picker > summary').click()
    await detail.getByRole('button', { name: '일일', exact: true }).click()
    await detail.getByRole('list', { name: '리포트 일자' }).getByRole('button', { name: `${date} · ${state}`, exact: true }).click()
    await expectUnavailable(detail, state)
    await expect(page).toHaveURL(new RegExp(`reportId=${id}`))
    await page.evaluate(async id => {
      const { reports } = await import('/src/mocks/fixtures/parent.ts' as string)
      reports.get(id)!.at(-1)!.status = 'COMPLETED'
    }, id)
    await expect(detail.getByRole('button', { name: '리포트 다운로드', exact: true })).toBeEnabled()
    await expect(detail.getByRole('heading', { name: state, exact: true })).toHaveCount(0)
  }
})

test('a notification link opens its failed report even when the list omits that report @responsive', async ({ page }) => {
  await prepare(page, { omitFailedFromList: true, notification: true })
  await navigate(page, `/parent/notifications?childId=${childId}`)
  const notification = page.locator('.notification-item').filter({ hasText: '주간 리포트 생성에 실패했습니다' })
  await notification.getByRole('link', { name: '관련 내용 열기', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/parent/report\\?childId=${childId}&reportId=${ids.failed}`))
  await expectUnavailable(page.getByRole('region', { name: '리포트 내용', exact: true }), '생성 실패')
})

test('daily summary, activity badges and detail use the canonical PDF judgment labels @responsive', async ({ page }) => {
  await prepare(page)
  await navigate(page, `/parent/report?childId=${childId}&reportId=${ids.daily}`)
  const summary = page.getByLabel('일일 리포트 요약', { exact: true })
  const labels = ['확인', '일부 확인', '다시 생각하기', '판정 보류']
  await expect(summary.locator('.daily-judgments dt')).toHaveText(labels)
  await expect(summary.locator('.daily-activities .daily-badge')).toHaveText(labels)
  for (const [index, label] of labels.entries()) {
    await summary.getByRole('region', { name: '오늘 푼 활동', exact: true }).getByRole('button', { name: new RegExp(`판정 확인 활동 ${index + 1}`) }).click()
    const dialog = page.getByRole('dialog', { name: '일일 리포트 전체 보기', exact: true })
    await expect(dialog.locator('.report-reader-verdict')).toHaveText(label)
    await dialog.getByRole('button', { name: '창 닫기', exact: true }).click()
  }
})

test('a stale failed list row that resolves to a newer revision uses the returned report ID for evidence and download @responsive', async ({ page }) => {
  const requests = await prepare(page, { latestRevision: true })
  await page.route('**/api/v1/mock-report-files/**', route => route.fulfill({
    contentType: 'application/pdf', headers: { 'Content-Disposition': 'attachment; filename="report.pdf"' },
    body: '%PDF-1.4\n%%EOF',
  }))
  await navigate(page, `/parent/report?childId=${childId}&reportId=${ids.failed}`)
  const detail = page.getByRole('region', { name: '리포트 내용', exact: true })
  await expect(detail.locator('.report-narrative-text')).toHaveText('재생성 완료된 최신 리포트입니다.')
  await expect(page).toHaveURL(new RegExp(`reportId=${ids.failed}`))
  expect(requests.some(url => url.pathname === `/api/v1/reports/${ids.failed}`)).toBe(true)
  const evidencePath = `/api/v1/reports/${ids.latest}/evidence/issue1181-latest-only-metric`
  const evidenceResponse = page.waitForResponse(response => new URL(response.url()).pathname === evidencePath)
  await detail.getByRole('button', { name: '답을 남긴 활동 내용 보기', exact: true }).click()
  await expect.poll(() => [...new Set(requests.filter(url => url.pathname.includes('/evidence/')).map(url => url.pathname))]).toEqual([evidencePath])
  expect((await evidenceResponse).status()).toBe(200)
  await page.getByRole('dialog', { name: '리포트 항목 내용', exact: true }).getByRole('button', { name: '창 닫기', exact: true }).click()
  const downloadPath = `/api/v1/reports/${ids.latest}/download`
  const downloadResponse = page.waitForResponse(response => new URL(response.url()).pathname === downloadPath)
  await detail.getByRole('button', { name: '리포트 다운로드', exact: true }).click()
  await expect.poll(() => [...new Set(requests.filter(url => url.pathname.endsWith('/download')).map(url => url.pathname))]).toEqual([downloadPath])
  expect((await downloadResponse).status()).toBe(200)
})
