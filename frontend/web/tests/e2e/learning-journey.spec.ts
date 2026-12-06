import { openCompletedReport } from './support/reports.ts'
import { expect, test, type BrowserContext } from '@playwright/test'
import { newParent, useGoogleIdentity, type GoogleIdentity } from './support/google.ts'
import { onboardParent, parentGuide } from './support/onboarding.ts'
import { queueWeeklyReport } from './support/db.ts'
import { expectJournalDone, loginStudent, solveNarrative, startExtraMission } from './support/student.ts'

const mission = '쉬는 시간을 늘린다면?' // backend/learning-service/db/seed/demo_missions.sql 2번 (초3·NARRATIVE)

test.describe.serial('학생 미션 → 학부모 대시보드·리포트', () => {
  let parent: GoogleIdentity, nickname: string, studentContext: BrowserContext | undefined
  test.afterEach(async () => { await studentContext?.close(); studentContext = undefined })
  test.beforeAll(() => {
    parent = newParent('journey')
    nickname = `학생${Date.now().toString(36)}`
  })

  // 학생 토큰은 메모리에만 있으므로 학생 단계에서는 page.goto·새로고침 없이 화면 안에서만 이동한다.
  test('학생 미션 제출 → 피드백 → 돌아보기 완료 → 답 공개',async ({ context, page: parentPage, browser }) => {
    await useGoogleIdentity(context, parent)
    await onboardParent(parentPage, nickname)
    // #548: students enter through a registered device and PIN, not a parent-page button.
    const student = await loginStudent(browser, parentPage, nickname, '학습 여정 E2E')
    studentContext = student.context
    const page = student.page

    // 미션 고르기는 추가 문제(EXTRA)라 무료는 프리미엄 전용이지만, E2E 무료 상품은 시드에서 명시적으로 켰다(seed/core.sql, #506)
    await startExtraMission(page, mission)
    await solveNarrative(page, '저는 찬성이에요. 쉬는 시간이 길면 친구들과 더 오래 놀 수 있기 때문이에요.')
    // #648: 완료 기록은 내 공책 한 줄의 '마무리' 상태로 확인한다(옛 기록 카드 "국어 · 제목 … 완료" 대신)
    await expectJournalDone(page, mission)
    // 답변 원문은 자녀 등록 때 법정대리인 동의(GUARDIAN 1.2)로 학부모에게 보인다(#1064). 학생 설정은 바꾸지 않는다.
  })

  // 학생 기기와 별개인 새 보호자 컨텍스트에서 로그인해 기록을 확인한다.
  test('학부모 대시보드 → 주간 리포트', async ({ context, page }) => {
    await useGoogleIdentity(context, parent)
    await page.goto('/login')
    await page.getByRole('link', { name: 'Google 계정으로 계속하기' }).click()
    await page.waitForURL('**/parent/journal**')
    await expect(page.getByRole('heading', { name: `${nickname}의 학습 현황`, exact: true })).toBeVisible()
    // A new browser context receives the first-visit guide even for an existing parent.
    await parentGuide(page).getByRole('button', { name: '안내 종료', exact: true }).click()
    await expect(parentGuide(page)).toHaveCount(0)
    await page.getByRole('button', { name: '생각 활동 전체 보기', exact: true }).click()
    const row=page.getByRole('row').filter({hasText:mission})
    await expect(row.getByRole('button',{name:'원문 보기 ↗'})).toBeVisible()
    await page.getByRole('dialog').getByRole('button',{name:/닫기$/}).click()

    const [from, to] = queueWeeklyReport(nickname).split(' ')
    await page.getByRole('link', { name: '리포트·기록에 물어보기', exact: true }).click()
    await page.waitForURL('**/parent/report**')
    await openCompletedReport(page, '주간', `${from} ~ ${to}`)
    // 무료 주간 리포트는 프리미엄 칸 미리보기(#998): 제목만 보이고 링크는 이용권·결제 비교표로 간다(누르지 않음)
    const preview = page.getByRole('region', { name: '프리미엄에서 더 볼 수 있어요', exact: true })
    await expect(preview).toBeVisible()
    await expect(preview.getByText('한 주의 기록', { exact: true })).toBeVisible()
    await expect(preview.getByText('이번 주 저녁 질문', { exact: true })).toBeVisible()
    await expect(preview.getByRole('list').getByRole('link')).toHaveCount(3)
    await expect(preview.getByRole('link', { name: '무료와 프리미엄 비교 보기', exact: true })).toBeVisible()
    for (const link of await preview.getByRole('link').all()) await expect(link).toHaveAttribute('href', /^\/parent\/billing\?childId=[^&#]+#plan-compare$/)
  })
})
