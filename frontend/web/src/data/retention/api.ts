import { apiFetch } from '../apiClient.ts'
import { json } from '../parent/api.ts'
import {
  readAlbum,
  readAnswerPick,
  readCommunityPosts,
  readCommunitySettings,
  readDecorPurchaseResult,
  readEpisode,
  readDecorSpots,
  readFrameSlots,
  readFriendRoom,
  readLookItems,
  readMyPosts,
  readPoints,
  readUnlockResult,
  readWeeklyTheme,
} from '../../domain/retention.ts'
import type {
  Album,
  AnswerPickResult,
  CommunityPost,
  Episode,
  DecorSpot,
  DecorSurface,
  FrameSlot,
  FriendRoom,
  CommunitySettings,
  LookItem,
  MyCommunityPost,
  Points,
  Reaction,
  StoryKind,
  WeeklyTheme,
} from '../../domain/retention.ts'

const e = encodeURIComponent
const pageQuery = (page = 0, size = 20) => `page=${page}&size=${size}`

/**
 * 포인트·꾸미기는 #389 RewardController 계약, 나머지는 API 명세 2.9~2.11.
 * 서버 응답은 domain 읽기 함수로 검사해 모르는 값이 화면을 깨지 않게 한다.
 */
export const retentionApi = {
  // 포인트·꾸미기 (2.10)
  myPoints: async (signal?: AbortSignal, page = 0): Promise<Points> =>
    readPoints(await apiFetch<unknown>(`/students/me/points?${pageQuery(page)}`, { signal, cache: 'no-store' })),
  childPoints: async (childId: string, signal?: AbortSignal, page = 0): Promise<Points> =>
    readPoints(await apiFetch<unknown>(`/children/${e(childId)}/points?${pageQuery(page)}`, { signal, cache: 'no-store' })),
  lookItems: async (signal?: AbortSignal): Promise<LookItem[]> =>
    readLookItems(await apiFetch<unknown>('/students/me/look-items', { signal, cache: 'no-store' })),
  /** 해금은 Idempotency-Key 필수. 같은 키 재전송은 한 번만 차감된다. */
  unlock: async (itemKey: string, idempotencyKey: string) =>
    readUnlockResult(await apiFetch<unknown>(`/students/me/look-items/${e(itemKey)}/unlock`, {
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
      cache: 'no-store',
    }), itemKey),
  /**
   * 방 소품 사기(#704, `DECOR`만). Idempotency-Key 필수: 같은 키 재전송은 처음 응답(한 번만 차감),
   * 키가 다르면 새 구매로 한 번 더 산다. 그래서 부르는 쪽이 사기마다 새 키를 만든다.
   */
  purchaseDecor: async (itemKey: string, idempotencyKey: string) =>
    readDecorPurchaseResult(await apiFetch<unknown>(`/students/me/look-items/${e(itemKey)}/purchase`, {
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
      cache: 'no-store',
    }), itemKey),

  // 주간 테마·되돌아보기 (2.11)
  weeklyTheme: async (signal?: AbortSignal): Promise<WeeklyTheme | null> =>
    readWeeklyTheme(await apiFetch<unknown>('/students/me/weekly-theme', { signal })),
  recordReviewView: async (): Promise<void> => {
    await apiFetch<unknown>('/students/me/weekly-theme/review-views', { method: 'POST' })
  },
  /** 시작·종료 이야기 열람 기록(주 1회 멱등, 허용 요일·엔딩 조건은 learning 판정). */
  recordStoryView: async (kind: StoryKind): Promise<void> => {
    await apiFetch<unknown>('/students/me/weekly-theme/story-views', { ...json({ kind }), cache: 'no-store' })
  },
  /** 큰 질문 정답 고르기(한 주 한 번, 고를 수 없으면 409 THEME_PICK_NOT_ALLOWED). */
  pickAnswer: async (pick: string): Promise<AnswerPickResult> =>
    readAnswerPick(await apiFetch<unknown>('/students/me/weekly-theme/answer-picks', { ...json({ pick }), cache: 'no-store' })),

  // 내 방 추억의 벽·추억 앨범 (2.12, P27). 학생 본인만, 회차 키는 themeId·weekStart
  frameSlots: async (signal?: AbortSignal): Promise<FrameSlot[]> =>
    readFrameSlots(await apiFetch<unknown>('/students/me/room/frame-slots', { signal, cache: 'no-store' })),
  /** 전체 교체. 빈 슬롯은 보내지 않는다 */
  saveFrameSlots: async (slots: { slotNo: number; themeId: string; weekStart: string }[]): Promise<FrameSlot[]> =>
    readFrameSlots(await apiFetch<unknown>('/students/me/room/frame-slots', json({ slots }, 'PUT'))),
  /** 방 소품 놓은 칸(core #723 계약안). 전체 교체, 빈 목록은 모두 치움 */
  decorSpots: async (signal?: AbortSignal): Promise<DecorSpot[]> =>
    readDecorSpots(await apiFetch<unknown>('/students/me/room/decor-spots', { signal, cache: 'no-store' })),
  /** color: 놓은 것마다 고른 색(core #758). 생략·null은 서버가 기본 색(NULL)으로 바꿔 저장하므로, 저장된 색을 지우지 않게 늘 함께 보낸다(필수 칸) */
  saveDecorSpots: async (spots: { surface: DecorSurface; col: number; row: number; itemKey: string; color: string | null }[]): Promise<DecorSpot[]> =>
    readDecorSpots(await apiFetch<unknown>('/students/me/room/decor-spots', json({ spots }, 'PUT'))),
  album: async (signal?: AbortSignal, page = 0, size = 12): Promise<Album> =>
    readAlbum(await apiFetch<unknown>(`/students/me/album?${pageQuery(page, size)}`, { signal, cache: 'no-store' })),
  episode: async (themeId: string, weekStart: string, signal?: AbortSignal): Promise<Episode> =>
    readEpisode(await apiFetch<unknown>(`/students/me/album/${e(themeId)}/${e(weekStart)}`, { signal, cache: 'no-store' })),
  /** 새 액자 확인(멱등) */
  markFrameSeen: async (themeId: string, weekStart: string): Promise<void> => {
    await apiFetch<unknown>(`/students/me/album/${e(themeId)}/${e(weekStart)}/seen`, { method: 'POST' })
  },

  // 커뮤니티 (2.9)
  communitySettings: async (signal?: AbortSignal): Promise<CommunitySettings> =>
    readCommunitySettings(await apiFetch<unknown>('/students/me/community-settings', { signal, cache: 'no-store' })),
  saveCommunitySettings: async (enabled: boolean): Promise<CommunitySettings> =>
    readCommunitySettings(await apiFetch<unknown>('/students/me/community-settings', json({ enabled }, 'PUT'))),
  missionPosts: async (missionId: string, seed: string, signal?: AbortSignal): Promise<CommunityPost[]> =>
    readCommunityPosts(
      // 한 번에 계약 최대 100개를 받아 화면에서 3개씩 넘긴다(#1195, 예전 기본 20개라 21번째부터는 보이지 않았음)
      await apiFetch<unknown>(`/missions/${e(missionId)}/community-posts?seed=${e(seed)}&${pageQuery(0, 100)}`, { signal }),
    ),
  myPosts: async (signal?: AbortSignal): Promise<MyCommunityPost[]> =>
    readMyPosts(await apiFetch<unknown>('/students/me/community-posts', { signal })),
  childPosts: async (childId: string, signal?: AbortSignal): Promise<MyCommunityPost[]> =>
    readMyPosts(await apiFetch<unknown>(`/children/${e(childId)}/community-posts`, { signal })),
  /** 친구 방 구경(#708·#709): 친구 생각 글 번호로 그 작성자의 방을 읽기만 한다 */
  friendRoom: async (postId: string, signal?: AbortSignal): Promise<FriendRoom> =>
    readFriendRoom(await apiFetch<unknown>(`/community-posts/${e(postId)}/room`, { signal, cache: 'no-store' })),
  react: async (postId: string, reaction: Reaction, on: boolean): Promise<void> => {
    await apiFetch<unknown>(`/community-posts/${e(postId)}/reactions/${reaction}`, { method: on ? 'PUT' : 'DELETE' })
  },
  /** 기존 오류 신고에 대상 COMMUNITY_POST만 더한다(유형은 '부적절한 표현'). 같은 키 재전송은 한 번만 접수된다. */
  reportPost: async (postId: string, comment: string, idempotencyKey: string): Promise<void> => {
    const init = json({ targetType: 'COMMUNITY_POST', targetId: postId, category: 'INAPPROPRIATE', comment })
    await apiFetch<unknown>('/error-reports', { ...init, headers: { ...init.headers, 'Idempotency-Key': idempotencyKey } })
  },
}
