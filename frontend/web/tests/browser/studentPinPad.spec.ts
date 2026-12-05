import { waitForStudentHome } from './studentFixture.ts'
import { test, expect } from '@playwright/test'
import type { Page } from '@playwright/test'

// #1248 학생 PIN 점 표시: 처음엔 빈 동그라미 4개만, 5·6번째는 누를 때 채운 동그라미로 붙는다(점선 빈칸 없음).
// 4자리·6자리 모두 '확인'까지 된다(MSW 목업만, 실서버·외부 호출 없음).
test.beforeEach(async ({ page }) => {
  await page.route(/https:\/\/fonts\.(googleapis|gstatic)\.com\//, route => route.abort())
})

async function pinPad(page: Page) {
  await page.goto('/student/login')
  await page.getByRole('button', { name: '가상 학생으로 PIN 로그인 준비', exact: true }).click()
  const keys = page.getByRole('group', { name: 'PIN 숫자 키패드', exact: true })
  await expect(keys).toBeVisible()
  return keys
}
const dots = (page: Page) => page.locator('.pin-dots span')
const filled = (page: Page) => page.locator('.pin-dots span.on')

test('@responsive PIN 점은 빈 4개에서 시작해 5·6번째를 누를 때 늘어난다', async ({ page }) => {
  const keys = await pinPad(page)
  await expect(dots(page)).toHaveCount(4)
  await expect(filled(page)).toHaveCount(0)
  await expect(page.locator('.pin-dots span.optional')).toHaveCount(0)
  await expect(page.getByText('숫자 4~6자리를 누르고 ‘확인’을 눌러요.')).toBeVisible()

  for (const [i, d] of ['1', '2', '3', '4', '5', '6', '7'].entries()) {
    await keys.getByRole('button', { name: d, exact: true }).click()
    const n = Math.min(i + 1, 6)
    await expect(dots(page)).toHaveCount(Math.max(4, n))
    await expect(filled(page)).toHaveCount(n)
  }
  await expect(page.getByRole('status', { name: 'PIN 숫자 키패드 6자리 입력됨' })).toBeAttached()

  await keys.getByRole('button', { name: '한 칸 지우기' }).click()
  await keys.getByRole('button', { name: '한 칸 지우기' }).click()
  await expect(dots(page)).toHaveCount(4)
  await expect(filled(page)).toHaveCount(4)
  await keys.getByRole('button', { name: '한 칸 지우기' }).click()
  await expect(dots(page)).toHaveCount(4)
  await expect(filled(page)).toHaveCount(3)
})

test('4자리 PIN으로 확인하면 학생 홈으로 들어간다', async ({ page }) => {
  const keys = await pinPad(page)
  for (const d of '5090') await keys.getByRole('button', { name: d, exact: true }).click()
  await expect(dots(page)).toHaveCount(4)
  await expect(filled(page)).toHaveCount(4)
  await keys.getByRole('button', { name: '확인' }).click()
  await waitForStudentHome(page)
})

test('6자리 PIN도 입력·확인되어 학생 홈으로 들어간다', async ({ page }) => {
  const keys = await pinPad(page)
  // 시연 학생 PIN을 목업 저장소에서만 6자리로 바꾼다
  await page.evaluate(async () => {
    const { deviceState, hashPin, persistDeviceState } = await import('/src/mocks/fixtures/studentDevice.ts' as string)
    deviceState.pins['demo-pin-student'] = { hash: await hashPin('demo-pin-student', '509012'), failed: 0, locked: false }
    persistDeviceState()
  })
  for (const d of '509012') await keys.getByRole('button', { name: d, exact: true }).click()
  await expect(dots(page)).toHaveCount(6)
  await expect(filled(page)).toHaveCount(6)
  await keys.getByRole('button', { name: '확인' }).click()
  await waitForStudentHome(page)
})
