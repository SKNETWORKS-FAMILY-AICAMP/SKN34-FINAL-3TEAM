import { expect, test, type Page } from '@playwright/test'
import { parentTourSeenKey, spotlightSections } from '../../src/presentation/parent/parentSpotlightTour.ts'
const parentTourWelcomeKey = parentTourSeenKey('tour@example.test', 'journal')

const childId = 'tour-child'
const welcome = (page: Page) => page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: /안내를 시작하겠습니다\.$/ }) })
const guide = (page: Page) => page.getByRole('dialog', { name: '학부모 화면 둘러보기', exact: true })

async function parentServer(page: Page, options: { loginId?: string; consentRequired?: boolean; guardianConsentRequired?: boolean; noChildren?: boolean; childrenFailed?: boolean; waitForChildren?: Promise<void> } = {}) {
  const calls: string[] = []
  await page.route(/https:\/\/fonts\.(googleapis|gstatic)\.com\//, route => route.abort())
  await page.route('**/api/v1/**', async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname.replace('/api/v1', '')
    calls.push(`${request.method()} ${path}`)
    const json = (value: unknown, status = 200) => route.fulfill({ status, json: value })
    if (path === '/auth/refresh') return json({ role: 'PARENT', accessToken: 'synthetic-parent-tour', expiresIn: 900 })
    if (path === '/me') return json({ role: 'PARENT', authMethod: 'GOOGLE', loginId: options.loginId ?? 'tour@example.test', name: '합성 보호자', nextAction: options.consentRequired ? 'CONSENT_REQUIRED' : 'READY', startPath: options.consentRequired ? '/parent/onboarding' : '/parent/journal' })
    if (path === '/children') {
      await options.waitForChildren
      if (options.childrenFailed) return json({ status: 503, code: 'UNAVAILABLE', title: '자녀를 불러오지 못했습니다.' }, 503)
      return json({ items: options.noChildren ? [] : [{ id: childId, nickname: '별빛', grade: 5, birthYear: 2015, pinSet: false, pinLocked: false, guardianConsentRequired: options.guardianConsentRequired ?? false }] })
    }
    if (path === '/notifications/stream') return route.abort('failed')
    if (path === '/notifications') return json({ items: [], page: 0, size: 20, hasNext: false })
    if (path.endsWith('/entitlement')) return json({ childId, product: { id: 'free', code: 'FREE', name: '무료', price: 0, billingCycle: 'NONE', childLimit: 1, active: true, features: {}, limits: {} }, status: 'FREE', autoRenew: false, refundPending: false, conversationEnabled: false, narrativeEnabled: false })
    const period = { from: url.searchParams.get('from'), to: url.searchParams.get('to') }
    if (path.endsWith('/summary')) return json({ childId, period, state: 'NO_RECORD', metrics: [] })
    if (path.endsWith('/thinking-types')) return json({ childId, state: 'NO_RECORD', items: [] })
    if (path.endsWith('/attempts')) return json({ childId, period, items: [], page: 0, size: 20, totalElements: 0 })
    if (path === '/me/onboarding') return json({ completedAt: null })
    return json({ items: [] })
  })
  return calls
}

test('운영 빌드의 첫 방문에도 안내가 뜨고 닫은 뒤 다시 시작할 수 있다', async ({ page }, info) => {
  const calls = await parentServer(page)
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(`/parent/journal?childId=${childId}`)
  // A development server or MSW-backed preview must not accidentally satisfy this regression test.
  await expect(page.locator('script[src*="/assets/index-"]')).toHaveCount(1)
  await expect(page.locator('script[src*="/@vite/client"]')).toHaveCount(0)
  await expect(welcome(page)).toBeVisible()
  await expect(page.getByRole('dialog', { name: '학부모 첫 사용 안내', exact: true })).toHaveCount(0)
  await expect.poll(() => welcome(page).locator('img').evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
  await page.screenshot({ path: info.outputPath('production-first-visit.png') })
  await welcome(page).getByRole('button', { name: '안내 종료', exact: true }).click()
  await expect(welcome(page)).toHaveCount(0)
  expect(await page.evaluate(key => localStorage.getItem(key), parentTourWelcomeKey)).toBe('true')
  await page.reload()
  await expect(page.getByRole('button', { name: '안내받기', exact: true })).toBeVisible()
  await expect(welcome(page)).toHaveCount(0)
  await page.getByRole('button', { name: '안내받기', exact: true }).click()
  await welcome(page).getByRole('button', { name: '안내 시작', exact: true }).click()
  await expect(guide(page).getByRole('heading', { name: '자녀 선택', exact: true })).toBeVisible()
  await expect(page.locator('[data-parent-spotlight-target="true"]')).toHaveAccessibleName('현재 자녀 선택')
  await guide(page).getByRole('button', { name: '다음', exact: true }).click()
  await expect(guide(page).getByRole('heading', { name: '알림', exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.parent-spotlight-layer')).toHaveCount(0)
  expect(calls.filter(call => !call.startsWith('GET ') && call !== 'POST /auth/refresh')).toEqual([])
  expect(errors).toEqual([])
})

test('도움말의 다시 보기도 새 안내를 열고 새로고침하면 자동 재생하지 않는다', async ({ page }) => {
  await parentServer(page)
  await page.addInitScript(keys => keys.forEach(key => localStorage.setItem(key, 'true')), spotlightSections.map(section => parentTourSeenKey('tour@example.test', section.id)))
  await page.goto(`/parent/help?childId=${childId}`)
  await page.getByRole('button', { name: '이 탭 안내 다시 보기', exact: true }).click()
  await expect(page).toHaveURL(/\/parent\/help\?childId=/)
  await expect(welcome(page)).toBeVisible()
  await welcome(page).getByRole('button', { name: '안내 시작', exact: true }).click()
  await expect(guide(page).getByRole('heading', { name: '도움말 읽기', exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.reload()
  await expect(page.getByRole('button', { name: '안내받기', exact: true })).toBeVisible()
  await expect(welcome(page)).toHaveCount(0)
  await expect(guide(page)).toHaveCount(0)
})

test('자녀 조회를 기다리는 동안 첫 방문을 소진하지 않고 준비된 뒤 안내한다', async ({ page }) => {
  let release!: () => void
  const waitForChildren = new Promise<void>(resolve => { release = resolve })
  const calls = await parentServer(page, { waitForChildren })
  await page.goto(`/parent/journal?childId=${childId}`)
  try {
    await expect.poll(() => calls.includes('GET /children')).toBe(true)
    await expect(welcome(page)).toHaveCount(0)
    await expect(page.getByRole('button', { name: '안내받기', exact: true })).toHaveCount(0)
    expect(await page.evaluate(key => localStorage.getItem(key), parentTourWelcomeKey)).toBeNull()
  } finally { release() }
  await expect(welcome(page)).toBeVisible()
})

test('시작창과 설명 단계 모두 바깥 클릭을 무시하고 Enter·Escape를 지원한다', async ({ page }) => {
  await parentServer(page)
  await page.goto(`/parent/journal?childId=${childId}`)
  await expect(welcome(page)).toBeVisible()
  const before = page.url()
  const paused = page.getByRole('region', { name: '일시 정지한 안내', exact: true })
  await page.mouse.click(2, 2)
  await expect(paused).toHaveCount(0)
  await expect(welcome(page)).toBeVisible()
  await expect(page).toHaveURL(before)
  await page.keyboard.press('Escape')
  await expect(guide(page)).toHaveCount(0)
  await expect(paused).toHaveCount(0)
  await page.getByRole('button', { name: '안내받기', exact: true }).click()
  await expect(welcome(page)).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(guide(page).getByRole('heading', { name: '자녀 선택', exact: true })).toBeVisible()
  await expect(paused).toHaveCount(0)
  await guide(page).getByRole('button', { name: '다음', exact: true }).click()
  await expect(guide(page).getByRole('heading', { name: '알림', exact: true })).toBeVisible()
  await expect(paused).toHaveCount(0)
  await page.mouse.click(2, 2)
  await expect(paused).toHaveCount(0)
  await expect(guide(page).getByRole('heading', { name: '알림', exact: true })).toBeVisible()
  await expect(page).toHaveURL(before)
  await page.reload()
  await expect(page.getByRole('button', { name: '안내받기', exact: true })).toBeVisible()
  await expect(welcome(page)).toHaveCount(0)
  await expect(guide(page)).toHaveCount(0)
  await expect(paused).toHaveCount(0)
})

test('직접 해 볼게요로 멈춘 뒤 안내받기를 누르면 축소 안내를 닫고 처음부터 다시 시작한다', async ({ page }) => {
  await parentServer(page)
  await page.goto(`/parent/journal?childId=${childId}`)
  await expect(welcome(page)).toBeVisible()
  const entry = page.getByRole('button', { name: '안내받기', exact: true })
  const paused = page.getByRole('region', { name: '일시 정지한 안내', exact: true })
  await expect(welcome(page).getByRole('button', { name: '직접 해 볼게요', exact: true })).toHaveCount(0)
  await welcome(page).getByRole('button', { name: '안내 시작', exact: true }).click()
  await guide(page).getByRole('button', { name: '다음', exact: true }).click()
  await expect(guide(page).getByRole('heading', { name: '알림', exact: true })).toBeVisible()
  await guide(page).getByRole('button', { name: '직접 해 볼게요', exact: true }).click()
  await expect(paused).toBeVisible()
  await expect(guide(page)).toHaveCount(0)
  await paused.getByRole('button', { name: '안내 계속', exact: true }).click()
  await expect(guide(page).getByRole('heading', { name: '알림', exact: true })).toBeVisible()
  await guide(page).getByRole('button', { name: '직접 해 볼게요', exact: true }).click()
  await expect(paused).toBeVisible()
  await expect(entry).toBeVisible()
  await entry.click()
  await expect(paused).toHaveCount(0)
  await expect(welcome(page)).toBeVisible()
  await welcome(page).getByRole('button', { name: '안내 시작', exact: true }).click()
  await expect(guide(page).getByRole('heading', { name: '자녀 선택', exact: true })).toBeVisible()
  await expect(page.locator('[data-parent-spotlight-target="true"]')).toHaveAccessibleName('현재 자녀 선택')
  await guide(page).getByRole('button', { name: '안내 종료', exact: true }).click()
  await page.reload()
  await expect(entry).toBeVisible()
  await expect(welcome(page)).toHaveCount(0)
  await expect(guide(page)).toHaveCount(0)
  await expect(paused).toHaveCount(0)
})

test.describe('설명 단계 조작', () => {
  test.use({ hasTouch: true })

  test('바깥 클릭·터치는 무시하고 강조 대상 클릭은 실행하면서 안내를 유지한다', async ({ page }) => {
    const calls = await parentServer(page)
    await page.goto(`/parent/journal?childId=${childId}`)
    await expect(welcome(page)).toBeVisible()
    const entry = page.getByRole('button', { name: '안내받기', exact: true })
    const paused = page.getByRole('region', { name: '일시 정지한 안내', exact: true })
    const spotlight = page.locator('[data-parent-spotlight-target="true"]')
    await welcome(page).getByRole('button', { name: '안내 시작', exact: true }).click()
    await guide(page).getByRole('button', { name: '다음', exact: true }).click()
    await expect(guide(page).getByRole('heading', { name: '알림', exact: true })).toBeVisible()
    const before = page.url()

    // 어두운 바깥(모바일은 가려진 하단 메뉴 링크 자리)은 눌러도 꺼지거나 이동·멈추지 않는다.
    const viewport = page.viewportSize()!
    await page.mouse.click(viewport.width - 4, viewport.height - 4)
    await page.mouse.click(2, 2)
    await page.touchscreen.tap(2, 2)
    await expect(paused).toHaveCount(0)
    await expect(guide(page).getByRole('heading', { name: '알림', exact: true })).toBeVisible()
    await expect(page).toHaveURL(before)

    // 강조된 알림 단추는 실제로 알림 창을 열고, 안내는 같은 단계로 남아 창의 닫기 단추를 강조한다.
    await expect(spotlight).toHaveAccessibleName('알림 열기')
    await spotlight.click()
    await expect(paused).toHaveCount(0)
    await expect(page.locator('.cj-modal')).toHaveCount(1)
    await expect(guide(page).getByRole('heading', { name: '알림', exact: true })).toBeVisible()
    await expect(spotlight).toHaveClass(/cj-close/)
    await spotlight.click()
    await expect(page.locator('.cj-modal')).toHaveCount(0)
    await expect(spotlight).toHaveAccessibleName('알림 열기')
    await expect(guide(page).getByRole('heading', { name: '알림', exact: true })).toBeVisible()
    expect(calls.filter(call => !call.startsWith('GET ') && call !== 'POST /auth/refresh')).toEqual([])
    await page.keyboard.press('Escape')
    await expect(page.locator('.parent-spotlight-layer')).toHaveCount(0)
    await expect(paused).toHaveCount(0)
    await expect(entry).toBeVisible()
  })
})

for (const scenario of [
  { name: '필수 동의 전', options: { consentRequired: true }, path: '/parent/support', text: '동의 확인하기' },
  { name: '법정대리인 재동의 전', options: { guardianConsentRequired: true }, path: `/parent/journal?childId=${childId}`, text: '법정대리인 재동의하기' },
  { name: '등록한 자녀 없음', options: { noChildren: true }, path: '/parent/journal', text: '자녀를 등록하고 시작하세요' },
  { name: '연결되지 않은 자녀', options: {}, path: '/parent/journal?childId=unknown-child', text: '자녀 연결 확인' },
  { name: '자녀 조회 실패', options: { childrenFailed: true }, path: `/parent/journal?childId=${childId}`, text: '자녀를 불러오지 못했습니다.' },
]) test(`${scenario.name}에는 안내가 동의·등록·오류 화면을 가리지 않는다`, async ({ page }) => {
  await parentServer(page, scenario.options)
  await page.goto(scenario.path)
  await expect(page.getByText(scenario.text, { exact: true }).first()).toBeVisible()
  await expect(welcome(page)).toHaveCount(0)
  await expect(page.getByRole('button', { name: '안내받기', exact: true })).toHaveCount(0)
  expect(await page.evaluate(key => localStorage.getItem(key), parentTourWelcomeKey)).toBeNull()
})

test('같은 브라우저에서도 다른 계정의 첫 방문 안내를 숨기지 않는다', async ({ page }) => {
  const identity = { loginId: 'first-parent@example.test' }
  await parentServer(page, identity)
  await page.goto(`/parent/journal?childId=${childId}`)
  await expect(welcome(page)).toBeVisible()
  await welcome(page).getByRole('button', { name: '안내 종료', exact: true }).click()
  identity.loginId = 'second-parent@example.test'
  await page.reload()
  await expect(welcome(page)).toBeVisible()
  await welcome(page).getByRole('button', { name: '안내 종료', exact: true }).click()
  identity.loginId = 'first-parent@example.test'
  await page.reload()
  await expect(page.getByRole('button', { name: '안내받기', exact: true })).toBeVisible()
  await expect(welcome(page)).toHaveCount(0)
})

test('예전 전체 안내를 본 계정도 새 탭별 안내는 처음 방문할 때 표시한다', async ({ page }) => {
  await parentServer(page)
  await page.addInitScript(() => localStorage.setItem('parent-spotlight:welcome-seen:v1', 'true'))
  await page.goto(`/parent/journal?childId=${childId}`)
  await expect(welcome(page)).toBeVisible()
})
