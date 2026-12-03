import { test, expect, type Page } from '@playwright/test'

const childId = 'demo-seoyun'
const activityTitle = '돌아보기 표현 확인 활동'
const narrative = '첫 번째 활동에서 생각을 자세히 적었어요. 두 번째 활동에서는 까닭을 연결했어요. 아이는 “왜 함께 해야 할까요? 서로 도울 수 있기 때문이에요.”라는 말을 덧붙여 협력의 의미를 설명했어요.'
type ReflectionCase = { written: boolean; difficulty: string | null; text?: string | null }

async function navigate(page: Page, reportId: string) {
  await page.evaluate(path => {
    history.pushState(null, '', path)
    window.dispatchEvent(new PopStateEvent('popstate'))
  }, `/parent/report?childId=${childId}&reportId=${reportId}`)
  const detail = page.getByRole('region', { name: '리포트 내용', exact: true })
  await expect(detail.locator('.report-body').first()).toBeVisible()
  return detail
}

async function prepare(page: Page, reflection: ReflectionCase = { written: true, difficulty: 'NORMAL', text: '' }) {
  await page.goto('/login')
  await page.getByRole('button', { name: '시연 계정으로 로그인', exact: true }).click()
  await expect(page).toHaveURL(/\/parent\/journal/)
  await page.evaluate(async ({ childId, activityTitle, narrative, reflection }) => {
    const { reports, makeWeekly, makeDaily } = await import('/src/mocks/fixtures/parent.ts' as string)
    const { fixtureStore } = await import('/src/mocks/fixtures/student.ts' as string)
    const child = fixtureStore.snapshot().children.find((item: { id: string }) => item.id === childId)
    if (!child) throw new Error('The demo child was not initialized')
    const attemptId = 'issue1201-attempt'
    const daily = {
      ...makeDaily(child, '2026-11-24'), reportId: 'issue1201-daily', state: 'OK',
      problems: [{ missionId: 'issue1201-mission', attemptId, title: activityTitle,
        context: 'EXTRA', theme: null, judgment: 'CORRECT', followups: [],
        finalAnswer: '친구의 생각을 듣고 이유를 비교했어요.', elements: [], quotes: [], reflection }],
      thinkingTypes: [], changes: [], reflections: [], quotes: [], themeSummary: null,
    }
    const weekly = {
      ...makeWeekly(child, { from: '2026-11-23', to: '2026-11-29' }),
      reportId: 'issue1201-weekly', state: 'OK',
      narrative: { text: narrative, source: 'TEMPLATE', modelExplanation: null },
      thinkingTypes: [{ type: 'REFLECT', state: 'OK', missions: [{ attemptId, title: activityTitle }] }],
      reflections: [{ attemptId, ...reflection }], changes: [], quotes: [],
      explanations: { state: 'NO_TARGET', items: [] }, themeSummary: null,
    }
    const legacy = { ...daily, reportId: 'issue1201-legacy', state: 'NO_RECORD', metrics: [], problems: undefined }
    const weeklyEmpty = { ...weekly, reportId: 'issue1201-weekly-empty', state: 'NO_RECORD',
      narrative: null, thinkingTypes: [], reflections: [], metrics: [] }
    const weeklyMissingReflection = { ...weekly, reportId: 'issue1201-weekly-missing-reflection', reflections: [] }
    for (const report of [daily, weekly, legacy, weeklyEmpty, weeklyMissingReflection]) reports.set(report.reportId, [report])
  }, { childId, activityTitle, narrative, reflection })
}

test('quoted question in a three-sentence weekly preview keeps the final sentence @responsive', async ({ page }, info) => {
  await prepare(page)
  const detail = await navigate(page, 'issue1201-weekly')
  await expect(detail.locator('.report-narrative-text')).toHaveText(narrative)
  await expect(detail.locator('.report-narrative-text')).toContainText('협력의 의미를 설명했어요.')
  await detail.getByRole('button', { name: '한 주의 기록 읽기', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '주간 리포트 전체 보기', exact: true })
  await expect(dialog.locator('.weekly-narrative-reader > p')).toHaveText(narrative)
  await page.screenshot({ path: info.outputPath('p5-complete-weekly-narrative.png') })
})

const reflectionCases: { name: string; value: ReflectionCase; copy: string; difficulty: string | null }[] = [
  { name: 'written with an empty string', value: { written: true, difficulty: 'NORMAL', text: '' }, copy: '달라진 점 미작성', difficulty: '보통' },
  { name: 'written with only whitespace', value: { written: true, difficulty: 'HARD', text: ' \n\t ' }, copy: '달라진 점 미작성', difficulty: '어려웠어요' },
  { name: 'written with null text', value: { written: true, difficulty: null, text: null }, copy: '달라진 점 미작성', difficulty: '난이도 미응답' },
  { name: 'written with omitted text', value: { written: true, difficulty: 'UNKNOWN_LEVEL' }, copy: '달라진 점 미작성', difficulty: '난이도 미응답' },
  { name: 'not written', value: { written: false, difficulty: 'EASY', text: '미작성 기록에 남은 값' }, copy: '돌아보기 미작성', difficulty: null },
  { name: 'written with actual text', value: { written: true, difficulty: 'EASY', text: '  서로의 생각을 듣고\n까닭을 다시 비교했어요.  ' }, copy: '서로의 생각을 듣고 까닭을 다시 비교했어요.', difficulty: '쉬웠어요' },
]

for (const sample of reflectionCases) {
  test(`daily and weekly reflection agree when ${sample.name} @responsive`, async ({ page }) => {
    await prepare(page, sample.value)
    const daily = await navigate(page, 'issue1201-daily')
    await daily.getByRole('button', { name: new RegExp(activityTitle) }).click()
    const dailyDialog = page.getByRole('dialog', { name: '일일 리포트 전체 보기', exact: true })
    const dailyReflection = dailyDialog.getByRole('heading', { name: '돌아보기', exact: true }).locator('..')
    await expect(dailyReflection.getByText(sample.copy, { exact: true })).toBeVisible()
    if (sample.difficulty) await expect(dailyReflection.getByText(sample.difficulty, { exact: true })).toBeVisible()
    else await expect(dailyReflection.locator('[data-difficulty]')).toHaveCount(0)
    const dailyCopy = await dailyReflection.locator('p').allTextContents()
    await dailyDialog.getByRole('button', { name: '창 닫기', exact: true }).click()

    const weekly = await navigate(page, 'issue1201-weekly')
    await weekly.getByRole('button', { name: '돌아보기 기록 1개', exact: true }).click()
    const weeklyDialog = page.getByRole('dialog', { name: '주간 리포트 전체 보기', exact: true })
    await weeklyDialog.getByRole('button', { name: new RegExp(activityTitle) }).click()
    const weeklyReflection = weeklyDialog.getByRole('heading', { name: '[돌아보기]', exact: true }).locator('..')
    await expect(weeklyReflection.getByText(sample.copy, { exact: true })).toBeVisible()
    if (sample.difficulty) await expect(weeklyReflection.getByText(sample.difficulty, { exact: true })).toBeVisible()
    else await expect(weeklyReflection.locator('[data-difficulty]')).toHaveCount(0)
    expect(await weeklyReflection.locator('p').allTextContents()).toEqual(dailyCopy)
    if (sample.name === 'written with actual text') expect(dailyCopy).toEqual([sample.value.text])
  })
}

test('legacy daily reports with unavailable counts keep their state notice @responsive', async ({ page }) => {
  await prepare(page)
  const detail = await navigate(page, 'issue1201-legacy')
  await expect(detail.getByText('아직 기록이 없습니다.', { exact: true })).toBeVisible()
  await expect(detail.getByText('이날은 완료한 활동이 없어요.', { exact: true })).toHaveCount(0)
  await expect(detail.getByRole('region', { name: '오늘 완료한 활동', exact: true })).toContainText('확인할 수 없음')
  await expect(detail).toContainText('이 리포트에는 문제별 상세 기록이 없어 추가 요약을 표시할 수 없어요.')
})

test('weekly no-record notices and missing reflection records remain distinct @responsive', async ({ page }) => {
  await prepare(page)
  const empty = await navigate(page, 'issue1201-weekly-empty')
  await expect(empty.getByText('아직 기록이 없습니다.', { exact: true })).toBeVisible()
  const weekly = await navigate(page, 'issue1201-weekly-missing-reflection')
  await weekly.getByRole('button', { name: '리포트 전체 보기', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '주간 리포트 전체 보기', exact: true })
  await dialog.getByRole('button', { name: '돌아보기 1개', exact: true }).click()
  await dialog.getByRole('button', { name: new RegExp(activityTitle) }).click()
  await expect(dialog).toContainText('이 활동의 돌아보기가 리포트에 포함되지 않았습니다.')
  await expect(dialog.getByText('돌아보기 미작성', { exact: true })).toHaveCount(0)
})
