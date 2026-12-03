import { waitForStudentHome } from './studentFixture.ts'
import { test, expect } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'
import { projectToHolder, ROOM_VIEW } from '../../src/presentation/student/world/roomArt.ts'

// #705 내 방 바닥·방 소품(사용자 결정 2026-11-17): 방에 관한 것은 모두 내 방 "방 꾸미기" 서랍(벽지·바닥·가구·방 소품, 서랍에서 바로 열기·사기),
// 꾸미기 화면은 화면 테마·캐릭터·옷 입히기만. 방 소품은 바닥·벽 칸에 놓고(core #723) 화살표·초록 칸으로 옮긴다.
test.beforeEach(async ({ page }) => {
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
const menu = async (page: Page, name: string) => {
  await page.getByRole('navigation', { name: '학생 메뉴' }).getByRole('button', { name, exact: true }).click()
  // #1110: 안 본 기념 액자가 있으면 내 방에 들어갈 때 가운데 팝업(모달)이 방을 덮는다. 이 시험들은 방 꾸미기를 보므로 뜨면 닫는다
  if (name === '내 방') {
    const close = page.getByRole('dialog', { name: '새 액자를 받았어요!' }).getByRole('button', { name: '새 액자 알림 닫기' })
    await close.waitFor({ timeout: 5_000 }).then(() => close.click(), () => {})
  }
}
const drawer = (page: Page) => page.getByRole('region', { name: '방 꾸미기' })
/** 방 그림 면(놓인 방 소품)의 배경 색들. 입체 소품은 CSS 색(rgb), 그림판·바닥·벽 그림은 data URI 안 색(%23RRGGBB)으로 찾는다 */
const decorPaint = (scope: Locator) => scope.locator('[data-decor]').evaluateAll((els) => els.map((e) => `${getComputedStyle(e).backgroundColor} ${e.getAttribute('style') ?? ''}`).join(' | '))
const SKY = { rgb: 'rgb(156, 203, 239)', uri: '%239CCBEF' }
const ORANGE = { rgb: 'rgb(242, 166, 90)' }
async function openDrawer(page: Page, tab: string) {
  await page.getByRole('button', { name: '방 꾸미기', exact: true }).click()
  await drawer(page).getByRole('button', { name: tab, exact: true }).click()
}

test('꾸미기는 화면 테마·캐릭터·옷 입히기 세 탭, 방 꾸미기 서랍에 바닥·방 소품, 내 방 아래 칩은 둘 @responsive', async ({ page }) => {
  await student(page)
  await menu(page, '내 방')
  // 넓은 화면은 방 안 아래 칩(이번 주 문제 글자 + 기념 액자 단추), 좁은 화면은 아래 기록 카드(원래 화면)
  if ((page.viewportSize()?.width ?? 0) > 900) await expect(page.locator('.st-room-chips').getByRole('button')).toHaveCount(1)
  await expect(page.getByRole('button', { name: /^꾸미기 →|^뭉치 친구들 →/ })).toHaveCount(0)
  const stage = page.locator('.st-room-stage')
  const before = await stage.boundingBox()
  await page.getByRole('button', { name: '방 꾸미기', exact: true }).click()
  await expect(drawer(page).locator('.st-room-drawer-head button')).toHaveText(['액자 걸기', '벽지', '바닥', '가구', '방 소품'])
  const editing = await stage.boundingBox()
  expect(editing!.width).toBeCloseTo(before!.width, 0)
  expect(editing!.x).toBeCloseTo(before!.x, 0)
  await expect(drawer(page).getByRole('button', { name: '액자 걸기' })).toBeInViewport()
  await page.getByRole('button', { name: '취소', exact: true }).click()
  await page.getByRole('button', { name: '캐릭터·옷 꾸미기' }).click()
  await expect(page.getByRole('tablist', { name: '꾸미기 종류' }).getByRole('tab')).toHaveText(['화면 테마', '캐릭터', '옷 입히기'])
})

test('추억의 벽 끝까지 걸어가도 뭉치 머리가 액자와 말풍선에 가려지지 않는다 @responsive', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await student(page)
  await menu(page, '내 방')
  const holder = (await page.locator('.st-room-holder').boundingBox())!
  const stage = (await page.locator('.st-room-stage').boundingBox())!
  const target = projectToHolder(-70, 0, -245, {
    ...ROOM_VIEW, ws: holder.width < 700 ? 0.92 : 1, stageScale: stage.width / 1400, holderW: holder.width,
  })
  await page.mouse.click(holder.x + target.x, holder.y + target.y)
  const bubble = page.getByRole('group', { name: '뭉치 말풍선' })
  await expect(bubble).toContainText('액자 볼까?')
  const sprite = page.locator('.st-room-char .st-companion')
  // 장식 면도 hit-test에 포함해 머리 오른쪽 위에 실제로 어떤 면이 그려졌는지 확인한다.
  const hitStyle = await page.addStyleTag({ content: '.st-room-world > .st-f, .st-room-char, .st-room-char * { pointer-events: auto !important; }' })
  const headInFront = await sprite.evaluate(svg => {
    const rect = svg.getBoundingClientRect()
    return [0.5, 0.6, 0.7, 0.75].every(x => [0.12, 0.18, 0.26, 0.32].every(y => {
      const top = document.elementFromPoint(rect.x + rect.width * x, rect.y + rect.height * y)
      return top?.closest('.st-room-char') === svg.closest('.st-room-char')
    }))
  })
  await hitStyle.evaluate(el => el.parentNode?.removeChild(el))
  expect(headInFront).toBe(true)
  const head = (await sprite.boundingBox())!, message = (await bubble.boundingBox())!
  expect(head.y).toBeGreaterThan(holder.y)
  expect(head.y + head.height).toBeLessThan(holder.y + holder.height)
  expect(message.y + message.height < head.y || message.y > head.y + head.height || message.x > head.x + head.width).toBe(true)
})

test('서랍에서 바로 열기: 포인트가 모자라면 막히고, 열면 포인트가 줄며 저장해야 방에 반영된다', async ({ page }) => {
  await student(page)
  await menu(page, '내 방')
  await openDrawer(page, '바닥')
  const points = drawer(page).locator('.st-room-points')
  await expect(points).toHaveText('내 포인트 117')
  const save = page.getByRole('button', { name: '저장', exact: true })
  const confirm = drawer(page).locator('section[aria-label="꾸미기 해금 확인"]')
  await drawer(page).getByRole('button', { name: /초록 카펫/ }).click()
  await expect(confirm).toContainText('3포인트가 더 필요해요')
  await expect(confirm.getByRole('button', { name: '포인트로 해금하기' })).toBeDisabled()
  await expect(save).toBeDisabled()
  await confirm.getByRole('button', { name: '취소' }).click()
  await expect(drawer(page).getByText('아직 안 연 것을 골랐어요')).toBeVisible()
  await drawer(page).getByRole('button', { name: /나무 마루/ }).click()
  await confirm.getByRole('button', { name: '포인트로 해금하기' }).click()
  await expect(drawer(page).getByText('열었어요! 저장을 누르면 내 방에 반영돼요.')).toBeVisible()
  await expect(points).toHaveText('내 포인트 57')
  await save.click()
  await expect(page.locator('.st-room-note')).toHaveText('내 방을 저장했어요.')
})

test('방 소품: 서랍에서 사고 놓고 화살표로 옮기며, 못 놓는 자리는 까닭을 알리고, 저장하면 남는다 @responsive', async ({ page }) => {
  await student(page)
  await menu(page, '내 방')
  await openDrawer(page, '방 소품')
  const card = drawer(page).locator('.st-decor-card').filter({ hasText: '작은 화분' })
  await expect(card).toContainText('놓음 0/0')
  await expect(card.getByRole('button', { name: '작은 화분 놓기' })).toBeDisabled()
  await card.getByRole('button', { name: /작은 화분 1개 사기/ }).click()
  const buy = drawer(page).locator('section[aria-label="방 소품 사기 확인"]')
  await expect(buy).toContainText('작은 화분 1개 살까요?')
  await buy.getByRole('button', { name: '포인트로 사기' }).click()
  await expect(drawer(page).getByText('샀어요! 작은 화분이 1개 있어요.')).toBeVisible()
  await expect(card).toContainText('놓음 0/1')

  await card.getByRole('button', { name: '작은 화분 놓기' }).click()
  const move = drawer(page).getByRole('group', { name: '작은 화분 옮기기' })
  await expect(move).toBeVisible()
  await expect(page.locator('.st-decor-cell').first()).toBeAttached() // 놓을 수 있는 초록 칸
  await expect(drawer(page).locator('.st-decor-card')).toHaveCount(0) // 옮기는 동안은 목록을 숨김
  // 색 고르기(#805, core #758): 공통 8색, 새로 놓으면 기본 색(작은 화분은 주황)이 눌린 상태
  const colors = drawer(page).getByRole('group', { name: '작은 화분 색' })
  await expect(colors).toBeVisible()
  await expect(colors.getByRole('button')).toHaveCount(8)
  await expect(colors.getByRole('button', { name: '주황', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(colors.locator('[aria-pressed="true"]')).toHaveCount(1)
  // 옮기기 판이 열리면 초점은 화살표에, 방향키로도 옮긴다(오른쪽 끝을 넘으면 까닭)
  await expect(move.getByRole('button', { name: '뒤로 한 칸' })).toBeFocused()
  for (let i = 0; i < 20; i++) await page.keyboard.press('ArrowRight')
  await expect(drawer(page).getByRole('alert')).toHaveText('방 끝을 넘어가요.')
  for (let i = 0; i < 8; i++) await page.keyboard.press('ArrowLeft')
  // 뒤로 계속 가면 뭉치 출발 자리나 가구에 막히고 까닭을 알린다
  for (let i = 0; i < 9; i++) await move.getByRole('button', { name: '뒤로 한 칸' }).click()
  await expect(drawer(page).getByRole('alert')).toHaveText(/가구나 창문이 있는 자리예요|뭉치가 서 있는 자리예요|뭉치가 지나갈 길을 막아요/)
  await move.getByRole('button', { name: '오른쪽으로 한 칸' }).click()
  await move.getByRole('button', { name: '다 놓았어요' }).click()
  await expect(card).toContainText('놓음 1/1')
  // 저장 요청에는 계약 칸 다섯 개(색 포함, core #758). 색을 고르지 않고 놓으면 null(소품 기본 색)
  const put = page.waitForRequest((r) => r.url().includes('/room/decor-spots') && r.method() === 'PUT')
  await page.getByRole('button', { name: '저장', exact: true }).click()
  const sent = (await put).postDataJSON() as { spots: Record<string, unknown>[] }
  expect(sent.spots.map((x) => Object.keys(x).sort())).toEqual([['col', 'color', 'itemKey', 'row', 'surface']])
  expect(sent.spots[0].color).toBeNull()
  await expect(page.locator('.st-room-note')).toHaveText('내 방을 저장했어요.')
})

test('방 소품 색(#805): 하늘을 누르면 바로 그 색, 키보드로도 고르고 고른 색에 초점이 보이며, 저장하면 색이 실리고 다시 들어와도 그 색 @responsive', async ({ page }) => {
  await student(page)
  await menu(page, '내 방')
  await openDrawer(page, '방 소품')
  const card = drawer(page).locator('.st-decor-card').filter({ hasText: '작은 화분' })
  await card.getByRole('button', { name: /작은 화분 1개 사기/ }).click()
  await drawer(page).locator('section[aria-label="방 소품 사기 확인"]').getByRole('button', { name: '포인트로 사기' }).click()
  await expect(card).toContainText('놓음 0/1')
  await card.getByRole('button', { name: '작은 화분 놓기' }).click()
  const move = drawer(page).getByRole('group', { name: '작은 화분 옮기기' })
  const colors = drawer(page).getByRole('group', { name: '작은 화분 색' })
  await expect(colors.getByRole('button', { name: '주황', exact: true })).toHaveAttribute('aria-pressed', 'true')
  // 하늘을 누르면 그것만 눌리고, 옮기기 판 칸 그림과 방 그림이 바로 그 색
  const thumb = move.locator('.st-decor-move-head .st-dthumb')
  const sky = colors.getByRole('button', { name: '하늘', exact: true })
  await sky.click()
  await expect(sky).toHaveAttribute('aria-pressed', 'true')
  await expect(colors.getByRole('button', { name: '주황', exact: true })).toHaveAttribute('aria-pressed', 'false')
  await expect(thumb).toHaveAttribute('style', new RegExp(SKY.uri))
  expect(await decorPaint(page.locator('.st-mini-room'))).toContain(SKY.rgb)
  // 키보드(NFR-UX-02): Tab으로 다음 색(분홍)에 가서 Space로 고르고, Shift+Tab으로 돌아와 Space로 하늘
  await expect(sky).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(colors.getByRole('button', { name: '분홍', exact: true })).toBeFocused()
  await page.keyboard.press('Space')
  await expect(colors.getByRole('button', { name: '분홍', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Shift+Tab')
  await expect(sky).toBeFocused()
  await page.keyboard.press('Space')
  await expect(sky).toHaveAttribute('aria-pressed', 'true')
  await expect(colors.locator('[aria-pressed="true"]')).toHaveCount(1)
  // 고른 색에 초점이 있어도 초점이 보인다: 고른 표시는 짙은 주황 고리(그림자, #b85c00), 초점은 파란 외곽선(#885 점검에서 찾음)
  const ring = await sky.evaluate((e) => { const s = getComputedStyle(e); return { outline: `${s.outlineStyle} ${s.outlineColor}`, shadow: s.boxShadow } })
  expect(ring.outline).toBe('solid rgb(62, 139, 203)')
  // #1110 v3: 주황을 쓰지 않아 고른 색 고리는 진청록(#0f3b36, 옮기기 판 바탕과 대비 3:1 이상 그대로)
  expect(ring.shadow).toContain('rgb(15, 59, 54)')
  await move.getByRole('button', { name: '다 놓았어요' }).click()
  await expect(card).toContainText('놓음 1/1')
  // 저장 요청에는 계약 칸 다섯 개(색 포함, core #758)
  const put = page.waitForRequest((r) => r.url().includes('/room/decor-spots') && r.method() === 'PUT')
  await page.getByRole('button', { name: '저장', exact: true }).click()
  const sent = (await put).postDataJSON() as { spots: Record<string, unknown>[] }
  expect(sent.spots.map((x) => Object.keys(x).sort())).toEqual([['col', 'color', 'itemKey', 'row', 'surface']])
  expect(sent.spots[0].color).toBe('sky')
  await expect(page.locator('.st-room-note')).toHaveText('내 방을 저장했어요.')

  // 다른 메뉴에 갔다 다시 들어와도 받은 색(하늘)으로 그린다
  await menu(page, '홈')
  await waitForStudentHome(page)
  await menu(page, '내 방')
  await expect.poll(() => decorPaint(page.locator('.st-mini-room'))).toContain(SKY.rgb)
  expect(await decorPaint(page.locator('.st-mini-room'))).not.toContain(ORANGE.rgb)
  // 다시 열어도 놓인 그대로, 그 소품을 고르면 하늘이 눌린 상태
  await openDrawer(page, '방 소품')
  await expect(drawer(page).locator('.st-decor-card').filter({ hasText: '작은 화분' })).toContainText('놓음 1/1')
  await page.locator('.st-decor-hit').first().click({ force: true })
  await expect(drawer(page).getByRole('group', { name: '작은 화분 색' }).getByRole('button', { name: '하늘', exact: true })).toHaveAttribute('aria-pressed', 'true')
})

test('걸린 액자·놓은 칸 목록을 받기 전에는 방 꾸미기를 열 수 없다(빈 목록으로 저장해 내려가지 않게)', async ({ page }) => {
  await student(page)
  await page.evaluate(() => {
    const orig = window.fetch
    let release: () => void = () => {}
    const gate = new Promise<void>((r) => { release = r })
    ;(window as unknown as { releaseSlots: () => void }).releaseSlots = release
    window.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url.includes('/room/frame-slots') && (!init?.method || init.method === 'GET')) await gate
      return orig(input, init)
    }
  })
  await menu(page, '내 방')
  const edit = page.getByRole('button', { name: /방 꾸미기|방을 불러오고 있어요/ })
  await expect(edit).toHaveText('방을 불러오고 있어요')
  await expect(edit).toBeDisabled()
  await page.evaluate(() => (window as unknown as { releaseSlots: () => void }).releaseSlots())
  await expect(edit).toHaveText('방 꾸미기')
  await expect(edit).toBeEnabled()
})

test('좁은 화면: 놓을 때 칸 폭 44px 이상으로 키우고, 화면 밖 소품은 가장자리 화살표, 좌우로 밀어 본다', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await student(page)
  await menu(page, '내 방')
  const stageX = () => page.locator('.st-room-stage').evaluate((e) => Number(/translate\((-?[\d.]+)px/.exec(e.style.transform)?.[1] ?? 'NaN'))
  expect(await stageX()).toBe(0) // 처음 화면은 가운데 그대로
  await expect(page.locator('.st-room-album')).toBeHidden() // 폰: 추억 앨범은 방 아래 버튼 줄에서
  await expect(page.locator('.st-room-quick').getByRole('button', { name: '추억의 벽 · 액자' })).toBeVisible()
  await openDrawer(page, '방 소품')
  const card = drawer(page).locator('.st-decor-card').filter({ hasText: '작은 화분' })
  await card.getByRole('button', { name: /작은 화분 1개 사기/ }).click()
  await drawer(page).locator('section[aria-label="방 소품 사기 확인"]').getByRole('button', { name: '포인트로 사기' }).click()
  await card.getByRole('button', { name: '작은 화분 놓기' }).click()
  const widths = await page.locator('.st-decor-cell').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().width))
  expect(widths.length).toBeGreaterThan(0)
  expect(Math.min(...widths)).toBeGreaterThanOrEqual(44)
  // 뒤쪽 줄(오른쪽까지 PC 화면에 보이는 줄)로 간 뒤 오른쪽 끝으로 옮기면 화면이 따라간다
  for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowRight')
  for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowUp')
  for (let i = 0; i < 20; i++) await page.keyboard.press('ArrowRight')
  expect(await stageX()).toBeLessThan(0)
  await drawer(page).getByRole('button', { name: '다 놓았어요' }).click()
  await page.getByRole('button', { name: '저장', exact: true }).click()
  await expect(page.locator('.st-room-note')).toHaveText('내 방을 저장했어요.')
  // 저장 뒤 처음 화면에서는 오른쪽 끝 소품이 화면 밖 → 화살표
  const right = page.getByRole('button', { name: /오른쪽에 방 소품이 더 있어요/ })
  await expect(right).toBeVisible()
  await right.click()
  await expect(right).toHaveCount(0)
  const pushed = await stageX()
  expect(pushed).toBeLessThan(0)
  // 끌어서 밀기(오른쪽으로 끌면 방 왼쪽이 보임)
  const box = (await page.locator('.st-room-holder').boundingBox())!
  await page.mouse.move(box.x + 120, box.y + box.height * 0.85)
  await page.mouse.down()
  await page.mouse.move(box.x + 260, box.y + box.height * 0.85, { steps: 8 })
  await page.mouse.up()
  expect(await stageX()).toBeGreaterThan(pushed)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('그릴 수 없는 자리에 저장된 방 소품은 방에 그리지 않고 "다시 놓아 주세요", 다시 놓기로 옮긴다', async ({ page }) => {
  await student(page)
  // 서버에는 맞지만(칸 범위 안) 웹에서는 책장 자리라 그릴 수 없는 소품(가구 배치가 바뀐 경우 등, #723)
  await page.evaluate(() => {
    const orig = window.fetch
    window.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url.includes('/room/decor-spots') && (!init?.method || init.method === 'GET')) {
        return new Response(JSON.stringify({ spots: [{ surface: 'FLOOR', col: 1, row: 0, itemKey: 'DECOR_PLANT', color: null, name: '작은 화분', assetKey: 'room/decor-plant.svg' }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      return orig(input, init)
    }
  })
  await menu(page, '내 방')
  await openDrawer(page, '방 소품')
  const card = drawer(page).locator('.st-decor-card').filter({ hasText: '작은 화분' })
  await expect(card).toContainText('1개는 다시 놓아 주세요')
  await expect(page.locator('.st-decor-hit')).toHaveCount(0) // 방에 그리지 않으니 누를 자리도 없음
  await card.getByRole('button', { name: '작은 화분 다시 놓기' }).click()
  const move = drawer(page).getByRole('group', { name: '작은 화분 옮기기' })
  await expect(move).toBeVisible()
  await move.getByRole('button', { name: '다 놓았어요' }).click()
  await expect(card).not.toContainText('다시 놓아 주세요')
  await expect(page.locator('.st-decor-hit')).toHaveCount(1)
})

test('방 소품: 취소하면 되돌리고, 저장에 실패하면 놓은 그대로 안내, 다시 들어와도 같은 칸(움직임 줄이기)', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await student(page)
  await page.evaluate(() => {
    const w = window as unknown as { failDecor: boolean }
    w.failDecor = false
    const orig = window.fetch
    window.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (w.failDecor && url.includes('/room/decor-spots') && init?.method === 'PUT') return new Response('{}', { status: 503, headers: { 'Content-Type': 'application/json' } })
      return orig(input, init)
    }
  })
  await menu(page, '내 방')
  expect(await page.locator('.st-room-world').evaluate((e) => getComputedStyle(e).transitionDuration)).toBe('0s')
  await openDrawer(page, '방 소품')
  const card = () => drawer(page).locator('.st-decor-card').filter({ hasText: '작은 화분' })
  await card().getByRole('button', { name: /작은 화분 1개 사기/ }).click()
  await drawer(page).locator('section[aria-label="방 소품 사기 확인"]').getByRole('button', { name: '포인트로 사기' }).click()
  const place = async () => {
    await card().getByRole('button', { name: '작은 화분 놓기' }).click()
    await drawer(page).getByRole('group', { name: '작은 화분 옮기기' }).getByRole('button', { name: '다 놓았어요' }).click()
    await expect(card()).toContainText('놓음 1/1')
  }
  // 취소: 놓은 것을 되돌린다(산 것은 그대로)
  await place()
  await page.getByRole('button', { name: '취소', exact: true }).click()
  await expect(page.locator('.st-room-note')).toHaveText('바꾼 내용을 취소했어요.')
  await expect(page.locator('[data-decor]')).toHaveCount(0)
  await openDrawer(page, '방 소품')
  await expect(card()).toContainText('놓음 0/1')
  // 저장 실패: 놓은 그대로 두고 안내
  await place()
  await page.evaluate(() => { (window as unknown as { failDecor: boolean }).failDecor = true })
  await page.getByRole('button', { name: '저장', exact: true }).click()
  await expect(page.getByText('방 소품을 놓지 못했어요. 놓은 그대로 두었으니 잠시 뒤에 다시 저장해 주세요.')).toBeVisible()
  await expect(page.getByRole('button', { name: '취소', exact: true })).toBeVisible()
  await expect(card()).toContainText('놓음 1/1')
  await page.evaluate(() => { (window as unknown as { failDecor: boolean }).failDecor = false })
  await page.getByRole('button', { name: '저장', exact: true }).click()
  await expect(page.locator('.st-room-note')).toHaveText('내 방을 저장했어요.')
  // 다른 화면에 갔다 와도 같은 칸
  await menu(page, '홈')
  await waitForStudentHome(page)
  await menu(page, '내 방')
  await expect(page.locator('[data-decor]').first()).toBeAttached()
  await openDrawer(page, '방 소품')
  await expect(card()).toContainText('놓음 1/1')
})

test.describe('손가락(터치)', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  test('좁은 화면 손가락으로 좌우 밀기, 위아래는 페이지 스크롤, 밀고 나서 첫 탭도 걷는다', async ({ page }) => {
    await student(page)
    await menu(page, '내 방')
    const cdp = await page.context().newCDPSession(page)
    type TouchType = 'touchStart' | 'touchMove' | 'touchEnd'
    const touch = async (pts: [TouchType, number, number][]) => {
      for (const [type, x, y] of pts) await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] })
    }
    const stage = () => page.locator('.st-room-stage').evaluate((e) => e.style.transform)
    const char = () => page.locator('.st-room-char').evaluate((e) => e.style.transform)
    const box = (await page.locator('.st-room-holder').boundingBox())!
    const y = box.y + box.height * 0.85
    const before = await stage()
    await touch([['touchStart', 100, y], ...[130, 160, 190, 220].map((x) => ['touchMove', x, y] as [TouchType, number, number]), ['touchEnd', 0, 0]])
    await expect.poll(stage).not.toBe(before)
    // 밀고 나서 첫 탭: 걸어간다
    const at = await char()
    const b2 = (await page.locator('.st-room-holder').boundingBox())!
    await page.touchscreen.tap(b2.x + b2.width * 0.3, b2.y + b2.height * 0.85)
    await expect.poll(char).not.toBe(at)
    // 위아래는 페이지 스크롤
    const top = await page.evaluate(() => scrollY)
    await touch([['touchStart', 200, y], ['touchMove', 200, y - 60], ['touchMove', 200, y - 160], ['touchEnd', 0, 0]])
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(top)
  })
})
