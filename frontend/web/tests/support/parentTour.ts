import { parentTourSeenKey, spotlightSections } from '../../src/presentation/parent/parentSpotlightTour.ts'

// The mock login uses this account; real-account suites derive their own key.
export const parentTourWelcomeKey = parentTourSeenKey('parent@example.test', 'journal')
export const parentTourWelcomeTitle = '학습 현황 안내를 시작하겠습니다.'

/** Unrelated screen tests start after each tab's welcome for the mock account. */
export function parentTourSeenState(origin: string, loginId = 'parent@example.test') {
  return { cookies: [], origins: [{ origin, localStorage: spotlightSections.map(section => ({
    name: parentTourSeenKey(loginId, section.id), value: 'true',
  })) }] }
}
