import test from 'node:test'
import assert from 'node:assert/strict'
import { weekOf } from '../src/domain/parent.ts'

test('주간 선택은 월요일과 일요일을 포함한 같은 주로 맞춘다', () => {
  for (const day of ['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29']) {
    assert.deepEqual(weekOf(day), { from: '2026-11-23', to: '2026-11-29' })
  }
})

test('월·연도 경계와 윤년에도 7일을 유지한다', () => {
  assert.deepEqual(weekOf('2026-12-01'), { from: '2026-11-30', to: '2026-12-06' })
  assert.deepEqual(weekOf('2027-01-01'), { from: '2026-12-28', to: '2027-01-03' })
  assert.deepEqual(weekOf('2028-02-29'), { from: '2028-02-28', to: '2028-03-05' })
})

test('비어 있거나 존재하지 않는 날짜는 주간으로 바꾸지 않는다', () => {
  for (const day of ['', '2026-02-29', '2026-13-01', '2026-11-31', 'not-a-date']) assert.equal(weekOf(day), null)
})
