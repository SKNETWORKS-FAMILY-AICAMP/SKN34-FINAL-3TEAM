import { test, expect, type Page } from '@playwright/test'
import { parentTourWelcomeKey } from '../support/parentTour.ts'

// Unlike unrelated screen suites, this file starts with a genuinely fresh browser.
test.use({ storageState: { cookies: [], origins: [] } })
const welcome = (page: Page) => page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: /안내를 시작하겠습니다\.$/ }) })
const guide = (page: Page) => page.getByRole('dialog', { name: '학부모 화면 둘러보기', exact: true })

async function login(page: Page) {
  await page.goto('/login')
  await page.getByRole('button', { name: '시연 계정으로 로그인', exact: true }).click()
  await expect(page).toHaveURL(/parent\/journal/)
}

test('별도 기능 플래그 없이 새 안내가 표시되고 종료 뒤에도 안내받기가 남는다 @responsive', async ({ page }) => {
  await login(page)
  await expect(welcome(page)).toBeVisible()
  await expect(page.getByRole('dialog', { name: '학부모 첫 사용 안내', exact: true })).toHaveCount(0)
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
})

test('설명 단계에서 바깥 클릭은 무시하고 강조 대상 클릭은 안내를 유지하며 직접 해 볼게요로만 멈춘다', async ({ page }) => {
  await login(page)
  await welcome(page).getByRole('button', { name: '안내 시작', exact: true }).click()
  const spotlight = page.locator('[data-parent-spotlight-target="true"]')
  const paused = page.getByRole('region', { name: '일시 정지한 안내', exact: true })
  await expect(spotlight).toHaveAccessibleName('현재 자녀 선택')
  const before = page.url()
  await page.mouse.click(2, 2)
  await expect(paused).toHaveCount(0)
  await expect(guide(page).getByRole('heading', { name: '자녀 선택', exact: true })).toBeVisible()
  await expect(page).toHaveURL(before)
  const original = await spotlight.inputValue()
  const other = await spotlight.locator('option').evaluateAll((options, selected) => options.map(item => (item as HTMLOptionElement).value).find(value => value !== selected), original)
  expect(other).toBeTruthy()
  await spotlight.selectOption(other!)
  await expect(spotlight).toHaveValue(other!)
  await expect(paused).toHaveCount(0)
  await expect(guide(page).getByRole('heading', { name: '자녀 선택', exact: true })).toBeVisible()
  await guide(page).getByRole('button', { name: '직접 해 볼게요', exact: true }).click()
  await expect(paused).toBeVisible()
  await expect(guide(page)).toHaveCount(0)
  await paused.getByRole('button', { name: '안내 계속', exact: true }).click()
  await expect(guide(page).getByRole('heading', { name: '자녀 선택', exact: true })).toBeVisible()
})

test('도움말 다시 보기는 새 안내를 열고 안내 중 저장 요청을 보내지 않는다', async ({ page }) => {
  await login(page)
  await expect(welcome(page)).toBeVisible()
  await welcome(page).getByRole('button', { name: '안내 종료', exact: true }).click()
  await page.goto('/parent/help?childId=demo-seoyun')
  await expect(welcome(page)).toBeVisible()
  await welcome(page).getByRole('button', { name: '안내 종료', exact: true }).click()
  const writes: string[] = []
  page.on('request', request => {
    const path = new URL(request.url()).pathname
    if (path.startsWith('/api/') && path !== '/api/v1/auth/refresh' && !['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes.push(`${request.method()} ${path}`)
  })
  await page.getByRole('button', { name: '이 탭 안내 다시 보기', exact: true }).click()
  await expect(welcome(page)).toBeVisible()
  await welcome(page).getByRole('button', { name: '안내 시작', exact: true }).click()
  await expect(guide(page).getByRole('heading', { name: '도움말 읽기', exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.reload()
  await expect(page.getByRole('button', { name: '안내받기', exact: true })).toBeVisible()
  await expect(welcome(page)).toHaveCount(0)
  expect(writes).toEqual([])
})
