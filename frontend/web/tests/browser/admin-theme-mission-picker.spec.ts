import { test, expect } from '@playwright/test'

// 게시 관리 테마 편집의 요일 문제 후보: 첫 페이지 20개만 받던 문제(게시 미션이 20개를 넘으면 연결 미션이 대체 문구로 보임)
test('요일 문제 후보는 테마 학년의 게시 미션을 100개 단위로 끝까지 받는다', async ({ page }) => {
  await page.route(/https:\/\/fonts\.(googleapis|gstatic)\.com\//, route => route.abort())
  const picks: URLSearchParams[] = []
  page.on('request', req => {
    const url = new URL(req.url())
    if (url.pathname.endsWith('/admin/missions') && url.searchParams.get('status') === 'PUBLISHED') picks.push(url.searchParams)
  })
  await page.goto('/admin/login')
  await page.getByLabel('로그인 ID', { exact: true }).fill('admin@example.test')
  await page.getByRole('button', { name: '로그인', exact: true }).click()
  await expect(page).toHaveURL(/\/admin\/home/)
  const menu = page.getByRole('button', { name: '메뉴', exact: true })
  if (await menu.isVisible()) await menu.click()
  await page.getByRole('navigation', { name: '관리자 메뉴' }).getByRole('link', { name: '게시 관리', exact: true }).click()
  await page.getByRole('button', { name: '새 테마', exact: true }).click()

  // 목 데이터에는 게시 미션이 없어 학년별 안내가 보인다(실제 후보 채우기는 learning 목록 API가 같은 조건으로 응답)
  await expect(page.getByRole('note').filter({ hasText: '초3에 맞는 게시된 미션이 없어' })).toBeVisible()
  await expect.poll(() => picks.at(-1)?.get('grade')).toBe('3')
  expect(picks.at(-1)?.get('size')).toBe('100')
  expect(picks.at(-1)?.get('page')).toBe('0')

  await page.getByLabel('학년', { exact: true }).selectOption('G6')
  await expect.poll(() => picks.at(-1)?.get('grade')).toBe('6')
  await expect(page.getByRole('note').filter({ hasText: '초6에 맞는 게시된 미션이 없어' })).toBeVisible()
})
