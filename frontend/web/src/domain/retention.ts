import type { PublicAttempt, ThinkingType } from './classroom.ts'
import { THINKING_ORDER, COMPANIONS, THEMES } from './studentLook.ts'
import type { CompanionId, ThemeId } from './studentLook.ts'
import { readThemeMotion } from './themeMotion.ts'
import type { ThemeMotion } from './themeMotion.ts'

/**
 * 2026-11-06 결정(에픽 #396)의 학생 참여 기능: 포인트·꾸미기(P21·P22), 주간 테마(P23), 커뮤니티(P20).
 * 서버 계약은 API 명세 2.9~2.11·3.12(구현 예정)를 따른다. 점수·순위가 아닌 참여 기록만 다룬다.
 */

// ---------- 포인트 (API 명세 2.10) ----------
export type PointEventType =
  | 'MISSION_COMPLETED'
  | 'REVIEW_VIEWED'
  | 'COMMUNITY_POSTED'
  | 'REACTION_GIVEN'
  | 'THEME_COMPLETED'
  | 'THEME_ON_TIME'
  | 'THEME_FINISHED'
  | 'UNLOCK'
export const POINT_EVENT_LABELS: Record<PointEventType, string> = {
  MISSION_COMPLETED: '미션 학습 완료',
  REVIEW_VIEWED: '되돌아보기',
  COMMUNITY_POSTED: '내 풀이 공유',
  REACTION_GIVEN: '친구 생각에 반응',
  THEME_COMPLETED: '주간 테마 개근',
  THEME_ON_TIME: '테마 문제 당일 풀이',
  THEME_FINISHED: '주간 테마 완주',
  UNLOCK: '꾸미기 해금',
}
/**
 * 적립값(P21, #485 2026-11-10 개정). 실제 값은 서버 `reward_rule` 데이터라 화면은 안내에만 쓴다.
 * 당일 풀이·주간 완주는 learning #484가 판정 칸(`days[].completedOnDay`·`finished`)을 내보내 적립된다(#506 "준비 중" 표시 제거)
 */
export const POINT_RULES: { type: Exclude<PointEventType, 'UNLOCK'>; amount: number; note: string }[] = [
  { type: 'MISSION_COMPLETED', amount: 10, note: '미션마다 처음 한 번' },
  { type: 'REVIEW_VIEWED', amount: 10, note: '토·일 되돌아보기, 한 주에 한 번' },
  { type: 'COMMUNITY_POSTED', amount: 5, note: '마무리한 풀이가 공유될 때' },
  { type: 'REACTION_GIVEN', amount: 1, note: '하루 5번까지' },
  { type: 'THEME_ON_TIME', amount: 5, note: '테마 문제를 공개된 그날 끝내면' },
  { type: 'THEME_COMPLETED', amount: 30, note: '월~금 문제를 모두 그날 끝내면' },
  { type: 'THEME_FINISHED', amount: 10, note: '토요일까지 테마 문제 5개를 끝내면' },
]
export interface PointEvent {
  eventType: PointEventType
  amount: number
  createdAt: string
}
export interface Points {
  balance: number
  items: PointEvent[]
  page: number
  size: number
  totalElements: number
}
const isPointEvent = (v: unknown): v is PointEventType => typeof v === 'string' && v in POINT_EVENT_LABELS
const nonNegativeInteger = (v: unknown): v is number => Number.isSafeInteger(v) && Number(v) >= 0
function rewardContractError(): never {
  throw new Error('포인트·꾸미기 정보를 확인하지 못했어요. 다시 확인해 주세요.')
}

export function readPoints(raw: unknown): Points {
  const v = (raw ?? {}) as Record<keyof Points, unknown>
  if (!nonNegativeInteger(v.balance) || !Array.isArray(v.items) || !nonNegativeInteger(v.page) ||
      !nonNegativeInteger(v.size) || v.size < 1 || v.size > 100 || !nonNegativeInteger(v.totalElements) ||
      v.items.length > v.size || v.items.length > v.totalElements) return rewardContractError()
  return {
    balance: v.balance, page: v.page, size: v.size, totalElements: v.totalElements,
    items: v.items.flatMap((x) => {
      const e = (x ?? {}) as Record<string, unknown>
      if (!Number.isSafeInteger(e.amount) || typeof e.createdAt !== 'string' || !Number.isFinite(Date.parse(e.createdAt)))
        return rewardContractError()
      return isPointEvent(e.eventType) && typeof e.amount === 'number' && typeof e.createdAt === 'string'
        ? [{ eventType: e.eventType, amount: e.amount, createdAt: e.createdAt }]
        : []
    }),
  }
}

// ---------- 꾸미기 해금·아이템 (API 명세 2.10·3.12) ----------
/** 캐릭터·배경 4칸(P22). 배경은 내 방 벽지로도 쓴다(P27). */
export type CharacterSlot = 'HAT' | 'OUTFIT' | 'ACCESSORY' | 'BACKGROUND'
/** 내 방 가구 스킨 칸(P27, API 명세 2.10 2026-11-12). 가구 1개 = 착용 칸 1개 */
export type FurnitureSlot = 'DESK' | 'WALL' | 'WARDROBE'
/** 내 방 바닥 칸(#704). 벽지·가구처럼 한 번 해금하고 착용한다. 착용 없음(null·없음) = 벽지 세트의 바닥 */
export type FloorSlot = 'FLOOR'
/**
 * 방 소품 칸(#704). 캐릭터가 손에 드는 착용 칸 `ACCESSORY`("소품")와 다른 칸이고, 착용 칸이 아니라
 * 같은 아이템을 여러 개 사서(`purchase`) 내 방에 놓는다. 그래서 `Equipped`에는 들어가지 않는다.
 */
export type DecorSlot = 'DECOR'
export type WearableSlot = CharacterSlot | FurnitureSlot
/** 방 소품은 여러 개 구매·배치하며 착용 칸이 아니다(#704·#706). */
export type ItemSlot = WearableSlot | FloorSlot | DecorSlot
export type LookSlot = 'THEME' | 'COMPANION' | ItemSlot
export const ITEM_SLOTS: CharacterSlot[] = ['HAT', 'OUTFIT', 'ACCESSORY', 'BACKGROUND']
export const FURNITURE_SLOTS: FurnitureSlot[] = ['DESK', 'WALL', 'WARDROBE']
/** 관리자 아이템 등록에서 고르는 칸 전체(바닥·방 소품은 관리자 웹 #706이 더함) */
export const ALL_ITEM_SLOTS: ItemSlot[] = [...ITEM_SLOTS, ...FURNITURE_SLOTS, 'FLOOR', 'DECOR']
/** 방 소품 아이템당 보유 상한(#704 확정, 넘으면 409 `LOOK_DECOR_LIMIT`). 목록 `ownedCount`의 최댓값과 같다 */
export const DECOR_MAX_OWNED = 8
export const SLOT_LABELS: Record<LookSlot, string> = {
  THEME: '테마',
  COMPANION: '캐릭터',
  HAT: '모자',
  OUTFIT: '옷',
  ACCESSORY: '소품',
  BACKGROUND: '배경',
  DESK: '학습 책상',
  WALL: '추억의 벽',
  WARDROBE: '옷장',
  FLOOR: '바닥',
  // 캐릭터 착용 칸 ACCESSORY "소품"과 헷갈리지 않게 "방 소품"(#704)
  DECOR: '방 소품',
}
/**
 * 착용 칸. 가구 칸·바닥 칸은 서버가 알려 준 때만 둔다: 그 칸을 모르는 서버(가구는 core #555 전, 바닥은 #704 전)에
 * 보내면 422라 기존 꾸미기 저장이 깨지지 않게 한다. 가구 칸이 비면(null·없음) 기본 스킨, 바닥 칸이 비면 벽지 세트의 바닥.
 * 방 소품(`DECOR`)은 착용 칸이 아니라 늘 비어 있다(`DECOR?: never`: 꾸미기 화면이 `ItemSlot`으로 착용 값을 찾으면 undefined).
 */
export type Equipped = Record<CharacterSlot, string | null> & Partial<Record<FurnitureSlot | FloorSlot, string | null>> & { DECOR?: never }
export const NO_EQUIPPED: Equipped = { HAT: null, OUTFIT: null, ACCESSORY: null, BACKGROUND: null }
export const FREE_THEME: ThemeId = 'lake'
export const FREE_COMPANION: CompanionId = 'mungchi'
/** 해금값은 코드 상수(P22): 테마 100, 캐릭터 150. 서버 목록이 우선이고 이 값은 목업·안내용이다. */
export const THEME_PRICE = 100
export const COMPANION_PRICE = 150
export const themeKey = (id: ThemeId) => `THEME:${id}`
export const companionKey = (id: CompanionId) => `COMPANION:${id}`

export interface LookItem {
  itemKey: string
  slot: LookSlot
  name: string
  pricePoints: number
  unlocked: boolean
  onSale: boolean
  assetKey: string | null
  /** 방 소품(`DECOR`) 보유 개수 0~8(#704). 다른 칸은 null. 0이면 `unlocked` false */
  ownedCount: number | null
  /** 관리자 아이템 등록일(#704, 꾸미기 "새로 나왔어요"). 테마·캐릭터와 날짜로 읽지 못한 값은 null */
  createdAt: string | null
}
const isSlot = (v: unknown): v is LookSlot => typeof v === 'string' && v in SLOT_LABELS
const isOwnedCount = (v: unknown): v is number => nonNegativeInteger(v) && v <= DECOR_MAX_OWNED

export function readLookItems(raw: unknown): LookItem[] {
  const items = (raw as { items?: unknown })?.items
  if (!Array.isArray(items)) return rewardContractError()
  return items.flatMap((x) => {
    const v = (x ?? {}) as Record<string, unknown>
    if (typeof v.itemKey !== 'string' || !isSlot(v.slot)) return []
    if (!v.itemKey || typeof v.name !== 'string' || !nonNegativeInteger(v.pricePoints) ||
        typeof v.unlocked !== 'boolean' || typeof v.onSale !== 'boolean' ||
        (v.assetKey !== null && typeof v.assetKey !== 'string')) return rewardContractError()
    // 방 소품은 보유 개수를 모르면 더 살 수 있는지·몇 개 놓을지 정할 수 없어 그 항목만 버린다(목록 전체는 살림)
    if (v.slot === 'DECOR' && !isOwnedCount(v.ownedCount)) return []
    return [
      {
        itemKey: v.itemKey,
        slot: v.slot,
        name: v.name, pricePoints: v.pricePoints, unlocked: v.unlocked, onSale: v.onSale,
        assetKey: v.assetKey,
        // 방 소품이 아닌 칸의 보유 개수는 계약상 null이라 값이 와도 쓰지 않는다
        ownedCount: v.slot === 'DECOR' ? (v.ownedCount as number) : null,
        createdAt: typeof v.createdAt === 'string' && Number.isFinite(Date.parse(v.createdAt)) ? v.createdAt : null,
      },
    ]
  })
}
export interface UnlockResult { itemKey: string; unlocked: true; balance: number }
export function readUnlockResult(raw: unknown, itemKey: string): UnlockResult {
  const value = (raw ?? {}) as Partial<UnlockResult>
  if (value.itemKey !== itemKey || value.unlocked !== true || !nonNegativeInteger(value.balance)) return rewardContractError()
  return { itemKey, unlocked: true, balance: value.balance }
}
/** 방 소품 사기 응답(#704 `LookDecorPurchaseResult`): 산 뒤 보유 개수 1~8과 잔액 */
export interface DecorPurchaseResult { itemKey: string; ownedCount: number; balance: number }
export function readDecorPurchaseResult(raw: unknown, itemKey: string): DecorPurchaseResult {
  const value = (raw ?? {}) as Partial<Record<keyof DecorPurchaseResult, unknown>>
  if (value.itemKey !== itemKey || !isOwnedCount(value.ownedCount) || value.ownedCount < 1 || !nonNegativeInteger(value.balance))
    return rewardContractError()
  return { itemKey, ownedCount: value.ownedCount, balance: value.balance }
}
export function readEquipped(raw: unknown): Equipped {
  const v = (raw ?? {}) as Partial<Record<ItemSlot, unknown>>
  const value = (s: ItemSlot) => (typeof v[s] === 'string' && v[s] ? (v[s] as string) : null)
  return Object.fromEntries([
    ...ITEM_SLOTS.map((s) => [s, value(s)]),
    ...[...FURNITURE_SLOTS, 'FLOOR' as const].filter((s) => s in v).map((s) => [s, value(s)]),
  ]) as Equipped
}
/** 테마·캐릭터는 목록에 없을 때도 무료 항목은 열려 있다고 본다(목록 실패가 기본 모습을 막지 않게). */
export function isLookUnlocked(items: LookItem[] | undefined, itemKey: string) {
  if (itemKey === themeKey(FREE_THEME) || itemKey === companionKey(FREE_COMPANION)) return true
  return items?.find((i) => i.itemKey === itemKey)?.unlocked ?? false
}
/** 기본 테마·캐릭터 목록(목업과 안내). 실제 잠금 여부는 서버 `unlocked`. */
export function baseLookCatalog(): Omit<LookItem, 'unlocked'>[] {
  return [
    ...Object.values(THEMES).map((t) => ({
      itemKey: themeKey(t.id),
      slot: 'THEME' as const,
      name: t.title,
      pricePoints: t.id === FREE_THEME ? 0 : THEME_PRICE,
      onSale: true,
      assetKey: null,
      ownedCount: null,
      createdAt: null,
    })),
    ...COMPANIONS.map((c) => ({
      itemKey: companionKey(c.id),
      slot: 'COMPANION' as const,
      name: c.label,
      pricePoints: c.id === FREE_COMPANION ? 0 : COMPANION_PRICE,
      onSale: true,
      assetKey: null,
      ownedCount: null,
      createdAt: null,
    })),
  ]
}

// ---------- 주간 테마·되돌아보기 (API 명세 2.11) ----------
export type ThemeDay = 'MON' | 'TUE' | 'WED' | 'THU' | 'FRI'
export const THEME_DAYS: ThemeDay[] = ['MON', 'TUE', 'WED', 'THU', 'FRI']
export const DAY_LABELS: Record<ThemeDay, string> = { MON: '월', TUE: '화', WED: '수', THU: '목', FRI: '금' }
export type DayState = 'LOCKED' | 'OPEN' | 'CLOSED'
export type AttemptContext = 'THEME_DAY' | 'THEME_REVIEW' | 'EXTRA'
export const isAttemptContext = (v: unknown): v is AttemptContext => v === 'THEME_DAY' || v === 'THEME_REVIEW' || v === 'EXTRA'
/** 내 공책 탭(#710): 더 풀어 본 문제(`EXTRA`)만 따로, 테마 문제(`THEME_DAY`·`THEME_REVIEW`)와 칸이 없는 기록은 "테마 문제"(기준안 — 기록이 사라지지 않게) */
export type JournalTab = 'THEME' | 'EXTRA'
export const journalTab = (r: { context?: AttemptContext }): JournalTab => (r.context === 'EXTRA' ? 'EXTRA' : 'THEME')
/** 그 주 엔딩(state-diagram 3.2.2, learning #484). 정답을 맞히면 바로, 틀리면 금요일 문제 다시 풀기 마무리 뒤 ENDED. */
export type ThemeEnding = 'NOT_ENDED' | 'ENDED'
/** 시작·종료 이야기(api-spec 2.11 story-views). */
export type StoryKind = 'INTRO' | 'OUTRO'
export interface WeeklyThemeDay {
  day: ThemeDay
  missionId: string
  thinkingType: ThinkingType
  state: DayState
  attemptStatus: 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED'
  title?: string
  /** 그날 단서. 그 문제를 그 주에 학습 완료한 뒤에만 채워진다(#484). */
  clue: string | null
  /** 그날 단서로 빠지는 후보(빈 배열 가능). clue와 같은 조건. */
  rulesOut: string[] | null
  /** 그 요일 문제를 그 요일(KST) 안에 학습 완료(당일 풀이, #484). */
  completedOnDay: boolean
  /** 그날 단서가 쓰는 특징 이름과 후보별 값(단서 근거, #647). clue와 같은 조건, 특징 표가 없는 테마는 null. */
  clueFeature: string | null
  clueFacts: ThemeFeatureValue[] | null
}
/** 후보 특징 표의 값 하나(#647). */
export interface ThemeFeatureValue { candidate: string; value: string }
export interface ThemeFeature { name: string; values: ThemeFeatureValue[] }
export interface WeeklyTheme {
  themeId: string
  weekStart: string
  title: string
  /** 시작 이야기. 그 주 첫 진입 때 보이도록 요일과 무관하게 채워진다(#484). */
  intro: string | null
  reused: boolean
  days: WeeklyThemeDay[]
  review: { open: boolean; missions: { missionId: string; completed: boolean; missed: boolean; title?: string }[] }
  /** 개근: 월~금 다섯 문제를 각 요일 안에 학습 완료(개정 전 이름 "완주"). */
  completed: boolean
  /** 주간 완주: 다섯 문제를 토요일 23:59:59(KST)까지 학습 완료(일요일 완료 제외, #484). */
  finished: boolean
  ending: ThemeEnding
  /** 한 주 큰 질문과 후보(#438). 사람이 쓴 테마는 비어 있을 수 있다. */
  bigQuestion: string | null
  candidates: string[]
  introImageUrl: string | null
  introVideoUrl: string | null
  introMotion: ThemeMotion | null
  introSeen: boolean
  outroSeen: boolean
  /** 종료 이야기·그림·영상·정답·결정적 단서는 엔딩(ENDED) 뒤에만 채워진다. */
  outro: string | null
  outroImageUrl: string | null
  outroVideoUrl: string | null
  outroMotion: ThemeMotion | null
  answer: string | null
  answerClue: string | null
  /** 그 주 고른 큰 질문 정답(learning #590). 고르지 않았으면 null. 엔딩 전에는 맞았는지만 알고 정답은 엔딩 뒤 answer로. */
  answerPick: { pick: string; correct: boolean } | null
  /** 후보 특징 표 전체(#647). 엔딩 뒤에만, 특징 표가 없는 테마는 null. */
  features: ThemeFeature[] | null
}
const isDay =(v: unknown): v is ThemeDay => typeof v === 'string' && (THEME_DAYS as string[]).includes(v)
const isType = (v: unknown): v is ThinkingType => typeof v === 'string' && (THINKING_ORDER as string[]).includes(v)
const pick = <T extends string>(v: unknown, values: readonly T[], fallback: T): T =>
  typeof v === 'string' && (values as readonly string[]).includes(v) ? (v as T) : fallback
const optText = (v: unknown) => (typeof v === 'string' && v.trim() ? v : null)
const texts = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x.trim()) : null)

/** 이번 주 테마. 테마가 없으면(404·빈 응답) null을 돌려 기존 홈만 보이게 한다. */
export function readWeeklyTheme(raw: unknown): WeeklyTheme | null {
  const v = (raw ?? {}) as Record<string, unknown>
  if (typeof v.themeId !== 'string' || !Array.isArray(v.days)) return null
  const review = (v.review ?? {}) as Record<string, unknown>
  return {
    themeId: v.themeId,
    weekStart: typeof v.weekStart === 'string' ? v.weekStart : '',
    title: typeof v.title === 'string' ? v.title : '이번 주 테마',
    intro: optText(v.intro),
    reused: v.reused === true,
    days: v.days.flatMap((x) => {
      const d = (x ?? {}) as Record<string, unknown>
      if (!isDay(d.day) || typeof d.missionId !== 'string' || !isType(d.thinkingType)) return []
      return [
        {
          day: d.day,
          missionId: d.missionId,
          thinkingType: d.thinkingType,
          state: pick(d.state, ['LOCKED', 'OPEN', 'CLOSED'] as const, 'LOCKED'),
          attemptStatus: pick(d.attemptStatus, ['NOT_STARTED', 'IN_PROGRESS', 'COMPLETED'] as const, 'NOT_STARTED'),
          ...(typeof d.title === 'string' ? { title: d.title } : {}),
          clue: optText(d.clue),
          rulesOut: texts(d.rulesOut),
          completedOnDay: d.completedOnDay === true,
          clueFeature: optText(d.clueFeature),
          clueFacts: readFacts(d.clueFacts),
        },
      ]
    }),
    review: {
      open: review.open === true,
      missions: (Array.isArray(review.missions) ? review.missions : []).flatMap((x) => {
        const m = (x ?? {}) as Record<string, unknown>
        return typeof m.missionId === 'string'
          ? [{ missionId: m.missionId, completed: m.completed === true, missed: m.missed === true, ...(typeof m.title === 'string' ? { title: m.title } : {}) }]
          : []
      }),
    },
    completed: v.completed === true,
    finished: v.finished === true,
    ending: pick(v.ending, ['NOT_ENDED', 'ENDED'] as const, 'NOT_ENDED'),
    bigQuestion: optText(v.bigQuestion),
    candidates: texts(v.candidates) ?? [],
    introImageUrl: optText(v.introImageUrl),
    introVideoUrl: optText(v.introVideoUrl),
    introMotion: readThemeMotion(v.introMotion),
    introSeen: v.introSeen === true,
    outroSeen: v.outroSeen === true,
    outro: optText(v.outro),
    outroImageUrl: optText(v.outroImageUrl),
    outroVideoUrl: optText(v.outroVideoUrl),
    outroMotion: readThemeMotion(v.outroMotion),
    answer: optText(v.answer),
    answerClue: optText(v.answerClue),
    answerPick: readPicked(v.answerPick),
    features: Array.isArray(v.features)
      ? v.features.flatMap((x) => {
          const f = (x ?? {}) as Record<string, unknown>
          const values = readFacts(f.values)
          return typeof f.name === 'string' && values ? [{ name: f.name, values }] : []
        })
      : null,
  }
}
/** 특징 값 목록. 모양이 틀린 값은 버리고, 남은 게 없으면 null(지금처럼 단서만 보임). */
function readFacts(raw: unknown): ThemeFeatureValue[] | null {
  if (!Array.isArray(raw)) return null
  const facts = raw.flatMap((x) => {
    const f = (x ?? {}) as Record<string, unknown>
    return typeof f.candidate === 'string' && typeof f.value === 'string' && f.value.trim() ? [{ candidate: f.candidate, value: f.value }] : []
  })
  return facts.length ? facts : null
}
const readPicked = (raw: unknown) => {
  const p = (raw ?? {}) as Record<string, unknown>
  return typeof p.pick === 'string' && typeof p.correct === 'boolean' ? { pick: p.pick, correct: p.correct } : null
}

/** 테마가 닫힌 날(무료 일요일): 공개된 문제도 되돌아보기도 없다. 날짜는 서버가 정하므로 응답으로만 판단한다. */
export const themeClosed = (theme: WeeklyTheme) => !theme.review.open && theme.days.every((d) => d.state !== 'OPEN')

/**
 * 홈에 들어왔을 때 먼저 띄울 이야기(에픽 #436 결정 요약, #483 개정).
 * 시작은 그 주 첫 진입(아직 안 봄), 종료는 엔딩 뒤 아직 안 봄. 무료 일요일은 새로 띄우지 않는다(다시 보기만).
 */
export function storyToShow(theme: WeeklyTheme): StoryKind | null {
  if (themeClosed(theme)) return null
  if (!theme.introSeen && theme.intro) return 'INTRO'
  if (theme.ending === 'ENDED' && !theme.outroSeen && theme.outro) return 'OUTRO'
  return null
}

/**
 * 문제를 마무리한 직후 이야기의 끝으로 바로 갈지. 토요일(프리미엄 일요일)에 금요일 문제 다시 풀기를 마무리해
 * 엔딩이 되면 그 자리에서 종료 이야기(user-flow 3.2 RV → ENDING, P23 "다시 풀기를 마무리한 뒤 엔딩", #440).
 * 시작 이야기를 아직 안 봤어도 종료가 우선이다(되돌아보기에서 연 문제는 시작 이야기를 거치지 않음).
 */
export const endingDue = (theme: WeeklyTheme) =>
  !themeClosed(theme) && theme.ending === 'ENDED' && !theme.outroSeen && !!theme.outro

// 장면 움직임 형식 v1(introMotion·outroMotion)은 domain/themeMotion.ts 하나로 읽는다(관리자 미리보기 #441과 같은 함수, #440에서 중복 정리)

// ---------- 큰 질문 정답 고르기 (api-spec 2.11 answer-picks, #484·#550) ----------
export interface AnswerPickResult { correct: boolean; ending: ThemeEnding; answer: string | null }
export function readAnswerPick(raw: unknown): AnswerPickResult {
  const v = (raw ?? {}) as Record<string, unknown>
  if (typeof v.correct !== 'boolean' || (v.ending !== 'NOT_ENDED' && v.ending !== 'ENDED'))
    throw new Error('정답 확인 결과를 받지 못했어요. 다시 확인해 주세요.')
  return { correct: v.correct, ending: v.ending, answer: v.ending === 'ENDED' ? optText(v.answer) : null }
}
/**
 * 큰 질문 정답 고르기 단계(#484 규칙·learning 판정, #590 answerPick). 화면 모양과 무관한 판정만 둔다.
 * - ENDED: 엔딩(정답 공개, 맞았는지는 answerPick.correct)
 * - NONE: 후보가 없는 테마(사람이 쓴 테마)
 * - RETRY: 고른 뒤 아직 엔딩 전(틀림). 토요일·프리미엄 일요일에 금요일 문제를 다시 풀어 마무리하면 엔딩, 다시 고르지 않는다
 * - CLOSED: 무료 일요일(새로 고를 수 없음)
 * - LOCKED: 금요일 문제를 아직 학습 완료하지 않음
 * - READY: 지금 고를 수 있음(한 주 한 번)
 * learning은 금요일 문제 마무리(finished_at)부터 고르게 하지만 웹은 학습 완료(COMPLETED, 돌아보기 저장 뒤 금요일 단서가 열린 뒤)부터
 * 고르기를 보인다(사용자 결정 2026-11-12: 다섯 단서를 다 보고 고르게. 맞히면 그 자리에서 바로 엔딩, docs/report/frontend.md #487)
 */
export type PickStage = 'ENDED' | 'NONE' | 'RETRY' | 'CLOSED' | 'LOCKED' | 'READY'
export function pickStage(theme: WeeklyTheme): PickStage {
  if (theme.ending === 'ENDED') return 'ENDED'
  if (!theme.candidates.length) return 'NONE'
  if (theme.answerPick) return 'RETRY'
  if (themeClosed(theme)) return 'CLOSED'
  return theme.days.find((d) => d.day === 'FRI')?.attemptStatus === 'COMPLETED' ? 'READY' : 'LOCKED'
}
/** KST 기준 요일(월=0 … 일=6). */
export function kstWeekday(now = new Date()) {
  const day = new Date(now.getTime() + 9 * 3600_000).getUTCDay()
  return (day + 6) % 7
}
/**
 * 오늘 공개된 문제(당일 풀이 +5 대상). 월~금은 공개된 문제가 쌓이므로 마지막으로 열린 요일이 오늘이다(#484).
 * 토요일·프리미엄 일요일(되돌아보기 열림)과 무료 일요일에는 오늘 문제가 없다.
 */
export function todayThemeDay(theme: WeeklyTheme) {
  if (theme.review.open) return null
  return theme.days.filter((d) => d.state === 'OPEN').at(-1) ?? null
}

/**
 * 요일 문제로 지금 할 수 있는 일(#484 규칙, api-spec 2.11). 화면 모양과 무관한 판정만 둔다.
 * - START: 공개된 안 푼 문제 새로 시작(`THEME_DAY`, 토요일·프리미엄 일요일도)
 * - RESUME: 진행 중인 시도 이어하기(요일과 무관, 일요일 포함)
 * - REDO: 마무리한 문제 다시 풀기(`THEME_REVIEW`, 토요일·프리미엄 일요일만)
 * - DONE: 마무리함(평일·무료 일요일은 다시 풀기 없음)
 * - LOCKED: 아직 공개 전, CLOSED: 무료 일요일처럼 닫혀 새로 시작할 수 없음
 */
export type DayAction = 'START' | 'RESUME' | 'REDO' | 'DONE' | 'LOCKED' | 'CLOSED'
export function dayAction(theme: WeeklyTheme, day: WeeklyThemeDay): DayAction {
  if (day.attemptStatus === 'IN_PROGRESS') return 'RESUME'
  if (day.attemptStatus === 'COMPLETED') return theme.review.open ? 'REDO' : 'DONE'
  if (day.state === 'OPEN') return 'START'
  return day.state === 'LOCKED' ? 'LOCKED' : 'CLOSED'
}
/** 새로 시작할 때 보내는 시도 맥락. 이어하기는 기존 시도를 열므로 맥락이 없다. */
export const dayContext = (action: DayAction): AttemptContext | null =>
  action === 'START' ? 'THEME_DAY' : action === 'REDO' ? 'THEME_REVIEW' : null

/**
 * 끝낸 문제의 '다시 풀기'(문제 화면 '이 미션 다시 풀기'·내 공책 기록 상세, #807 사용자 결정 2026-11-23).
 * - EXTRA: 더 풀어 보기 기록은 예전처럼 `EXTRA`로 다시 시작
 * - SCENE: 이번 주 테마 문제이고 토요일·프리미엄 일요일(되돌아보기 열림)이면 그 요일 오늘 장면으로(장면이 `THEME_REVIEW`로 시작·이어 함).
 *   홈·주말 되돌아보기와 같은 `dayAction` 규칙. 푸는 중(RESUME)·안 푼(START) 요일도 장면이 알아서 이어 하거나 시작
 * - SATURDAY: 이번 주 테마 문제를 평일에 끝냄 → "토요일에 다시 풀 수 있어요" 안내(learning이 평일 `THEME_REVIEW`를 거절하고,
 *   무료 상품은 `EXTRA`가 꺼져 있어 예전 단추는 오류만 냈음)
 * - NONE: 지난 주 테마 문제(learning `THEME_REVIEW`는 그 주만)·무료 일요일(테마 닫힘)·아직 안 열린 요일. 프리미엄은 미션 고르기에서 열 수 있음
 * - WAIT: 주간 테마를 받는 중
 * `isTheme`은 테마 시도 여부(시도 응답 `themeScene` 유무, 기록 `context`). 모르면 null: 이번 주 테마에 그 미션이 있으면 테마로 본다.
 */
export type RetryPlan = { kind: 'EXTRA' } | { kind: 'SCENE'; day: ThemeDay } | { kind: 'SATURDAY' } | { kind: 'NONE' } | { kind: 'WAIT' }
export function retryPlan(isTheme: boolean | null, missionId: string, theme: WeeklyTheme | null | undefined): RetryPlan {
  if (isTheme === false) return { kind: 'EXTRA' }
  if (theme === undefined) return { kind: 'WAIT' }
  const day = theme?.days.find((d) => d.missionId === missionId)
  if (!theme || !day) return isTheme === null ? { kind: 'EXTRA' } : { kind: 'NONE' }
  const action = dayAction(theme, day)
  if (action === 'REDO' || action === 'RESUME' || action === 'START') return { kind: 'SCENE', day: day.day }
  if (action === 'DONE' && !themeClosed(theme)) return { kind: 'SATURDAY' }
  return { kind: 'NONE' }
}

/** 아직 빠지지 않은 후보(단서는 학습 완료한 요일만 내려오므로 학생이 본 단서 기준). */
export const remainingCandidates = (theme: WeeklyTheme) =>
  theme.candidates.filter((c) => !theme.days.some((d) => d.rulesOut?.includes(c)))
/** 후보마다 지금까지 알아낸 특징(얻은 요일 단서의 근거만, #647). 특징 표가 없는 테마는 빈 배열. */
export function knownFacts(theme: WeeklyTheme, candidate: string) {
  return theme.days.flatMap((d) => {
    const value = d.clueFeature ? d.clueFacts?.find((f) => f.candidate === candidate)?.value : undefined
    return value ? [{ day: d.day, feature: d.clueFeature!, value }] : []
  })
}
/**
 * 후보 카드에 보일 특징(#715 1번). 엔딩 전에는 푼 요일의 단서만(knownFacts, 정답이 미리 새지 않게).
 * 엔딩 뒤 특징 표(features)가 오면 표 순서대로 그 후보의 특징을 모두 보이고, 단서로 직접 알아낸 것은 learned.
 * 건너뛴 요일의 특징도 엔딩 뒤에는 볼 수 있다(kind 확인에서 features를 읽기만 하고 어디에도 안 보이던 것).
 */
export function candidateFacts(theme: WeeklyTheme, candidate: string): { feature: string; value: string; learned: boolean }[] {
  const known = knownFacts(theme, candidate)
  if (theme.ending !== 'ENDED' || !theme.features?.length) return known.map((f) => ({ feature: f.feature, value: f.value, learned: true }))
  const all = theme.features.flatMap((f) => {
    const value = f.values.find((v) => v.candidate === candidate)?.value
    return value ? [{ feature: f.name, value, learned: known.some((k) => k.feature === f.name) }] : []
  })
  // 표에 없는 단서(있으면 안 되지만)도 잃지 않게 뒤에 붙임
  for (const k of known) if (!all.some((a) => a.feature === k.feature)) all.push({ feature: k.feature, value: k.value, learned: true })
  return all
}
/** 그 후보를 처음 뺀 요일(학생이 본 단서 기준). */
const doneAt = (r: PublicAttempt) => r.completedAt ?? r.finishedAt ?? r.answers.at(-1)?.submittedAt ?? ''
/**
 * 단서 칸 "푼 문제 보기"(#1195)가 여는 시도: 그 미션을 마무리한 테마 시도(더 풀어 본 문제 빼고) 중 weekFrom(이번 주 월요일) 뒤에 가장 먼저 마친 것.
 * 이번 주 것이 없으면 가장 최근 것(목업은 미리 마친 요일 기록이 지난주 날짜). 실제 서버는 단서가 그 주 학습 완료에서만 열려 늘 이번 주 것이 있다
 */
export function clueAttempt(records: PublicAttempt[] | undefined, missionId: string, weekFrom: string) {
  const done = (records ?? [])
    .filter((r) => r.mission.id === missionId && r.status === 'COMPLETED' && r.context !== 'EXTRA')
    .sort((a, b) => doneAt(a).localeCompare(doneAt(b)))
  return done.find((r) => doneAt(r).slice(0, 10) >= weekFrom) ?? done.at(-1)
}
export const ruledOutOn = (theme: WeeklyTheme, candidate: string) => theme.days.find((d) => d.rulesOut?.includes(candidate))?.day ?? null
/** 지금까지 받은 단서 수. */
export const clueCount = (theme: WeeklyTheme) => theme.days.filter((d) => d.clue).length
/** 개근 진행: 그 요일 안에 끝낸 날 수(당일 풀이). 개근은 다섯 날 모두. */
export const onTimeCount = (theme: WeeklyTheme) => theme.days.filter((d) => d.completedOnDay).length
export function dayStatusText(d: WeeklyThemeDay) {
  if (d.attemptStatus === 'COMPLETED') return '끝냈어요'
  if (d.state === 'OPEN') return d.attemptStatus === 'IN_PROGRESS' ? '이어서 하기' : '오늘 문제'
  if (d.state === 'LOCKED') return '아직 열리지 않았어요'
  return d.attemptStatus === 'IN_PROGRESS' ? '이어서 할 수 있어요' : '지난 요일'
}

// ---------- 커뮤니티 (API 명세 2.9) ----------
export type Reaction = 'NEW_IDEA' | 'CLEAR_REASON' | 'DIFFERENT_VIEW' | 'WANT_MORE'
export const REACTIONS: Reaction[] = ['NEW_IDEA', 'CLEAR_REASON', 'DIFFERENT_VIEW', 'WANT_MORE']
export const REACTION_LABELS: Record<Reaction, string> = {
  NEW_IDEA: '새로운 생각이야',
  CLEAR_REASON: '이유가 잘 보여', // 학생 화면 "까닭" → "이유"(사용자 결정 2026-11-15)
  DIFFERENT_VIEW: '나랑 다르게 생각했네',
  WANT_MORE: '더 알고 싶어',
}
export type PostStatus = 'VISIBLE' | 'HIDDEN_SETTING' | 'HIDDEN_REPORT' | 'REMOVED'
export const POST_STATUS_LABELS: Record<PostStatus, string> = {
  VISIBLE: '공개 중',
  HIDDEN_SETTING: '공개 설정이 꺼져 비공개',
  HIDDEN_REPORT: '신고되어 확인 중',
  REMOVED: '숨김 처리됨',
}
export interface CommunitySettings {
  enabled: boolean
  consentGranted: boolean
  updatedAt: string | null
}
export interface CommunityPost {
  postId: string
  /** 작성자 모습: 캐릭터와 착용(아이템 키, `look.equipped`). 착용 그림은 화면이 아이템 목록과 맞춰 그린다(#635) */
  author: { nickname: string; companion: CompanionId; equipped: Equipped }
  answer: string
  myReactions: Reaction[]
  createdAt: string
}
export interface MyCommunityPost {
  postId: string
  missionId: string
  missionTitle: string
  answer: string
  status: PostStatus
  reactions: Record<Reaction, number>
  createdAt: string
}
const isReaction = (v: unknown): v is Reaction => typeof v === 'string' && (REACTIONS as string[]).includes(v)
export function readCommunitySettings(raw: unknown): CommunitySettings {
  const v = (raw ?? {}) as Record<string, unknown>
  return { enabled: v.enabled === true, consentGranted: v.consentGranted === true, updatedAt: typeof v.updatedAt === 'string' ? v.updatedAt : null }
}
/**
 * 커뮤니티 공유 답변(core `CommunityAnswer` `{inputType, text, content}`, #825)은 입력 방식과 관계없이 `text`(입력 틀 칸 이름을
 * 붙인 원문)만 보인다. 모양이 다른 값은 글로 읽을 수 있는 부분만 보인다.
 */
export function answerText(answer: unknown): string {
  if (typeof answer === 'string') return answer
  const v = (answer ?? {}) as Record<string, unknown>
  if (typeof v.text === 'string') return v.text
  if (Array.isArray(v.steps)) return v.steps.filter((s) => typeof s === 'string').join('\n')
  return ''
}
export function readCommunityPosts(raw: unknown): CommunityPost[] {
  const items = Array.isArray((raw as { items?: unknown })?.items) ? (raw as { items: unknown[] }).items : []
  return items.flatMap((x) => {
    const v = (x ?? {}) as Record<string, unknown>
    if (typeof v.postId !== 'string') return []
    const author = (v.author ?? {}) as Record<string, unknown>
    const look = (author.look ?? {}) as Record<string, unknown>
    const companion = COMPANIONS.find((c) => c.id === look.companion)?.id ?? FREE_COMPANION
    return [
      {
        postId: v.postId,
        author: { nickname: typeof author.nickname === 'string' ? author.nickname : '친구', companion, equipped: readEquipped(look.equipped) },
        answer: answerText(v.answer),
        myReactions: Array.isArray(v.myReactions) ? v.myReactions.filter(isReaction) : [],
        createdAt: typeof v.createdAt === 'string' ? v.createdAt : '',
      },
    ]
  })
}
export function readMyPosts(raw: unknown): MyCommunityPost[] {
  const items = Array.isArray((raw as { items?: unknown })?.items) ? (raw as { items: unknown[] }).items : []
  return items.flatMap((x) => {
    const v = (x ?? {}) as Record<string, unknown>
    if (typeof v.postId !== 'string') return []
    const counts = (v.reactions ?? {}) as Record<string, unknown>
    return [
      {
        postId: v.postId,
        missionId: typeof v.missionId === 'string' ? v.missionId : '',
        missionTitle: typeof v.missionTitle === 'string' ? v.missionTitle : '미션',
        answer: answerText(v.answer),
        status: pick(v.status, ['VISIBLE', 'HIDDEN_SETTING', 'HIDDEN_REPORT', 'REMOVED'] as const, 'VISIBLE'),
        reactions: Object.fromEntries(
          REACTIONS.map((r) => [r, typeof counts[r] === 'number' ? (counts[r] as number) : 0]),
        ) as Record<Reaction, number>,
        createdAt: typeof v.createdAt === 'string' ? v.createdAt : '',
      },
    ]
  })
}

// ---------- 방 소품 놓은 칸 (core #723 계약안, #705) ----------
/**
 * 방 소품은 바닥·뒷벽·왼쪽 벽 칸(격자)에 놓는다(core #723). `col`·`row`는 기준 칸(그 소품이 차지하는 칸 가운데 번호가 가장 작은 칸).
 * 칸 범위는 PC 화면에 보이는 곳 전체(#723 기준안). 서버는 범위·같은 기준 칸·개수 상한·보유 개수만 보고, 가구 칸·겹침·길은 웹이 본다.
 * #723이 병합되기 전이라 이 모양은 계약안이다(바뀌면 이 읽기·쓰기와 MSW만 맞춘다).
 */
export type DecorSurface = 'FLOOR' | 'WALL_BACK' | 'WALL_LEFT'
export const DECOR_SURFACES: DecorSurface[] = ['FLOOR', 'WALL_BACK', 'WALL_LEFT']
export const DECOR_GRID: Record<DecorSurface, { cols: number; rows: number }> = {
  FLOOR: { cols: 17, rows: 13 },
  WALL_BACK: { cols: 16, rows: 6 },
  WALL_LEFT: { cols: 11, rows: 6 },
}
/** 한 번에 놓을 수 있는 방 소품 수(#723 기준안 8개) */
export const DECOR_SPOT_LIMIT = 8
/** color: 놓은 것마다 고른 색(core #758, null = 기본 색). 어떤 색이 있는지는 웹 그림 목록 */
export interface DecorSpot { surface: DecorSurface; col: number; row: number; itemKey: string; color: string | null; name: string; assetKey: string }
/** 색 키 형식(#758: 영문 소문자·숫자·하이픈 1~20자). 형식이 틀리면 기본 색으로 읽는다 */
export const DECOR_COLOR_RE = /^[a-z0-9-]{1,20}$/
const decorColorOf = (v: unknown) => (typeof v === 'string' && DECOR_COLOR_RE.test(v) ? v : null)
export const isDecorSurface = (v: unknown): v is DecorSurface => typeof v === 'string' && (DECOR_SURFACES as string[]).includes(v)
export const inDecorGrid = (surface: DecorSurface, col: number, row: number) =>
  Number.isInteger(col) && Number.isInteger(row) && col >= 0 && row >= 0 && col < DECOR_GRID[surface].cols && row < DECOR_GRID[surface].rows
function decorContractError(): never {
  throw new Error('방 소품 자리를 확인하지 못했어요. 다시 확인해 주세요.')
}
/** 놓은 칸 목록 읽기(`GET·PUT /students/me/room/decor-spots`). 범위 밖·같은 기준 칸 두 번이면 계약 오류 */
export function readDecorSpots(raw: unknown): DecorSpot[] {
  const spots = (raw as { spots?: unknown })?.spots
  if (!Array.isArray(spots)) return decorContractError()
  const seen = new Set<string>()
  return spots.map((x) => {
    const v = (x ?? {}) as Record<string, unknown>
    const col = Number(v.col), row = Number(v.row)
    if (!isDecorSurface(v.surface) || !inDecorGrid(v.surface, col, row) || typeof v.itemKey !== 'string' || !v.itemKey) return decorContractError()
    const at = `${v.surface}:${col}:${row}`
    if (seen.has(at)) return decorContractError()
    seen.add(at)
    return { surface: v.surface, col, row, itemKey: v.itemKey, color: decorColorOf(v.color), name: text(v.name), assetKey: text(v.assetKey) }
  })
}

// ---------- 친구 방 구경 (API 명세 2.9, FN-RET-14, core #708·web #709) ----------
type WornSlot = 'HAT' | 'OUTFIT' | 'ACCESSORY'
/** 친구 방(읽기 전용). 착용·벽지·가구 값은 모두 그림 키(서버가 바로 줌, 판매 중단 아이템도 그대로), null이면 기본 모습·기본 스킨 */
export interface FriendRoom {
  nickname: string
  companion: CompanionId
  /** 친구 뭉치 착용 그림 키(캐릭터 세 칸) */
  worn: Partial<Record<WornSlot, string>>
  /** `floor` null = 벽지 세트의 바닥(#704) */
  room: { wallpaper: string | null; floor: string | null; desk: string | null; wall: string | null; wardrobe: string | null }
  /** 추억의 벽 액자(번호순). 회차 키가 없어 회차 상세를 열 수 없다 */
  frames: { slotNo: number; title: string; imageUrl: string | null }[]
  /** 친구가 놓은 방 소품(#723 칸 모양, 그림 키만). 모양이 맞지 않는 칸은 버린다(그리지 않음) */
  decor: { surface: DecorSurface; col: number; row: number; color: string | null; assetKey: string }[]
}
function friendRoomContractError(): never {
  throw new Error('친구 방 정보를 확인하지 못했어요. 다시 확인해 주세요.')
}
/** 그림 키 칸: 문자열이나 null만 받는다 */
const assetOrNull = (v: unknown): string | null => {
  if (v === null || v === undefined) return null
  if (typeof v !== 'string') return friendRoomContractError()
  return v || null
}
/**
 * 친구 방 응답 읽기. 모르는 칸(학생 ID·회차 키 등이 와도)은 화면 상태에 두지 않는다.
 * 방 소품 `decor`는 #723 칸 모양(`surface`·`col`·`row`·`assetKey`)만 읽고, 그 밖(예전 `spotNo` 등)은 버려 그리지 않는다.
 */
export function readFriendRoom(raw: unknown): FriendRoom {
  const v = (raw ?? {}) as Record<string, unknown>
  const look = v.look as Record<string, unknown> | undefined
  const room = v.room as Record<string, unknown> | undefined
  if (typeof v.nickname !== 'string' || !look || typeof look !== 'object' || !room || typeof room !== 'object') return friendRoomContractError()
  const equipped = (look.equipped ?? {}) as Record<string, unknown>
  const furniture = (room.furniture ?? {}) as Record<string, unknown>
  if (typeof equipped !== 'object' || typeof furniture !== 'object' || !Array.isArray(room.frames)) return friendRoomContractError()
  const worn: Partial<Record<WornSlot, string>> = {}
  for (const slot of ['HAT', 'OUTFIT', 'ACCESSORY'] as const) {
    const asset = assetOrNull(equipped[slot])
    if (asset) worn[slot] = asset
  }
  const seen = new Set<number>()
  const frames = room.frames.map((x) => {
    const f = (x ?? {}) as Record<string, unknown>
    const no = Number(f.slotNo)
    if (!Number.isInteger(f.slotNo) || no < 1 || no > FRAME_SLOT_COUNT || seen.has(no) || typeof f.title !== 'string') return friendRoomContractError()
    seen.add(no)
    return { slotNo: no, title: f.title, imageUrl: typeof f.imageUrl === 'string' && f.imageUrl ? f.imageUrl : null }
  }).sort((a, b) => a.slotNo - b.slotNo)
  return {
    nickname: v.nickname || '친구',
    companion: COMPANIONS.find((c) => c.id === look.companion)?.id ?? FREE_COMPANION,
    worn,
    room: {
      wallpaper: assetOrNull(room.wallpaper),
      floor: assetOrNull(room.floor),
      desk: assetOrNull(furniture.DESK),
      wall: assetOrNull(furniture.WALL),
      wardrobe: assetOrNull(furniture.WARDROBE),
    },
    frames,
    decor: (Array.isArray(room.decor) ? room.decor : []).flatMap((x) => {
      const d = (x ?? {}) as Record<string, unknown>
      const col = Number(d.col), row = Number(d.row)
      return isDecorSurface(d.surface) && inDecorGrid(d.surface, col, row) && typeof d.assetKey === 'string' && d.assetKey
        ? [{ surface: d.surface, col, row, color: decorColorOf(d.color), assetKey: d.assetKey }] : []
    }),
  }
}

// ---------- 내 방 추억의 벽·추억 앨범 (API 명세 2.12, P27, FN-RET-09~11) ----------
/** 추억의 벽 슬롯 수(기준안 6, 확장안 3.1) */
export const FRAME_SLOT_COUNT = 6
const isoDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
const text = (v: unknown) => (typeof v === 'string' ? v : '')
function memoryContractError(): never {
  throw new Error('추억 정보를 확인하지 못했어요. 다시 확인해 주세요.')
}
/** 회차 키(학생은 세션). 같은 테마도 주가 다르면 다른 회차 */
export const episodeKey = (e: { themeId: string; weekStart: string }) => `${e.themeId}@${e.weekStart}`

export interface FrameSlot {
  slotNo: number
  themeId: string
  weekStart: string
  title: string
  imageUrl: string | null
}
export function readFrameSlots(raw: unknown): FrameSlot[] {
  const slots = (raw as { slots?: unknown })?.slots
  if (!Array.isArray(slots)) return memoryContractError()
  const seen = new Set<number>()
  return slots.flatMap((x) => {
    const v = (x ?? {}) as Record<string, unknown>
    if (!Number.isInteger(v.slotNo) || Number(v.slotNo) < 1 || Number(v.slotNo) > FRAME_SLOT_COUNT ||
        typeof v.themeId !== 'string' || !v.themeId || !isoDate(v.weekStart)) return memoryContractError()
    if (seen.has(Number(v.slotNo))) return memoryContractError()
    seen.add(Number(v.slotNo))
    return [{ slotNo: Number(v.slotNo), themeId: v.themeId, weekStart: v.weekStart, title: text(v.title),
      imageUrl: typeof v.imageUrl === 'string' && v.imageUrl ? v.imageUrl : null }]
  }).sort((a, b) => a.slotNo - b.slotNo)
}

export interface AlbumItem {
  themeId: string
  weekStart: string
  title: string
  imageUrl: string | null
  awardedAt: string
  seen: boolean
  displayed: boolean
}
export interface Album { items: AlbumItem[]; page: number; size: number; totalElements: number }
export function readAlbum(raw: unknown): Album {
  const v = (raw ?? {}) as Record<string, unknown>
  if (!Array.isArray(v.items) || !nonNegativeInteger(v.page) || !nonNegativeInteger(v.size) || v.size < 1 ||
      !nonNegativeInteger(v.totalElements) || v.items.length > v.size) return memoryContractError()
  return {
    page: v.page, size: v.size, totalElements: v.totalElements,
    items: v.items.map((x) => {
      const i = (x ?? {}) as Record<string, unknown>
      if (typeof i.themeId !== 'string' || !i.themeId || !isoDate(i.weekStart) || typeof i.awardedAt !== 'string' ||
          !Number.isFinite(Date.parse(i.awardedAt)) || typeof i.seen !== 'boolean' || typeof i.displayed !== 'boolean')
        return memoryContractError()
      return { themeId: i.themeId, weekStart: i.weekStart, title: text(i.title),
        imageUrl: typeof i.imageUrl === 'string' && i.imageUrl ? i.imageUrl : null,
        awardedAt: i.awardedAt, seen: i.seen, displayed: i.displayed }
    }),
  }
}

export interface EpisodeMission {
  day: ThemeDay
  missionId: string
  title: string
  thinkingType: ThinkingType | null
  /** 기존 시도 상세(StudentWorkPage)로 여는 시도. 없으면 기록 없음 */
  attemptId: string | null
}
export interface Episode {
  themeId: string
  weekStart: string
  title: string
  /** 그 주 테마의 시작 이야기 그림(api-spec 4.1.4, 없으면 null) */
  imageUrl: string | null
  awardedAt: string
  missions: EpisodeMission[]
  /** 엔딩을 보지 않았으면 outro·answer null(P23) */
  ending: { seen: boolean; outro: string | null; answer: string | null }
}
export function readEpisode(raw: unknown): Episode {
  const v = (raw ?? {}) as Record<string, unknown>
  const ending = (v.ending ?? {}) as Record<string, unknown>
  if (typeof v.themeId !== 'string' || !v.themeId || !isoDate(v.weekStart) || typeof v.awardedAt !== 'string' ||
      !Array.isArray(v.missions) || typeof ending.seen !== 'boolean') return memoryContractError()
  const seen = ending.seen
  return {
    themeId: v.themeId, weekStart: v.weekStart, title: text(v.title),
    imageUrl: typeof v.imageUrl === 'string' && v.imageUrl ? v.imageUrl : null, awardedAt: v.awardedAt,
    missions: v.missions.flatMap((x) => {
      const m = (x ?? {}) as Record<string, unknown>
      if (!isDay(m.day) || typeof m.missionId !== 'string' || !m.missionId) return memoryContractError()
      return [{ day: m.day, missionId: m.missionId, title: text(m.title), thinkingType: isType(m.thinkingType) ? m.thinkingType : null,
        attemptId: typeof m.attemptId === 'string' && m.attemptId ? m.attemptId : null }]
    }).sort((a, b) => THEME_DAYS.indexOf(a.day) - THEME_DAYS.indexOf(b.day)),
    // 엔딩 전 값이 와도 보이지 않게 한 번 더 막는다(P23)
    ending: { seen, outro: seen && typeof ending.outro === 'string' ? ending.outro : null,
      answer: seen && typeof ending.answer === 'string' ? ending.answer : null },
  }
}
/** "11월 2주" 같은 회차 주 표시(KST 월요일 날짜 기준) */
export function weekLabel(weekStart: string) {
  const [, m, d] = weekStart.split('-').map(Number)
  return `${m}월 ${Math.floor((d - 1) / 7) + 1}주`
}

/** 착용 itemKey → 그림 assetKey(캐릭터 칸만). 목록을 못 받았거나 키가 없으면 그 칸은 비움(기본 모습) */
export function wornAssets(equipped: Equipped | undefined, items: LookItem[] | undefined): Partial<Record<'HAT' | 'OUTFIT' | 'ACCESSORY', string>> {
  const worn: Partial<Record<'HAT' | 'OUTFIT' | 'ACCESSORY', string>> = {}
  for (const slot of ['HAT', 'OUTFIT', 'ACCESSORY'] as const) {
    const key = equipped?.[slot]
    const asset = key ? items?.find((i) => i.itemKey === key && i.slot === slot)?.assetKey : null
    if (asset) worn[slot] = asset
  }
  return worn
}
