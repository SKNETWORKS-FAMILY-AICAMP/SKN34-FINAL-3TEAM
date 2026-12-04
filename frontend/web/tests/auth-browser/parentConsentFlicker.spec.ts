import { test, expect, type Page } from '@playwright/test'
import { parentTourSeenState } from '../support/parentTour.ts'

test.use({ storageState: parentTourSeenState('http://127.0.0.1:5279', 'synthetic') })

async function server(page: Page, premium: boolean, consented = false) {
  const state = { consented, calls: [] as string[] }
  const product = { id: 'premium', code: 'PREMIUM', name: '프리미엄 이용권', price: 14900, billingCycle: 'MONTHLY', childLimit: 1, active: true, features: {}, limits: {} }
  await page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      new MutationObserver(records => {
        for (const record of records) for (const node of record.addedNodes) {
          if (node instanceof Element) {
            const count = Number(node.matches('[data-role-layout="parent"]')) + node.querySelectorAll('[data-role-layout="parent"]').length
            if (count) document.documentElement.dataset.parentMounts = String(Number(document.documentElement.dataset.parentMounts ?? 0) + count)
          }
        }
      }).observe(document.body, { childList: true, subtree: true })
    })
  })
  await page.route(/https:\/\/fonts\.(googleapis|gstatic)\.com\//, route => route.abort())
  await page.route('**/api/v1/**', async route => {
    const request = route.request(), path = new URL(request.url()).pathname.replace('/api/v1', '')
    state.calls.push(request.method() + ' ' + path)
    const json = (value: unknown, status = 200) => route.fulfill({ status, json: value })
    if (path === '/auth/refresh') return json({ accessToken: 'synthetic-parent', role: 'PARENT', expiresIn: 900 })
    if (path === '/me') return json({ role: 'PARENT', authMethod: 'PASSWORD', loginId: 'synthetic', nextAction: state.consented ? 'READY' : 'CONSENT_REQUIRED', startPath: state.consented ? '/parent/journal' : '/parent/onboarding' })
    if (path === '/products') return json({ items: [product] })
    if (path === '/subscriptions') return json({ items: premium ? [{ subscriptionId: 'sub-1', childId: 'child', product, status: 'ACTIVE', autoRenew: true, billingRegistered: true, periodStart: '2026-11-20', periodEnd: '2026-12-20', nextBillingDate: '2026-12-20' }] : [] })
    if (path === '/payments') return json({ items: [] })
    if (path === '/consent-documents' || path === '/me/consents') return json({ items: [] })
    if (path === '/notifications/stream') return route.abort()
    if (!state.consented) return json({ status: 403, code: 'CONSENT_REQUIRED', title: '필수 동의가 필요합니다.' }, 403)
    if (path === '/children') return json({ items: [{ id: 'child', nickname: '별빛', grade: 3, birthYear: 2017 }] })
    if (path.endsWith('/entitlement')) return json({ childId: 'child', product, status: premium ? 'ACTIVE' : 'FREE', autoRenew: premium, refundPending: false, conversationEnabled: premium, narrativeEnabled: premium })
    if (path === '/notifications') return json({ items: [], page: 0, size: 20, hasNext: false })
    return json({ items: [] })
  })
  return state
}

for (const premium of [false, true]) for (const route of ['support', 'billing']) test(`${premium ? '유료' : '무료'} 계정의 동의 철회 후 ${route} 화면은 반복 조회·재생성하지 않는다`, async ({ page }, info) => {
  const state = await server(page, premium)
  await page.goto('/parent/' + route)
  await expect(page.getByRole('heading', { name: route === 'support' ? '문의·오류 신고' : '이용권·결제', exact: true })).toBeVisible()
  if (route === 'support') {
    await expect(page.getByRole('link', { name: '동의 확인하기', exact: true })).toBeVisible()
    await page.getByRole('button', { name: '학습 결과가 이상해요' }).click()
    await expect(page.getByRole('button', { name: '접수하기' })).toHaveCount(0)
  } else if (premium) {
    await expect(page.getByRole('heading', { name: '프리미엄 이용권 · 이용 중' })).toBeVisible()
    await page.getByText('결제수단·자동 갱신 관리', { exact: true }).click()
    await expect(page.getByRole('button', { name: '결제수단 변경', exact: true })).toBeDisabled()
    // 동의 철회 후에도 기존 구독 해지는 서버가 허용하는 회복 경로다.
    await expect(page.getByRole('button', { name: '자동 갱신 해지', exact: true })).toBeEnabled()
  }
  await page.evaluate(() => { for (let i = 0; i < 10; i++) dispatchEvent(new Event('sagomungchi:consent-required')) })
  await page.waitForTimeout(400)
  await expect(page.locator('html')).toHaveAttribute('data-parent-mounts', '1')
  expect(state.calls.filter(call => call === 'GET /me')).toHaveLength(1)
  expect(state.calls.some(call => /\/children|\/inquiries|\/error-reports/.test(call))).toBe(false)
  await expect(page).toHaveURL(new RegExp('/parent/' + route + '$'))
  await page.screenshot({ path: info.outputPath(`${premium ? 'paid' : 'free'}-${route}.png`), fullPage: true })
})

test('다른 탭의 동의 철회를 감지해도 허용 화면을 다시 만들지 않고 세션은 한 번 확인한다', async ({ page }) => {
  const state = await server(page, true, true)
  await page.goto('/parent/support?childId=child')
  await expect(page.getByLabel('제목', { exact: true })).toBeVisible()
  await page.getByLabel('제목', { exact: true }).fill('작성 중인 문의')
  state.consented = false
  await page.getByRole('button', { name: '학습 결과가 이상해요' }).click()
  await expect(page.getByRole('link', { name: '동의 확인하기', exact: true })).toBeVisible()
  await page.evaluate(() => { for (let i = 0; i < 10; i++) dispatchEvent(new Event('sagomungchi:consent-required')) })
  await page.waitForTimeout(400)
  await expect(page.locator('html')).toHaveAttribute('data-parent-mounts', '1')
  expect(state.calls.filter(call => call === 'GET /me')).toHaveLength(2)
  expect(state.calls.filter(call => call === 'GET /error-reports')).toHaveLength(1)
  await expect(page).toHaveURL(/\/parent\/support\?/)
})
