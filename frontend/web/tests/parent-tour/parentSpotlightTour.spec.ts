import { expect, test, type Page } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import { parentTourSeenKey, spotlightSections, spotlightSteps, type ParentTourSectionId } from '../../src/presentation/parent/parentSpotlightTour.ts'

const tour = (page: Page) => page.getByRole('dialog', { name: '학부모 화면 둘러보기', exact: true })
const target = (page: Page) => page.locator('[data-parent-spotlight-target="true"]')
const paused = (page: Page) => page.getByRole('region', { name: '일시 정지한 안내', exact: true })
const welcome = (page: Page) => tour(page).filter({ has: page.getByRole('heading', { name: /안내를 시작하겠습니다\.$/ }) })
const sectionSteps = (id: ParentTourSectionId) => spotlightSteps.filter(step => step.section === id)
const next = (page: Page) => tour(page).getByRole('button', { name: '다음', exact: true })
const skip = (page: Page) => tour(page).getByRole('button', { name: '이 탭 안내 건너뛰기', exact: true })

async function login(page: Page, seen = true) {
  if (seen) await page.addInitScript(keys => keys.forEach(key => localStorage.setItem(key, 'true')),
    spotlightSections.map(section => parentTourSeenKey('parent@example.test', section.id)))
  await page.goto('/login')
  await page.getByRole('button', { name: '시연 계정으로 로그인', exact: true }).click()
  await expect(page).toHaveURL(/\/parent\/journal\?childId=/)
  await expect(page.getByRole('button', { name: '안내받기', exact: true })).toBeAttached()
  if (!seen) await expect(welcome(page)).toBeVisible()
}

async function visitSection(page: Page, id: ParentTourSectionId) {
  if (await tour(page).count()) await tour(page).getByRole('button', { name: '안내 종료', exact: true }).click()
  else if (await paused(page).count()) await paused(page).getByRole('button', { name: '안내 종료', exact: true }).click()
  const destination = new URL(spotlightSections.find(section => section.id === id)!.route!, page.url())
  const current = new URL(page.url())
  for (const key of ['childId', 'from', 'to']) {
    const value = current.searchParams.get(key)
    if (value) destination.searchParams.set(key, value)
  }
  await page.goto(destination.href)
  await expect(page.getByRole('button', { name: '안내받기', exact: true })).toBeAttached()
}

async function start(page: Page) {
  await page.getByRole('button', { name: '안내받기', exact: true }).click()
  await welcome(page).getByRole('button', { name: '안내 시작', exact: true }).click()
  await expect(target(page)).toHaveCount(1)
}

async function expectStep(page: Page, step = spotlightSteps[0]) {
  const section = spotlightSections.find(item => item.id === step.section)!
  const members = sectionSteps(step.section)
  await expect(tour(page).locator('h2')).toHaveText(step.title)
  await expect(tour(page).locator('.pt-progress')).toHaveText(`${section.title} · ${members.indexOf(step) + 1} / ${members.length}`)
}

async function chooseStep(page: Page, id: string) {
  const step = spotlightSteps.find(item => item.id === id)!
  await tour(page).getByRole('button', { name: '이 탭의 안내 목록', exact: true }).click()
  await tour(page).getByRole('list').getByRole('button', { name: step.title, exact: true }).click()
  await expectStep(page, step)
}

/** Check hit-testing as well as geometry: an invisible shade must not intercept the real control. */
async function expectUsableSpotlight(page: Page, width: number, height: number, checkGuideButtons = true) {
  await expect(tour(page)).toBeVisible()
  await expect(target(page)).toHaveCount(1)
  await expect(page.locator('.parent-spotlight-ring')).toHaveCount(0)
  await expect.poll(() => page.evaluate(({ checkGuideButtons }) => {
    const issues: string[] = []
    const canvasWidth = document.documentElement.clientWidth, canvasHeight = document.documentElement.clientHeight
    const card = document.querySelector<HTMLElement>('.parent-spotlight-card')
    const mask = document.querySelector<SVGSVGElement>('.parent-spotlight-mask')
    const selected = document.querySelector<HTMLElement>('[data-parent-spotlight-target="true"]')
    if (!card || !selected || !mask) return ['안내창·대상·암전 마스크가 모두 필요함']
    const a = card.getBoundingClientRect(), b = selected.getBoundingClientRect()
    const m = mask.getBoundingClientRect()
    if (Math.abs(m.left) > 1 || Math.abs(m.top) > 1 || Math.abs(m.width - canvasWidth) > 1 || Math.abs(m.height - canvasHeight) > 1)
      issues.push(`암전 마스크가 전체 화면을 덮지 않음: ${JSON.stringify(m.toJSON())}`)
    const inside = (rect: DOMRect) => rect.width > 0 && rect.height > 0 && rect.left >= -0.5 && rect.top >= -0.5 && rect.right <= canvasWidth + 0.5 && rect.bottom <= canvasHeight + 0.5
    if (!inside(a)) issues.push(`안내창 화면 이탈: ${JSON.stringify(a.toJSON())}`)
    if (!inside(b)) issues.push(`대상 화면 이탈: ${JSON.stringify(b.toJSON())}`)
    if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1)
      issues.push('안내창이 실제 대상 버튼을 가림')
    const path = mask.querySelector('path')
    const center = new DOMPoint(b.left + b.width / 2, b.top + b.height / 2)
    const transform = path?.getScreenCTM()?.inverse()
    const points = [center, new DOMPoint(b.left + 2, center.y), new DOMPoint(b.right - 2, center.y), new DOMPoint(center.x, b.top + 2), new DOMPoint(center.x, b.bottom - 2)]
    if (!path || !transform || points.some(point => path.isPointInFill(point.matrixTransform(transform)))) issues.push('실제 화면에서 대상 중심 또는 가장자리가 암전 마스크에 가려짐')
    const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)
    if (!hit || !selected.contains(hit)) issues.push(`실제 버튼 클릭이 다른 요소에 막힘: ${hit?.className ?? '없음'}`)
    for (const name of checkGuideButtons ? ['안내 종료', '다음'] : []) {
      const button = [...card.querySelectorAll<HTMLButtonElement>('button')].find(item =>
        item.getAttribute('aria-label') === name || item.textContent?.trim() === name)
      if (!button || button.disabled) continue
      const box = button.getBoundingClientRect()
      const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
      if (!inside(box) || !top || !button.contains(top)) issues.push(`${name} 버튼이 가려지거나 화면 밖에 있음`)
    }
    if (document.documentElement.scrollWidth > canvasWidth) issues.push('가로 스크롤 발생')
    return issues
  }, { checkGuideButtons }), { message: `${width}×${height}에서 대상과 안내를 동시에 조작할 수 있어야 함` }).toEqual([])
}

test('처음 방문한 탭만 자동 안내하고 다시 방문하거나 새로고침하면 열지 않는다', async ({ page }) => {
  await login(page, false)
  await expect(welcome(page).getByRole('heading')).toHaveText('학습 현황 안내를 시작하겠습니다.')
  await welcome(page).getByRole('button', { name: '안내 종료', exact: true }).click()
  expect(await page.evaluate(key => localStorage.getItem(key), parentTourSeenKey('parent@example.test', 'journal'))).toBe('true')
  expect(await page.evaluate(key => localStorage.getItem(key), parentTourSeenKey('parent@example.test', 'report'))).toBeNull()
  await page.locator('.ws-side').getByRole('link', { name: '리포트·기록에 물어보기', exact: true }).click()
  await expect(welcome(page).getByRole('heading')).toHaveText('리포트 안내를 시작하겠습니다.')
  await welcome(page).getByRole('button', { name: '안내 종료', exact: true }).click()
  await page.locator('.ws-side').getByRole('link', { name: '학습 현황', exact: true }).click()
  await expect(page.getByRole('heading', { name: '서윤의 학습 현황', exact: true })).toBeVisible()
  await expect(tour(page)).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('button', { name: '안내받기', exact: true })).toBeVisible()
  await expect(tour(page)).toHaveCount(0)
})

test.describe('시작창 조작 제한', () => {
  test.use({ hasTouch: true })

  for (const seen of [false, true]) {
    test(`${seen ? '안내받기 재생' : '최초 방문'}은 배경 클릭·터치를 막고 Enter로 시작·Escape로 종료한다`, async ({ page }) => {
      await login(page, seen)
      if (seen) await page.getByRole('button', { name: '안내받기', exact: true }).click()
      const before = page.url()
      const startButton = welcome(page).getByRole('button', { name: '안내 시작', exact: true })
      const finishButton = welcome(page).getByRole('button', { name: '안내 종료', exact: true })
      await expect(welcome(page)).toBeVisible()
      await expect(welcome(page).getByRole('button')).toHaveCount(2)

      const backgroundLink = page.locator('.ws-side').getByRole('link', { name: '리포트·기록에 물어보기', exact: true, includeHidden: true })
      const bounds = await backgroundLink.boundingBox()
      expect(bounds).not.toBeNull()
      await page.mouse.click(bounds!.x + bounds!.width / 2, bounds!.y + bounds!.height / 2)
      await page.touchscreen.tap(2, 2)
      await expect(welcome(page)).toBeVisible()
      await expect(paused(page)).toHaveCount(0)
      await expect(page).toHaveURL(before)

      await startButton.focus()
      await page.keyboard.press('Tab')
      await expect(finishButton).toBeFocused()
      await page.keyboard.press('Tab')
      await expect(startButton).toBeFocused()
      await page.keyboard.press('Shift+Tab')
      await expect(finishButton).toBeFocused()
      await page.keyboard.press('Escape')
      await expect(tour(page)).toHaveCount(0)
      await expect(paused(page)).toHaveCount(0)
      if (seen) await expect(page.getByRole('button', { name: '안내받기', exact: true })).toBeFocused()

      await page.getByRole('button', { name: '안내받기', exact: true }).click()
      await expect(welcome(page)).toBeVisible()
      await finishButton.focus()
      await page.keyboard.press('Enter')
      await expectStep(page, sectionSteps('journal')[0])
      // 설명 단계도 어두운 바깥 클릭·터치는 무시하고 같은 설명을 유지한다.
      await page.mouse.click(2, 2)
      await page.touchscreen.tap(2, 2)
      await expect(paused(page)).toHaveCount(0)
      await expectStep(page, sectionSteps('journal')[0])
      await expect(page).toHaveURL(before)
      await page.keyboard.press('Escape')
      await expect(tour(page)).toHaveCount(0)
      await expect(paused(page)).toHaveCount(0)
    })
  }
})

for (const id of ['journal', 'report', 'settings', 'devices', 'billing'] as const) {
  test(`${id} 안내받기·목록·이전·완료는 현재 탭에 머문다`, async ({ page }) => {
    await login(page)
    await visitSection(page, id)
    const before = page.url(), members = sectionSteps(id)
    await start(page)
    await expectStep(page, members[0])
    await expect(tour(page).getByRole('button', { name: '이전', exact: true })).toBeDisabled()
    await tour(page).getByRole('button', { name: '이 탭의 안내 목록', exact: true }).click()
    const items = tour(page).getByRole('list').getByRole('button')
    await expect(items).toHaveCount(members.length)
    for (let index = 0; index < members.length; index++) await expect(items.nth(index)).toHaveAccessibleName(members[index].title)
    await tour(page).getByRole('list').getByRole('button', { name: members.at(-1)!.title, exact: true }).click()
    await expectStep(page, members.at(-1)!)
    await tour(page).getByRole('button', { name: '이전', exact: true }).click()
    await expectStep(page, members.at(-2)!)
    await next(page).click()
    await tour(page).getByRole('button', { name: '안내 마치기', exact: true }).click()
    await expect(tour(page)).toHaveCount(0)
    await expect(page).toHaveURL(before)
    await start(page)
    await skip(page).click()
    await expect(tour(page)).toHaveCount(0)
    await expect(page).toHaveURL(before)
  })
}

test('설명 중 어두운 바깥의 메뉴 링크를 눌러도 이동·일시 정지 없이 같은 설명을 유지한다', async ({ page }) => {
  await login(page, false)
  await welcome(page).getByRole('button', { name: '안내 시작', exact: true }).click()
  const before = page.url()
  const link = page.locator('.ws-side').getByRole('link', { name: '계정·자녀 설정', exact: true })
  const bounds = await link.boundingBox()
  expect(bounds).not.toBeNull()
  await page.mouse.click(bounds!.x + bounds!.width / 2, bounds!.y + bounds!.height / 2)
  await expect(paused(page)).toHaveCount(0)
  await expectStep(page, sectionSteps('journal')[0])
  await expect(page).toHaveURL(before)
  await expectUsableSpotlight(page, 1440, 900)
})

test('강조 대상을 눌러 다른 탭으로 바뀌면 이전 안내를 이어가지 않고 새 탭의 첫 안내를 연다', async ({ page }) => {
  await login(page, false)
  await welcome(page).getByRole('button', { name: '안내 종료', exact: true }).click()
  await page.locator('.ws-side').getByRole('link', { name: '리포트·기록에 물어보기', exact: true }).click()
  await welcome(page).getByRole('button', { name: '안내 시작', exact: true }).click()
  await chooseStep(page, 'report-switch')
  await target(page).getByRole('button', { name: '기록에 물어보기', exact: true }).click()
  await expect(page).toHaveURL(/\/parent\/report\?.*view=chat/)
  await expect(welcome(page).getByRole('heading')).toHaveText('기록에 물어보기 안내를 시작하겠습니다.')
  await expect(paused(page)).toHaveCount(0)
  await welcome(page).getByRole('button', { name: '안내 시작', exact: true }).click()
  await expectStep(page, sectionSteps('chat')[0])
})

test('각 탭을 직접 열어 모든 설명을 마쳐도 저장·동의·결제 요청을 실행하지 않는다', async ({ page }, info) => {
  test.setTimeout(90_000)
  const errors: string[] = [], writes: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await login(page)
  page.on('request', request => {
    const path = new URL(request.url()).pathname
    if (path.startsWith('/api/') && path !== '/api/v1/auth/refresh' && !['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes.push(`${request.method()} ${path}`)
  })
  for (const id of ['journal', 'report', 'settings', 'devices', 'billing'] as const) {
    await visitSection(page, id)
    const before = page.url(), members = sectionSteps(id)
    await start(page)
    for (const step of members) {
      await expectStep(page, step)
      await expect(page).toHaveURL(before)
      await expectUsableSpotlight(page, 1440, 900)
      if (step.id === 'report-actions') {
        const previous = await target(page).getAttribute('style')
        await target(page).evaluate(element => { (element as HTMLElement).style.transform = 'translateX(10px)' })
        await expectUsableSpotlight(page, 1440, 900)
        await target(page).evaluate((element, style) => { if (style === null) element.removeAttribute('style'); else element.setAttribute('style', style) }, previous)
      }
      if (step === members[0]) await page.screenshot({ path: info.outputPath(`section-${id}.png`) })
      await tour(page).getByRole('button', { name: step === members.at(-1) ? '안내 마치기' : '다음', exact: true }).click()
    }
    await expect(tour(page)).toHaveCount(0)
  }
  expect(writes).toEqual([])
  expect(errors).toEqual([])
})

test('강조된 자녀 선택과 알림은 눌러도 안내를 유지한 채 그대로 동작한다', async ({ page }) => {
  await login(page)
  await start(page)
  await expect(target(page)).toHaveAccessibleName('현재 자녀 선택')
  const original = await target(page).inputValue()
  const other = await target(page).locator('option').evaluateAll((options, selected) => options.map(item => (item as HTMLOptionElement).value).find(value => value !== selected), original)
  expect(other).toBeTruthy()
  await target(page).selectOption(other!)
  await expect(paused(page)).toHaveCount(0)
  await expectStep(page, sectionSteps('journal')[0])
  await expect(target(page)).toHaveValue(other!)
  await expect(page).toHaveURL(new RegExp(`childId=${other}`))
  await next(page).click()
  await expect(target(page)).toHaveAccessibleName('알림 열기')
  await target(page).click()
  await expect(paused(page)).toHaveCount(0)
  await expectStep(page, sectionSteps('journal')[1])
  await expect(target(page)).toHaveCount(1)
})

test('설정 내부 탭을 눌러도 선택한 탭과 안내를 함께 유지한다', async ({ page }) => {
  await login(page)
  await visitSection(page, 'settings')
  await start(page)
  await chooseStep(page, 'settings-sharing')
  await target(page).click()
  await expect(paused(page)).toHaveCount(0)
  await expect(page.getByRole('tab', { name: '공개·동의', exact: true })).toHaveAttribute('aria-selected', 'true')
  await expectStep(page, sectionSteps('settings')[2])
  await next(page).click()
  await expectStep(page, sectionSteps('settings')[3])
  await expect(page.getByRole('tab', { name: '공개·동의', exact: true })).toHaveAttribute('aria-selected', 'true')
})

test('강조된 일반 설명은 눌러도 안내를 유지하고 다음은 같은 탭 안에서 이어간다', async ({ page }) => {
  await login(page)
  await start(page)
  await chooseStep(page, 'journal-summary')
  await target(page).click()
  await expect(paused(page)).toHaveCount(0)
  await expectStep(page, spotlightSteps.find(step => step.id === 'journal-summary')!)
  await expectUsableSpotlight(page, 1440, 900)
  await next(page).click()
  await expectStep(page, spotlightSteps.find(step => step.id === 'journal-process')!)
})

test('직접 해 볼게요를 누르면 축소 패널로 바뀌고 화면을 자유롭게 쓴 뒤 같은 단계로 돌아온다', async ({ page }) => {
  await login(page)
  await start(page)
  await chooseStep(page, 'journal-summary')
  const before = page.url()
  await tour(page).getByRole('button', { name: '직접 해 볼게요', exact: true }).click()
  await expect(paused(page)).toBeVisible()
  await expect(tour(page)).toHaveCount(0)
  await expect(target(page)).toHaveCount(0)
  const members = sectionSteps('journal')
  await expect(paused(page)).toContainText(`학습 현황 · ${members.findIndex(step => step.id === 'journal-summary') + 1} / ${members.length}`)
  // 일시 정지 중에는 강조 대상이 아닌 곳도 원래대로 동작한다.
  const scope = page.locator('details.parent-scope')
  await scope.locator('summary').click()
  await expect(scope).toHaveAttribute('open', '')
  await expect(paused(page)).toBeVisible()
  await expect(page).toHaveURL(before)
  await paused(page).getByRole('button', { name: '안내 계속', exact: true }).click()
  await expect(paused(page)).toHaveCount(0)
  await expectStep(page, spotlightSteps.find(step => step.id === 'journal-summary')!)
  await expectUsableSpotlight(page, 1440, 900)
})

test('기록에 물어보기의 안내는 질문 탭을 유지하고 리포트 안내와 분리된다', async ({ page }) => {
  await login(page)
  await visitSection(page, 'chat')
  const before = page.url()
  await start(page)
  const members = sectionSteps('chat')
  for (const step of members) {
    await expectStep(page, step)
    await expect(page).toHaveURL(before)
    await expectUsableSpotlight(page, 1440, 900)
    await tour(page).getByRole('button', { name: step === members.at(-1) ? '안내 마치기' : '다음', exact: true }).click()
  }
  await expect(tour(page)).toHaveCount(0)
  await expect(page).toHaveURL(before)
})

test('도움말의 다시 보기도 현재 도움말 안내만 열고 새로고침 시 재생하지 않는다', async ({ page }) => {
  await login(page)
  await visitSection(page, 'help')
  const before = page.url()
  await page.getByRole('button', { name: /안내 다시 보기/, exact: false }).click()
  await welcome(page).getByRole('button', { name: '안내 시작', exact: true }).click()
  await expectStep(page, sectionSteps('help')[0])
  await expect(page).toHaveURL(before)
  await page.keyboard.press('Escape')
  await page.reload()
  await expect(page.getByRole('button', { name: '안내받기', exact: true })).toBeVisible()
  await expect(tour(page)).toHaveCount(0)
})

test('키보드는 강조 대상과 안내 안에서 순환하고 Escape 종료 후 시작 버튼으로 돌아간다', async ({ page }) => {
  await login(page)
  await start(page)
  for (let index = 0; index < 12; index++) {
    await page.keyboard.press(index === 11 ? 'Shift+Tab' : 'Tab')
    expect(await page.evaluate(() => {
      const active = document.activeElement
      return active !== null && (active.matches('[data-parent-spotlight-target="true"]') || Boolean(active.closest('.parent-spotlight-card')))
    })).toBe(true)
  }
  await page.keyboard.press('Escape')
  await expect(tour(page)).toHaveCount(0)
  await expect(target(page)).toHaveCount(0)
  await expect(page.getByRole('button', { name: '안내받기', exact: true })).toBeFocused()
})

test('기간 summary와 다운로드 select도 키보드로 조작하고 선택한 리포트를 유지한다', async ({ page }) => {
  await login(page)
  await start(page)
  await chooseStep(page, 'journal-period')
  await page.keyboard.press('Tab')
  await expect(target(page)).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(paused(page)).toHaveCount(0)
  await expect(page.locator('details.parent-scope')).toHaveAttribute('open', '')
  await expectStep(page, spotlightSteps.find(step => step.id === 'journal-period')!)
  // 강조한 기간 요약이 연 기간 입력란도 막에 가리지 않고 키보드·마우스로 쓸 수 있다.
  const periodInput = page.locator('details.parent-scope input').first()
  await periodInput.click()
  await expect(periodInput).toBeFocused()
  await expect(paused(page)).toHaveCount(0)
  await expectStep(page, spotlightSteps.find(step => step.id === 'journal-period')!)
  await tour(page).getByRole('button', { name: '안내 종료', exact: true }).click()
  await visitSection(page, 'report')
  await start(page)
  await chooseStep(page, 'report-period')
  await page.keyboard.press('Tab')
  await expect(target(page).locator('summary')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(paused(page)).toHaveCount(0)
  await target(page).locator('.report-period-dates button:not([aria-current])').first().click()
  await expect.poll(() => new URL(page.url()).searchParams.get('reportId')).toBeTruthy()
  const selected = new URL(page.url()).searchParams.get('reportId')
  await expectStep(page, spotlightSteps.find(step => step.id === 'report-period')!)
  await next(page).click()
  await expectStep(page, spotlightSteps.find(step => step.id === 'report-actions')!)
  expect(new URL(page.url()).searchParams.get('reportId')).toBe(selected)
  const format = target(page).getByRole('combobox', { name: '리포트 다운로드 형식', exact: true })
  for (let index = 0; index < 12; index++) { await page.keyboard.press('Tab'); if (await format.evaluate(element => element === document.activeElement)) break }
  await expect(format).toBeFocused()
})

test('환영 안내는 데스크톱·세로·가로 모바일에서 화면 안에 있고 종료할 수 있다 @responsive', async ({ page }, info) => {
  await login(page)
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }, { width: 844, height: 390 }]) {
    await page.setViewportSize(viewport)
    await page.getByRole('button', { name: '안내받기', exact: true }).click()
    await expect.poll(() => welcome(page).locator('img').evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
    await expect.poll(async () => { const box = await welcome(page).boundingBox(); return box && box.x >= 0 && box.y >= 0 && box.x + box.width <= viewport.width + 1 && box.y + box.height <= viewport.height + 1 }).toBe(true)
    await page.screenshot({ path: info.outputPath(`welcome-${viewport.width}.png`) })
    await welcome(page).getByRole('button', { name: '안내 종료', exact: true }).click()
    await start(page)
    await expectUsableSpotlight(page, viewport.width, viewport.height, viewport.height > 390)
    const exit = tour(page).getByRole('button', { name: '안내 종료', exact: true })
    await exit.scrollIntoViewIfNeeded()
    await exit.click()
  }
})

test('실행 중 390→1440→2560→1024→390 크기 변경에도 같은 탭과 대상을 유지한다 @responsive', async ({ page }, info) => {
  await login(page)
  await visitSection(page, 'report')
  await start(page)
  const before = page.url()
  for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }, { width: 2560, height: 1440 }, { width: 1024, height: 768 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport)
    await expectUsableSpotlight(page, viewport.width, viewport.height)
    await expect(page).toHaveURL(before)
    await expectStep(page, sectionSteps('report')[0])
    await page.screenshot({ path: info.outputPath(`resize-${viewport.width}.png`) })
  }
})

test('가로 모바일에서 설명창 내부를 스크롤하여 다음과 종료를 조작한다 @responsive', async ({ page }, info) => {
  await page.setViewportSize({ width: 844, height: 390 })
  await login(page)
  await start(page)
  await expectUsableSpotlight(page, 844, 390, false)
  await next(page).scrollIntoViewIfNeeded()
  await next(page).click()
  await expectStep(page, sectionSteps('journal')[1])
  await expectUsableSpotlight(page, 844, 390, false)
  await page.screenshot({ path: info.outputPath('landscape-mobile-spotlight.png') })
  const exit = tour(page).getByRole('button', { name: '안내 종료', exact: true })
  await exit.scrollIntoViewIfNeeded()
  await exit.click()
  await expect(page.locator('.parent-spotlight-layer')).toHaveCount(0)
})

for (const viewport of [
  { width: 1440, height: 900 }, { width: 1024, height: 768 },
  { width: 390, height: 844 }, { width: 320, height: 640 }, { width: 1920, height: 1080 }, { width: 844, height: 390 },
]) {
  test(`각 탭 안내 대상의 보이는 자식이 강조 영역 밖으로 잘리지 않는다 ${viewport.width} @overflow-audit`, async ({ page }, info) => {
    test.setTimeout(180_000)
    await page.setViewportSize(viewport)
    await login(page)
    const findings: unknown[] = []
    for (let index = 0; index < spotlightSteps.length; index++) {
      const step = spotlightSteps[index]
      if (index === 0 || spotlightSteps[index - 1].section !== step.section) {
        await visitSection(page, step.section)
        await start(page)
      }
      await expectStep(page, step)
      await expect(target(page)).toHaveCount(1)
      // A collapsed menu must be opened (or its blocking modal closed) before inspecting the real target.
      for (let access = 0; access < 2; access++) {
        if (await target(page).evaluate((element, selector) => element.matches(selector), step.target)) break
        // 메뉴 열기·모달 닫기 대상은 눌러도 안내가 유지되고 실제 대상으로 옮겨 간다.
        await target(page).click()
        await expect(paused(page)).toHaveCount(0)
        await expect(target(page)).toHaveCount(1)
      }
      await expect.poll(() => target(page).evaluate((element, selector) => element.matches(selector), step.target)).toBe(true)
      await expect(tour(page)).toBeVisible()
      await page.evaluate(async () => { await document.fonts.ready; await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))) })
      const issue = await target(page).evaluate(selected => {
        const box = selected.getBoundingClientRect()
        const mask = document.querySelector<SVGPathElement>('.parent-spotlight-mask path')
        const matrix = mask?.getScreenCTM()?.inverse()
        const covered = (x: number, y: number) => mask && matrix ? mask.isPointInFill(new DOMPoint(x, y).matrixTransform(matrix)) : true
        const card = document.querySelector<HTMLElement>('.parent-spotlight-card')?.getBoundingClientRect()
        const describe = (element: Element) => ({
          tag: element.tagName.toLowerCase(), role: element.getAttribute('role'),
          label: element.getAttribute('aria-label') ?? element.textContent?.trim().replace(/\s+/g, ' ').slice(0, 80),
          className: element.getAttribute('class'),
        })
        const visiblePart = (element: Element) => {
          const style = getComputedStyle(element), raw = element.getBoundingClientRect()
          if (!element.getClientRects().length || style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0) return null
          let left = Math.max(0, raw.left), top = Math.max(0, raw.top)
          let right = Math.min(document.documentElement.clientWidth, raw.right), bottom = Math.min(document.documentElement.clientHeight, raw.bottom)
          for (let ancestor = element.parentElement; ancestor; ancestor = ancestor.parentElement) {
            const computed = getComputedStyle(ancestor), parent = ancestor.getBoundingClientRect()
            if (ancestor instanceof HTMLDetailsElement && !ancestor.open && !ancestor.querySelector(':scope > summary')?.contains(element)) return null
            if (computed.visibility === 'hidden' || Number(computed.opacity) === 0) return null
            if (/hidden|clip|scroll|auto/.test(computed.overflowX)) { left = Math.max(left, parent.left); right = Math.min(right, parent.right) }
            if (/hidden|clip|scroll|auto/.test(computed.overflowY)) { top = Math.max(top, parent.top); bottom = Math.min(bottom, parent.bottom) }
          }
          return right - left > 1 && bottom - top > 1 ? { left, top, right, bottom, width: right - left, height: bottom - top } : null
        }
        const overflow = [...selected.querySelectorAll('*')].flatMap(element => {
          const child = visiblePart(element)
          if (!child) return []
          const excess = {
            left: Math.max(0, box.left - child.left), top: Math.max(0, box.top - child.top),
            right: Math.max(0, child.right - box.right), bottom: Math.max(0, child.bottom - box.bottom),
          }
          if (Object.values(excess).every(value => value <= 1)) return []
          const x = (child.left + child.right) / 2, y = (child.top + child.bottom) / 2
          const hiddenPoints = [[x, y], [child.left + 2, y], [child.right - 2, y], [x, child.top + 2], [x, child.bottom - 2]]
            .filter(([px, py]) => covered(px, py))
          return [{ ...describe(element), bounds: child, excess, hiddenPoints }]
        })
        const selector = 'button:not(:disabled),a[href],select:not(:disabled),input:not(:disabled),summary'
        const controls = [...(selected.matches(selector) ? [selected] : []), ...selected.querySelectorAll(selector)]
        const maskedControls = controls.flatMap(element => {
          const control = visiblePart(element)
          if (!control) return []
          const x = (control.left + control.right) / 2, y = (control.top + control.bottom) / 2
          const points = [[x, y], [control.left + 2, y], [control.right - 2, y], [x, control.top + 2], [x, control.bottom - 2]]
          const hidden = points.filter(([px, py]) => covered(px, py))
          return hidden.length ? [{ ...describe(element), bounds: control, hiddenPoints: hidden }] : []
        })
        const blockedControls = controls.flatMap(element => {
          const control = visiblePart(element)
          if (!control) return []
          const x = (control.left + control.right) / 2, y = (control.top + control.bottom) / 2
          const hit = document.elementFromPoint(x, y)
          return hit && element.contains(hit) ? [] : [{ ...describe(element), hit: hit ? describe(hit) : null }]
        })
        const intersects = (a: { left: number; top: number; right: number; bottom: number }, b: typeof a) =>
          Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1
        // 단추 없는 대상(제목 등)도 가운데가 다른 요소(좁은 화면 하단 메뉴 줄 등)에 깔리면 안 됨(#1195)
        const centerHit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
        const targetHidden = centerHit && selected.contains(centerHit) ? null : (centerHit ? describe(centerHit) : { tag: 'none' })
        return { target: describe(selected), targetBounds: box.toJSON(), overflow, blockedControls, maskedControls, targetHidden,
          viewport: { innerWidth, clientWidth: document.documentElement.clientWidth, clientHeight: document.documentElement.clientHeight },
          outsideViewport: box.left < -1 || box.top < -1 || box.right > document.documentElement.clientWidth + 1 || box.bottom > document.documentElement.clientHeight + 1,
          cardOutsideViewport: !!card && (card.left < -1 || card.top < -1 || card.right > document.documentElement.clientWidth + 1 || card.bottom > document.documentElement.clientHeight + 1),
          cardOverlapsTarget: card ? intersects(card, box) : false }
      })
      const filename = `audit-${viewport.width}-${String(index + 1).padStart(2, '0')}-${step.id}.png`
      await page.screenshot({ path: info.outputPath(filename), fullPage: false })
      if (issue.overflow.some(item => item.hiddenPoints.length) || issue.blockedControls.length || issue.maskedControls.length || issue.targetHidden || issue.outsideViewport || issue.cardOutsideViewport || issue.cardOverlapsTarget)
        findings.push({ step: step.id, title: step.title, screenshot: filename, ...issue })
      if (spotlightSteps[index + 1]?.section === step.section) {
        await next(page).scrollIntoViewIfNeeded()
        await next(page).click()
      } else await tour(page).getByRole('button', { name: '안내 마치기', exact: true }).click()
    }
    await writeFile(info.outputPath(`descendant-audit-${viewport.width}.json`), JSON.stringify({ viewport, steps: spotlightSteps.length, findings }, null, 2))
    expect(findings, `${viewport.width}px 실제 자식 요소·강조 영역 검사`).toEqual([])
  })
}
