import assert from 'node:assert/strict'
import test from 'node:test'
import { parentTourSectionForRoute, parentTourSeenKey, spotlightSections, spotlightSteps } from '../src/presentation/parent/parentSpotlightTour.ts'

test('각 학부모 화면과 질문 탭은 자신에게 해당하는 안내만 선택한다', () => {
  for (const section of spotlightSections) {
    const url = new URL(section.route!, 'https://example.test')
    assert.equal(parentTourSectionForRoute(url.pathname, url.search), section.id)
    const members = spotlightSteps.filter(step => step.section === section.id)
    assert.ok(members.length > 0, `${section.id}: 안내가 있어야 함`)
  }
  assert.equal(parentTourSectionForRoute('/parent/report', '?childId=child&view=chat'), 'chat')
  assert.equal(parentTourSectionForRoute('/parent/report', '?childId=child&reportId=report'), 'report')
  assert.equal(parentTourSectionForRoute('/parent/settings', '?section=sharing'), 'settings')
  assert.equal(parentTourSectionForRoute('/parent/not-a-real-page'), null)
  assert.equal(parentTourSectionForRoute('/parent/onboarding'), null)
  assert.equal(parentTourSectionForRoute('/student/world'), null)
  assert.equal(new Set(spotlightSteps.map(step => step.id)).size, spotlightSteps.length)
})

test('첫 방문 기록은 계정과 탭별로 분리하고 예전 전체 안내 기록과 겹치지 않는다', () => {
  const journal = parentTourSeenKey('parent@example.test', 'journal')
  assert.notEqual(journal, parentTourSeenKey('parent@example.test', 'report'))
  assert.notEqual(journal, parentTourSeenKey('other@example.test', 'journal'))
  assert.notEqual(journal, 'parent-spotlight:welcome-seen:v1')
  assert.notEqual(parentTourSeenKey('parent:journal', 'report'), parentTourSeenKey('parent', 'journal'))
})
