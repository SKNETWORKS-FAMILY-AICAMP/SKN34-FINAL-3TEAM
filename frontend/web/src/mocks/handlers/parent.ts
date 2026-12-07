import { http, HttpResponse } from 'msw/http'
import { ApiError } from '../../data/apiClient.ts'
import { counts } from '../../domain/classroom.ts'
import type { Child, Period } from '../../domain/classroom.ts'
import type { Consent, ConsentDocument, ConsentHistory, Conversation, MessageResult, Scope } from '../../domain/parent.ts'
import { conversationRating, isConversationRating, validPeriod } from '../../domain/parent.ts'
import { isStoredGrade } from '../../domain/grade.ts'
import { fixtureStore as store } from '../fixtures/student.ts'
import {
  mockAccounts,
  mockIdentity,
  mockAccountChildren,
  consentDocuments, previousConsentDocuments, currentConsentDocuments,
  mockConsentHistory, mockConsentRequired, mockGuardianConsentRequired,
  mockPasswordParents, mockPasswordLogin,
  workspaceScenario as mode,
} from '../fixtures/accounts.ts'
import {
  conversations,
  conversationOwners,
  reports,
  regenerateCounts,
  pendingReports,
  scopedRows,
  evidence,
  thinking,
  ensureReports,
  makeWeekly,
  makeDaily,
  inclusionRule,
} from '../fixtures/parent.ts'
import { guard, respond, problem } from './student.ts'
import { guardianPasswordState, setGuardianPassword } from '../fixtures/guardianPassword.ts'
import { mockPremium } from '../fixtures/payments.ts'
import { pinProblem } from '../../domain/studentDevice.ts'
export const page = <T>(items: T[]) => ({ items, page: 0, size: 20, totalElements: items.length })
export const fail = (code: string, title: string, status = 400, retryable = false): never => {
  throw new ApiError({ code, title, status, retryable })
}
export function parentGuard(request: Request, consentRecovery = false) {
  guard(request)
  if (store.snapshot().session?.role !== 'PARENT')
    fail('FORBIDDEN', '학부모 권한이 필요합니다.', 403)
  if (!consentRecovery && !new URL(request.url).pathname.startsWith('/api/v1/me/consents') && mockConsentRequired())
    fail('CONSENT_REQUIRED', '필수 동의를 먼저 완료해 주세요.', 403)
}
export async function parentChild(request: Request, id: string) {
  parentGuard(request)
  if (mode === 'unlinked') fail('CHILD_NOT_LINKED', '연결되지 않은 자녀입니다.', 403)
  const c = (await store.children()).find((c) => c.id === id)
  if (!c || mockGuardianConsentRequired(id)) fail('CHILD_NOT_LINKED', '연결 또는 법정대리인 동의를 확인해 주세요.', 403)
  return c!
}
export const docs = consentDocuments
export function fixtureConsent(document: ConsentDocument, studentId: string | null = null, agreed = true): ConsentHistory {
  const now = new Date().toISOString()
  return { consentId: `msw-consent-${crypto.randomUUID()}`, subjectUserId: mockIdentity.userId, studentId,
    document, agreed, status: agreed ? 'AGREED' : 'WITHDRAWN', agreedAt: now, withdrawnAt: agreed ? null : now }
}
/** 기본 이력의 개정 전 기록이 동의된 때. 지금 문서 기록(now)보다 이르다. */
const PREVIOUS_AGREED_AT = '2026-09-01T00:00:00.000Z'
export async function consentRows() {
  let rows = mockConsentHistory.get(mockIdentity.email)
  if (!rows) {
    // Existing demo accounts/children are explicitly pre-consented synthetic fixtures.
    rows = docs.filter((d) => d.kind !== 'GUARDIAN').map((d) => fixtureConsent(d))
    const children = await store.children()
    for (const c of children) rows.push(fixtureConsent(docs.find((d) => d.kind === 'GUARDIAN')!, c.id))
    // #1115 개정 전 버전 기록: PRIVACY 1.1에 동의한 뒤 지금 1.2에 다시 동의했고, 둘째 자녀는 GUARDIAN 1.0 뒤 1.2에 다시 동의했다.
    // 서버 목록처럼 최신순이라 지금 문서 기록 뒤에 둔다. 옛 기록은 철회 요청 시 409 CONSENT_NOT_CURRENT.
    const [privacy, guardian] = previousConsentDocuments
    const previous = (document: ConsentDocument, studentId: string | null): ConsentHistory => ({ ...fixtureConsent(document, studentId), agreedAt: PREVIOUS_AGREED_AT })
    if (children[1]) rows.push(previous(guardian, children[1].id))
    rows.push(previous(privacy, null))
    mockConsentHistory.set(mockIdentity.email, rows)
  }
  return rows
}
/**
 * core ConsentService.withdraw(#1114)와 같은 판정: 현재 시행 문서의, 같은 문서·같은 대상(계정 또는 자녀) 기록 중
 * 목록 맨 앞(최신)이 아니면 철회할 수 없다. 이미 철회한 기록은 부르기 전에 걸러 200으로 돌려준다.
 */
export function withdrawalConflict(rows: readonly ConsentHistory[], entry: ConsentHistory) {
  const latest = rows.find((c) => c.document.documentId === entry.document.documentId && c.studentId === entry.studentId)
  return latest !== entry || !currentConsentDocuments.some((d) => d.documentId === entry.document.documentId)
}
/** 상태 시연 "동의 문서 개정(재동의)": 지금 계정이 개정 전 PRIVACY·GUARDIAN에만 동의한 상태(core V54 적용 직후와 같음) */
export function reviseMockConsents() {
  const [privacy, guardian] = previousConsentDocuments
  mockConsentHistory.set(mockIdentity.email, [
    fixtureConsent(docs.find((d) => d.kind === 'TERMS')!),
    fixtureConsent(privacy),
    ...(store.snapshot().children ?? []).map((c) => fixtureConsent(guardian, c.id)),
  ])
}
export function mockChildConsentMetadata(c: Child) {
  const blocked = mockGuardianConsentRequired(c.id)
  const hasRecords = store.snapshot().attempts.some((a) => a.studentId === c.id && a.answers.some((v) => v.feedback.status !== 'FAILED'))
  return { ...c, guardianConsentRequired: blocked, hasRecords: blocked ? null : hasRecords,
    recordState: blocked ? 'CONSENT_REQUIRED' as const : 'AVAILABLE' as const }
}
export function consentCheck(consents: Consent[], guardian = false) {
  for (const d of docs.filter((d) => (guardian ? d.kind === 'GUARDIAN' : d.kind !== 'GUARDIAN')))
    if (
      !consents?.some((c) => c.documentId === d.documentId && c.version === d.version && c.agreed)
    )
      fail('VALIDATION_FAILED', `${d.title} 문서 버전과 동의 여부를 확인해 주세요.`)
}
function period(request: Request): Period {
  const q = new URL(request.url).searchParams,
    p = { from: q.get('from') ?? '2026-10-20', to: q.get('to') ?? '2026-10-26' }
  if (!validPeriod(p)) fail('VALIDATION_FAILED', '조회 기간을 확인해 주세요.')
  return p
}
function queryFault() {
  if (mode === 'query-fail')
    fail('QUERY_FAILED', '기록 조회에 실패했습니다. 기록 없음과는 다른 상태입니다.', 503, true)
}
const conv = (id: string) => {
  const c = conversations.get(id)
  if (!c) fail('NOT_FOUND', '대화를 찾을 수 없습니다.', 404)
  return c!
}
async function conversationGuard(request: Request, id: string, ownershipStatus = 404) {
  const c = conv(id)
  if (conversationOwners.has(id) && conversationOwners.get(id) !== mockIdentity.email)
    fail(ownershipStatus === 403 ? 'FORBIDDEN' : 'NOT_FOUND', '본인의 대화를 찾을 수 없습니다.', ownershipStatus)
  const child = await parentChild(request, c.childId)
  if (request.method === 'POST' && !mockPremium(child.id))
    fail('USAGE_LIMIT_REACHED', '무료 플랜은 기록에 물어보기를 제공하지 않습니다.', 429)
  return c
}
async function reportGuard(request: Request, id: string) {
  const versions = reports.get(id)
  if (!versions) fail('NOT_FOUND', '리포트를 찾을 수 없습니다.', 404)
  await parentChild(request, versions![0].childId)
  return versions!
}
function evidenceResponse(items: ReturnType<typeof evidence>) {
  if (mode === 'gone-evidence')
    fail('DATA_UNAVAILABLE', '이 근거는 삭제되어 이용할 수 없습니다.', 410)
  return { items }
}
const downloadTickets = new Map<string, { file: string; childId: string; expires: number }>()
const pinChallenges = new Map<string, { childId?: string; purpose?: string; scope?: string; bearer: string; expires: number }>()
const pinGrants = new Map<string, { childId?: string; purpose?: string; scope?: string; bearer: string; expires: number }>()
export function consumeActionReauth(request: Request, purpose: string, childId?: string, scope?: string) {
  const key = request.headers.get('X-Reauth-Token') ?? ''
  const grant = pinGrants.get(key)
  if (!grant || grant.purpose !== purpose || grant.childId !== childId || grant.scope !== scope || grant.bearer !== request.headers.get('Authorization') || grant.expires <= Date.now())
    fail('REAUTH_REQUIRED', '해당 자녀의 Google 재확인이 필요합니다.', 403)
  pinGrants.delete(key)
}
let reauthToken = '',
  reauthExpires = 0
export function requireReauth(request: Request) {
  if (
    !reauthToken ||
    Date.now() > reauthExpires ||
    request.headers.get('X-Reauth-Token') !== reauthToken
  )
    fail('REAUTH_REQUIRED', '중요 변경 전에 다시 확인해 주세요.', 403)
}
function demoConversationTitle(question: string) {
  const clean = question.replace(/\s+/g, ' ').trim()
  const period = /^(이번 주 |지난주 )/.exec(clean)?.[0] ?? ''
  const subject = clean.slice(period.length)
  if (/^(학습 횟수|미션 수행 횟수|학습을? 몇 번)/.test(subject)) return period + '학습 횟수'
  if (/^(어떤|무슨) 생각 활동/.test(subject)) return period + '생각 활동'
  if (/되묻기.*(전후|달라|차이|변화|바뀌)/.test(subject)) return '되묻기 전후 답변 변화'
  if (/^(돌아보기에? 뭐|돌아보기 내용)/.test(subject)) return period + '돌아보기 내용'
  if (/^(아이가|자녀가) 쓴 생각/.test(subject)) return period + '학생이 쓴 생각'
  const title = clean.replace(/\s*(알려|보여|설명해)\s*(주세요|줘요?)?[.!?…]*$/, '').replace(/[.!?…]+$/, '').trim()
  const points = Array.from(title || clean)
  return points.length > 32 ? points.slice(0, 32).join('') + '…' : points.join('')
}

function streamMessage(
  request: Request,
  c: Conversation,
  data: { question: string; scope: Scope },
  retryId?: string,
) {
  const scope = { ...c.period, ...data.scope, childId: c.childId },
    messageId = retryId ?? crypto.randomUUID()
  let msg = c.messages.find((m) => m.messageId === messageId)
  if (!msg) {
    // 대화의 첫 답변으로 정정 안내를 확인한다 (#244).
    msg = { messageId, question: data.question, status: 'RUNNING', scope, correctionNotice: c.messages.length === 0 }
    c.messages.push(msg)
    if (c.messages.length === 1) c.title = demoConversationTitle(msg.question)
  } else {
    msg.status = 'RUNNING'
    msg.failureCode = undefined
    msg.answer = undefined
  }
  const message = msg,
    encoder = new TextEncoder()
  let stopped = false
  const stop = () => {
    stopped = true
    if (message.status === 'RUNNING') {
      message.status = 'FAILED'
      message.failureCode = 'STREAM_INTERRUPTED'
      message.retryable = true
    }
  }
  request.signal.addEventListener('abort', stop, { once: true })
  return new HttpResponse(
    new ReadableStream({
      async start(controller) {
        const push = (event: string, value: unknown) => {
          if (!stopped)
            controller.enqueue(
              encoder.encode(`event: ${event}\ndata: ${JSON.stringify(value)}\n\n`),
            )
        }
        try {
          push('status', { state: 'RUNNING', messageId, message: '기록을 조회하고 있습니다.' })
          if (mode === 'clarification' && !scope.changed) {
            push('clarification', {
              question: '어느 기간의 기록을 살펴볼까요?',
              options: [
                { label: '현재 선택 기간', scope: { ...scope, changed: true } },
                {
                  label: '지난주',
                  scope: {
                    childId: c.childId,
                    from: '2026-10-19',
                    to: '2026-10-25',
                    changed: true,
                  },
                },
              ],
            })
            message.status = 'COMPLETED'
            return
          }
          push('delta', { text: '대조 전 임시 문장입니다. 아직 확정되지 않았습니다.' })
          await new Promise((resolve) => setTimeout(resolve, mode === 'analysis-slow' ? 2500 : 120))
          if (stopped) return
          if (mode === 'analysis-fail' || mode === 'verification-error') {
            message.status = 'FAILED'
            message.failureCode =
              mode === 'verification-error' ? 'VERIFICATION_FAILED' : 'AI_UNAVAILABLE'
            message.retryable = true
            push('error', {
              messageId,
              status: 503,
              code: message.failureCode,
              title: '분석을 완료하지 못했습니다. 임시 문장은 폐기했습니다.',
              retryable: true,
            })
            return
          }
          const child = await parentChild(request, scope.childId),
            rows = scopedRows(child, scope),
            metrics = counts(rows, scope)
          const actualScope =
            mode === 'scope-change'
              ? { ...scope, from: '2026-10-19', to: '2026-10-25', changed: true }
              : scope
          const actualRows = scopedRows(child, actualScope),
            actualMetrics = counts(actualRows, actualScope)
          const ratingScenario = mode === 'analysis-rating'
          const result: MessageResult = {
            messageId,
            answer: `조회한 집계 대상 기록은 ${actualMetrics[0].count}건입니다. 기록에 남은 생각만 살펴보며 사고력 수준을 진단하지 않습니다.`,
            scope: actualScope,
            metrics: mode === 'scope-change' ? actualMetrics : metrics,
            evidence: evidence(mode === 'scope-change' ? actualRows : rows),
            recordCount: actualRows.length,
            source: ratingScenario ? (retryId ? 'LLM_RETRY' : 'LLM') : 'TEMPLATE',
            feedbackRequested: ratingScenario && c.messages[0] === message,
            rating: null,
            verification: { numbersMatched: true, quotesMatched: true, contentAllowed: true },
            ...(!ratingScenario && {
              fallback: mode === 'verification-fallback'
                ? { reason: 'VERIFICATION_FAILED', draftVerification: { numbersMatched: false, quotesMatched: true, contentAllowed: true } }
                : { reason: 'AI_UNAVAILABLE', draftVerification: null },
            }),
          }
          Object.assign(message, result, { status: 'COMPLETED' })
          c.period = { from: actualScope.from, to: actualScope.to }
          push('result', result)
        } catch (e) {
          message.status = 'FAILED'
          message.failureCode = 'QUERY_FAILED'
          message.retryable = true
          push('error', { ...problem(e), messageId })
        } finally {
          if (!stopped) {
            push('done', {})
            controller.close()
          }
          request.signal.removeEventListener('abort', stop)
        }
      },
      cancel: stop,
    }),
    { headers: { 'Content-Type': 'text/event-stream' } },
  )
}
export const parentHandlers = [
  http.get('/api/v1/consent-documents', () => HttpResponse.json(page(docs))),
  http.get('/api/v1/me/consents', ({ request }) => respond(async () => {
    parentGuard(request)
    return page(await consentRows())
  })),
  http.post('/api/v1/me/consents', ({ request }) => respond(async () => {
    parentGuard(request)
    const d = await request.json() as { childId?: string; consents: Consent[] }
    if (d.childId && !(await store.children()).some((c) => c.id === d.childId)) fail('CHILD_NOT_LINKED', '연결되지 않은 자녀입니다.', 403)
    const expected = docs.filter((doc) => d.childId ? doc.kind === 'GUARDIAN' : doc.kind !== 'GUARDIAN')
    if (d.consents.some((c) => !expected.some((doc) => doc.documentId === c.documentId && doc.version === c.version)))
      fail('CONSENT_DOCUMENT_CHANGED', '현재 문서를 다시 확인해 주세요.', 409)
    if (d.consents.length !== expected.length || new Set(d.consents.map((c) => c.documentId)).size !== d.consents.length)
      fail('VALIDATION_FAILED', '동의 항목을 확인해 주세요.')
    consentCheck(d.consents, !!d.childId)
    const rows = await consentRows()
    const selected = expected.map((doc) => {
      const agreed = d.consents.find((c) => c.documentId === doc.documentId)!.agreed
      const current = rows.find((c) => c.document.documentId === doc.documentId && c.studentId === (d.childId ?? null))
      if (current && current.agreed === agreed && current.status === (agreed ? 'AGREED' : 'WITHDRAWN')) return current
      const entry = fixtureConsent(doc, d.childId ?? null, agreed); rows.unshift(entry); return entry
    })
    return page(selected)
  })),
  http.post('/api/v1/me/consents/:consentId/withdrawal', ({ request, params }) => respond(async () => {
    parentGuard(request)
    const rows = await consentRows()
    const entry = rows.find((c) => c.consentId === params.consentId)
    if (!entry) return fail('FORBIDDEN', '본인의 동의만 철회할 수 있습니다.', 403)
    if (entry.status === 'WITHDRAWN') return entry // 버전과 관계없이 같은 행(서버와 같음)
    // 서버 오류 응답(Problems.of)과 같은 필드: type·title·status·code·instance·traceId. 이력은 바꾸지 않는다.
    if (withdrawalConflict(rows, entry)) throw new ApiError({ type: 'https://sagomungchi.dev/errors/consent-not-current',
      title: '현재 시행 중인 문서의 동의만 철회할 수 있습니다.', status: 409, code: 'CONSENT_NOT_CURRENT',
      instance: new URL(request.url).pathname, traceId: crypto.randomUUID().replaceAll('-', '') })
    entry.status = 'WITHDRAWN'; entry.withdrawnAt = new Date().toISOString()
    return entry
  })),
  http.post('/api/v1/auth/signup', ({ request }) =>
    respond(async () => {
      const d = (await request.json()) as {
        email: string
        password: string
        name: string
        consents: Consent[]
      }
      consentCheck(d.consents)
      if (!d.email.endsWith('@example.test') || !d.password || !d.name.trim())
        fail('VALIDATION_FAILED', '시연에는 example.test 이메일·이름·비밀번호가 필요합니다.')
      if (mockAccounts.has(d.email)) fail('VALIDATION_FAILED', '이미 등록된 시연 이메일입니다.')
      mockAccounts.add(d.email)
      mockIdentity.name = d.name
      mockAccountChildren.set(d.email, [])
      mockConsentHistory.set(d.email, docs.filter((doc) => doc.kind !== 'GUARDIAN').map((doc) => fixtureConsent(doc)))
      return { userId: crypto.randomUUID() }
    }, 201),
  ),
  http.get('/api/v1/children', ({ request }) =>
    respond(async () => {
      parentGuard(request)
      queryFault()
      return page(
        mode === 'no-children'
          ? []
          : (await store.children()).map((c) => ({ ...mockChildConsentMetadata(c), childId: c.id })),
      )
    }),
  ),
  http.post('/api/v1/children', ({ request }) =>
    respond(async () => {
      parentGuard(request)
      const d = (await request.json()) as Child & { consents: Consent[] }
      consentCheck(d.consents, true)
      const children = await store.children()
      if (children.length >= 3)
        fail('CHILD_LIMIT_REACHED', '자녀는 최대 3명까지 등록할 수 있습니다.', 409)
      if (
        !d.nickname.trim() ||
        !Number.isInteger(d.grade) ||
        d.grade < 3 ||
        d.grade > 6 ||
        !Number.isInteger(d.birthYear) ||
        d.birthYear < 1900 ||
        d.birthYear > 2026
      )
        fail('VALIDATION_FAILED', '별명·지원 학년·출생연도를 확인해 주세요.')
      const rows = await consentRows()
      const c: Child = {
        id: crypto.randomUUID(),
        nickname: d.nickname,
        grade: d.grade,
        birthYear: d.birthYear,
      }
      rows.unshift(fixtureConsent(docs.find((doc) => doc.kind === 'GUARDIAN')!, c.id))
      store.replaceChildren([...children, c])
      mockAccountChildren.set(mockIdentity.email, structuredClone([...children, c]))
      return c
    }, 201),
  ),
  http.patch('/api/v1/children/:childId', ({ request, params }) =>
    respond(async () => {
      const c = await parentChild(request, String(params.childId))
      // nickname·grade 모두 선택, 그 밖의 필드는 거부 (core-service.yaml PATCH /children/{childId})
      const d = (await request.json()) as { nickname?: unknown; grade?: unknown }
      const nickname = typeof d.nickname === 'string' ? d.nickname.trim() : undefined
      if (
        Object.keys(d).some((k) => k !== 'nickname' && k !== 'grade') ||
        (d.nickname !== undefined && (!nickname || nickname.length > 40)) ||
        (d.grade !== undefined && !isStoredGrade(d.grade))
      )
        fail('VALIDATION_FAILED', '별명·지원 학년을 확인해 주세요.')
      const updated = {
        ...c,
        ...(nickname !== undefined ? { nickname } : {}),
        ...(d.grade !== undefined ? { grade: Number(d.grade) } : {}),
      }
      store.replaceChildren((await store.children()).map((v) => (v.id === c.id ? updated : v)))
      mockAccountChildren.set(mockIdentity.email, structuredClone(await store.children()))
      return updated
    }),
  ),
  http.patch('/api/v1/me', ({ request }) =>
    respond(async () => {
      parentGuard(request)
      const d = (await request.json()) as { name: string }
      if (!d.name.trim()) fail('VALIDATION_FAILED', '이름을 입력해 주세요.')
      mockIdentity.name = d.name
      return { ...mockIdentity, role: 'PARENT' }
    }),
  ),
  http.get('/api/v1/me/guardian-password', ({ request }) => respond(async () => { parentGuard(request); return guardianPasswordState() })),
  http.put('/api/v1/me/guardian-password', ({ request }) =>
    respond(async () => {
      parentGuard(request)
      const { password } = (await request.json()) as { password?: unknown }
      // core와 같이 규칙 위반은 재인증 grant를 소비하지 않는다.
      if (typeof password !== 'string' || pinProblem(password)) fail('VALIDATION_FAILED', '보호자 비밀번호는 반복·연속되지 않는 숫자 4~6자리입니다.', 422)
      consumeActionReauth(request, 'GUARDIAN_PASSWORD')
      return setGuardianPassword(password as string)
    }),
  ),
  // #415 core POST /me/reauth/password와 같은 계약: ID·비밀번호 계정만, 맞으면 /me/reauth 완료와 같은 1회 토큰.
  http.post('/api/v1/me/reauth/password', ({ request }) =>
    respond(async () => {
      parentGuard(request, true)
      const body = (await request.json()) as { password?: unknown; purpose?: string; childId?: string; scope?: string }
      const accountWide = ['WITHDRAWAL', 'GUARDIAN_PASSWORD', 'TRANSFER_ACCEPT'].includes(body.purpose ?? '')
      if (!['PIN_CHANGE','CHILD_UNLINK','CHILD_DELETE','WITHDRAWAL','GUARDIAN_PASSWORD','CHILD_TRANSFER','TRANSFER_ACCEPT'].includes(body.purpose ?? '') ||
        (accountWide && (body.childId !== undefined || body.scope !== undefined)) || (!accountWide && !body.childId) ||
        (body.purpose === 'CHILD_DELETE' && !['PROFILE','RECORDS'].includes(body.scope ?? '')) ||
        (body.purpose !== 'CHILD_DELETE' && body.scope !== undefined))
        fail('VALIDATION_FAILED', '재인증 대상과 작업 범위를 확인해 주세요.')
      const loginId = mockPasswordLogin.loginId
      if (!loginId) fail('REAUTH_METHOD_MISMATCH', 'Google 계정은 Google로 본인 확인을 해 주세요.', 409)
      if (!accountWide) await parentChild(request, body.childId!)
      if (body.password !== mockPasswordParents.get(loginId!)?.password) fail('REAUTH_PASSWORD_INVALID', '비밀번호를 확인해 주세요.', 403)
      const reauthToken = crypto.randomUUID(), expires = Date.now() + 300000
      pinGrants.set(reauthToken, { childId: body.childId, purpose: body.purpose, scope: body.scope, bearer: request.headers.get('Authorization') ?? '', expires })
      return { reauthToken, expiresAt: new Date(expires).toISOString() }
    }),
  ),
  http.post('/api/v1/me/reauth', ({ request }) =>
    respond(async () => {
      parentGuard(request, true)
      const body = (await request.json()) as { password?: string; purpose?: string; childId?: string; challengeId?: string; scope?: string }
      const bearer = request.headers.get('Authorization') ?? ''
      if (body.purpose && ['PIN_CHANGE','CHILD_UNLINK','CHILD_DELETE','WITHDRAWAL','GUARDIAN_PASSWORD','CHILD_TRANSFER','TRANSFER_ACCEPT'].includes(body.purpose)) {
        if (body.purpose === 'TRANSFER_ACCEPT' && (body.childId !== undefined || body.scope !== undefined)) fail('VALIDATION_FAILED', '이관 수락 재인증에는 자녀·삭제 범위를 지정하지 않습니다.')
        if (body.purpose === 'CHILD_TRANSFER' && (!body.childId || body.scope !== undefined)) fail('VALIDATION_FAILED', '이관 재인증에는 대상 자녀만 지정합니다.')
        if (!['WITHDRAWAL','GUARDIAN_PASSWORD','TRANSFER_ACCEPT'].includes(body.purpose)) { if (!body.childId) fail('VALIDATION_FAILED','대상 자녀가 필요합니다.',422); await parentChild(request, body.childId!) }
        if (body.purpose==='CHILD_DELETE' && !['PROFILE','RECORDS'].includes(body.scope ?? '')) fail('VALIDATION_FAILED','삭제 범위가 필요합니다.',422)
        const challengeId = crypto.randomUUID()
        pinChallenges.set(challengeId, { childId: body.childId, purpose:body.purpose,scope:body.scope,bearer,expires:Date.now()+600000 })
        // DEV MSW only: Google proof is a test double, never an actual Google verification.
        return { challengeId, authorizationUrl: '/login?reauthMock=1', expiresAt: new Date(Date.now() + 600000).toISOString() }
      }
      if (body.challengeId) {
        const value = pinChallenges.get(body.challengeId)
        if (!value || value.bearer !== bearer || value.expires <= Date.now()) fail('REAUTH_REQUIRED', '재확인을 다시 시작해 주세요.', 403)
        pinChallenges.delete(body.challengeId)
        const reauthToken = crypto.randomUUID(), expires = Date.now() + 300000
        pinGrants.set(reauthToken, { ...value!, expires })
        return { reauthToken, expiresAt: new Date(expires).toISOString() }
      }
      const { password } = body
      if (password !== 'demo-only') fail('UNAUTHENTICATED', '시연 비밀번호를 확인해 주세요.', 401)
      reauthToken = crypto.randomUUID()
      reauthExpires = Date.now() + 300000
      return { reauthToken, expiresAt: new Date(reauthExpires).toISOString() }
    }),
  ),
  http.get('/api/v1/children/:childId/summary', ({ request, params }) =>
    respond(async () => {
      const c = await parentChild(request, String(params.childId))
      queryFault()
      const p = period(request),
        metrics = counts(scopedRows(c, p), p)
      return { childId: c.id, period: p, state: metrics[0].state, inclusionRule, metrics }
    }),
  ),
  http.get('/api/v1/children/:childId/thinking-types', ({ request, params }) =>
    respond(async () => {
      const c = await parentChild(request, String(params.childId))
      queryFault()
      const p = period(request)
      return {
        childId: c.id,
        period: p,
        state: scopedRows(c, p).length ? 'OK' : 'NO_RECORD',
        items: thinking(c, p),
      }
    }),
  ),
  http.get('/api/v1/children/:childId/attempts', ({ request, params }) =>
    respond(async () => {
      const c = await parentChild(request, String(params.childId))
      queryFault()
      const p = period(request),
        rows = scopedRows(c, p)
      const query = new URL(request.url).searchParams
      const index = Number(query.get('page') ?? 0), size = Number(query.get('size') ?? 20)
      if (!Number.isInteger(index) || index < 0 || !Number.isInteger(size) || size < 1 || size > 100) fail('VALIDATION_FAILED', '페이지를 확인해 주세요.')
      return {
        items: rows.slice(index * size, (index + 1) * size), page: index, size, totalElements: rows.length,
        childId: c.id,
        state: rows.length ? 'OK' : 'NO_RECORD',
        period: p,
        inclusionRule,
      }
    }),
  ),
  http.get('/api/v1/children/:childId/attempts/:attemptId', ({ request, params }) =>
    respond(async () => {
      const c = await parentChild(request, String(params.childId))
      const a = store
        .snapshot()
        .attempts.find((a) => a.attemptId === params.attemptId && a.studentId === c.id)
      if (!a) fail('NOT_FOUND', '기록을 찾을 수 없습니다.', 404)
      const { draft: _private, ...visible } = a!
      return { ...visible, state: 'OK', period: period(request) }
    }),
  ),
  // core AGT-12 응답 모양(#240): 질문 문구는 core와 같고, 기록이 하나도 없으면 모두 available=false
  http.get('/api/v1/agent/example-questions', ({ request }) =>
    respond(async () => {
      const c = await parentChild(request, new URL(request.url).searchParams.get('childId') ?? '')
      const exists = (await store.records(c, 'PARENT', { from: '2000-01-01', to: '2099-12-31' })).length > 0
      return { items: ['이번 주 학습 횟수는?', '어떤 생각 활동을 했어?', '아이가 쓴 생각을 보여줘', '되묻기 전후 무엇이 달라졌어?', '돌아보기에 뭐라고 썼어?']
        .map((question) => ({ question, available: exists })) }
    }),
  ),
  http.get('/api/v1/conversations', ({ request }) =>
    respond(async () => {
      const childId = new URL(request.url).searchParams.get('childId') ?? ''
      await parentChild(request, childId)
      queryFault()
      return page([...conversations.values()].filter((c) => c.childId === childId && (!conversationOwners.has(c.conversationId) || conversationOwners.get(c.conversationId) === mockIdentity.email)))
    }),
  ),
  http.post('/api/v1/conversations', ({ request }) =>
    respond(async () => {
      const body = (await request.json()) as Scope & { reportId?: string },
        c = await parentChild(request, body.childId)
      if (!mockPremium(c.id))
        fail('USAGE_LIMIT_REACHED', '무료 플랜은 기록에 물어보기를 제공하지 않습니다.', 429)
      // 일일 리포트 고정 대화(FN-RPT-16, P25): 그 리포트의 자녀·대상일·최신 판으로 고정
      const fixed = body.reportId ? reports.get(body.reportId)?.at(-1) : undefined
      if (body.reportId && (!fixed || fixed.periodType !== 'DAILY' || fixed.childId !== c.id))
        fail('CONVERSATION_REPORT_INVALID', '이 자녀의 일일 리포트로만 대화를 만들 수 있습니다.', 422)
      const scope = fixed ? { childId: c.id, from: fixed.period.from, to: fixed.period.to } : body
      if (!validPeriod(scope)) fail('VALIDATION_FAILED', '기간을 확인해 주세요.')
      const v: Conversation = {
        conversationId: crypto.randomUUID(),
        childId: c.id,
        ...(fixed ? { reportId: fixed.reportId, reportRevision: fixed.revision } : {}),
        period: { from: scope.from, to: scope.to },
        title: '새 기록에 물어보기',
        createdAt: new Date().toISOString(),
        messages: [],
      }
      conversations.set(v.conversationId, v)
      conversationOwners.set(v.conversationId, mockIdentity.email)
      return v
    }, 201),
  ),
  http.get('/api/v1/conversations/:conversationId', ({ request, params }) =>
    respond(() => conversationGuard(request, String(params.conversationId))),
  ),
  // 대화 하나 삭제(#1275): 답을 만드는 중이면 409, 남의 대화는 404
  http.delete('/api/v1/conversations/:conversationId', ({ request, params }) =>
    respond(async () => {
      const id = String(params.conversationId), c = await conversationGuard(request, id)
      if (c.messages.some((m) => m.status === 'RUNNING'))
        fail('ANALYSIS_IN_PROGRESS', '진행 중인 질문이 있거나 재시도 중입니다.', 409)
      conversations.delete(id)
      conversationOwners.delete(id)
    }, 204),
  ),
  http.post('/api/v1/conversations/:conversationId/messages', async ({ request, params }) => {
    try {
      const c = await conversationGuard(request, String(params.conversationId)),
        d = (await request.json()) as { question: string; scope: Scope }
      if (!d.question.trim()) fail('VALIDATION_FAILED', '질문을 입력해 주세요.')
      await parentChild(request, d.scope.childId)
      if (!validPeriod(d.scope)) fail('VALIDATION_FAILED', '기간을 확인해 주세요.')
      if (d.scope.childId !== c.childId)
        fail('VALIDATION_FAILED', '다른 자녀는 새 대화에서 질문해 주세요.')
      return streamMessage(request, c, d)
    } catch (e) {
      return respond(async () => {
        throw e
      })
    }
  }),
  http.post(
    '/api/v1/conversations/:conversationId/messages/:messageId/retry',
    async ({ request, params }) => {
      try {
        const c = await conversationGuard(request, String(params.conversationId)),
          m = c.messages.find((m) => m.messageId === params.messageId)
        if (!m || m.status !== 'FAILED')
          fail('VALIDATION_FAILED', '실패한 메시지만 재시도할 수 있습니다.')
        return streamMessage(request, c, { question: m!.question, scope: m!.scope! }, m!.messageId)
      } catch (e) {
        return respond(async () => {
          throw e
        })
      }
    },
  ),
  http.put('/api/v1/conversations/:conversationId/messages/:messageId/rating', ({ request, params }) =>
    respond(async () => {
      const c = await conversationGuard(request, String(params.conversationId), 403)
      const message = c.messages.find((m) => m.messageId === params.messageId)
      if (!message) return fail('NOT_FOUND', '메시지를 찾을 수 없습니다.', 404)
      if (message.status !== 'COMPLETED' || conversationRating(message) === undefined)
        return fail('VALIDATION_FAILED', '평가가 요청된 답변만 평가할 수 있습니다.', 422)
      const body = await request.json().catch(() => null) as { rating?: unknown } | null
      if (!isConversationRating(body?.rating))
        return fail('VALIDATION_FAILED', '답변 평가 값을 확인해 주세요.')
      message.rating = body.rating
    }, 204),
  ),
  http.get(
    '/api/v1/conversations/:conversationId/messages/:messageId/evidence',
    ({ request, params }) =>
      respond(async () => {
        const c = await conversationGuard(request, String(params.conversationId)),
          m = c.messages.find((m) => m.messageId === params.messageId)
        if (!m) fail('NOT_FOUND', '메시지를 찾을 수 없습니다.', 404)
        const es = m!.evidence ?? []
        return evidenceResponse(
          es.map((e) =>
            mode === 'deleted-evidence' ? { ...e, available: false, quote: undefined } : e,
          ),
        )
      }),
  ),
  http.get('/api/v1/children/:childId/reports', ({ request, params }) =>
    respond(async () => {
      const c = await parentChild(request, String(params.childId))
      queryFault()
      const status = new URL(request.url).searchParams.get('status')
      if (status !== null && !['RUNNING', 'COMPLETED', 'FAILED'].includes(status))
        fail('VALIDATION_FAILED', '리포트 생성 상태를 확인해 주세요.')
      const periodType = new URL(request.url).searchParams.get('periodType')
      // 리포트 목록은 페이지 없이 {items}만 반환한다(api-spec 1.1·5.5, ReportList).
      return {
        items: ensureReports(c)
          .map((r) => ({
            ...r,
            status:
              mode === 'report-running'
                ? 'RUNNING'
                : mode === 'report-failed'
                  ? 'FAILED'
                  : r.status,
          }))
          .filter((r) => !status || r.status === status)
          .filter((r) => !periodType || (r.periodType ?? 'WEEKLY') === periodType),
      }
    }),
  ),
  http.get('/api/v1/reports/:reportId', ({ request, params }) =>
    respond(async () => {
      const id = String(params.reportId),
        versions = await reportGuard(request, id),
        rev = new URL(request.url).searchParams.get('revision'),
        r = rev ? versions.find((r) => r.revision === Number(rev)) : versions.at(-1)
      if (!r) fail('NOT_FOUND', '이전 판을 찾을 수 없습니다.', 404)
      const pending = pendingReports.get(id)
      if (pending && Date.now() < pending) return { ...r, status: 'RUNNING' }
      pendingReports.delete(id)
      const c = await parentChild(request, r!.childId)
      const recomputed =
        mode === 'empty' || mode === 'small'
          ? r!.periodType === 'DAILY'
            ? makeDaily(c, r!.period.from, r!.revision)
            : makeWeekly(c, r!.period, r!.revision)
          : r!
      const result = {
        ...recomputed,
        explanations: !mockPremium(c.id) || recomputed.periodType === 'DAILY' ? null : mode === 'explanation-missing' ? { state: 'NOT_INCLUDED', items: [] } : recomputed.explanations,
        revisions: versions.map((v) => ({ revision: v.revision, generatedAt: v.generatedAt })),
        status:
          mode === 'report-running' ? 'RUNNING' : mode === 'report-failed' ? 'FAILED' : r!.status,
      }
      return result
    }),
  ),
  http.post('/api/v1/reports/:reportId/regenerate', ({ request, params }) =>
    respond(async () => {
      const id = String(params.reportId),
        versions = await reportGuard(request, id)
      if ((regenerateCounts.get(id) ?? 0) >= 1)
        fail('REPORT_REGENERATION_LIMIT', '학부모 재생성은 리포트당 한 번만 가능합니다.', 409)
      const prev = versions.at(-1)!,
        c = await parentChild(request, prev.childId),
        next = prev.periodType === 'DAILY' ? makeDaily(c, prev.period.from, prev.revision + 1) : makeWeekly(c, prev.period, prev.revision + 1)
      versions.push(next)
      regenerateCounts.set(id, 1)
      pendingReports.set(id, Date.now() + 1400)
      return { reportId: id, status: 'QUEUED' }
    }, 202),
  ),
  http.get('/api/v1/reports/:reportId/evidence/:itemId', ({ request, params }) =>
    respond(async () => {
      const versions = await reportGuard(request, String(params.reportId)),
        r = versions.at(-1)!,
        c = await parentChild(request, r.childId),
        rows = scopedRows(c, r.period),
        key = String(params.itemId)
      if (r.periodType === 'DAILY' && !r.metrics.some(m => m.itemId === key) && !versions.some(version => version.problems?.some(p => p.itemId === key))) fail('NOT_FOUND', '리포트 항목이 없습니다.', 404)
      return evidenceResponse(
        evidence(
          rows.filter(
            (a) => key.startsWith('metric-') || key === a.attemptId || key.endsWith(a.attemptId),
          ),
        ),
      )
    }),
  ),
  http.get('/api/v1/reports/:reportId/download', ({ request, params }) =>
    respond(async () => {
      const versions = await reportGuard(request, String(params.reportId))
      if (
        versions.at(-1)!.status !== 'COMPLETED' ||
        mode === 'report-running' ||
        mode === 'report-failed'
      )
        fail('VALIDATION_FAILED', '완료된 리포트만 내려받을 수 있습니다.')
      const format = new URL(request.url).searchParams.get('format')
      if (!['pdf', 'md'].includes(format ?? ''))
        fail('VALIDATION_FAILED', '파일 형식을 확인해 주세요.')
      if ((pendingReports.get(String(params.reportId)) ?? 0) > Date.now())
        fail('VALIDATION_FAILED', '재생성 중에는 파일을 내려받을 수 없습니다.')
      const ticket = crypto.randomUUID(),
        file = `${params.reportId}.${format}`,
        expires = Date.now() + 300000
      downloadTickets.set(ticket, { file, childId: versions.at(-1)!.childId, expires })
      return {
        url: `/api/v1/mock-report-files/${file}?ticket=${ticket}`,
        expiresAt: new Date(expires).toISOString(),
      }
    }),
  ),
  // 개발 다운로드만 동일 mock API를 사용한다. 운영은 서버의 단기 URL을 그대로 따른다.
  http.get('/api/v1/mock-report-files/:file', ({ request, params }) => {
    const file = String(params.file),
      id = file.replace(/\.(pdf|md)$/, ''),
      r = reports.get(id)?.at(-1)
    if (!r) return new HttpResponse(null, { status: 404 })
    const ticket = downloadTickets.get(new URL(request.url).searchParams.get('ticket') ?? '')
    if (
      !ticket ||
      ticket.file !== file ||
      ticket.expires <= Date.now() ||
      store.snapshot().session?.role !== 'PARENT' ||
      !store.snapshot().children?.some((c) => c.id === ticket.childId) ||
      mode === 'unlinked'
    )
      return new HttpResponse(null, { status: 403 })
    const text =
      `SAGOMUNGCHI - MOCK REPORT ONLY\nChild: ${r.childId}\nPeriod: ${r.period.from} - ${r.period.to}\nRevision: ${r.revision}\n` +
      r.metrics
        .map(
          (m, i) =>
            `Metric ${i + 1}: count ${m.count}, numerator ${m.numerator}, denominator ${m.denominator}`,
        )
        .join('\n')
    if (file.endsWith('.md'))
      return new HttpResponse(text, {
        headers: {
          'Content-Type': 'text/markdown; charset=utf-8',
          'Content-Disposition': `attachment; filename="mock-report.md"`,
        },
      })
    return new HttpResponse(mockPdf(text), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': 'attachment; filename="mock-report.pdf"',
      },
    })
  }),
]
function mockPdf(text: string) {
  const stream =
    'BT /F1 12 Tf 50 770 Td ' +
    text
      .split('\n')
      .map((line, i) => `${i ? '0 -18 Td ' : ''}(${line.replace(/[()\\]/g, '\\$&')}) Tj`)
      .join('\n') +
    ' ET'
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ]
  let pdf = '%PDF-1.4\n'
  const offsets = [0]
  objects.forEach((s, i) => {
    offsets.push(pdf.length)
    pdf += `${i + 1} 0 obj\n${s}\nendobj\n`
  })
  const start = pdf.length
  pdf +=
    `xref\n0 6\n0000000000 65535 f \n` +
    offsets
      .slice(1)
      .map((n) => `${String(n).padStart(10, '0')} 00000 n \n`)
      .join('') +
    `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`
  return pdf
}
