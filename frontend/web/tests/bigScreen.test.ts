import test from 'node:test'
import assert from 'node:assert/strict'
import { bigScreenZoom } from '../src/presentation/student/world/bigScreen.ts'

// #1195 큰 화면 배율: 1440×900 디자인을 창이 클 때만 min(폭/1440, 높이/900)배로 키운다
test('1440×900 이하 창은 배율 1(지금과 같음)', () => {
  assert.equal(bigScreenZoom(1440, 900), 1)
  assert.equal(bigScreenZoom(1280, 720), 1)
  assert.equal(bigScreenZoom(390, 844), 1)
  assert.equal(bigScreenZoom(2560, 800), 1) // 넓어도 낮으면 키우지 않는다
})

test('큰 창은 폭·높이 중 작은 비율로, 소수 둘째 자리까지', () => {
  assert.equal(bigScreenZoom(2560, 1440), 1.6)
  assert.equal(bigScreenZoom(1920, 1080), 1.2)
  assert.equal(bigScreenZoom(3840, 1600), 1.78)
})
