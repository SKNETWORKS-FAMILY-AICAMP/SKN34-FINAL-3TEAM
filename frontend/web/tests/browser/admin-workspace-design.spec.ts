import { test, expect } from '@playwright/test'
import type { Page } from '@playwright/test'

async function login(page: Page, email = 'admin@example.test') {
  await page.route(/https:\/\/fonts\.(googleapis|gstatic)\.com\//, route => route.abort())
  await page.goto('/admin/login')
  await page.getByLabel('로그인 ID', { exact: true }).fill(email)
  await page.getByRole('button', { name: '로그인', exact: true }).click()
  await expect(page).toHaveURL(/\/admin\/home/)
  await expect(page.getByRole('heading', { name: '운영 홈', exact: true })).toBeVisible()
}
async function openMenu(page: Page) {
  const button = page.getByRole('button', { name: '메뉴', exact: true })
  if (await button.isVisible()) await button.click()
}
async function navigate(page: Page, label: string) {
  await openMenu(page)
  await page.getByRole('navigation', { name: '관리자 메뉴' }).getByRole('link', { name: label, exact: true }).click()
}

test('메뉴 검색은 승인된 메뉴만 찾고 이동 후 모바일 메뉴를 닫는다 @responsive', async ({ page }) => {
  await login(page, 'ops@example.test')
  await openMenu(page)
  const nav = page.getByRole('navigation', { name: '관리자 메뉴' })
  await page.getByLabel('관리자 메뉴 찾기').fill('결제')
  await expect(nav.getByRole('link')).toHaveCount(0)
  await expect(page.getByText('일치하는 메뉴가 없습니다.')).toBeVisible()
  await page.getByLabel('메뉴 검색 지우기').click()
  await page.getByLabel('관리자 메뉴 찾기').fill('모델')
  await expect(nav.getByRole('link')).toHaveCount(1)
  await nav.getByRole('link', { name: '모델·프롬프트', exact: true }).click()
  await expect(page).toHaveURL(/\/admin\/models/)
  await expect(page.getByRole('heading', { name: '모델·프롬프트', exact: true })).toBeVisible()
  const button = page.getByRole('button', { name: '메뉴', exact: true })
  if (await button.isVisible()) {
    await expect(button).toHaveAttribute('aria-expanded', 'false')
    await button.click()
    await page.keyboard.press('Escape')
    await expect(button).toBeFocused()
    await expect(nav).toBeHidden()
    await button.click()
    await page.getByRole('button', { name: '메뉴 바깥 닫기' }).click({ position: { x: 350, y: 100 } })
    await expect(nav).toBeHidden()
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false)
})

test('낮은 화면에서 관리자 프로필을 열고 닫거나 마지막 메뉴로 스크롤해도 프로필은 하단에 남는다 @responsive', async ({ page }) => {
  await page.setViewportSize({ ...page.viewportSize()!, height: 420 })
  await login(page, 'ops@example.test')
  await openMenu(page)
  const profile = page.locator('details.ad-sidebar-profile')
  const summary = profile.getByLabel('관리자 계정 및 권한 안내')
  const permissions = profile.getByText('서비스 운영', { exact: true })
  const scroller = page.locator('.ad-nav-scroll')
  const nav = scroller.getByRole('navigation', { name: '관리자 메뉴' })
  const last = nav.getByRole('link').last()
  await expect(last).toHaveAccessibleName('표현 검토')
  await expect(nav.getByRole('link')).toHaveCount(9)
  await expect(summary).toContainText('이용 가능한 메뉴 9개')
  await expect(summary).toBeInViewport({ ratio: 1 })
  await expect(permissions).toBeHidden()
  await summary.focus()
  await summary.press('Enter')
  await expect(profile.getByText('승인 권한', { exact: true })).toBeVisible()
  await expect(permissions).toBeVisible()
  await summary.press('Enter')
  await expect(permissions).toBeHidden()

  const footerTop = (await profile.boundingBox())!.y
  await expect.poll(() => scroller.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true)
  await last.scrollIntoViewIfNeeded()
  await expect.poll(() => scroller.evaluate(el => el.scrollTop)).toBeGreaterThan(0)
  await expect(last).toBeInViewport({ ratio: 1 })
  await expect(summary).toBeInViewport({ ratio: 1 })
  expect((await profile.boundingBox())!.y).toBe(footerTop)
  await last.click()
  await expect(page).toHaveURL(/\/admin\/expressions/)
})

test('주간 테마 요청을 취소하면 목록 필터를 유지하고 새 요청을 빈 양식으로 연다 @responsive', async ({ page }) => {
  await login(page)
  await navigate(page, '주간 테마 검수')
  const shelf = page.getByRole('region', { name: '주간 테마 목록', exact: true })
  const gradeFilter = shelf.getByLabel('학년 선택')
  const request = page.getByRole('button', { name: '테마 추가 생성 요청' })
  const dialog = page.getByRole('dialog', { name: '테마 추가 생성 요청' })
  await gradeFilter.selectOption('G4')
  await request.click()
  await expect(dialog.getByLabel('생성 학년')).toHaveValue('G4')
  await dialog.getByLabel('테마 주제 키워드').fill('우리 동네 도서관')
  await dialog.getByRole('button', { name: '취소' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(gradeFilter).toHaveValue('G4')
  await request.click()
  await expect(dialog.getByLabel('테마 주제 키워드')).toHaveValue('')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false)
})

test('환불 검토는 상세 패널에서 확인하고 명시적 확정 전에는 요청하지 않는다 @responsive', async ({ page }) => {
  await login(page)
  await navigate(page, '결제·환불')
  await expect(page.getByLabel('집계 시작일')).toHaveCount(0)
  await page.getByLabel('현재 페이지 환불 검색').fill('demo-refund-1')
  const select = page.getByRole('button', { name: 'demo-refund-1 환불 선택', exact: true })
  await expect(page.getByRole('button', { name: 'demo-refund-2 환불 선택', exact: true })).toHaveCount(0)
  const requests: string[] = []
  page.on('request', r => { if (r.method() === 'POST' && r.url().includes('/refund-requests/')) requests.push(r.url()) })
  await select.click()
  const dialog = page.getByRole('dialog', { name: '환불 검토', exact: true })
  await expect(dialog).toBeVisible()
  const approve = dialog.getByRole('button', { name: '환불 승인 요청', exact: true })
  await expect(approve).toBeDisabled()
  for (const check of await dialog.getByRole('checkbox').all()) await check.check()
  await approve.click()
  await expect(dialog.getByRole('button', { name: '처리 확정', exact: true })).toBeVisible()
  expect(requests).toEqual([])
  await dialog.getByRole('button', { name: '취소', exact: true }).click()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(select).toBeFocused()
  await page.getByRole('button', { name: '거래 내역', exact: true }).click()
  await expect(page.getByLabel('집계 시작일')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false)
})

test('감사 이력 검색과 결과 필터를 초기화하면 원래 목록이 유지된다 @responsive', async ({ page }) => {
  await login(page)
  await page.evaluate(async () => {
    const path = '/src/mocks/fixtures/admin/operations.ts'
    const { audits } = await import(path)
    const createdAt = new Date().toISOString()
    audits.push(
      { id: 'test-audit-model', actorUserId: 'test-ops', action: 'MODEL_ACTIVATE', targetType: 'MODEL_VERSION', targetId: 'prompt-1', result: 'SUCCESS', createdAt, detail: { scopes: ['judgment/grade-3/narrative'] } },
      { id: 'test-audit-job', actorUserId: 'test-ops', action: 'JOB_RETRY', targetType: 'REPORT', targetId: 'job-1', result: 'FAILURE', createdAt },
      { id: 'test-audit-mission', actorUserId: 'test-ops', action: 'MISSION_PUBLISH', targetType: 'MISSION', targetId: 'mission-1', result: 'SUCCESS', createdAt },
    )
  })
  await navigate(page, '감사 이력')
  const search = page.getByLabel('조회된 감사 이력 검색')
  const table = page.getByRole('table')
  const modelRow = table.getByRole('row').filter({ hasText: '모델 버전 활성화' })
  await expect(modelRow).toBeVisible()
  const count = await table.locator('tbody tr').count()
  await search.fill('모델 버전 활성화')
  await expect(table.locator('tbody tr')).toHaveCount(1)
  await search.fill('MODEL_ACTIVATE')
  await expect(table.locator('tbody tr')).toHaveCount(1)
  await modelRow.getByText('모델 버전 조치 상세', { exact: true }).click()
  await expect(modelRow.getByText('초3 · 서술형 판정', { exact: true })).toBeVisible()
  await search.clear()
  await expect(table.getByText('작업 재처리', { exact: true })).toBeVisible()
  await expect(table.getByText('미션 게시', { exact: true })).toBeVisible()
  await search.fill('존재하지않는-감사기록')
  await expect(page.getByText('검색 조건에 맞는 이력이 없습니다.', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '검색 초기화', exact: true }).click()
  await expect(search).toHaveValue('')
  await expect(page.locator('.ad-audit-ledger tbody tr')).toHaveCount(count)
  await page.getByRole('button', { name: '실패', exact: true }).click()
  await expect(page.locator('.ad-audit-ledger tbody .ad-badge').filter({ hasText: '성공' })).toHaveCount(0)
  await page.getByRole('button', { name: '전체 결과', exact: true }).click()
  await expect(page.locator('.ad-audit-ledger tbody tr')).toHaveCount(count)
})

test('문의함과 공지 작업을 분리하고 상세 창을 키보드로 닫는다 @responsive', async ({ page }) => {
  await login(page)
  await navigate(page, '문의·공지')
  await expect(page.getByRole('button', { name: '새 공지', exact: true })).toHaveCount(0)
  const inquiry = page.getByRole('button', { name: '학습 기록은 어디서 확인하나요? 문의 선택', exact: true })
  await inquiry.click()
  const dialog = page.getByRole('dialog', { name: '문의 답변', exact: true })
  await expect(dialog.getByLabel('문의 답변', { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(inquiry).toBeFocused()
  await page.getByRole('button', { name: '공지·점검', exact: true }).click()
  await page.getByRole('button', { name: '새 공지', exact: true }).click()
  await expect(page.getByRole('dialog', { name: '공지 작성', exact: true }).getByLabel('공지 제목')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: '새 공지', exact: true })).toBeFocused()
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false)
})

test('2560px에서 학습 카드와 작업·문의 행은 내용에 맞는 높이를 쓴다', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'laptop', '대형 데스크톱 창 레이아웃')
  await page.setViewportSize({ width: 2560, height: 1440 })
  await login(page)
  const metric = page.getByRole('region', { name: '학습 현황' }).getByRole('article').first()
  const jobRow = page.getByRole('region', { name: '처리 현황 표' }).locator('tbody tr').first()
  await expect(metric).toBeVisible()
  await expect(jobRow).toBeVisible()
  expect((await metric.boundingBox())!.height, '학습 지표 카드').toBeLessThan(150)
  expect((await jobRow.boundingBox())!.height, '처리 현황 행').toBeLessThan(68)
  await navigate(page, '문의·공지')
  const inquiry = page.getByRole('button', { name: '학습 기록은 어디서 확인하나요? 문의 선택', exact: true })
  await expect(inquiry).toBeVisible()
  expect((await inquiry.boundingBox())!.height, '문의 요약 행').toBeLessThan(100)
})

test('2560px에서 주간 테마 상세는 장면·요일별 미션 탭을 오가도 본문 폭이 같다', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'laptop', '대형 데스크톱 창 레이아웃')
  await page.setViewportSize({ width: 2560, height: 1440 })
  await page.goto('/admin/login')
  await page.getByLabel('로그인 ID', { exact: true }).fill('content@example.test')
  await page.getByLabel('비밀번호', { exact: true }).fill('demo-only')
  await page.getByRole('button', { name: '로그인', exact: true }).click()
  await expect(page).toHaveURL(/\/admin\/home/)
  await page.goto('/admin/theme-drafts?grade=G4&source=AUTO&stage=review')
  await page.getByRole('link', { name: / 상세 열기$/ }).first().click()
  await expect(page.getByRole('heading', { name: '주간 스토리보드' })).toBeVisible()
  const detail = page.locator('.rv-detail')
  const scenes = (await detail.boundingBox())!
  await page.getByRole('button', { name: /^요일별 미션/ }).click()
  await expect(page.getByRole('heading', { name: '요일별 미션', exact: true })).toBeVisible()
  const missions = (await detail.boundingBox())!
  expect(Math.round(missions.x), '본문 시작 위치').toBe(Math.round(scenes.x))
  expect(Math.round(missions.width), '본문 폭').toBe(Math.round(scenes.width))
})

test('알림은 한국 시각과 읽음 상태를 구분하고 화면 안에 표시한다 @responsive', async ({ page }) => {
  await login(page)
  const bell = page.getByRole('button', { name: '알림 열기', exact: true })
  await bell.click()
  const dialog = page.getByRole('dialog', { name: '알림', exact: true })
  await expect(dialog.locator('.notification-meta time').first()).toHaveText(/^\d{4}년 \d{1,2}월 \d{1,2}일 \d{2}:\d{2}$/)
  await expect(dialog.locator('.notification-read-state').first()).toHaveText(/읽음|읽지 않음/)
  expect(await dialog.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(false)
  const box = await dialog.boundingBox()
  const viewport = page.viewportSize()!
  expect(box!.x).toBeGreaterThanOrEqual(0)
  expect(box!.y).toBeGreaterThanOrEqual(0)
  expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width + 1)
  expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height + 1)
  await page.setViewportSize({ ...viewport, height: 560 })
  await dialog.getByRole('button', { name: '수신 설정', exact: true }).click()
  const body = dialog.getByRole('region', { name: '알림 내용' })
  const thumb = dialog.locator('.cj-modal-scroll-marker')
  await expect.poll(() => body.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true)
  await expect(thumb).toHaveCSS('opacity', '0')
  const close = dialog.getByRole('button', { name: '창 닫기' })
  const headerY = (await close.boundingBox())!.y
  await body.hover()
  await page.mouse.wheel(0, 250)
  await expect(thumb).toHaveAttribute('data-visible', 'true')
  await expect.poll(() => body.evaluate(el => el.scrollTop)).toBeGreaterThan(0)
  expect((await close.boundingBox())!.y).toBe(headerY)
  await expect(thumb).toHaveCSS('opacity', '0')
  await body.press('End')
  await expect(dialog.getByRole('button', { name: '설정 저장', exact: true })).toBeInViewport()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(bell).toBeFocused()
})

test('작업 필터는 선택 문구와 화살표 공간을 분리한다 @responsive', async ({ page }) => {
  await login(page)
  await navigate(page, '작업 재처리')
  for (const name of ['작업 유형', '작업 상태']) {
    const select = page.getByLabel(name, { exact: true })
    for (const value of ['', name === '작업 유형' ? 'NOTIFICATION' : 'RUNNING']) {
      await select.selectOption(value)
      const fit = await select.evaluate((el: HTMLSelectElement) => {
        const s = getComputedStyle(el), context = document.createElement('canvas').getContext('2d')!
        context.font = s.font
        return { text: context.measureText(el.selectedOptions[0].text).width,
          available: el.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight),
          arrowSpace: parseFloat(s.paddingRight) }
      })
      expect(fit.available + 1).toBeGreaterThanOrEqual(fit.text)
      expect(fit.arrowSpace).toBeGreaterThanOrEqual(40)
    }
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false)
})

test('관리자 메뉴의 정보 영역은 화면 폭 안에 유지된다 @responsive', async ({ page }, testInfo) => {
  test.setTimeout(60_000)
  const wideDesktop = testInfo.project.name === 'laptop'
  if (wideDesktop) await page.setViewportSize({ width: 2560, height: 1440 })
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await login(page)
  await openMenu(page)
  const nav = page.getByRole('navigation', { name: '관리자 메뉴' })
  await expect(nav.getByText('워크스페이스', { exact: true })).toBeVisible()
  await expect(nav.getByText('콘텐츠 관리', { exact: true })).toBeVisible()
  const menu = nav.getByRole('link')
  const firstLinks = ['운영 홈', '감사 이력', '주간 테마 검수', '게시 관리', '미션 관리', '미션 초안', '꾸미기 아이템']
  for (const [index, label] of firstLinks.entries()) await expect(menu.nth(index)).toHaveAccessibleName(label)
  await nav.getByRole('link', { name: '운영 홈', exact: true }).click()
  for (const [label, path, listSelector] of [
    ['운영 홈', 'home', '.ad-job-matrix table'],
    ['감사 이력', 'audit', 'table'],
    ['주간 테마 검수', 'theme-drafts', '.themes-table'],
    ['게시 관리', 'themes', '.ad-plan-weeks'],
    ['미션 관리', 'missions', '.ad-resource-list'],
    ['미션 초안', 'mission-drafts', '[aria-label="초안 목록 표"] table'],
    ['꾸미기 아이템', 'looks', 'table'],
    ['작업 재처리', 'jobs', 'table'],
    ['작업 대기열', 'queues', '.ad-queue-grid'],
    ['오류 신고', 'errors', '.ws-card'],
    ['문의·공지', 'support', '.ad-inbox-list'],
    ['모델·프롬프트', 'models', '[aria-label="등록된 버전"]'],
    ['표현 검토', 'expressions', '.ops-records'],
    ['AI 사용량', 'usage', 'table'],
    ['결제·환불', 'payments', 'table'],
  ]) {
    await navigate(page, label)
    const main = page.locator(`#admin-main[data-page="${path}"]`)
    await expect(main.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(page.getByText('불러오고 있습니다.', { exact: true })).toHaveCount(0)
    const list = main.locator(listSelector).first()
    await expect(list).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), path).toBe(false)
    if (wideDesktop) {
      const sidebar = (await page.locator('#admin-navigation').boundingBox())!
      const workspaceWidth = await page.evaluate(() => document.documentElement.clientWidth) - sidebar.x - sidebar.width
      expect((await list.boundingBox())!.width, label + ' 목록 너비').toBeGreaterThan(workspaceWidth * 0.9)
    }
    await page.screenshot({ path: testInfo.outputPath(`${path}.png`), fullPage: true })
  }
  expect(errors).toEqual([])
})

async function sidebarLook(page: Page) {
  const collapsible = await page.getByRole('button', { name: '메뉴', exact: true }).isVisible()
  await openMenu(page)
  const sidebar = page.locator('#admin-navigation')
  await expect(sidebar).toBeVisible()
  const look = await sidebar.evaluate(el => {
    const style = (selector: string, props: string[]) => {
      const target = selector ? el.querySelector(selector)! : el
      const computed = getComputedStyle(target)
      return props.map(p => computed.getPropertyValue(p)).join('|')
    }
    return {
      sidebar: style('', ['background-color', 'width', 'font-family']),
      brand: el.querySelector('.ad-brand')!.textContent,
      search: style('.ad-nav-search', ['background-color', 'border-color']),
      group: style('.ad-nav-group', ['color', 'font-size']),
      current: style('nav a[aria-current="page"]', ['background-color', 'color', 'font-size']),
      profile: style('.ad-sidebar-profile', ['border-top-color']),
    }
  })
  const header = await page.locator('.ad-topbar').boundingBox()
  return { look, collapsible, header: { x: header!.x, height: header!.height }, logo: await page.locator('#admin-navigation .ad-brand .ad-brand-icon').count() }
}

test('주간 테마 목록·상세와 표현 검토는 운영 홈과 같은 사이드바를 쓴다 @responsive', async ({ page }, testInfo) => {
  if (testInfo.project.name === 'tablet') await page.setViewportSize({ ...page.viewportSize()!, width: 850 })
  await login(page)
  const home = await sidebarLook(page)
  if (testInfo.project.name === 'tablet') expect(home.collapsible).toBe(true)
  expect(home.logo).toBe(1)
  expect(home.look.brand).toBe('사고뭉치생각을 잇는 배움')
  await page.locator('#admin-navigation').getByRole('link', { name: '주간 테마 검수', exact: true }).click()
  await expect(page).toHaveURL(/\/admin\/theme-drafts/)
  expect(await sidebarLook(page)).toEqual(home)
  const closeMenu = page.getByRole('button', { name: '메뉴 닫기', exact: true })
  if (await closeMenu.isVisible()) await closeMenu.click()
  await page.getByLabel('검수 상태 선택').selectOption('review')
  await page.getByRole('link', { name: /상세 열기$/ }).first().click()
  await expect(page.locator('.rv-detail h1')).toBeVisible()
  expect(await sidebarLook(page)).toEqual(home)
  if (await closeMenu.isVisible()) await closeMenu.click()
  await page.getByRole('link', { name: '워크스페이스', exact: true }).click()
  await expect(page).toHaveURL(/\/admin\/home$/)
  await expect(page.getByRole('heading', { name: '운영 홈', exact: true })).toBeVisible()
  await navigate(page, '표현 검토')
  await expect(page.getByRole('heading', { name: '표현 검토', exact: true })).toBeVisible()
  expect(await sidebarLook(page)).toEqual(home)
})
