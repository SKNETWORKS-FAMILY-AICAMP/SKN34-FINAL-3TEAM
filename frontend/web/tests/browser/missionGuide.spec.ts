import { waitForStudentHome } from './studentFixture.ts'
import { test, expect } from '@playwright/test'
import type { Page } from '@playwright/test'

// #1179 운영 재시험 결함: DEF-10 미션 안내에서 브라우저 뒤로·앞으로 가기를 하면 주소와 화면이 어긋남,
// DEF-11 질문 읽어 주기를 읽는 중에 누르면 멈추지 않고 처음부터 다시 읽음. MSW 시연 미션만 쓴다(외부 호출 없음).
test.beforeEach(async ({ page }) => {
  test.slow()
  await page.route(/https:\/\/fonts\.(googleapis|gstatic)\.com\//, route => route.abort())
})

async function student(page: Page) {
  await page.goto('/student/login')
  await page.getByRole('button', { name: '가상 학생으로 PIN 로그인 준비', exact: true }).click()
  await expect(page.getByRole('button', { name: '5', exact: true })).toBeVisible()
  for (const digit of ['5', '0', '9', '0']) await page.getByRole('button', { name: digit, exact: true }).click()
  await page.getByRole('button', { name: /확인|들어가기/ }).click()
  await waitForStudentHome(page)
}

/** 목업 요일·풀이 상황(applyMockWeek). 프리미엄이면 더 풀어 보기 미션을 바로 시작할 수 있다 */
async function premiumWeek(page: Page) {
  await page.evaluate(async () => {
    const { mockStudent } = await import('/src/mocks/handlers/student.ts' as string)
    const { applyMockWeek } = await import('/src/mocks/fixtures/themeState.ts' as string)
    const { queryClient } = await import('/src/data/queryClient.ts' as string)
    await applyMockWeek(mockStudent(), { weekday: 3, days: 'DDD--' }, true)
    await queryClient.invalidateQueries()
  })
  await expect(page.locator('.sh-title')).toBeVisible()
}

/** 더 풀어 보기 → 미션 고르기에서 첫 미션 안내를 연다(재시험 재현 경로) */
async function openGuide(page: Page) {
  await page.getByRole('button', { name: /더 풀어 보기/ }).click()
  await expect(page).toHaveURL(/\/student\/missions$/)
  await page.getByRole('button', { name: /미션 열기$/ }).first().click()
  await expect(page.locator('.mg-page')).toBeVisible()
}

/**
 * 브라우저 음성은 시험에서 소리를 내지 않게 바꿔 둔다. speak는 끝나지 않고 읽는 중으로 남고,
 * cancel은 실제 브라우저처럼 읽던 음성에 늦게 오류(interrupted)를 알린다. 호출 횟수는 window.__speech에 남긴다.
 */
async function fakeSpeech(page: Page) {
  await page.addInitScript(() => {
    type Voice = { text: string; onend?: (() => void) | null; onerror?: (() => void) | null }
    const log = { speak: [] as string[], cancel: 0, current: null as Voice | null }
    class FakeUtterance { lang = ''; onend: (() => void) | null = null; onerror: (() => void) | null = null; text: string; constructor(text: string) { this.text = text } }
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: FakeUtterance, configurable: true })
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: {
        speak(v: Voice) { log.speak.push(v.text); log.current = v },
        cancel() {
          log.cancel++
          const v = log.current
          log.current = null
          if (v) setTimeout(() => v.onerror?.(), 0)
        },
      },
    })
    Object.assign(window, {
      __speech: log,
      /** 읽던 음성이 끝까지 읽힌 것처럼 끝 알림을 보낸다 */
      __finishSpeech: () => { const v = log.current; log.current = null; v?.onend?.() },
    })
  })
}
const speech = (page: Page) => page.evaluate(() => {
  const log = (window as unknown as { __speech: { speak: string[]; cancel: number } }).__speech
  return { speak: log.speak.length, cancel: log.cancel }
})

test('DEF-10 미션 안내에서 뒤로 가기는 안내를 닫고 홈을, 앞으로 가기는 미션 고르기를 보인다', async ({ page }) => {
  await student(page)
  await openGuide(page)
  await page.goBack()
  await expect(page).toHaveURL(/\/student\/home$/)
  await expect(page.locator('.mg-page')).toHaveCount(0)
  await expect(page.locator('.sh-title')).toBeVisible()
  await page.goForward()
  await expect(page).toHaveURL(/\/student\/missions$/)
  await expect(page.locator('.mg-page')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /미션 열기$/ }).first()).toBeVisible()
  // 다시 열면 안내가 그대로 열리고, 화면 안 단추로 닫는 기존 조작도 그대로다
  await page.getByRole('button', { name: /미션 열기$/ }).first().click()
  await expect(page.locator('.mg-page')).toBeVisible()
  await page.getByRole('button', { name: '← 미션 고르기' }).click()
  await expect(page.locator('.mg-page')).toHaveCount(0)
  await expect(page).toHaveURL(/\/student\/missions$/)
})

test('DEF-11 질문 읽어 주기는 읽는 중에 누르면 멈추고, 다시 누르면 처음부터 읽는다(미션 안내·문제 화면)', async ({ page }) => {
  await fakeSpeech(page)
  await student(page)
  await premiumWeek(page)
  await openGuide(page)
  const guideRead = page.locator('.mg-read')
  await expect(guideRead).toHaveText('질문 읽어 주기')
  await guideRead.click()
  await expect(guideRead).toHaveText('읽기 멈추기')
  await expect(guideRead).toHaveAttribute('aria-pressed', 'true')
  expect((await speech(page)).speak).toBe(1)
  // 읽는 중에 누르면 멈춘다: 새로 읽지 않고, 끊긴 음성의 늦은 알림 뒤에도 멈춘 상태
  await guideRead.click()
  await expect(guideRead).toHaveText('질문 읽어 주기')
  await expect(guideRead).toHaveAttribute('aria-pressed', 'false')
  expect((await speech(page)).speak).toBe(1)
  await guideRead.click()
  await expect(guideRead).toHaveText('읽기 멈추기')
  expect((await speech(page)).speak).toBe(2)
  // 끝까지 읽으면 단추가 원래대로 돌아온다
  await page.evaluate(() => (window as unknown as { __finishSpeech: () => void }).__finishSpeech())
  await expect(guideRead).toHaveText('질문 읽어 주기')

  // 문제 화면의 질문 읽어 주기도 같은 단추로 멈춘다(StudentWorkPage 회귀)
  await page.getByRole('button', { name: '미션 시작하기' }).click()
  await page.waitForURL('**/student/attempts/**')
  const workRead = page.locator('.sw-read').first()
  await expect(workRead).toHaveAttribute('aria-label', '질문 읽어 주기')
  const before = (await speech(page)).speak
  await workRead.click()
  await expect(workRead).toHaveAttribute('aria-label', '질문 읽기 멈추기')
  await expect(workRead).toHaveAttribute('aria-pressed', 'true')
  expect((await speech(page)).speak).toBe(before + 1)
  await workRead.click()
  await expect(workRead).toHaveAttribute('aria-label', '질문 읽어 주기')
  expect((await speech(page)).speak).toBe(before + 1)
})
