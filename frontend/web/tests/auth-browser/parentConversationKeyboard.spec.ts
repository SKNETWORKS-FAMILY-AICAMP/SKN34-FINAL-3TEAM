import { expect, test, type Page } from '@playwright/test'
import type { Conversation, ConversationMessage } from '../../src/domain/parent.ts'
import { parentTourSeenState } from '../support/parentTour.ts'

test.use({ storageState: parentTourSeenState('http://127.0.0.1:5279', 'keyboard@example.test') })

const childId = 'keyboard-child'

async function parentServer(page: Page, waitForCreate?: Promise<void> | ((index: number) => Promise<void> | undefined),
  messageResponse?: (index: number) => Promise<number | undefined>) {
  const state = { creates: 0, questions: [] as string[] }
  const conversation: Conversation = {
    conversationId: 'keyboard-conversation', childId, title: '키보드 질문',
    period: { from: '2026-11-09', to: '2026-11-15' }, createdAt: '2026-11-16T00:00:00Z', messages: [],
  }
  await page.route(/https:\/\/fonts\.(googleapis|gstatic)\.com\//, route => route.abort())
  await page.route('**/api/v1/**', async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname.replace('/api/v1', '')
    const json = (value: unknown, status = 200) => route.fulfill({ status, json: value })
    if (path === '/auth/refresh') return json({ role: 'PARENT', accessToken: 'synthetic-keyboard-parent', expiresIn: 900 })
    if (path === '/me') return json({ role: 'PARENT', authMethod: 'GOOGLE', loginId: 'keyboard@example.test', name: '합성 보호자', nextAction: 'READY', startPath: '/parent/journal' })
    if (path === '/children') return json({ items: [{ id: childId, nickname: '별빛', grade: 5, birthYear: 2015, pinSet: false, pinLocked: false }] })
    if (path.endsWith('/entitlement')) return json({ childId, product: { id: 'premium', code: 'PREMIUM', name: '프리미엄', price: 14900, billingCycle: 'MONTHLY', childLimit: 1, active: true, features: {}, limits: {} }, status: 'ACTIVE', autoRenew: false, refundPending: false, conversationEnabled: true, narrativeEnabled: true })
    if (path === '/notifications/stream') return route.abort('failed')
    if (path === '/notifications') return json({ items: [], page: 0, size: 20, hasNext: false })
    if (path === '/me/onboarding') return json({ completedAt: '2026-11-16T00:00:00Z' })
    if (path === '/agent/example-questions') return json({ items: [] })
    if (path === '/conversations') {
      if (request.method() === 'POST') {
        state.creates++
        await (typeof waitForCreate === 'function' ? waitForCreate(state.creates) : waitForCreate)
        return json(conversation)
      }
      return json({ items: conversation.messages.length ? [conversation] : [] })
    }
    if (path === '/conversations/keyboard-conversation') return json(conversation)
    if (path === '/conversations/keyboard-conversation/messages') {
      const { question } = request.postDataJSON() as { question: string }
      state.questions.push(question)
      const failure = await messageResponse?.(state.questions.length)
      if (failure) return json({ code: 'INTERNAL', message: '합성 실패' }, failure)
      const message: ConversationMessage = {
        messageId: `keyboard-message-${state.questions.length}`, question, status: 'COMPLETED', answer: '합성 기록의 답변입니다.', source: 'LLM',
        scope: { childId, ...conversation.period, changed: false }, recordCount: 1, metrics: [], evidence: [],
        verification: { numbersMatched: true, quotesMatched: true, contentAllowed: true },
      }
      conversation.messages.push(message)
      return route.fulfill({ contentType: 'text/event-stream', body: `event: result\ndata: ${JSON.stringify(message)}\n\nevent: done\ndata: {}\n\n` })
    }
    return json({ items: [] })
  })
  await page.goto(`/parent/report?view=chat&childId=${childId}&from=2026-11-09&to=2026-11-15`)
  const input = page.getByRole('textbox', { name: '기록에 대한 질문', exact: true })
  const send = page.getByRole('button', { name: '질문 보내기', exact: true })
  await expect(input).toBeVisible()
  return { state, input, send }
}

test('Enter는 한 번 전송하고 Shift+Enter는 질문 안에 줄바꿈을 넣는다 (#1201 P19)', async ({ page }) => {
  const { state, input } = await parentServer(page)
  await input.fill('첫 번째 줄')
  await input.press('Shift+Enter')
  await input.pressSequentially('두 번째 줄')
  await expect(input).toHaveValue('첫 번째 줄\n두 번째 줄')
  expect(state.creates).toBe(0)
  expect(state.questions).toEqual([])
  await input.press('Enter')
  await expect.poll(() => state.questions).toEqual(['첫 번째 줄\n두 번째 줄'])
  await expect(input).toHaveValue('')
  expect(state.creates).toBe(1)
})

test('한글 조합 확정 Enter는 전송하지 않고 조합 뒤의 새 Enter만 전송한다 (#1201 P19)', async ({ page }) => {
  const { state, input, send } = await parentServer(page)
  await input.fill('한글로 질문합니다')
  // Native IME flag, composition lifecycle fallback, and Safari's legacy 229 each protect independently.
  await input.dispatchEvent('keydown', { key: 'Enter', code: 'Enter', isComposing: true })
  await expect(send).toBeEnabled()
  await input.dispatchEvent('compositionstart', { data: '다' })
  await input.dispatchEvent('keydown', { key: 'Enter', code: 'Enter', isComposing: false })
  await expect(send).toBeEnabled()
  await input.dispatchEvent('compositionend', { data: '다' })
  await input.dispatchEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 229, isComposing: false })
  await expect(send).toBeEnabled()
  await expect(input).toHaveValue('한글로 질문합니다')
  expect(state.creates).toBe(0)
  expect(state.questions).toEqual([])
  await input.press('Enter')
  await expect.poll(() => state.questions).toEqual(['한글로 질문합니다'])
  await expect(input).toHaveValue('')
})

test('빠른 Enter와 처리 중 제출은 대화나 질문을 중복 생성하지 않는다 (#1201 P19)', async ({ page }) => {
  let release!: () => void
  const waitForCreate = new Promise<void>(resolve => { release = resolve })
  const { state, input, send } = await parentServer(page, waitForCreate)
  try {
    await input.fill('한 번만 보내 주세요')
    await input.evaluate(element => {
      element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }))
      element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }))
    })
    await expect.poll(() => state.creates).toBe(1)
    await expect(send).toBeDisabled()
    await expect(page.locator('.pc-progress')).toBeVisible()
    await input.press('Enter')
    await input.dispatchEvent('keydown', { key: 'Enter', code: 'Enter', repeat: true })
    // Even a second form submit before the request resolves must not replace the in-flight question.
    await send.evaluate(button => { const submitter = button as HTMLButtonElement; submitter.form?.requestSubmit(submitter) })
    await expect(input).toHaveValue('')
    expect(state.creates).toBe(1)
    expect(state.questions).toEqual([])
  } finally { release() }
  await expect.poll(() => state.questions).toEqual(['한 번만 보내 주세요'])
  await expect(input).toHaveValue('')
  expect(state.creates).toBe(1)
})

test('Enter는 빈 질문·폼 검증을 우회하지 않고 최대 1000자 입력을 유지한다 (#1201 P19)', async ({ page }) => {
  const { state, input, send } = await parentServer(page)
  await input.press('Enter')
  await input.fill('   ')
  await input.press('Enter')
  await expect(send).toBeDisabled()
  expect(state.creates).toBe(0)
  await input.fill('가'.repeat(1000))
  await input.pressSequentially('나')
  await expect(input).toHaveValue('가'.repeat(1000))
  await input.evaluate(element => (element as HTMLTextAreaElement).setCustomValidity('폼 검증 중'))
  await input.press('Enter')
  await expect(send).toBeEnabled()
  expect(state.creates).toBe(0)
  expect(state.questions).toEqual([])
  await input.evaluate(element => (element as HTMLTextAreaElement).setCustomValidity(''))
  await input.press('Enter')
  await expect.poll(() => state.questions).toEqual(['가'.repeat(1000)])
  await expect(input).toHaveValue('')
})

test('새 대화로 취소한 이전 요청은 새 질문을 막거나 중복 방지 잠금을 풀지 않는다 (#1201 P19)', async ({ page }) => {
  let releaseFirst!: () => void, releaseSecond!: () => void
  const first = new Promise<void>(resolve => { releaseFirst = resolve })
  const second = new Promise<void>(resolve => { releaseSecond = resolve })
  const { state, input, send } = await parentServer(page, index => index === 1 ? first : index === 2 ? second : undefined)
  try {
    await input.fill('취소할 질문')
    await input.press('Enter')
    await expect.poll(() => state.creates).toBe(1)
    await page.getByRole('button', { name: '새 대화', exact: true }).click()
    await input.fill('새 대화의 질문')
    await input.press('Enter')
    await expect.poll(() => state.creates).toBe(2)
    const oldResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/conversations' && response.request().method() === 'POST')
    releaseFirst()
    await oldResponse
    // Let the canceled promise finish before checking that it cannot unlock the newer request.
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    await expect(send).toBeDisabled()
    await send.evaluate(button => { const submitter = button as HTMLButtonElement; submitter.form?.requestSubmit(submitter) })
    expect(state.creates).toBe(2)
    expect(state.questions).toEqual([])
  } finally { releaseFirst(); releaseSecond() }
  await expect.poll(() => state.questions).toEqual(['새 대화의 질문'])
  await expect(input).toHaveValue('')
  expect(state.creates).toBe(2)
})

test('질문을 보내면 답을 기다리는 동안 입력창이 바로 비고, 그 사이 쓴 글은 답이 와도 남는다 (#1230)', async ({ page }) => {
  let release!: () => void
  const answered = new Promise<void>(resolve => { release = resolve })
  const { state, input } = await parentServer(page, undefined, async () => { await answered; return undefined })
  try {
    await input.fill('이번 주에 무엇을 배웠나요?')
    await input.press('Enter')
    await expect(page.locator('.pc-progress')).toHaveText('답변을 준비하고 있어요')
    await expect(input).toHaveValue('')
    await input.fill('다음 질문을 미리 써 둡니다')
  } finally { release() }
  await expect.poll(() => state.questions).toEqual(['이번 주에 무엇을 배웠나요?'])
  await expect(page.getByText('합성 기록의 답변입니다.')).toBeVisible()
  await expect(input).toHaveValue('다음 질문을 미리 써 둡니다')
})

test('요청이 실패하면 보낸 글을 입력창에 되살리고, 그 사이 새로 쓴 글은 덮어쓰지 않는다 (#1230)', async ({ page }) => {
  let release!: () => void
  const failed = new Promise<void>(resolve => { release = resolve })
  const { state, input } = await parentServer(page, undefined, async index => {
    if (index === 2) await failed
    return 500
  })
  await input.fill('실패할 질문')
  await input.press('Enter')
  await expect.poll(() => state.questions).toEqual(['실패할 질문'])
  await expect(input).toHaveValue('실패할 질문')
  try {
    await input.press('Enter')
    await expect.poll(() => state.questions.length).toBe(2)
    await expect(input).toHaveValue('')
    await input.fill('새로 쓴 질문')
  } finally { release() }
  await expect(page.locator('.pc-progress')).toBeHidden()
  await expect(input).toHaveValue('새로 쓴 질문')
})
