import { expect, test, type Page } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import { sectionStartIndex, spotlightSections, spotlightSteps } from '../../src/presentation/parent/parentSpotlightTour.ts'

const tour = (page: Page) => page.getByRole('dialog', { name: '학부모 화면 둘러보기', exact: true })
const target = (page: Page) => page.locator('[data-parent-spotlight-target="true"]')
const paused = (page: Page) => page.getByRole('region', { name: '일시 정지한 안내', exact: true })
const welcomeTitle = '사고뭉치 학부모 페이지 안내를 시작하겠습니다.'
const welcomeKey = 'parent-spotlight:welcome-seen:v1'
const welcome = (page: Page) => page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: welcomeTitle, exact: true }) })

async function login(page: Page, welcomeSeen = true) {
  if (welcomeSeen) await page.addInitScript(key => localStorage.setItem(key, 'true'), welcomeKey)
  await page.goto('/login')
  await page.getByRole('button', { name: '시연 계정으로 로그인', exact: true }).click()
  await expect(page).toHaveURL(/\/parent\/journal\?childId=/)
  if (welcomeSeen) await expect(page.getByRole('button', { name: '안내받기', exact: true })).toBeVisible()
  else await expect(welcome(page)).toBeVisible()
}

async function start(page: Page) {
  await page.getByRole('button', { name: '안내받기', exact: true }).click()
  await welcome(page).getByRole('button', { name: '안내 시작', exact: true }).click()
  await expectStep(page, sectionSteps('header')[0])
  await skip(page).click()
  await expectStep(page, sectionSteps('menus')[0])
  await expect(tour(page)).toBeVisible()
  await expect(target(page)).toHaveCount(1)
}

async function guideAppearance(page: Page) {
  return tour(page).evaluate(card => {
    const button = getComputedStyle(card.querySelector('.pt-primary')!)
    const heading = getComputedStyle(card.querySelector('h2')!)
    return { background: button.backgroundColor, color: button.color, fontSize: button.fontSize,
      fontWeight: button.fontWeight, titleSize: heading.fontSize, titleWeight: heading.fontWeight }
  })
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

type SectionId = (typeof spotlightSections)[number]['id']
const sectionSteps = (id: SectionId) => spotlightSteps.filter(step => step.section === id)
const next = (page: Page) => tour(page).getByRole('button', { name: '다음', exact: true })
const skip = (page: Page) => tour(page).getByRole('button', { name: '이 단계 건너뛰기', exact: true })

async function expectStep(page: Page, step = spotlightSteps[0]) {
  const section = spotlightSections.find(item => item.id === step.section)!
  const members = sectionSteps(step.section)
  await expect(tour(page).locator('h2')).toHaveText(step.title)
  await expect(tour(page).locator('.pt-progress')).toContainText(section.title)
  await expect(tour(page).locator('.pt-progress')).toContainText(new RegExp(`${members.findIndex(item => item.id === step.id) + 1}\\s*/\\s*${members.length}`))
}

async function chooseSection(page: Page, id: SectionId) {
  const section = spotlightSections.find(item => item.id === id)!
  await tour(page).getByRole('button', { name: '전체 안내 목록', exact: true }).click()
  const parent = tour(page).getByRole('button', { name: `${section.title} 세부 안내`, exact: true })
  if (await parent.getAttribute('aria-expanded') !== 'true') await parent.click()
  await expect(parent).toHaveAttribute('aria-expanded', 'true')
  await tour(page).getByRole('list', { name: `${section.title}의 세부 안내`, exact: true })
    .getByRole('button', { name: spotlightSteps[sectionStartIndex(id)].title, exact: true }).click()
  await expectStep(page, spotlightSteps[sectionStartIndex(id)])
}

async function expectRoute(page: Page, pathname: string, initial: URL) {
  await expect.poll(() => new URL(page.url()).pathname).toBe(pathname)
  const actual = new URL(page.url())
  for (const key of ['childId', 'from', 'to']) expect(actual.searchParams.get(key)).toBe(initial.searchParams.get(key))
}

test('첫 방문 환영은 한 번 표시하고 수동 재시작하면 상단 두 항목부터 안내한다', async ({ page }, info) => {
  await login(page, false)
  await expect(welcome(page).locator('img')).toHaveCount(1)
  await expect.poll(() => welcome(page).locator('img').evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
  await expect(target(page)).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(welcome(page)).toHaveCount(0)
  await expect(page.locator('.parent-spotlight-layer')).toHaveCount(0)
  expect(await page.evaluate(key => localStorage.getItem(key), welcomeKey)).toBeTruthy()
  await page.reload()
  await expect(page.getByRole('button', { name: '안내받기', exact: true })).toBeVisible()
  await expect(welcome(page)).toHaveCount(0)
  await page.getByRole('button', { name: '안내받기', exact: true }).click()
  await expect(welcome(page)).toBeVisible()
  await welcome(page).getByRole('button', { name: '안내 시작', exact: true }).click()
  await expectStep(page, sectionSteps('header')[0])
  await expect(tour(page).locator('img')).toHaveCount(0)
  await expect(target(page)).toHaveAccessibleName('현재 자녀 선택')
  const originalChild = await target(page).inputValue()
  const otherChild = await target(page).locator('option').evaluateAll((options, original) =>
    options.map(option => (option as HTMLOptionElement).value).find(value => value !== original), originalChild)
  expect(otherChild).toBeTruthy()
  await target(page).selectOption(otherChild!)
  await expect(paused(page)).toBeVisible()
  await expect.poll(() => new URL(page.url()).searchParams.get('childId')).toBe(otherChild)
  await paused(page).getByRole('button', { name: '안내 계속', exact: true }).click()
  await expectStep(page, sectionSteps('header')[0])
  await expect(target(page)).toHaveValue(otherChild!)
  await target(page).selectOption(originalChild)
  await expect(paused(page)).toBeVisible()
  await paused(page).getByRole('button', { name: '안내 계속', exact: true }).click()
  await expectStep(page, sectionSteps('header')[0])
  await expect(target(page)).toHaveValue(originalChild)
  await expectUsableSpotlight(page, 1440, 900)
  await page.screenshot({ path: info.outputPath('header-child-select.png'), fullPage: false })
  await next(page).click()
  await expectStep(page, sectionSteps('header')[1])
  await expect(target(page)).toHaveAccessibleName('알림 열기')
  await expectUsableSpotlight(page, 1440, 900)
  await page.screenshot({ path: info.outputPath('header-notifications.png'), fullPage: false })
  await target(page).click()
  await expect(paused(page)).toBeVisible()
  await paused(page).getByRole('button', { name: '안내 계속', exact: true }).click()
  await expectStep(page, sectionSteps('header')[1])
  await expectUsableSpotlight(page, 1440, 900)
  await page.screenshot({ path: info.outputPath('header-notification-modal.png'), fullPage: false })
  await target(page).click()
  await expect(paused(page)).toBeVisible()
  await paused(page).getByRole('button', { name: '안내 계속', exact: true }).click()
  await expect(target(page)).toHaveAccessibleName('알림 열기')
  await next(page).click()
  await expectStep(page, sectionSteps('menus')[0])
  await expect(tour(page).locator('img')).toHaveCount(0)
})

test('환영 안내는 데스크톱·세로·가로 모바일에서 화면 안에 있고 종료할 수 있다 @responsive', async ({ page }, info) => {
  await login(page)
  for (const viewport of [
    { width: 1440, height: 900, name: 'desktop' },
    { width: 390, height: 844, name: 'mobile' },
    { width: 844, height: 390, name: 'landscape' },
  ]) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height })
    await page.getByRole('button', { name: '안내받기', exact: true }).click()
    await expect(welcome(page)).toBeVisible()
    await expect(welcome(page).locator('img')).toHaveCount(1)
    await expect.poll(() => welcome(page).locator('img').evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
    await expect(target(page)).toHaveCount(0)
    await expect.poll(async () => {
      const box = await welcome(page).boundingBox()
      return box && box.x >= 0 && box.y >= 0 && box.x + box.width <= viewport.width + 1 && box.y + box.height <= viewport.height + 1
    }).toBe(true)
    await expect.poll(() => page.locator('.parent-spotlight-mask').evaluate(element => {
      const box = element.getBoundingClientRect()
      return Math.abs(box.x) <= 1 && Math.abs(box.y) <= 1 && Math.abs(box.width - document.documentElement.clientWidth) <= 1 && Math.abs(box.height - document.documentElement.clientHeight) <= 1
    })).toBe(true)
    await page.screenshot({ path: info.outputPath(`welcome-${viewport.name}.png`), fullPage: false })
    const exit = welcome(page).getByRole('button', { name: '안내 종료', exact: true })
    await exit.scrollIntoViewIfNeeded()
    await exit.click()
    await expect(welcome(page)).toHaveCount(0)
    await expect(page.locator('.parent-spotlight-layer')).toHaveCount(0)
    await page.getByRole('button', { name: '안내받기', exact: true }).click()
    await welcome(page).getByRole('button', { name: '안내 시작', exact: true }).click()
    await expectStep(page, sectionSteps('header')[0])
    await expectUsableSpotlight(page, viewport.width, viewport.height, viewport.height > 390)
    await page.screenshot({ path: info.outputPath(`header-${viewport.name}-child.png`), fullPage: false })
    await next(page).scrollIntoViewIfNeeded()
    await next(page).click()
    await expectStep(page, sectionSteps('header')[1])
    await expectUsableSpotlight(page, viewport.width, viewport.height, viewport.height > 390)
    await page.screenshot({ path: info.outputPath(`header-${viewport.name}-notification.png`), fullPage: false })
    const stop = tour(page).getByRole('button', { name: '안내 종료', exact: true })
    await stop.scrollIntoViewIfNeeded()
    await stop.click()
  }
})

test('메뉴 소개 안에서는 화면을 유지하고 완료하면 학습 현황 상단부터 안내한다', async ({ page }, info) => {
  await login(page)
  await page.screenshot({ path: info.outputPath('onboarding-entry-button.png'), fullPage: false })
  await page.locator('.ws-side').getByRole('link', { name: '계정·자녀 설정', exact: true }).click()
  const before = new URL(page.url())
  await start(page)
  const menus = sectionSteps('menus')
  for (let index = 0; index < menus.length; index++) {
    await expectStep(page, menus[index])
    await expect(page).toHaveURL(before.href)
    await expect(target(page)).toHaveCount(1)
    if (index === 1) await page.screenshot({ path: info.outputPath('desktop-report-spotlight.png'), fullPage: false })
    await next(page).click()
  }
  await expectStep(page, sectionSteps('journal')[0])
  await expectRoute(page, '/parent/journal', before)
  await expect(target(page)).toHaveCount(1)
  await page.screenshot({ path: info.outputPath('journal-first-section.png'), fullPage: false })
})

test('건너뛰기는 현재 섹션 남은 설명을 모두 넘기고 다음 화면의 첫 설명으로 이동한다', async ({ page }) => {
  await login(page)
  const before = new URL(page.url())
  await start(page)
  await next(page).click()
  for (const section of spotlightSections.filter(item => item.route)) {
    await skip(page).click()
    await expectStep(page, sectionSteps(section.id)[0])
    await expectRoute(page, section.route!, before)
    await next(page).click()
    await expectStep(page, sectionSteps(section.id)[1])
  }
  await skip(page).click()
  await expect(tour(page)).toHaveCount(0)
  await expect(page.locator('.parent-spotlight-layer')).toHaveCount(0)
})

test('각 실제 화면의 설명을 순서대로 마쳐도 저장·동의·결제 요청을 실행하지 않는다', async ({ page }, info) => {
  test.setTimeout(90_000)
  const errors: string[] = [], writes: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await login(page)
  const before = new URL(page.url())
  page.on('request', request => {
    if (new URL(request.url()).pathname.startsWith('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(request.method()))
      writes.push(`${request.method()} ${new URL(request.url()).pathname}`)
  })
  await start(page)
  await skip(page).click()
  for (const step of spotlightSteps.filter(item => item.route)) {
    await expectStep(page, step)
    await expectRoute(page, step.route!, before)
    await expect(target(page)).toHaveCount(1)
    await expectUsableSpotlight(page, 1440, 900)
    if (step.id === 'report-actions') {
      expect(await page.evaluate(() => innerWidth - document.documentElement.clientWidth)).toBeGreaterThan(0)
      const originalStyle = await target(page).getAttribute('style')
      await target(page).evaluate(element => {
        const item = element as HTMLElement
        item.style.transform = 'translateX(10px)'
        item.style.fontSize = '18px'
      })
      await expectUsableSpotlight(page, 1440, 900)
      await page.screenshot({ path: info.outputPath('report-actions-dynamic-geometry.png'), fullPage: false })
      await target(page).evaluate((element, style) => {
        if (style === null) element.removeAttribute('style'); else element.setAttribute('style', style)
      }, originalStyle)
      await expectUsableSpotlight(page, 1440, 900)
    }
    const members = sectionSteps(step.section)
    if (step.id === members[0].id) await page.screenshot({ path: info.outputPath(`section-${step.section}.png`), fullPage: false })
    if (step.id === 'devices-heading') await page.screenshot({ path: info.outputPath('devices-heading-corner.png'), fullPage: false })
    if (step.id === 'journal-summary') await page.screenshot({ path: info.outputPath('summary-h2-corner.png'), fullPage: false })
    if (step.id === spotlightSteps.at(-1)!.id) await tour(page).getByRole('button', { name: '안내 마치기', exact: true }).click()
    else await next(page).click()
  }
  await expect(tour(page)).toHaveCount(0)
  expect(writes).toEqual([])
  expect(errors).toEqual([])
})

test('이전과 목차 선택은 해당 섹션·설명·실제 화면으로 돌아가며 선택한 설정 탭을 유지한다', async ({ page }, info) => {
  await login(page)
  const before = new URL(page.url())
  await start(page)
  await chooseSection(page, 'report')
  await expectRoute(page, '/parent/report', before)
  await tour(page).getByRole('button', { name: '이전', exact: true }).click()
  await expectStep(page, sectionSteps('journal').at(-1)!)
  await expectRoute(page, '/parent/journal', before)
  await chooseSection(page, 'settings')
  const chosen = sectionSteps('settings')[2]
  await tour(page).getByRole('button', { name: '전체 안내 목록', exact: true }).click()
  await page.screenshot({ path: info.outputPath('section-contents-settings.png'), fullPage: false })
  await tour(page).getByRole('button', { name: chosen.title, exact: true }).click()
  await expectStep(page, chosen)
  await expectRoute(page, '/parent/settings', before)
  await target(page).click()
  await expect(paused(page)).toBeVisible()
  await expect.poll(() => new URL(page.url()).searchParams.get('section')).toBe('sharing')
  await paused(page).getByRole('button', { name: '안내 계속', exact: true }).click()
  await expectStep(page, chosen)
  await expect(page.getByRole('tab', { name: '공개·동의', exact: true })).toHaveAttribute('aria-selected', 'true')
  await next(page).click()
  await expectStep(page, sectionSteps('settings')[3])
  await expect.poll(() => new URL(page.url()).searchParams.get('section')).toBe('sharing')
  await chooseSection(page, 'menus')
  await expectStep(page, sectionSteps('menus')[0])
})

test('목차의 상위 항목은 펼침만 바꾸고 하위 설명을 선택해야 직접 이동한다', async ({ page }, info) => {
  await login(page)
  await start(page)
  await chooseSection(page, 'settings')
  const before = page.url()
  const progress = await tour(page).locator('.pt-progress').innerText()
  await tour(page).getByRole('button', { name: '전체 안내 목록', exact: true }).click()
  const current = tour(page).getByRole('button', { name: '계정·자녀 설정 세부 안내', exact: true })
  const report = tour(page).getByRole('button', { name: '리포트·기록에 물어보기 세부 안내', exact: true })
  await expect(current).toHaveAttribute('aria-expanded', 'true')
  await expect(current).toHaveAttribute('aria-current', 'step')
  await expect(report).toHaveAttribute('aria-expanded', 'false')
  await report.click()
  await expect(report).toHaveAttribute('aria-expanded', 'true')
  await expect(report).not.toHaveAttribute('aria-current', 'step')
  await expect(current).toHaveAttribute('aria-expanded', 'false')
  await expect(tour(page).getByRole('list', { name: '계정·자녀 설정의 세부 안내', exact: true })).toBeHidden()
  await expect(tour(page).locator('button[aria-expanded="true"][aria-controls^="parent-tour-section-"]')).toHaveCount(1)
  await expect(current).toHaveAttribute('aria-current', 'step')
  await expect(page).toHaveURL(before)
  await expect(tour(page).locator('.pt-progress')).toHaveText(progress)
  await current.hover()
  const contrast = await current.evaluate(element => {
    const style = getComputedStyle(element)
    const luminance = (color: string) => {
      const rgb = (color.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number).map(value => {
        const channel = value / 255
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
      })
      return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722
    }
    const background = luminance(style.backgroundColor), foreground = luminance(style.color)
    return (Math.max(background, foreground) + 0.05) / (Math.min(background, foreground) + 0.05)
  })
  expect(contrast).toBeGreaterThanOrEqual(4.5)
  await page.screenshot({ path: info.outputPath('accordion-settings-and-report.png'), fullPage: false })
  await current.click()
  await expect(current).toHaveAttribute('aria-expanded', 'true')
  await expect(report).toHaveAttribute('aria-expanded', 'false')
  await expect(tour(page).getByRole('list', { name: '리포트·기록에 물어보기의 세부 안내', exact: true })).toBeHidden()
  await expect(tour(page).locator('button[aria-expanded="true"][aria-controls^="parent-tour-section-"]')).toHaveCount(1)
  await current.click()
  await expect(current).toHaveAttribute('aria-expanded', 'false')
  await expect(tour(page).locator('button[aria-expanded="true"][aria-controls^="parent-tour-section-"]')).toHaveCount(0)
  await expect(current).toHaveAttribute('aria-current', 'step')
  await expect(page).toHaveURL(before)
  await expect(tour(page).locator('.pt-progress')).toHaveText(progress)
  await report.click()
  const chosen = sectionSteps('report')[2]
  await tour(page).getByRole('list', { name: '리포트·기록에 물어보기의 세부 안내', exact: true })
    .getByRole('button', { name: chosen.title, exact: true }).click()
  await expectStep(page, chosen)
  await expect.poll(() => new URL(page.url()).pathname).toBe('/parent/report')
})

test('실제 리포트 메뉴는 한 번에 이동하고 일시 정지하며 다음 안내는 설명을 이어간다', async ({ page }) => {
  await login(page)
  const before = new URL(page.url())
  await start(page)
  await next(page).click()
  await target(page).click()
  await expectRoute(page, '/parent/report', before)
  await expect(tour(page)).toHaveCount(0)
  await expect(paused(page)).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL(before.href)
  await expect(paused(page)).toBeVisible()
  await paused(page).getByRole('button', { name: '안내 계속', exact: true }).click()
  await expectStep(page, sectionSteps('menus')[1])
  await target(page).click()
  await paused(page).getByRole('button', { name: '다음 안내', exact: true }).click()
  await expectStep(page, sectionSteps('menus')[2])
  await target(page).click()
  await expect(paused(page)).toBeVisible()
  await paused(page).getByRole('button', { name: '이 단계 건너뛰기', exact: true }).click()
  await expectStep(page, sectionSteps('journal')[0])
  await expectRoute(page, '/parent/journal', before)
})

test('강조된 일반 설명을 클릭해도 축소하고 목차·다음 조작은 안내를 유지한다', async ({ page }) => {
  await login(page)
  await start(page)
  await chooseSection(page, 'journal')
  await next(page).click()
  await next(page).click()
  await expectStep(page, sectionSteps('journal')[2])
  await expect(paused(page)).toHaveCount(0)
  await expect(target(page)).toHaveRole('heading')
  await target(page).click()
  await expect(paused(page)).toBeVisible()
  await expect(tour(page)).toHaveCount(0)
  await paused(page).getByRole('button', { name: '안내 계속', exact: true }).click()
  await expectStep(page, sectionSteps('journal')[2])
  await next(page).click()
  await expectStep(page, sectionSteps('journal')[3])
  await expect(paused(page)).toHaveCount(0)
})

test('실제 질문 화면으로 이동한 뒤 계속·다음 안내를 누르면 리포트 설명 화면으로 복귀한다', async ({ page }) => {
  await login(page)
  // 질문 화면의 기존 월~일 정규화가 온보딩 복귀 검증과 섞이지 않도록 한 주를 선택한다.
  const before = new URL(page.url())
  before.searchParams.set('from', '2026-10-19')
  before.searchParams.set('to', '2026-10-25')
  await page.goto(before.href)
  await start(page)
  await chooseSection(page, 'report')
  await target(page).getByRole('button', { name: '기록에 물어보기', exact: true }).click()
  await expect.poll(() => new URL(page.url()).searchParams.get('view')).toBe('chat')
  await expect(paused(page)).toBeVisible()
  await paused(page).getByRole('button', { name: '안내 계속', exact: true }).click()
  await expectStep(page, sectionSteps('report')[0])
  await expect.poll(() => new URL(page.url()).searchParams.get('view')).toBeNull()
  await expectRoute(page, '/parent/report', before)
  await target(page).getByRole('button', { name: '기록에 물어보기', exact: true }).click()
  await paused(page).getByRole('button', { name: '다음 안내', exact: true }).click()
  await expectStep(page, sectionSteps('report')[1])
  await expect.poll(() => new URL(page.url()).searchParams.get('view')).toBeNull()
  await expect(target(page)).toHaveAccessibleName('주간 리포트 예시 보기')
})

test('종료와 Escape는 레이어를 제거하고 뒤로가기·새로고침으로 자동 재개되지 않는다', async ({ page }) => {
  await login(page)
  await start(page)
  await chooseSection(page, 'report')
  await tour(page).getByRole('button', { name: '안내 종료', exact: true }).click()
  await expect(page.locator('.parent-spotlight-layer')).toHaveCount(0)
  await page.locator('.ws-side').getByRole('link', { name: '계정·자녀 설정', exact: true }).click()
  await page.goBack()
  await page.reload()
  await expect(page.getByRole('button', { name: '안내받기', exact: true })).toBeVisible()
  await expect(tour(page)).toHaveCount(0)
  await start(page)
  await page.keyboard.press('Escape')
  await expect(tour(page)).toHaveCount(0)
  await expect(page.locator('.parent-spotlight-layer')).toHaveCount(0)
  await expect(target(page)).toHaveCount(0)
})

test('도움말의 다시 보기로 메뉴 안내 첫 설명부터 명시적으로 시작할 수 있다', async ({ page }) => {
  await login(page)
  await page.locator('.ws-side').getByRole('link', { name: '도움말', exact: true }).click()
  await page.getByRole('button', { name: '처음 안내 다시 보기', exact: true }).click()
  await expect(welcome(page)).toBeVisible()
  await welcome(page).getByRole('button', { name: '안내 시작', exact: true }).click()
  await expectStep(page, sectionSteps('header')[0])
  await skip(page).click()
  await expectStep(page, sectionSteps('menus')[0])
  await tour(page).getByRole('button', { name: '안내 종료', exact: true }).click()
  await page.reload()
  await expect(page.getByRole('button', { name: '안내받기', exact: true })).toBeVisible()
  await expect(tour(page)).toHaveCount(0)
})

test('접힌 메뉴와 모바일에서도 대상과 설명을 가리지 않는다 @responsive', async ({ page }, info) => {
  await page.setViewportSize({ width: 1024, height: 768 })
  await login(page)
  await start(page)
  await expect(target(page)).toHaveAccessibleName('학부모 메뉴 열기')
  const appearanceOutsideModal = await guideAppearance(page)
  await target(page).click()
  const menu = page.getByRole('dialog', { name: '학부모 메뉴', exact: true })
  await expect(menu).toBeVisible()
  await expect(paused(page)).toBeVisible()
  await paused(page).getByRole('button', { name: '안내 계속', exact: true }).click()
  await expect(menu.locator('[data-parent-spotlight-target="true"]')).toContainText('학습 현황')
  expect(await guideAppearance(page)).toEqual(appearanceOutsideModal)
  await expectUsableSpotlight(page, 1024, 768)
  await page.screenshot({ path: info.outputPath('tablet-menu-spotlight.png'), fullPage: false })
  await target(page).click()
  await expect(paused(page)).toBeVisible()
  await paused(page).getByRole('button', { name: '안내 종료', exact: true }).click()
  await page.setViewportSize({ width: 390, height: 844 })
  await start(page)
  await expectUsableSpotlight(page, 390, 844)
  await page.screenshot({ path: info.outputPath('mobile-spotlight.png'), fullPage: false })
  await skip(page).click()
  await expectStep(page, sectionSteps('journal')[0])
  await expectUsableSpotlight(page, 390, 844)
  await page.screenshot({ path: info.outputPath('mobile-journal-section.png'), fullPage: false })
})

for (const viewport of [{ width: 1920, height: 1080 }, { width: 2560, height: 1440 }]) {
  test(`넓은 화면 ${viewport.width}에서 메뉴와 실제 페이지 설명을 함께 보여준다 @responsive`, async ({ page }, info) => {
    await page.setViewportSize(viewport)
    await login(page)
    await start(page)
    await next(page).click()
    await expectUsableSpotlight(page, viewport.width, viewport.height)
    await page.screenshot({ path: info.outputPath(`wide-${viewport.width}-report-menu.png`), fullPage: false })
    await chooseSection(page, 'report')
    await expectUsableSpotlight(page, viewport.width, viewport.height)
    await page.screenshot({ path: info.outputPath(`wide-${viewport.width}-report-page.png`), fullPage: false })
  })
}

test('실행 중 390→1440→2560→1024→390 및 열린 메뉴 확대·축소에 맞춰 대상을 유지한다 @responsive', async ({ page }, info) => {
  test.setTimeout(60_000)
  await page.setViewportSize({ width: 390, height: 844 })
  await login(page)
  const before = page.url()
  await start(page)
  await next(page).click()
  for (const viewport of [
    { width: 390, height: 844 }, { width: 1440, height: 900 }, { width: 2560, height: 1440 },
    { width: 1024, height: 768 }, { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport)
    await expectUsableSpotlight(page, viewport.width, viewport.height)
    await expect(page).toHaveURL(before)
    await expectStep(page, sectionSteps('menus')[1])
    await page.screenshot({ path: info.outputPath(`resize-${viewport.width}-report.png`), fullPage: false })
  }
  await page.setViewportSize({ width: 1024, height: 768 })
  await expect(target(page)).toHaveAccessibleName('학부모 메뉴 열기')
  await target(page).click()
  await expect(page.getByRole('dialog', { name: '학부모 메뉴', exact: true })).toBeVisible()
  await expect(paused(page)).toBeVisible()
  await paused(page).getByRole('button', { name: '안내 계속', exact: true }).click()
  for (const viewport of [
    { width: 1024, height: 768 }, { width: 1920, height: 1080 },
    { width: 2560, height: 1440 }, { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport)
    await expectUsableSpotlight(page, viewport.width, viewport.height)
    if (viewport.width === 390) {
      await target(page).click()
      await expect(page.getByRole('dialog', { name: '학부모 메뉴', exact: true })).toHaveCount(0)
      await expect(paused(page)).toBeVisible()
      await paused(page).getByRole('button', { name: '안내 계속', exact: true }).click()
      await expectUsableSpotlight(page, viewport.width, viewport.height)
    }
    await expect(target(page)).toContainText('리포트')
    await page.screenshot({ path: info.outputPath(`open-menu-resize-${viewport.width}.png`), fullPage: false })
  }
  await target(page).click()
  await expect(paused(page)).toBeVisible()
})

test('이용 지원 안내에서 창 높이가 줄어들어도 강조 대상에 접근할 수 있다 @responsive', async ({ page }, info) => {
  await login(page)
  await start(page)
  for (let index = 1; index < sectionSteps('menus').length; index++) await next(page).click()
  await expectStep(page, sectionSteps('menus').at(-1)!)
  await page.setViewportSize({ width: 1440, height: 420 })
  await expectUsableSpotlight(page, 1440, 420)
  await page.screenshot({ path: info.outputPath('short-window-support.png'), fullPage: false })
})

test('키보드는 강조 대상과 안내 안에서 순환하고 Escape 종료 후 시작 버튼으로 돌아간다', async ({ page }) => {
  await login(page)
  await start(page)
  for (let index = 0; index < 12; index++) {
    await page.keyboard.press(index === 11 ? 'Shift+Tab' : 'Tab')
    expect(await page.evaluate(() => {
      const active = document.activeElement
      return active !== null && (active.matches('[data-parent-spotlight-target="true"]') ||
        Boolean(active.closest('.parent-spotlight-card')))
    })).toBe(true)
  }
  await page.keyboard.press('Escape')
  await expect(tour(page)).toHaveCount(0)
  await expect(page.getByRole('button', { name: '안내받기', exact: true })).toBeFocused()
})

test('기간 선택 summary와 다운로드 형식 select도 키보드로 조작할 수 있다', async ({ page }) => {
  await login(page)
  await start(page)
  await skip(page).click()
  await expectStep(page, sectionSteps('journal')[0])
  await page.keyboard.press('Tab')
  await expect(target(page)).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(paused(page)).toBeVisible()
  await expect(page.locator('details.parent-scope')).toHaveAttribute('open', '')
  await paused(page).getByRole('button', { name: '안내 계속', exact: true }).click()
  await chooseSection(page, 'report')
  await next(page).click()
  await next(page).click()
  await expectStep(page, sectionSteps('report')[2])
  const periodToggle = target(page).locator('summary')
  await page.keyboard.press('Tab')
  await expect(periodToggle).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(paused(page)).toBeVisible()
  await expect(page.locator('details.report-period-picker')).toHaveAttribute('open', '')
  await page.locator('.report-period-dates button:not([aria-current])').first().click()
  const selectedReport = new URL(page.url()).searchParams.get('reportId')
  expect(selectedReport).toBeTruthy()
  await paused(page).getByRole('button', { name: '다음 안내', exact: true }).click()
  await expectStep(page, sectionSteps('report')[3])
  expect(new URL(page.url()).searchParams.get('reportId')).toBe(selectedReport)
  const format = target(page).getByRole('combobox', { name: '리포트 다운로드 형식', exact: true })
  for (let index = 0; index < 12; index++) {
    await page.keyboard.press('Tab')
    if (await format.evaluate(element => element === document.activeElement)) break
  }
  await expect(format).toBeFocused()
})

test('가로 모바일 844×390에서 설명창 내부를 스크롤하여 다음과 종료를 조작한다 @responsive', async ({ page }, info) => {
  await page.setViewportSize({ width: 844, height: 390 })
  await login(page)
  await start(page)
  await expectUsableSpotlight(page, 844, 390, false)
  await next(page).scrollIntoViewIfNeeded()
  await next(page).click()
  await expectStep(page, sectionSteps('menus')[1])
  await expectUsableSpotlight(page, 844, 390, false)
  await page.screenshot({ path: info.outputPath('landscape-mobile-spotlight.png'), fullPage: false })
  const exit = tour(page).getByRole('button', { name: '안내 종료', exact: true })
  await exit.scrollIntoViewIfNeeded()
  await exit.click()
  await expect(page.locator('.parent-spotlight-layer')).toHaveCount(0)
})

for (const viewport of [
  { width: 1440, height: 900 }, { width: 1024, height: 768 },
  { width: 390, height: 844 }, { width: 320, height: 640 }, { width: 1920, height: 1080 },
]) {
  test(`33개 안내 대상의 보이는 자식이 강조 영역 밖으로 잘리지 않는다 ${viewport.width} @overflow-audit`, async ({ page }, info) => {
    test.setTimeout(180_000)
    await page.setViewportSize(viewport)
    await login(page)
    await page.getByRole('button', { name: '안내받기', exact: true }).click()
    await welcome(page).getByRole('button', { name: '안내 시작', exact: true }).click()
    const findings: unknown[] = []
    for (let index = 0; index < spotlightSteps.length; index++) {
      const step = spotlightSteps[index]
      await expectStep(page, step)
      await expect(target(page)).toHaveCount(1)
      // A collapsed menu must be opened (or its blocking modal closed) before inspecting the real target.
      for (let access = 0; access < 2; access++) {
        if (await target(page).evaluate((element, selector) => element.matches(selector), step.target)) break
        await target(page).click()
        await expect(paused(page)).toBeVisible()
        await paused(page).getByRole('button', { name: '안내 계속', exact: true }).click()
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
          cardOverlapsTarget: card ? intersects(card, box) : false }
      })
      const filename = `audit-${viewport.width}-${String(index + 1).padStart(2, '0')}-${step.id}.png`
      await page.screenshot({ path: info.outputPath(filename), fullPage: false })
      if (issue.overflow.some(item => item.hiddenPoints.length) || issue.blockedControls.length || issue.maskedControls.length || issue.targetHidden || issue.outsideViewport || issue.cardOverlapsTarget)
        findings.push({ step: step.id, title: step.title, screenshot: filename, ...issue })
      if (index < spotlightSteps.length - 1) {
        await next(page).scrollIntoViewIfNeeded()
        await next(page).click()
      }
    }
    await writeFile(info.outputPath(`descendant-audit-${viewport.width}.json`), JSON.stringify({ viewport, steps: spotlightSteps.length, findings }, null, 2))
    expect(findings, `${viewport.width}px 실제 자식 요소·강조 영역 검사`).toEqual([])
  })
}
