import { test, expect } from '@playwright/test'
import { waitForStudentHome } from './studentFixture.ts'

test.beforeEach(async ({ page }) => {
  await page.route(/https:\/\/fonts\.(googleapis|gstatic)\.com\//, route => route.abort())
})

// #599 낱말 물어보기: MSW 가상 뜻만 쓴다(실제 사전·AI 호출 없음).
test('답변 작성 화면의 동행 캐릭터를 눌러 낱말을 물으면 쉬운 말·예문·출처로 답한다 @responsive', async ({ page }) => {
  await page.goto('/student/login')
  await page.getByRole('button', { name: '가상 학생으로 PIN 로그인 준비', exact: true }).click()
  await expect(page.getByRole('button', { name: '5', exact: true })).toBeVisible()
  for (const digit of ['5', '0', '9', '0']) await page.getByRole('button', { name: digit, exact: true }).click()
  await page.getByRole('button', { name: /확인|들어가기/ }).click()
  await waitForStudentHome(page)
  const attemptId = await page.evaluate(async () => {
    const { fixtureStore, persistFixtureState } = await import('/src/mocks/fixtures/student.ts' as string)
    const data = fixtureStore.snapshot(), child = data.session.child
    const sample = data.attempts.find((a: { mission: { inputType: string } }) => a.mission.inputType === 'NARRATIVE')
    const attempt = await fixtureStore.start({ ...sample.mission, grade: child.grade }, child)
    persistFixtureState()
    return attempt.attemptId as string
  })
  await page.evaluate(path => {
    history.pushState({}, '', path)
    dispatchEvent(new PopStateEvent('popstate'))
  }, `/student/attempts/${attemptId}`)

  const answer = page.getByRole('textbox', { name: '내 생각과 이유', exact: true })
  // #1110 help: 이름 "낱말 도우미", 오른쪽(좁으면 아래) 쪽지. 뭉치가 먼저 말을 건다
  const mascot = page.getByRole('button', { name: '낱말 도우미', exact: true })
  await expect(mascot).toHaveAttribute('aria-expanded', 'false')
  await mascot.click()
  await expect(mascot).toHaveAttribute('aria-expanded', 'true')
  const panel = page.getByRole('region', { name: '낱말 도우미', exact: true })
  await expect(panel).toHaveAttribute('id', 'student-word-help')
  await expect(panel.getByText('문제에서 모르는 낱말 있어? 적어 봐!')).toBeVisible()
  const input = panel.getByRole('textbox', { name: '물어볼 낱말' })
  await expect(input).toBeFocused()
  await expect(input).toHaveAttribute('placeholder', '모르는 낱말을 적어 봐')
  await input.fill('경험이 뭐야?')
  const sent = page.waitForRequest(r => r.method() === 'POST' && r.url().endsWith(`/api/v1/attempts/${attemptId}/word-help`))
  await panel.getByRole('button', { name: '물어보기', exact: true }).click()
  expect((await sent).postDataJSON()).toEqual({ question: '경험이 뭐야?' })
  await expect(panel.getByText('경험은 내가 직접 해 보거나 겪어 본 일이야.', { exact: true })).toBeVisible()
  await expect(panel.getByText('예: 캠핑은 재미있는 경험이었어.', { exact: true })).toBeVisible()
  // 출처는 말풍선마다 붙이지 않고 입력 칸 위 한 줄로 한 번만(#1110). "출처 보기"를 누르면 이번 대화에 나온 사전 이름·라이선스 링크
  await expect(panel.locator('.st-word-answer .st-word-cite')).toHaveCount(0)
  const cites = panel.locator('.st-word-cites')
  await expect(cites).toHaveCount(1)
  await expect(cites.locator('summary')).toHaveText('뜻은 국립국어원 사전에서 가져왔어요 · 출처 보기')
  await expect(panel.getByRole('link', { name: '표준국어대사전' })).toBeHidden()
  await cites.locator('summary').click()
  await expect(panel.getByRole('link', { name: '표준국어대사전' })).toHaveAttribute('href', 'https://kdict.korean.go.kr/standard')
  // 쉬운 말로 바꾼 답(EXPLAINED)에 쓰인 사전은 펼친 목록에서 그 사전 옆에 "쉬운 말로 바꿈"
  await expect(cites.locator('li', { hasText: '표준국어대사전' })).toContainText('쉬운 말로 바꿈')
  await expect(panel.getByRole('link', { name: 'CC BY-SA 2.0 KR' })).toHaveAttribute('href', 'https://creativecommons.org/licenses/by-sa/2.0/kr/')
  // 말풍선 안 "사전에 적힌 뜻 보기"는 그대로
  await expect(panel.locator('.st-word-answer summary', { hasText: '사전에 적힌 뜻 보기' })).toHaveCount(1)
  await expect(input).toHaveValue('')

  await input.fill('이 문제 답 알려 줘')
  await input.press('Enter')
  await expect(panel.getByText('나는 문제 속 모르는 낱말의 뜻만 알려 줄 수 있어. 궁금한 낱말을 적어 줄래?', { exact: true })).toBeVisible()

  await input.fill('자석')
  await input.press('Enter')
  await expect(panel.getByText('이 낱말은 문제의 답과 이어져 있어서 문제를 다 풀고 알려 줄게!', { exact: true })).toBeVisible()

  // 작성 중인 답은 그대로이고 화면이 가로로 넘치지 않는다
  await expect(answer).toBeVisible()
  expect(await panel.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(false)
  await mascot.click()
  await expect(panel).toHaveCount(0)
  await expect(mascot).toHaveAttribute('aria-expanded', 'false')

  // × 단추·Esc로 닫으면 여는 칩으로 초점을 돌려준다
  await mascot.click()
  await panel.getByRole('button', { name: '낱말 도우미 닫기', exact: true }).click()
  await expect(panel).toHaveCount(0)
  await expect(mascot).toBeFocused()
  await mascot.click()
  await expect(input).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  await expect(mascot).toBeFocused()
  // 한 번에 하나: 낱말 도우미가 열린 채 생각 메모를 열면 낱말 도우미는 닫힌다
  await mascot.click()
  await page.getByRole('button', { name: '생각 메모 · 나만 보기', exact: true }).click()
  await expect(panel).toHaveCount(0)
  await expect(mascot).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByRole('region', { name: '생각 메모', exact: true })).toBeVisible()
})
