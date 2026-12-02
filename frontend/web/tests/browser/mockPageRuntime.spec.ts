import { test, expect } from '@playwright/test'

test('로컬 시연은 워커 종료와 새로고침 뒤에도 로그인·재로그인이 되고 API를 실제 서버로 보내지 않는다', async ({ page, context }) => {
  const networkApiRequests: string[] = []
  // Any request escaping the page mock fails the test instead of reaching a real backend.
  await page.route('**/api/v1/**', async route => {
    networkApiRequests.push(new URL(route.request().url()).pathname)
    await route.fulfill({ status: 502, json: { code: 'UNEXPECTED_REAL_API', title: '목업 밖으로 요청이 나갔습니다.' } })
  })
  await page.goto('/login')
  await page.getByRole('button', { name: '시연 계정으로 로그인', exact: true }).click()
  await expect(page).toHaveURL(/\/parent\/journal\?childId=/)
  await expect(page.getByRole('button', { name: '로그아웃', exact: true })).toBeVisible()

  // Reproduce the worker lifecycle event that used to discard activeClientIds.
  await page.evaluate(async () => {
    await navigator.serviceWorker.register('/mockServiceWorker.js')
    await navigator.serviceWorker.ready
  })
  const cdp = await context.newCDPSession(page)
  await cdp.send('ServiceWorker.enable')
  await cdp.send('ServiceWorker.stopAllWorkers')
  const current = await page.evaluate(async () => {
    const modulePath = '/src/data/apiClient.ts'
    const client = await import(modulePath)
    return await client.apiFetch('/me') as { role: string }
  })
  expect(current.role).toBe('PARENT')

  await page.reload()
  // Switching from the previous worker unregisters it and may reload once more.
  await expect(page.getByRole('button', { name: '로그아웃', exact: true })).toBeVisible()
  await expect(page).toHaveURL(/\/parent\/journal/)
  await page.getByRole('button', { name: '로그아웃', exact: true }).click()
  await expect(page).toHaveURL(/\/login$/)
  await page.getByRole('button', { name: '시연 계정으로 로그인', exact: true }).click()
  await expect(page).toHaveURL(/\/parent\/journal/)

  const unknown = await page.evaluate(async () => {
    const response = await fetch('/api/v1/mock-runtime-unhandled-probe')
    const body = await response.json()
    return { status: response.status, code: body.code }
  })
  expect(unknown).toEqual({ status: 501, code: 'MOCK_NOT_IMPLEMENTED' })
  expect(networkApiRequests).toEqual([])
})
