import { expect, test } from '@playwright/test'
import { newParent, useGoogleIdentity } from './support/google.ts'
import { onboardParent, parentGuide } from './support/onboarding.ts'
import { parentTourSeenKey } from '../../src/presentation/parent/parentSpotlightTour.ts'

test('가입 뒤 새 안내를 닫으면 같은 브라우저에서 다시 로그인해도 자동으로 열리지 않는다', async ({ context, page }) => {
  const nickname = `안내닫기${Date.now().toString(36)}`
  const identity = newParent('guide-close')
  await useGoogleIdentity(context, identity)
  await onboardParent(page, nickname, { keepGuide: true })
  await parentGuide(page).getByRole('button', { name: '안내 종료', exact: true }).click()
  await expect(parentGuide(page)).toHaveCount(0)
  expect(await page.evaluate(key => localStorage.getItem(key), parentTourSeenKey(identity.email, 'journal'))).toBe('true')
  await page.getByRole('button', { name: '로그아웃', exact: true }).first().click()
  await page.waitForURL('**/login**')
  await page.getByRole('link', { name: 'Google 계정으로 계속하기' }).click()
  await page.waitForURL('**/parent/journal**')
  await expect(page.getByRole('heading', { name: `${nickname}의 학습 현황` })).toBeVisible()
  await expect(page.getByRole('button', { name: '안내받기', exact: true })).toBeVisible()
  await expect(parentGuide(page)).toHaveCount(0)
})

test('도움말에서 새 안내를 다시 열어도 동의·기기·계정 저장 요청은 보내지 않는다', async ({ context, page }) => {
  const nickname = `안내다시${Date.now().toString(36)}`
  await useGoogleIdentity(context, newParent('guide-replay'))
  await onboardParent(page, nickname)
  const writes: string[] = []
  page.on('request', request => {
    const path = new URL(request.url()).pathname
    if (path.startsWith('/api/') && path !== '/api/v1/auth/refresh' && !['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes.push(`${request.method()} ${path}`)
  })
  await page.getByRole('link', { name: '도움말', exact: true }).first().click()
  await page.getByRole('button', { name: '이 탭 안내 다시 보기', exact: true }).click()
  await expect(parentGuide(page)).toBeVisible()
  await parentGuide(page).getByRole('button', { name: '안내 시작', exact: true }).click()
  const guide = page.getByRole('dialog', { name: '학부모 화면 둘러보기', exact: true })
  await expect(guide.getByRole('heading', { name: '도움말 읽기', exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.reload()
  await expect(page.getByRole('button', { name: '안내받기', exact: true })).toBeVisible()
  await expect(parentGuide(page)).toHaveCount(0)
  expect(writes).toEqual([])
})
