import { test, expect, type Page } from '@playwright/test'
import { parentTourWelcomeKey, parentTourWelcomeTitle } from '../support/parentTour.ts'

async function login(page: Page) {
  await page.goto('/login')
  await page.getByRole('button', { name: '시연 계정으로 로그인', exact: true }).click()
  await expect(page).toHaveURL(/parent\/journal/)
}

test('report download preserves the selected format and error reporting keeps the report ID @responsive', async ({ page }, info) => {
  await login(page)
  await page.goto('/parent/report?childId=demo-seoyun')
  await page.getByRole('button', { name: '리포트 다운로드', exact: true }).waitFor()
  await page.evaluate(() => {
    const original = window.fetch.bind(window)
    const audit = window as unknown as { downloadFormats: string[]; reportId: string }
    audit.downloadFormats = []
    window.fetch = (input, init) => {
      const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, location.href)
      if (/\/reports\/[^/]+\/download$/.test(url.pathname)) {
        audit.downloadFormats.push(url.searchParams.get('format') ?? '')
        audit.reportId = url.pathname.split('/').at(-2) ?? ''
        // An expired link exercises the visible failure state without navigating to a file.
        return Promise.resolve(Response.json({ url: '/test-expired-download', expiresAt: '2000-01-01T00:00:00Z' }))
      }
      return original(input, init)
    }
  })
  const format = page.getByRole('combobox', { name: '리포트 다운로드 형식' })
  await expect(format).toHaveValue('pdf')
  await format.selectOption('md')
  await page.getByRole('button', { name: '리포트 다운로드', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: '다운로드 주소가 만료되었습니다.' })).toBeVisible()
  await format.selectOption('pdf')
  await page.getByRole('button', { name: '리포트 다운로드', exact: true }).click()
  await expect.poll(() => page.evaluate(() => (window as unknown as { downloadFormats: string[] }).downloadFormats)).toEqual(['md', 'pdf'])
  await page.locator('.report-help-actions summary').click()
  const reportLink = page.locator('.report-help-actions a')
  const href = await reportLink.getAttribute('href')
  expect(href).toContain('targetType=REPORT')
  expect(new URL(href!, 'http://localhost').searchParams.get('targetId')).toBe(await page.evaluate(() => (window as unknown as { reportId: string }).reportId))
  await expect(page.getByRole('button', { name: '리포트 전체 보기', exact: true })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
  await page.screenshot({ path: info.outputPath('report-download-and-help.png') })
  await reportLink.click()
  await expect(page).toHaveURL(/\/parent\/support\?.*targetType=REPORT/)
})

test('billing comparison is reachable from the top and returns to current subscription management @responsive', async ({ page }) => {
  await login(page)
  await page.goto('/parent/billing?childId=demo-seoyun')
  const current = page.getByRole('region', { name: '현재 구독', exact: true })
  await expect(current.getByRole('heading', { name: '프리미엄 · 이용 중', exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: '프리미엄 이용권', exact: true })).toHaveCount(0)
  const overview = page.getByRole('region', { name: '현재 이용권', exact: true })
  await expect(overview.getByRole('heading', { name: '프리미엄', exact: true })).toBeVisible()
  const change = page.getByRole('button', { name: '이용권 변경', exact: true })
  await change.click()
  await expect(page).toHaveURL(/childId=demo-seoyun#plan-compare$/)
  await expect(page.locator('#plan-compare')).toBeVisible()
  await expect(page.locator('#plan-compare .premium-offer')).toHaveCount(2)
  await expect(current).toHaveCount(0)
  await expect(overview).toHaveCount(0)
  await page.getByRole('button', { name: '현재 이용권으로 돌아가기', exact: true }).click()
  await expect(current).toBeVisible()
  await expect(overview).toBeVisible()
  await expect(change).toBeFocused()
  await expect(page.getByRole('region', { name: '프리미엄 이용권', exact: true })).toHaveCount(0)
})

test('the 51st memory book is reachable and the original question appears before answers', async ({ page }) => {
  await login(page)
  await page.getByRole('button', { name: /생각 활동 전체 보기/ }).click()
  await page.getByRole('button', { name: '원문 보기 ↗', exact: true }).first().click()
  await expect(page.locator('.pd-original-question p')).not.toBeEmpty()
  await page.keyboard.press('Escape')
  await page.evaluate(() => {
    const original = window.fetch.bind(window)
    window.fetch = (input, init) => {
      const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, location.href)
      if (url.pathname.endsWith('/memory-books/rounds')) {
        const current = Number(url.searchParams.get('page') ?? 0), size = 50
        const all = Array.from({ length: 51 }, (_, i) => {
          const date = new Date('2026-11-23T00:00:00Z'); date.setUTCDate(date.getUTCDate() - i * 7)
          return { themeId: `test-theme-${i}`, weekStart: date.toISOString().slice(0, 10), title: `검증 이야기 ${i + 1}`, imageUrl: null, book: null }
        })
        return Promise.resolve(Response.json({ items: all.slice(current * size, (current + 1) * size), page: current, size, totalElements: 51, canCreate: true, lockedCount: 0 }))
      }
      return original(input, init)
    }
    history.pushState({}, '', '/parent/report?childId=demo-seoyun'); dispatchEvent(new PopStateEvent('popstate'))
  })
  const pager = page.getByRole('navigation', { name: '그림책 책장 페이지' })
  await pager.getByRole('button', { name: '다음 회차' }).click()
  await expect(page.getByText('검증 이야기 51', { exact: true })).toBeVisible()
  await expect(pager.getByRole('button', { name: '다음 회차' })).toBeDisabled()
  await pager.getByRole('button', { name: '이전 회차' }).click()
  await expect(page.getByText('검증 이야기 1', { exact: true })).toBeVisible()
})

test('onboarding remains usable when the browser cannot save welcome history', async ({ page }) => {
  await page.addInitScript(key => {
    localStorage.removeItem(key)
    const get = Storage.prototype.getItem, set = Storage.prototype.setItem
    Storage.prototype.getItem = function (name) {
      if (name === key) throw new DOMException('Storage disabled', 'SecurityError')
      return get.call(this, name)
    }
    Storage.prototype.setItem = function (name, value) {
      if (name === key) throw new DOMException('Storage disabled', 'SecurityError')
      return set.call(this, name, value)
    }
  }, parentTourWelcomeKey)
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await login(page)
  const guide = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: parentTourWelcomeTitle, exact: true }) })
  await expect(guide).toBeVisible()
  await guide.getByRole('button', { name: '안내 종료', exact: true }).click()
  await expect(guide).toHaveCount(0)
  await page.getByRole('button', { name: '안내받기', exact: true }).click()
  await expect(guide).toBeVisible()
  expect(errors).toEqual([])
})

test('unknown parent URLs show a recovery link @responsive', async ({ page }) => {
  await login(page)
  await page.goto('/parent/not-a-real-page')
  await expect(page.getByRole('heading', { name: '페이지를 찾을 수 없어요' })).toBeVisible()
  await page.getByRole('link', { name: '학습 현황으로', exact: true }).click()
  await expect(page.getByRole('heading', { name: '서윤의 학습 현황', exact: true })).toBeVisible()
})

test('failed workspace module provides Korean recovery actions', async ({ page, context }) => {
  await context.route(/\/src\/presentation\/parent\/ParentWorkspace\.tsx(?:\?.*)?$/, route => route.abort('failed'))
  await page.goto('/login')
  await page.getByRole('button', { name: '시연 계정으로 로그인', exact: true }).click()
  await expect(page.getByRole('heading', { name: '화면을 불러오지 못했어요' })).toBeVisible()
  await expect(page.getByRole('button', { name: '다시 불러오기' })).toBeVisible()
  await expect(page.getByRole('link', { name: '처음 화면으로' })).toBeVisible()
  await expect(page.getByText('Unexpected Application Error!')).toHaveCount(0)
})
