import { test, expect } from '@playwright/test'
import type { Page } from '@playwright/test'

async function login(page: Page) {
  await page.goto('/login')
  await page.getByRole('button', { name: '시연 계정으로 로그인', exact: true }).click()
  await expect(page).toHaveURL(/parent\/journal/)
}

test('#1180: 거래 목록에 없는 자녀 이용권을 학습 현황과 결제 화면에서 함께 표시한다 @responsive', async ({ page }) => {
  await page.addInitScript(() => {
    const fetchApi = window.fetch.bind(window)
    window.fetch = async (input, init) => {
      const path = new URL(input instanceof Request ? input.url : String(input), location.href).pathname
      if (path === '/api/v1/subscriptions') return Response.json({ items: [] })
      const response = await fetchApi(input, init)
      if (path !== '/api/v1/children/demo-seoyun/entitlement' || !response.ok) return response
      const entitlement = await response.json()
      return Response.json({ ...entitlement, product: { ...entitlement.product, name: '프리미엄 (사용자 테스트)' } })
    }
  })
  await login(page)
  await page.goto('/parent/journal?childId=demo-seoyun')
  await expect(page.getByText('이용권에 리포트 요약·근거 인용이 포함됩니다.', { exact: true })).toBeVisible()

  await page.goto('/parent/billing?childId=demo-seoyun')
  const current = page.getByRole('region', { name: '현재 구독', exact: true })
  await expect(current.getByRole('heading', { name: '프리미엄 (사용자 테스트) · 이용 중', exact: true })).toBeVisible()
  await expect(current.getByText('이 자녀의 구독이 없습니다.', { exact: false })).toHaveCount(0)
  await expect(current.getByText('결제수단·자동 갱신 관리')).toHaveCount(0)
  await expect(page.getByRole('region', { name: '프리미엄 이용권', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: '이용권 변경', exact: true }).click()
  await expect(page.getByRole('link', { name: '현재 이용권 확인', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '결제수단 선택', exact: true })).toHaveCount(0)

  await page.goto('/parent/billing?childId=demo-doyun')
  await expect(page.getByRole('region', { name: '현재 이용권', exact: true })).toContainText('무료 이용 중')
  await expect(page.locator('.premium-offer')).toHaveCount(0)
  await page.getByRole('button', { name: '이용권 변경', exact: true }).click()
  await expect(page.getByRole('button', { name: '결제수단 선택', exact: true })).toBeEnabled()
})

test('free users compare real plans and subscribers open the same plans without creating purchases @responsive', async ({ page }, info) => {
  const mutations: string[] = []
  page.on('request', request => {
    if (request.method() !== 'GET' && /\/api\/v1\/(orders|subscriptions)(\/|$)/.test(new URL(request.url()).pathname)) mutations.push(request.url())
  })
  await login(page)
  await page.goto('/parent/billing?childId=demo-doyun')
  const offer = page.getByRole('region', { name: '프리미엄 이용권', exact: true })
  const free = page.getByRole('region', { name: '무료 이용권', exact: true })
  const overview = page.getByRole('region', { name: '현재 이용권', exact: true })
  await expect(overview).toContainText('무료 이용 중')
  await expect(overview.locator('.premium-price strong')).toHaveText('0원')
  await expect(overview.getByRole('listitem').filter({ hasText: '생각 유형별 추가 미션' })).toHaveCount(0)
  await expect(overview.getByRole('listitem').filter({ hasText: '추억 그림책' })).toContainText('표지만 · 최근 4주')
  await expect(page.locator('.premium-offer')).toHaveCount(0)
  await expect(page.getByRole('region', { name: '현재 구독', exact: true })).toHaveCount(0)
  await page.screenshot({ path: info.outputPath('free-current-plan.png') })
  await page.getByRole('button', { name: '이용권 변경', exact: true }).click()
  await expect(page).toHaveURL(/childId=demo-doyun#plan-compare$/)
  await expect(overview).toHaveCount(0)
  await expect(offer).toHaveCount(1)
  await expect(free).toHaveCount(1)
  await expect(free.locator('.premium-price strong')).toHaveText('0원')
  await expect(free.getByRole('button', { name: '현재 이용권', exact: true })).toBeDisabled()
  await expect(offer.locator('.premium-price strong')).toHaveText('14,900원')
  await expect(offer.getByRole('button', { name: '결제수단 선택', exact: true })).toBeEnabled()
  for (const label of ['생각 유형별 추가 미션', '한 주의 기록·이번 주 저녁 질문', '대표 답변 설명', '기록에 물어보기']) {
    const excluded = free.getByRole('listitem').filter({ hasText: label })
    const included = offer.getByRole('listitem').filter({ hasText: label })
    await expect(excluded).toBeVisible()
    await expect(excluded).toHaveAttribute('data-availability', 'unavailable')
    await expect(excluded).toHaveAttribute('aria-label', `${label}: 미포함`)
    await expect(excluded.locator('svg.lucide-lock-keyhole')).toBeVisible()
    await expect(excluded).not.toContainText('미포함')
    await expect(included).toBeVisible()
    await expect(included).toHaveAttribute('data-availability', 'included')
    await expect(included).not.toContainText('미포함')
  }
  const freeMemoryBook = free.getByRole('listitem').filter({ hasText: '추억 그림책' })
  await expect(freeMemoryBook).toContainText('표지만 · 최근 4주')
  await expect(freeMemoryBook).not.toContainText('미포함')
  await expect(offer.getByRole('listitem').filter({ hasText: '추억 그림책' })).toContainText('전체 보기 + 발급 하루 3권')
  await expect(page.locator('.premium-comparison')).toHaveCount(0)
  await expect(page.getByRole('table')).toHaveCount(0)
  await page.screenshot({ path: info.outputPath('premium-offer.png') })
  await offer.locator('.premium-benefit-group').first().scrollIntoViewIfNeeded()
  await page.screenshot({ path: info.outputPath('premium-benefits.png') })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
  await page.goto('/parent/billing?childId=demo-seoyun')
  const current = page.getByRole('region', { name: '현재 구독', exact: true })
  await expect(current.getByRole('heading', { name: '프리미엄 · 이용 중', exact: true })).toBeVisible()
  await expect(overview.locator('.premium-price strong')).toHaveText('14,900원')
  await expect(overview.getByRole('listitem').filter({ hasText: '생각 유형별 추가 미션' })).toBeVisible()
  await expect(offer).toHaveCount(0)
  await expect(free).toHaveCount(0)
  const change = page.getByRole('button', { name: '이용권 변경', exact: true })
  await expect(change).toBeVisible()
  await page.screenshot({ path: info.outputPath('premium-management.png') })
  await change.click()
  const catalog = page.getByRole('region', { name: '이용권 변경', exact: true })
  await expect(catalog.getByRole('heading', { name: '이용권 변경', exact: true })).toBeFocused()
  await expect(current).toHaveCount(0)
  await expect(overview).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => {
    const topbar = document.querySelector('.ws-parent-topbar')?.getBoundingClientRect()
    const heading = document.querySelector('#available-plans-title')?.getBoundingClientRect()
    return !!topbar && !!heading && heading.top >= topbar.bottom && heading.bottom <= innerHeight
  })).toBe(true)
  await expect(offer.getByText('이용 중', { exact: true })).toBeVisible()
  await expect(offer.getByRole('button', { name: '현재 이용권', exact: true })).toBeDisabled()
  await expect(offer.getByRole('link', { name: '현재 구독 관리', exact: true })).toBeVisible()
  await expect(offer.getByRole('button', { name: '결제수단 선택', exact: true })).toHaveCount(0)
  await expect(free.getByRole('button', { name: '무료로 전환', exact: true })).toBeEnabled()
  await expect(catalog.locator('.premium-offer')).toHaveCount(2)
  await expect(catalog).not.toContainText('시안')
  await expect(catalog.locator('.premium-price strong')).toHaveText(['0원', '14,900원'])
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
  await page.screenshot({ path: info.outputPath('premium-subscribed.png') })
  await catalog.screenshot({ path: info.outputPath('premium-change-plans.png'), style: '.ws-parent-topbar, .ws-bottom-nav { visibility:hidden !important; }' })
  await offer.getByRole('link', { name: '현재 구독 관리', exact: true }).click()
  await expect(page).toHaveURL(/childId=demo-seoyun#current-subscriptions$/)
  await expect(current).toBeVisible()
  await expect(overview).toBeVisible()
  await expect(catalog).toHaveCount(0)
  await change.click()
  await page.getByRole('button', { name: '현재 이용권으로 돌아가기', exact: true }).click()
  await expect(catalog).toHaveCount(0)
  await expect(offer).toHaveCount(0)
  await expect(change).toBeFocused()
  expect(mutations).toEqual([])
  await page.goto('/parent/billing?childId=demo-doyun#plan-compare')
  await expect(catalog.getByRole('heading', { name: '이용권 변경', exact: true })).toBeVisible()
  await expect(catalog.locator('.premium-offer')).toHaveCount(2)
  await expect(overview).toHaveCount(0)
})

test('switching to free and resuming renewal require confirmation while the paid period stays available @responsive', async ({ page }) => {
  const mutations: { method: string; path: string }[] = []
  page.on('request', request => {
    const path = new URL(request.url()).pathname
    if (request.method() !== 'GET' && /\/api\/v1\/(orders|subscriptions)(\/|$)/.test(path)) mutations.push({ method: request.method(), path })
  })
  await login(page)
  await page.goto('/parent/billing?childId=demo-seoyun')
  const current = page.getByRole('region', { name: '현재 구독', exact: true })
  await expect(current.getByRole('heading', { name: '프리미엄 · 이용 중', exact: true })).toBeVisible()
  const period = current.locator('.subscription-facts > div').filter({ has: page.getByText('이용 기간', { exact: true }) }).locator('dd')
  const originalPeriod = await period.textContent()
  await page.getByRole('button', { name: '이용권 변경', exact: true }).click()
  const free = page.getByRole('region', { name: '무료 이용권', exact: true })
  await free.getByRole('button', { name: '무료로 전환', exact: true }).click()
  const cancel = page.getByRole('dialog', { name: '자동 갱신 해지', exact: true })
  await expect(cancel).toBeVisible()
  await expect(cancel).toContainText('이번 해지는 환불 요청이 아니에요.')
  expect(mutations).toEqual([])
  await cancel.getByRole('button', { name: '이용권 유지', exact: true }).click()
  await expect(cancel).toHaveCount(0)
  expect(mutations).toEqual([])

  await free.getByRole('button', { name: '무료로 전환', exact: true }).click()
  await cancel.getByRole('button', { name: '내용 확인 후 적용', exact: true }).click()
  await expect(cancel).toHaveCount(0)
  await expect.poll(() => mutations.map(m => m.method)).toEqual(['DELETE'])
  expect(mutations[0].path).toMatch(/^\/api\/v1\/subscriptions\/[^/]+\/auto-renewal$/)
  await expect(free.getByRole('button', { name: '이용 기간 종료 후 무료로 전환', exact: true })).toBeDisabled()

  await page.getByRole('button', { name: '현재 이용권으로 돌아가기', exact: true }).click()
  await expect(current.getByRole('heading', { name: '프리미엄 · 이용 중', exact: true })).toBeVisible()
  await expect(period).toHaveText(originalPeriod!)
  await current.getByRole('button', { name: '자동 갱신 해지 철회', exact: true }).click()
  const resume = page.getByRole('dialog', { name: '자동 갱신 해지 철회', exact: true })
  await expect(resume).toContainText('등록한 결제수단으로 표시된 금액이 매월 자동 결제됩니다.')
  expect(mutations.map(m => m.method)).toEqual(['DELETE'])
  await resume.getByRole('button', { name: '내용 확인 후 적용', exact: true }).click()
  await expect(resume).toHaveCount(0)
  await expect.poll(() => mutations.map(m => m.method)).toEqual(['DELETE', 'PUT'])
  expect(mutations[1].path).toBe(mutations[0].path)
  await expect(current.getByRole('button', { name: '자동 갱신 해지', exact: true })).toBeEnabled()
  await expect(period).toHaveText(originalPeriod!)
})

test('premium price follows the product API and never falls back to a candidate @responsive', async ({ page }, info) => {
  await page.addInitScript(() => {
    let price = 9900
    window.addEventListener('premium-test-price', event => { price = (event as CustomEvent<number>).detail })
    const original = window.fetch.bind(window)
    window.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input), location.href)
      const response = await original(input, init)
      if (url.pathname !== '/api/v1/products') return response
      if (price < 0) return Response.json({ title: '상품 조회 실패', status: 503, code: 'PRODUCTS_UNAVAILABLE' }, { status: 503 })
      const data = await response.json()
      return Response.json({ ...data, items: data.items.map((p: { code: string; price: number }) => p.code === 'PREMIUM' ? { ...p, price } : p) })
    }
  })
  await login(page)
  await page.goto('/parent/billing?childId=demo-doyun')
  await page.getByRole('button', { name: '이용권 변경', exact: true }).click()
  for (const price of [9900, 12900, 14900, 19900]) {
    await page.evaluate(price => { window.dispatchEvent(new CustomEvent('premium-test-price', { detail: price })); window.dispatchEvent(new Event('focus')) }, price)
    await expect(page.getByRole('region', { name: '프리미엄 이용권', exact: true }).locator('.premium-price strong')).toHaveText(`${price.toLocaleString('ko-KR')}원`)
  }
  await page.evaluate(() => { window.dispatchEvent(new CustomEvent('premium-test-price', { detail: -1 })); window.dispatchEvent(new Event('focus')) })
  await expect(page.getByRole('alert').filter({ hasText: '상품 조회 실패' })).toBeVisible()
  // A previously cached product must not offer a new purchase after a failed product refresh.
  await expect(page.getByRole('button', { name: '결제수단 선택', exact: true })).toBeDisabled()
  await page.screenshot({ path: info.outputPath('premium-error.png') })
})

test('catalog includes every active monthly product and checkout keeps the chosen product @responsive', async ({ page, context }, info) => {
  await context.addInitScript(() => {
    const original = window.fetch.bind(window)
    window.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input), location.href)
      if (url.pathname === '/api/v1/orders') {
        const body = JSON.parse(String(init?.body ?? '{}'))
        if (body.productId === 'catalog-extra') return Response.json({ orderId: 'catalog-checkout', childId: body.childId, productId: body.productId, amount: 18000, orderName: '추가 이용권 · 검사 전용' }, { status: 201 })
      }
      if (url.pathname === '/api/v1/payments/catalog-checkout') return Response.json({ orderId: 'catalog-checkout', childId: 'demo-doyun', amount: 18000, status: 'PENDING', paymentId: null, entitlementStatus: null, approvedAt: null, failureCode: null })
      const response = await original(input, init)
      if (url.pathname !== '/api/v1/products') return response
      const data = await response.json()
      const base = data.items.find((p: { code: string }) => p.code === 'PREMIUM')
      return Response.json({ ...data, items: [...data.items,
        { ...base, id: 'catalog-extra', code: 'CATALOG_EXTRA', name: '추가 이용권 · 검사 전용', price: 18000 },
        { ...base, id: 'catalog-retired', code: 'CATALOG_RETIRED', name: '판매 종료 상품', active: false },
      ] })
    }
  })
  await login(page)
  await page.goto('/parent/billing?childId=demo-doyun')
  await page.getByRole('button', { name: '이용권 변경', exact: true }).click()
  const catalog = page.getByRole('region', { name: '이용권 변경', exact: true })
  await expect(catalog.locator('.premium-offer')).toHaveCount(3)
  await expect(catalog.getByRole('region', { name: '무료 이용권', exact: true })).toBeVisible()
  await expect(catalog.getByRole('heading', { name: '판매 종료 상품', exact: true })).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
  await page.screenshot({ path: info.outputPath('premium-catalog-multiple.png') })
  const extra = catalog.getByRole('region', { name: '추가 이용권 · 검사 전용 이용권', exact: true })
  const opened = page.waitForEvent('popup')
  await extra.getByRole('button', { name: '결제수단 선택', exact: true }).click()
  const checkout = await opened
  await checkout.waitForURL('**/parent/billing?**')
  expect(new URL(checkout.url()).searchParams.get('productId')).toBe('catalog-extra')
  expect(new URL(checkout.url()).searchParams.get('childId')).toBe('demo-doyun')
  await expect(checkout.getByRole('button', { name: '18,000원 결제하기', exact: true })).toBeEnabled()
  await checkout.close()
})
