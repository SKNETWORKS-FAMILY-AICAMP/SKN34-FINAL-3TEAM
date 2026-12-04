import { test, expect } from '@playwright/test'

const childId = 'demo-seoyun'
const eveningQuestion = '오늘 친구와 생각이 달랐던 순간이 있었니?'

test('weekly report reader hides the internal summary source and shows a plain evening question heading @responsive', async ({ page }, info) => {
  await page.goto('/login')
  await page.getByRole('button', { name: '시연 계정으로 로그인', exact: true }).click()
  await expect(page).toHaveURL(/\/parent\/journal/)
  await page.evaluate(async ({ childId, eveningQuestion }) => {
    const { reports, makeWeekly } = await import('/src/mocks/fixtures/parent.ts' as string)
    const { fixtureStore } = await import('/src/mocks/fixtures/student.ts' as string)
    const child = fixtureStore.snapshot().children.find((item: { id: string }) => item.id === childId)
    if (!child) throw new Error('The demo child was not initialized')
    const weekly = {
      ...makeWeekly(child, { from: '2026-11-23', to: '2026-11-29' }),
      reportId: 'issue1236-weekly', state: 'OK',
      narrative: { text: '이번 주에는 까닭을 덧붙여 생각을 설명했어요.', source: 'LLM', modelExplanation: null },
      eveningQuestion,
    }
    reports.set(weekly.reportId, [weekly])
    history.pushState(null, '', `/parent/report?childId=${childId}&reportId=${weekly.reportId}`)
    window.dispatchEvent(new PopStateEvent('popstate'))
  }, { childId, eveningQuestion })
  const detail = page.getByRole('region', { name: '리포트 내용', exact: true })
  await detail.getByRole('button', { name: '한 주의 기록 읽기', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '주간 리포트 전체 보기', exact: true })
  await expect(dialog.locator('.weekly-narrative-reader')).toBeVisible()
  await page.screenshot({ path: info.outputPath('weekly-report-reader.png'), fullPage: true })
  await expect(dialog.getByRole('heading', { name: '이번 주 저녁 질문', exact: true })).toBeVisible()
  await expect(dialog.getByText(eveningQuestion, { exact: true })).toBeVisible()
  await expect(dialog).not.toContainText('요약 출처')
  await expect(dialog).not.toContainText('LLM')
  await expect(dialog).not.toContainText('[')
})
