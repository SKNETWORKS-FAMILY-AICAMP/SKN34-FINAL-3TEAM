import test from 'node:test'
import assert from 'node:assert/strict'
import { consentWithdrawability } from '../src/domain/consentWithdrawal.ts'
import type { ConsentHistory } from '../src/domain/parent.ts'

// #1115 동의 이력 줄마다 철회 가능 여부. 기준은 core ConsentService.withdraw(#1114): 현재 시행 문서의,
// 같은 문서·같은 대상(계정 또는 자녀) 기록 중 동의 일시가 가장 최근인 것만 철회할 수 있다.
const PRIVACY_OLD = 'privacy-1.1', PRIVACY = 'privacy-1.2', GUARDIAN_OLD = 'guardian-1.0', GUARDIAN = 'guardian-1.2', TERMS = 'terms-1.1'
const current = [TERMS, PRIVACY, GUARDIAN].map((documentId) => ({ documentId }))
type Row = Pick<ConsentHistory, 'consentId' | 'studentId' | 'agreed' | 'status' | 'agreedAt'> & { document: { documentId: string } }
const row = (consentId: string, documentId: string, agreedAt: string, o: Partial<Row> = {}): Row =>
  ({ consentId, document: { documentId }, studentId: null, agreed: true, status: 'AGREED', agreedAt, ...o })
const verdicts = (history: Row[], docs = current) =>
  Object.fromEntries([...consentWithdrawability(history, docs)].map(([id, v]) => [id, v.withdrawable ? 'OK' : v.reason]))

test('개정 전 버전 기록은 철회할 수 없다(다른 기록이 없어도)', () => {
  assert.deepEqual(verdicts([row('old', PRIVACY_OLD, '2026-09-01T00:00:00Z')]), { old: 'OLD_VERSION' })
})

test('현재 문서의 가장 최근 기록만 철회할 수 있다', () => {
  assert.deepEqual(verdicts([
    row('terms', TERMS, '2026-11-29T01:00:00Z'),
    row('privacy', PRIVACY, '2026-11-29T01:00:00Z'),
  ]), { terms: 'OK', privacy: 'OK' })
})

test('옛 버전에 동의한 뒤 지금 버전에 다시 동의하면 지금 기록만 철회할 수 있다', () => {
  assert.deepEqual(verdicts([
    row('privacy-now', PRIVACY, '2026-11-29T01:00:00Z'),
    row('privacy-before', PRIVACY_OLD, '2026-09-01T00:00:00Z'),
  ]), { 'privacy-now': 'OK', 'privacy-before': 'OLD_VERSION' })
})

test('같은 문서에 다시 동의하면 옛 기록은 철회할 수 없다(철회 뒤 재동의·더 최근 거부)', () => {
  // 동의 → 철회 → 재동의: 철회한 옛 줄은 WITHDRAWN, 새 줄만 가능
  assert.deepEqual(verdicts([
    row('again', GUARDIAN, '2026-11-29T02:00:00Z', { studentId: 'seoyun' }),
    row('first', GUARDIAN, '2026-11-29T01:00:00Z', { studentId: 'seoyun', status: 'WITHDRAWN' }),
  ]), { again: 'OK', first: 'WITHDRAWN' })
  // 동의한 옛 줄 위에 더 최근 거부(agreed=false·WITHDRAWN)가 있으면 옛 줄도 불가(서버 시험의 마지막 경우와 같음)
  assert.deepEqual(verdicts([
    row('declined', PRIVACY, '2026-11-29T02:00:00Z', { agreed: false, status: 'WITHDRAWN' }),
    row('agreed', PRIVACY, '2026-11-29T01:00:00Z'),
  ]), { declined: 'WITHDRAWN', agreed: 'SUPERSEDED' })
})

test('다른 자녀·계정 기록이 섞여도 대상마다 따로 가장 최근을 정한다', () => {
  assert.deepEqual(verdicts([
    row('doyun-now', GUARDIAN, '2026-11-29T03:00:00Z', { studentId: 'doyun' }),
    row('seoyun-now', GUARDIAN, '2026-11-29T02:00:00Z', { studentId: 'seoyun' }),
    row('seoyun-before', GUARDIAN, '2026-11-29T01:00:00Z', { studentId: 'seoyun' }),
    row('doyun-old', GUARDIAN_OLD, '2026-09-01T00:00:00Z', { studentId: 'doyun' }),
    row('account', PRIVACY, '2026-11-29T00:00:00Z'),
  ]), { 'doyun-now': 'OK', 'seoyun-now': 'OK', 'seoyun-before': 'SUPERSEDED', 'doyun-old': 'OLD_VERSION', account: 'OK' })
})

test('이미 철회한 기록은 버전과 관계없이 철회 단추 대상이 아니다', () => {
  assert.deepEqual(verdicts([
    row('now', PRIVACY, '2026-11-29T01:00:00Z', { status: 'WITHDRAWN' }),
    row('old', PRIVACY_OLD, '2026-09-01T00:00:00Z', { status: 'WITHDRAWN' }),
  ]), { now: 'WITHDRAWN', old: 'WITHDRAWN' })
})

test('목록 순서보다 동의 일시가 먼저이고, 같은 시각이면 목록에서 앞선 줄이 최근이다', () => {
  // 오래된 순으로 와도 일시로 정한다(마이크로초·시간대 표기 포함)
  assert.deepEqual(verdicts([
    row('earlier', TERMS, '2026-11-29T10:00:00.000001+09:00'),
    row('later', TERMS, '2026-11-29T01:00:00.123456Z'),
  ]), { earlier: 'SUPERSEDED', later: 'OK' })
  // 밀리초까지 같으면 서버 목록 순서(agreed_at DESC, id DESC)를 따른다
  assert.deepEqual(verdicts([
    row('first', TERMS, '2026-11-29T01:00:00.123456Z'),
    row('second', TERMS, '2026-11-29T01:00:00.123001Z'),
  ]), { first: 'OK', second: 'SUPERSEDED' })
})

test('현재 문서 목록이 비면 동의 기록은 모두 불가로 본다(목록을 받은 뒤 불러야 함)', () => {
  assert.deepEqual(verdicts([row('terms', TERMS, '2026-11-29T01:00:00Z')], []), { terms: 'OLD_VERSION' })
})
