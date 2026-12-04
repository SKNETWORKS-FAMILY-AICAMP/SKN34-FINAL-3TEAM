export const parentTourWelcomeKey = 'parent-spotlight:welcome-seen:v1'
export const parentTourWelcomeTitle = '사고뭉치 학부모 페이지 안내를 시작하겠습니다.'

/** Unrelated screen tests start after the welcome; the product feature stays enabled. */
export function parentTourSeenState(origin: string) {
  return { cookies: [], origins: [{ origin, localStorage: [{ name: parentTourWelcomeKey, value: 'true' }] }] }
}
