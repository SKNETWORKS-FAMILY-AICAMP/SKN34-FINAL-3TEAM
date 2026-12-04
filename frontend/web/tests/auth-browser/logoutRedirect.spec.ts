import { test, expect } from '@playwright/test'
import type { BrowserContext, Page } from '@playwright/test'

type Role = 'ADMIN' | 'PARENT'

/** 로그아웃 뒤 역할에 맞는 로그인 화면으로 가는지 합성 API로 확인한다(#1205). */
async function server(context: BrowserContext, role: Role) {
  const state = { loggedOut: false, logouts: 0 }
  const startPath = role === 'ADMIN' ? '/admin/home' : '/parent/settings'
  await context.route(/https:\/\/fonts\.(googleapis|gstatic)\.com\//, route => route.abort())
  await context.route('**/api/v1/**', async route => {
    const url = new URL(route.request().url()), path = url.pathname.replace('/api/v1', '')
    const json = (body: unknown, status = 200) => route.fulfill({ status, json: body })
    if (path === '/auth/logout') { state.loggedOut = true; state.logouts++; return route.fulfill({ status: 204 }) }
    if (path === '/auth/refresh') return state.loggedOut ? json({ code: 'UNAUTHENTICATED' }, 401)
      : json({ role, accessToken: `synthetic-${role}`, expiresIn: 900, nextAction: 'READY', startPath })
    if (path === '/notifications/stream') return route.abort('failed')
    if (path === '/notifications') return json({ items: [], page: 0, size: 20, hasNext: false })
    if (state.loggedOut) return json({ code: 'UNAUTHENTICATED' }, 401)
    if (path === '/me') return json(role === 'ADMIN'
      ? { role, userId: 'synthetic-admin', name: '합성 운영자', email: 'admin@example.test', permissions: ['CONTENT', 'SERVICE_OPS'], nextAction: 'READY', startPath }
      : { role, userId: 'synthetic-parent', name: '합성 보호자', email: 'parent@example.test', permissions: [], nextAction: 'READY', startPath, child: null })
    if (path === '/admin/overview') return json({ period: { from: url.searchParams.get('from'), to: url.searchParams.get('to') }, inclusionRule: '합성',
      learning: { attempts: 0, completedAttempts: 0, students: 0, inclusionRule: '합성' }, jobCounts: [] })
    if (path === '/admin/missions') return json({ items: [], page: 0, size: 20, totalElements: 0, counts: [] })
    if (path === '/admin/jobs') return json({ items: [], page: 0, size: 20, totalElements: 0 })
    return json({ status: 404, code: 'NOT_FOUND' }, 404)
  })
  return state
}

/** 로그아웃 뒤 거쳐 간 주소를 모두 기록한다. 잠깐이라도 학부모 로그인으로 가면 실패로 본다. */
async function trackPaths(page: Page) {
  const paths: string[] = []
  page.on('framenavigated', frame => { if (frame === page.mainFrame()) paths.push(new URL(frame.url()).pathname) })
  await page.exposeFunction('reportPath', (path: string) => paths.push(path))
  await page.addInitScript(() => {
    const report = () => (window as unknown as { reportPath: (p: string) => void }).reportPath(location.pathname)
    for (const name of ['pushState', 'replaceState'] as const) {
      const original = history[name].bind(history)
      history[name] = (...args: Parameters<History['pushState']>) => { original(...args); report() }
    }
  })
  return paths
}

test('관리자 로그아웃은 학부모 로그인을 거치지 않고 관리자 로그인으로 간다', async ({ context, page }) => {
  const state = await server(context, 'ADMIN')
  const paths = await trackPaths(page)
  await page.goto('/admin/home')
  await expect(page.getByRole('button', { name: '로그아웃' })).toBeVisible()
  paths.length = 0
  await page.getByRole('button', { name: '로그아웃' }).click()
  await expect(page).toHaveURL(/\/admin\/login$/)
  await page.waitForTimeout(300)
  expect(state.logouts).toBe(1)
  expect(paths).not.toContain('/login')
  await expect(page).toHaveURL(/\/admin\/login$/)
})

test('다른 탭에서 로그아웃해도 관리자 탭은 관리자 로그인으로 간다', async ({ context }) => {
  await server(context, 'ADMIN')
  const admin = await context.newPage(), other = await context.newPage()
  await admin.goto('/admin/home')
  await expect(admin.getByRole('button', { name: '로그아웃' })).toBeVisible()
  await other.goto('/admin/home')
  await other.getByRole('button', { name: '로그아웃' }).click()
  await expect(other).toHaveURL(/\/admin\/login$/)
  await expect(admin).toHaveURL(/\/admin\/login$/)
})

test('학부모 로그아웃은 지금처럼 학부모 로그인으로 간다(같은 탭·다른 탭)', async ({ context }) => {
  await server(context, 'PARENT')
  const parent = await context.newPage(), other = await context.newPage()
  await parent.goto('/parent/settings')
  await expect(parent.getByRole('button', { name: '로그아웃' }).first()).toBeVisible()
  await other.goto('/parent/settings')
  await other.getByRole('button', { name: '로그아웃' }).first().click()
  await expect(other).toHaveURL(/\/login$/)
  await expect(parent).toHaveURL(/\/login$/)
  expect(new URL(parent.url()).pathname).toBe('/login')
})
