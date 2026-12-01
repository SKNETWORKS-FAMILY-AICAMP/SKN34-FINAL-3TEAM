import { enterStudentFixture, waitForStudentHome } from './studentFixture.ts'
import { writeFile } from 'node:fs/promises'
import { test, expect } from '@playwright/test'
import type { Page } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  // 외부 글꼴이나 외부 API의 성공에 의존하지 않는 기존 MSW 앱 화면 테스트.
  await page.route(/https:\/\/fonts\.(googleapis|gstatic)\.com\//, route => route.abort())
})

async function login(page: Page, role: 'parent' | 'admin' = 'parent', email?: string) {
  await page.goto(role === 'admin' ? '/admin/login' : '/login')
  if (email) await page.getByRole('textbox', { name: role === 'admin' ? '로그인 ID' : '이메일', exact: true }).fill(email)
  await page.getByRole('button', { name: role === 'admin' ? '로그인' : '시연 계정으로 로그인', exact: true }).click()
  await expect(page).toHaveURL(role === 'admin' ? /\/admin\/home/ : /\/parent\/journal/)
  if (role === 'parent') await expect(page.getByRole('combobox', { name: '현재 자녀 선택' })).toBeVisible()
}

async function studentLogin(page: Page) {
  await page.goto('/student/login')
  await page.getByRole('button', { name: '가상 학생으로 PIN 로그인 준비', exact: true }).click()
  await expect(page.getByRole('button', { name: '5', exact: true })).toBeVisible()
  for (const digit of ['5', '0', '9', '0']) await page.getByRole('button', { name: digit, exact: true }).click()
  await page.getByRole('button', { name: /확인|들어가기/ }).click()
  await waitForStudentHome(page)
}

test('학생 공개 설정 @responsive', async ({ page }, testInfo) => {
  await studentLogin(page)
  await page.getByRole('button', { name: '설정', exact: true }).click()
  await expect(page.getByRole('heading', { name: '공개 설정', exact: true })).toBeVisible()
  // #1064: 학부모 공개 선택지는 없고(고지는 첫 둘러보기) 친구 공개만 고른다
  await expect(page.getByRole('radio', { name: '비공개로 둘게요' })).toHaveCount(0)
  await expect(page.getByRole('radio', { name: '학부모님께 공개할게요' })).toHaveCount(0)
  await expect(page.getByRole('radio', { name: '나만 볼게요' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false)
  await page.screenshot({ path: testInfo.outputPath('student-sharing.png'), fullPage: true })
  await writeFile(testInfo.outputPath('sharing-rendered.html'), (await page.content()).replace(/<script\b[\s\S]*?<\/script>/gi, ''))
})

test('학생 설정 한 곳에서 공개 설정·내 포인트·로그아웃, 학부모 로그인 문구 없음 (#583) @responsive', async ({ page }) => {
  await studentLogin(page)
  const menu = page.getByRole('navigation', { name: '학생 메뉴' })
  await expect(menu.getByRole('button', { name: '설정', exact: true })).toBeVisible()
  await expect(menu.getByRole('button', { name: /공개 설정|내 포인트|학부모 로그인/ })).toHaveCount(0)
  await expect(page.getByText('학부모 로그인')).toHaveCount(0)
  await menu.getByRole('button', { name: '설정', exact: true }).click()
  await expect(page).toHaveURL(/\/student\/settings/)
  await expect(page.getByRole('heading', { name: '설정', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: '공개 설정', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: '내 포인트', exact: true })).toBeVisible()
  // #648: 포인트 내역은 설정 카드의 "내 포인트 보기"로 여는 내 포인트 화면(/student/points)
  await page.getByRole('button', { name: '내 포인트 보기', exact: true }).click()
  await expect(page).toHaveURL(/\/student\/points/)
  await expect(page.getByRole('heading', { name: '내 포인트', exact: true })).toBeFocused()
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false)
  await menu.getByRole('button', { name: '설정', exact: true }).click()
  await page.getByRole('button', { name: '로그아웃', exact: true }).click()
  await expect(page).toHaveURL(/\/login/)
})

test('내 포인트 주소는 포인트 화면을 열고 설정 메뉴 아래로 표시한다 (#583·#648)', async ({ page }) => {
  await studentLogin(page)
  await page.evaluate(() => { history.pushState({}, '', '/student/points'); dispatchEvent(new PopStateEvent('popstate')) })
  await expect(page.getByRole('heading', { name: '내 포인트', exact: true })).toBeFocused()
  await expect(page.getByRole('navigation', { name: '학생 메뉴' }).getByRole('button', { name: '설정', exact: true })).toHaveAttribute('aria-current', 'page')
})

// 다시 푼 문제의 마무리: '이전 답과 나란히' 창 대신 내 답 아래 '저번엔' 한 줄(#807 D안, 사용자 결정 2026-11-23)
test('학생 결과의 저번 답은 내 답 아래 한 줄로 보인다 @responsive', async ({ page }, testInfo) => {
  await studentLogin(page)
  // 기존 MSW fixture만 구성한다. 실서버·학생 원문·외부 모델 호출은 사용하지 않는다.
  await page.evaluate(async () => {
    const path = '/src/mocks/fixtures/student.ts'
    const { fixtureStore, persistFixtureState, startedContexts } = await import(path)
    const data = fixtureStore.snapshot()
    const childId = data.session.child.id
    const base = data.attempts.find((a: { studentId: string; finishedAt?: string }) => a.finishedAt)
    if (!base) throw new Error('비교 화면용 완료 fixture가 없습니다.')
    const previous = structuredClone(base), current = structuredClone(base)
    previous.studentId = childId
    current.studentId = childId
    previous.attemptId = 'browser-previous'
    previous.finishedAt = '2026-10-31T01:00:00Z'
    previous.answers[0].text = '이전에 쓴 합성 답입니다.'
    // '저번엔' 줄은 저번 시도의 마지막 답만 보인다
    previous.answers.at(-1).text = '저번 마지막에 쓴 합성 답입니다.'
    current.attemptId = 'browser-current'
    current.finishedAt = '2026-11-01T01:00:00Z'
    current.answers[0].text = '이번에는 까닭을 보탠 합성 답입니다.'
    fixtureStore.restoreSnapshot({ ...data, attempts: [...data.attempts, previous, current] })
    persistFixtureState()
    // 더 풀어 보기 기록으로(테마 문제는 다시 풀기가 토요일 규칙을 따름, #807 — todayScene.spec에서 따로 확인)
    for (const id of ['browser-previous', 'browser-current']) startedContexts.set(id, 'EXTRA')
    history.pushState({}, '', '/student/attempts/browser-current')
    dispatchEvent(new PopStateEvent('popstate'))
  })
  const mine = page.getByRole('region', { name: '내 답' })
  const prev = mine.locator('.sw-prev')
  await expect(prev).toBeVisible()
  await expect(prev.getByText('저번엔', { exact: true })).toBeVisible()
  await expect(prev.getByText('저번 마지막에 쓴 합성 답입니다.', { exact: true })).toBeVisible()
  await expect(mine.getByText('이번에는 까닭을 보탠 합성 답입니다.', { exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: '이전 답과 이번 답 비교' })).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false)
  await mine.screenshot({ path: testInfo.outputPath('attempt-comparison.png') })
  await writeFile(testInfo.outputPath('comparison-rendered.html'), (await page.content()).replace(/<script\b[\s\S]*?<\/script>/gi, ''))
  await page.getByRole('button', { name: '이 미션 다시 풀기', exact: true }).click()
  await expect(page).toHaveURL(/\/student\/attempts\/new-/)
  await expect(page.locator('.sw-prev')).toHaveCount(0)
  const originals = await page.evaluate(async () => {
    const path = '/src/mocks/fixtures/student.ts'
    const { fixtureStore } = await import(path)
    return fixtureStore.snapshot().attempts.filter((a: { attemptId: string }) => ['browser-previous', 'browser-current'].includes(a.attemptId))
      .map((a: { answers: { text: string }[] }) => a.answers[0].text)
  })
  expect(originals).toEqual(['이전에 쓴 합성 답입니다.', '이번에는 까닭을 보탠 합성 답입니다.'])

})

test('학부모 로그인 → 자녀별 기록 → 이용권·결제 화면', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await login(page)
  await expect(page.getByRole('combobox', { name: '현재 자녀 선택' })).toBeVisible()
  const menu = page.getByRole('button', { name: '학부모 메뉴 열기' })
  if (!(await page.getByRole('navigation', { name: '학부모 하단 메뉴' }).isVisible()) && await menu.isVisible()) await menu.click()
  await page.getByRole('link', { name: '이용권·결제', exact: true }).filter({ visible: true }).click()
  await expect(page).toHaveURL(/\/parent\/billing/)
  await expect(page.getByRole('heading', { name: '이용권·결제', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: '현재 구독', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: '이용권 선택', exact: true })).toHaveCount(0)
  expect(errors).toEqual([])
})

test('학생 시연 기기 준비 → PIN 인증 → 학생 홈', async ({ page }) => {
  await page.goto('/student/login')
  await page.getByRole('button', { name: '가상 학생으로 PIN 로그인 준비', exact: true }).click()
  await expect(page.getByRole('button', { name: '5', exact: true })).toBeVisible()
  for (const digit of ['5', '0', '9', '0']) await page.getByRole('button', { name: digit, exact: true }).click()
  await page.getByRole('button', { name: /확인|들어가기/ }).click()
  await waitForStudentHome(page)
  await expect(page.getByRole('region', { name: /^우리 집/ })).toBeVisible()
})

test('관리자 로그인은 사용자 화면에 링크가 없고, 학부모 계정·틀린 비밀번호는 같은 안내를 준다 (#369)', async ({ page }) => {
  await page.goto('/login')
  await expect(page.getByRole('heading', { name: '학부모 로그인', exact: true })).toBeVisible()
  await expect(page.locator('a[href="/admin/login"]')).toHaveCount(0)
  await page.goto('/admin/login')
  for (const [id, password] of [['parent@example.test', 'demo-only'], ['admin@example.test', 'wrong-password']]) {
    await page.getByRole('textbox', { name: '로그인 ID', exact: true }).fill(id)
    await page.getByLabel('비밀번호', { exact: true }).fill(password)
    await page.getByRole('button', { name: '로그인', exact: true }).click()
    await expect(page.getByText('아이디 또는 비밀번호를 확인해 주세요.')).toBeVisible()
    await expect(page).toHaveURL(/\/admin\/login/)
  }
})

test('관리자 작업 대기열은 작업명을 먼저 보여주고 큐 이름은 기술 정보에 둔다', async ({ page }) => {
  await login(page, 'admin')
  await page.getByRole('link', { name: '작업 대기열', exact: true }).click()
  await expect(page).toHaveURL(/\/admin\/queues/)
  await expect(page.getByRole('link', { name: '작업 대기열', exact: true })).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('link', { name: '작업 재처리', exact: true })).not.toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('heading', { name: '작업 대기열 현황' })).toBeVisible()
  await expect(page.getByRole('heading', { name: '주간 리포트 생성 · 1차 재시도' })).toBeVisible()
  const card = page.getByRole('article').filter({ has: page.getByRole('heading', { name: '주간 리포트 생성 · 실패 보관' }) })
  await expect(card.getByText('실패 원인 확인', { exact: true })).toHaveCount(0)
  const rawName = card.getByText('report.report.generate.dlq', { exact: true })
  await expect(rawName).toBeHidden()
  await card.getByText('기술 정보', { exact: true }).click()
  await expect(rawName).toBeVisible()
})

test('운영 전용 관리자는 결제 메뉴가 없고 모델 운영 화면을 사용할 수 있다', async ({ page }) => {
  await login(page, 'admin', 'ops@example.test')
  await expect(page.getByRole('link', { name: '결제·환불', exact: true })).toHaveCount(0)
  // SPA 내에서 권한 없는 경로로 이동해 동일 세션의 접근 제어를 검증한다.
  await page.getByRole('link', { name: '모델·프롬프트', exact: true }).click()
  await expect(page.getByRole('heading', { name: '모델·프롬프트 버전', exact: true })).toBeVisible()
  await page.getByText('직접 새 버전 등록', { exact: true }).click()
  await expect(page.getByLabel('모델 이름')).toBeVisible()
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
  expect(overflow).toBe(false)
})

test('학생 생각 활동 메뉴와 섬 화면의 해 본 생각 (#240) @responsive', async ({ page }, testInfo) => {
  await studentLogin(page)
  // 최근 7일 안에 답한 합성 시도 두 건(돌아보기 있음·없음)을 MSW fixture에만 넣는다.
  await page.evaluate(async () => {
    const path = '/src/mocks/fixtures/student.ts'
    const { fixtureStore, persistFixtureState } = await import(path)
    const data = fixtureStore.snapshot()
    const base = data.attempts.find((a: { finishedAt?: string }) => a.finishedAt)
    if (!base) throw new Error('생각 활동 화면용 완료 fixture가 없습니다.')
    const reflected = structuredClone(base), plain = structuredClone(base)
    for (const [a, id, type] of [[reflected, 'browser-activity-1', 'ANALYZE'], [plain, 'browser-activity-2', 'CREATE']] as const) {
      a.studentId = data.session.child.id; a.attemptId = id; a.mission.thinkingType = type
      a.answers[0].submittedAt = '2026-10-24T01:00:00Z'
    }
    reflected.mission.title = '합성 미션: 까닭 찾기'
    reflected.reflection = { difficulty: '보통', text: '까닭을 하나 더 찾았어요.' }
    plain.mission.title = '합성 미션: 새 방법 만들기'
    delete plain.reflection
    fixtureStore.restoreSnapshot({ ...data, attempts: [...data.attempts, reflected, plain] })
    persistFixtureState()
  })
  await page.getByRole('button', { name: '생각 활동', exact: true }).click()
  await expect(page).toHaveURL(/\/student\/activities/)
  await expect(page.getByRole('heading', { name: '내 생각 활동', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: '합성 미션: 까닭 찾기' })).toBeVisible()
  await expect(page.getByText('까닭을 하나 더 찾았어요.')).toBeVisible()
  await expect(page.getByRole('listitem').filter({ hasText: '합성 미션: 새 방법 만들기' }).getByText('아직 돌아보기를 쓰지 않았어요.')).toBeVisible()
  await expect(page.getByText(/레벨|등급|순위|점수/)).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false)
  await page.screenshot({ path: testInfo.outputPath('student-activities.png'), fullPage: true })
  // 학생 세션은 새로고침하면 PIN을 다시 받으므로 메뉴로 홈에 가서 "더 풀어 보기"(미션 고르기, #648 메뉴에서 뺌)로 섬(생각 유형)을 고른다.
  await page.getByRole('button', { name: '홈', exact: true }).click()
  await page.getByRole('button', { name: /더 풀어 보기/ }).click()
  await page.getByRole('group', { name: '생각 유형' }).getByRole('button').nth(1).click()
  await expect(page.getByRole('heading', { name: /에서 해 본 생각$/ })).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('student-island-activities.png'), fullPage: true })
})

test('학부모 기록에 물어보기 예시 질문은 고른 질문을 현재 자녀·기간으로 보낸다 (#240)', async ({ page }, testInfo) => {
  await login(page)
  await expect(page.getByRole('combobox', { name: '현재 자녀 선택' })).toHaveCount(1)
  await expect(page).toHaveURL(/childId=/)
  const childId = new URL(page.url()).searchParams.get('childId')!
  await page.goto('/parent/report?view=chat')
  const examples = page.getByRole('group', { name: '예시 질문' })
  await expect(examples).toBeVisible()
  await expect(examples.getByRole('button')).toHaveCount(5)
  await expect(page.getByRole('button', { name: '질문 보내기', exact: true })).toBeVisible()
  await expect(page.getByLabel('리포트 변경 요청', { exact: true })).toHaveCount(0)
  // 합성 학생으로 고른 질문과 실제 요청 범위를 확인한다.
  const scope = new URL(page.url()).searchParams
  const create = page.waitForRequest(r => r.method() === 'POST' && new URL(r.url()).pathname === '/api/v1/conversations')
  await examples.getByRole('button', { name: '이번 주 학습 횟수는?' }).click()
  const body = (await create).postDataJSON()
  expect({ childId: body.childId, from: body.from, to: body.to }).toEqual({ childId, from: scope.get('from'), to: scope.get('to') })
  await expect(page.getByText('이번 주 학습 횟수는?', { exact: true }).last()).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('parent-example-questions.png'), fullPage: true })
})

test('분석 답변 평가 목업은 지정한 답변의 평가만 저장한다 (#1162)', async ({ page }) => {
  await login(page)
  await page.goto('/parent/report?view=chat')
  const prompt = page.getByText('이 답변이 마음에 드시나요?', { exact: true })
  const input = page.getByRole('textbox', { name: '기록에 대한 질문' })
  const send = page.getByRole('button', { name: '질문 보내기' })
  await expect(input).toBeVisible()
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('sagomungchi:workspace-scenario', { detail: 'analysis-rating' })))
  await input.fill('가상 기록에서 무슨 활동을 했나요?')
  await send.click()
  await expect(prompt).toBeVisible()

  const response = page.waitForResponse(r => r.url().endsWith('/rating') && r.request().method() === 'PUT')
  await page.getByRole('button', { name: '도움이 됐어요' }).click()
  expect((await response).status()).toBe(204)
  await expect(page.getByRole('button', { name: '도움이 됐어요' })).toHaveAttribute('aria-pressed', 'true')

  await input.fill('다른 기록도 알려 주세요')
  await send.click()
  await expect(page.locator('article').filter({ hasText: '다른 기록도 알려 주세요' }).getByRole('link', { name: '이 결과 오류 신고' })).toBeVisible()
  await expect(page.getByRole('group', { name: '답변 평가' })).toHaveCount(1)
})

test('학부모 도움말·공지·문의 접수는 core 계약 모양을 쓴다', async ({ page }) => {
  await login(page)
  await page.goto('/parent/help')
  await page.getByText('자녀와 조회 기간', { exact: true }).click()
  await expect(page.getByText('선택한 자녀와 기간의 기록만 조회합니다.', { exact: false })).toBeVisible()
  await page.goto('/parent/notices')
  await page.locator('.service-reading-list summary').first().click()
  await expect(page.getByText('현재 개발 시연에서는 직접 만든 예시 학생', { exact: false })).toBeVisible()
  await page.goto('/parent/support')
  await page.getByLabel('제목', { exact: true }).fill('기록 확인 문의')
  await page.getByLabel('내용', { exact: true }).fill('학습 기록은 어디서 보나요?')
  const sent = page.waitForRequest(r => r.url().endsWith('/api/v1/inquiries') && r.method() === 'POST')
  await page.getByRole('button', { name: '접수하기', exact: true }).click()
  expect((await sent).postDataJSON()).toEqual({ category: 'USAGE', title: '기록 확인 문의', body: '학습 기록은 어디서 보나요?' })
  await expect(page.getByText('기록 확인 문의', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '학습 결과가 이상해요', exact: true }).click()
  await page.getByText('신고 대상 확인·직접 입력',{exact:true}).click()
  await page.getByLabel('대상 기록 번호', { exact: true }).fill('00000000-0000-4000-8000-000000000000')
  await page.getByLabel('내용', { exact: true }).fill('판정이 이상해요')
  const report = page.waitForRequest(r => r.url().endsWith('/api/v1/error-reports') && r.method() === 'POST')
  await page.getByRole('button', { name: '접수하기', exact: true }).click()
  expect((await report).headers()['idempotency-key']).toMatch(/^[0-9a-f-]{36}$/)
})

test('동석 학습 뒤 보호자 비밀번호로 Google 로그인 없이 학부모 화면에 돌아온다 @responsive', async ({ page }, testInfo) => {
  await login(page)
  const menuButton = page.getByRole('button', { name: '학부모 메뉴 열기' })
  if (!(await page.getByRole('navigation', { name: '학부모 하단 메뉴' }).isVisible()) && await menuButton.isVisible()) await menuButton.click()
  await page.getByRole('link', { name: '기기·PIN', exact: true }).filter({ visible: true }).click()
  await page.getByRole('button', { name: '설정하기', exact: true }).click()
  const card = page.getByRole('dialog', { name: '보호자 비밀번호 설정' })
  await expect(card.getByText('아직 없음')).toBeVisible()
  const popup = page.waitForEvent('popup')
  await card.getByRole('button', { name: '보호자 비밀번호 Google 본인 확인' }).click()
  await (await popup).close()
  await card.getByRole('button', { name: '보호자 비밀번호 완료 확인' }).click()
  await card.getByLabel('새 보호자 비밀번호', { exact: true }).fill('2580')
  await card.getByLabel('새 보호자 비밀번호 확인').fill('2580')
  await card.getByRole('button', { name: '보호자 비밀번호 정하기' }).click()
  await expect(card.getByRole('status')).toHaveText('보호자 비밀번호를 저장했습니다.')
  await expect(card.getByText('설정됨')).toBeVisible()
  await page.keyboard.press('Escape')

  await page.getByRole('link', { name: '사고뭉치 홈', exact: true }).filter({ visible: true }).click()
  await enterStudentFixture(page)
  await expect(page).toHaveURL(/\/student\/home/)
  // 학생 로그아웃은 설정 안에서(#583)
  await page.getByRole('button', { name: '설정', exact: true }).click()
  await page.getByRole('button', { name: '로그아웃', exact: true }).click()
  await expect(page).toHaveURL(/\/login/)
  const unlock = page.getByRole('form', { name: '학부모 화면으로 돌아가기' })
  await unlock.getByLabel('보호자 비밀번호').fill('1111')
  await unlock.getByRole('button', { name: '학부모 화면으로', exact: true }).click()
  await expect(unlock.getByRole('alert')).toContainText('남은 기회는 4번')
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false)
  await page.screenshot({ path: testInfo.outputPath('parent-unlock.png'), fullPage: true })
  await unlock.getByLabel('보호자 비밀번호').fill('2580')
  await unlock.getByRole('button', { name: '학부모 화면으로', exact: true }).click()
  await expect(page).toHaveURL(/\/parent\/journal/)
  await expect(page.getByRole('combobox', { name: '현재 자녀 선택' })).toBeVisible()
})
