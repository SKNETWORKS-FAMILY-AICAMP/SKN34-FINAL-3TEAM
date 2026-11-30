import test from 'node:test'
import assert from 'node:assert/strict'
import { getResponse } from 'msw'
import { retentionHandlers } from '../src/mocks/handlers/retention.ts'
import { parentHandlers } from '../src/mocks/handlers/parent.ts'
import { studentHandlers } from '../src/mocks/handlers/student.ts'
import { setWorkspaceScenario } from '../src/mocks/fixtures/accounts.ts'
import { consentOf } from '../src/mocks/fixtures/retention.ts'
import { consentWithdrawability } from '../src/domain/consentWithdrawal.ts'
import type { ConsentDocument, ConsentHistory } from '../src/domain/parent.ts'

// #1115 목업 철회를 core ConsentService.withdraw(#1114)와 같게: 현재 시행 문서의 같은 문서·같은 대상 최신 기록만 철회,
// 그 밖은 409 CONSENT_NOT_CURRENT(이력·이용 상태 그대로), 이미 철회한 기록 재요청은 200. 앱과 같은 핸들러 순서(retention이 parent보다 앞).
const handlers = [...retentionHandlers, ...parentHandlers, ...studentHandlers]
const NOT_CURRENT = '현재 시행 중인 문서의 동의만 철회할 수 있습니다.'
let token = ''
async function call(path: string, body?: unknown) {
  const response = await getResponse(handlers, new Request('http://localhost/api/v1' + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }), { baseUrl: 'http://localhost' })
  assert.ok(response, path)
  return { status: response.status, type: response.headers.get('content-type'), data: await response.json() }
}
async function demoParent() {
  setWorkspaceScenario('normal')
  const login = await call('/auth/login', { email: 'parent@example.test', password: 'demo-only' })
  assert.equal(login.status, 200)
  token = login.data.accessToken
}
const history = async () => (await call('/me/consents')).data.items as ConsentHistory[]
const documents = async () => (await call('/consent-documents')).data.items as ConsentDocument[]
const label = (c: ConsentHistory) => `${c.document.kind} ${c.document.version} ${c.studentId ?? '계정'}`
const withdraw = (c: ConsentHistory) => call(`/me/consents/${c.consentId}/withdrawal`, {})

test('기본 이력: 지금 문서 기록 뒤에 개정 전 PRIVACY 1.1·둘째 자녀 GUARDIAN 1.0이 있고, 이용 상태는 그대로다', async () => {
  await demoParent()
  const children = (await call('/children')).data.items as { id: string; guardianConsentRequired: boolean }[]
  assert.equal(children.length, 2)
  const [seoyun, doyun] = children.map((c) => c.id)
  assert.deepEqual((await history()).map(label), [
    'TERMS 1.1 계정', 'PRIVACY 1.2 계정', `GUARDIAN 1.2 ${seoyun}`, `GUARDIAN 1.2 ${doyun}`, `GUARDIAN 1.0 ${doyun}`, 'PRIVACY 1.1 계정',
  ])
  assert.equal((await call('/me')).data.nextAction, 'READY')
  assert.deepEqual(children.map((c) => c.guardianConsentRequired), [false, false])
})

test('철회할 수 없는 줄은 409 CONSENT_NOT_CURRENT(서버 오류 모양)이고, 순수 함수 판정과 목업 응답이 같다', async () => {
  await demoParent()
  const rows = await history(), verdict = consentWithdrawability(rows, await documents())
  const blocked = rows.filter((c) => !verdict.get(c.consentId)!.withdrawable)
  assert.deepEqual(blocked.map((c) => [label(c).split(' ').slice(0, 2).join(' '), verdict.get(c.consentId)]), [
    ['GUARDIAN 1.0', { withdrawable: false, reason: 'OLD_VERSION' }],
    ['PRIVACY 1.1', { withdrawable: false, reason: 'OLD_VERSION' }],
  ])
  for (const c of blocked) {
    const r = await withdraw(c)
    assert.equal(r.status, 409, label(c))
    assert.match(r.type ?? '', /application\/problem\+json/)
    assert.equal(r.data.code, 'CONSENT_NOT_CURRENT')
    assert.equal(r.data.title, NOT_CURRENT)
    assert.equal(r.data.status, 409)
    assert.equal(r.data.type, 'https://sagomungchi.dev/errors/consent-not-current')
    assert.equal(r.data.instance, `/api/v1/me/consents/${c.consentId}/withdrawal`)
    assert.match(r.data.traceId, /^[0-9a-f]{32}$/)
  }
  assert.deepEqual(await history(), rows, '409는 이력을 바꾸지 않는다')
  assert.equal((await call('/me')).data.nextAction, 'READY')
})

test('지금 문서 최신 줄은 철회되고, 이미 철회한 줄 재요청은 200으로 같은 행, 재동의 뒤 철회한 옛 줄도 200', async () => {
  await demoParent()
  const seoyun = (await history()).find((c) => c.document.kind === 'GUARDIAN' && c.document.version === '1.2')!
  const first = await withdraw(seoyun)
  assert.equal(first.status, 200)
  assert.equal(first.data.status, 'WITHDRAWN')
  const again = await withdraw(seoyun)
  assert.equal(again.status, 200)
  assert.deepEqual(again.data, first.data)
  assert.equal((await call('/children')).data.items.find((c: { id: string }) => c.id === seoyun.studentId).guardianConsentRequired, true)

  const docs = await documents()
  const guardian = docs.find((d) => d.kind === 'GUARDIAN')!
  await call('/me/consents', { childId: seoyun.studentId, consents: [{ documentId: guardian.documentId, version: guardian.version, agreed: true }] })
  const rows = await history(), verdict = consentWithdrawability(rows, docs)
  const renewed = rows.find((c) => c.studentId === seoyun.studentId && c.document.kind === 'GUARDIAN')!
  assert.notEqual(renewed.consentId, seoyun.consentId)
  assert.deepEqual(verdict.get(seoyun.consentId), { withdrawable: false, reason: 'WITHDRAWN' })
  assert.deepEqual(verdict.get(renewed.consentId), { withdrawable: true })
  assert.equal((await withdraw(seoyun)).status, 200, '재동의 뒤에도 이미 철회한 옛 줄은 200')
  assert.equal((await withdraw(renewed)).status, 200)
})

test('COMMUNITY: 더 최근 동의가 있는 옛 줄은 409이고 공개 동의 상태를 끄지 않는다. 최신 줄 철회는 끈다', async () => {
  await demoParent()
  const doyun = (await call('/children')).data.items[1].id as string
  const community = (await documents()).find((d) => d.kind === 'COMMUNITY')!
  const agree = () => call('/me/consents', { childId: doyun, consents: [{ documentId: community.documentId, version: community.version, agreed: true }] })
  const older = (await agree()).data.items[0] as ConsentHistory
  const newer = (await agree()).data.items[0] as ConsentHistory
  assert.equal(consentOf(doyun), true)
  assert.deepEqual(consentWithdrawability(await history(), await documents()).get(older.consentId), { withdrawable: false, reason: 'SUPERSEDED' })

  const refused = await withdraw(older)
  assert.equal(refused.status, 409)
  assert.equal(refused.data.code, 'CONSENT_NOT_CURRENT')
  assert.equal(consentOf(doyun), true, '409면 retention 공개 동의 상태도 그대로')
  assert.equal((await history()).find((c) => c.consentId === older.consentId)!.status, 'AGREED')

  assert.equal((await withdraw(newer)).status, 200)
  assert.equal(consentOf(doyun), false)
})
