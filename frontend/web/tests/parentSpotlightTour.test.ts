import assert from 'node:assert/strict'
import test from 'node:test'
import { nextSectionIndex, sectionStartIndex, spotlightSections, spotlightSteps } from '../src/presentation/parent/parentSpotlightTour.ts'

test('상단 두 항목과 메뉴 소개 뒤 다섯 실제 화면을 정해진 순서로 안내한다', () => {
  assert.deepEqual(spotlightSections.map(section => section.id), ['header', 'menus', 'journal', 'report', 'settings', 'devices', 'billing'])
  assert.deepEqual(spotlightSections.filter(section => section.route).map(section => section.route), [
    '/parent/journal', '/parent/report', '/parent/settings', '/parent/devices', '/parent/billing',
  ])
  assert.equal(new Set(spotlightSteps.map(step => step.id)).size, spotlightSteps.length)
  assert.equal(spotlightSteps.filter(step => step.section === 'header').length, 2)
  assert.equal(spotlightSteps.filter(step => step.section === 'menus').length, 6)
  for (const section of spotlightSections) {
    const members = spotlightSteps.filter(step => step.section === section.id)
    assert.ok(members.length > 0, `${section.id}: 빈 안내 섹션이 없어야 함`)
    assert.equal(spotlightSteps[sectionStartIndex(section.id)].id, members[0].id)
    for (const step of members) if (section.route) assert.equal(step.route, section.route)
  }
})

test('건너뛰기는 남은 설명 수와 관계없이 다음 섹션의 첫 설명으로 이동한다', () => {
  for (let sectionIndex = 0; sectionIndex < spotlightSections.length; sectionIndex++) {
    const section = spotlightSections[sectionIndex]
    const expected = sectionIndex + 1 < spotlightSections.length
      ? sectionStartIndex(spotlightSections[sectionIndex + 1].id) : spotlightSteps.length
    const members = spotlightSteps.flatMap((step, index) => step.section === section.id ? [index] : [])
    for (const current of [members[0], members[Math.floor(members.length / 2)], members.at(-1)!])
      assert.equal(nextSectionIndex(current), expected, `${section.id}의 ${current}번째 설명에서 섹션 전체를 건너뜀`)
  }
})
