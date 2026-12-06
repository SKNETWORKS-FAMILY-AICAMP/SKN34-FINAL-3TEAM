import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { needsOnboarding, useOnboarding } from '../../../data/onboarding/queries.ts'
import { useMyPoints, useWeeklyTheme } from '../../../data/retention/queries.ts'
import type { Child } from '../../../domain/classroom.ts'
import { DAY_LABELS, POINT_RULES, clueCount, dayAction, onTimeCount, pickStage, remainingCandidates, storyToShow, themeClosed, todayThemeDay } from '../../../domain/retention.ts'
import type { AttemptContext, StoryKind, WeeklyTheme, WeeklyThemeDay } from '../../../domain/retention.ts'
import { ErrorNotice } from '../../shared/ClassroomParts.tsx'
import { QueryStateNotice } from '../../common/QueryStateNotice.tsx'
import { HomeScene } from './HomeScene.tsx'
import { useLook } from './lookContext.ts'
import { useThemeMissions } from './themeWeek.ts'
import { TOUR_RESTART_PATH, tourIndex, tourSeen } from './tourSteps.ts'
import './home.css'

/** 이 탭에서 이미 자동으로 띄운 이야기(열람 기록이 실패해도 같은 세션에서 다시 띄우지 않음) */
const autoShown = new Set<string>()
/** 개근 보상(월~금 모두 그날 끝내면). 단서 수는 늦게 푼 날도 세서 개근 수와 다를 수 있다 */
const STREAK_BONUS = POINT_RULES.find((r) => r.type === 'THEME_COMPLETED')?.amount

type ChipState = 'done' | 'late' | 'missed' | 'closed' | 'today' | 'doing' | 'later'

/**
 * 요일 칩 상태: ✓ 그날 풀었음(색칠), ✓ 늦게 풀었음(흰 바탕, "그날 풀면 ✓"·개근 진행과 어긋나지 않게, 사용자 확인 2026-11-16),
 * ✗ 지난 요일인데 안 풀었음(평일은 토요일까지, 토요일·프리미엄 일요일은 오늘까지 풀 수 있음), ✗ 닫혀서 못 풀었음(무료 일요일), 오늘·푸는 중, 아직 안 열림
 */
function chipState(d: WeeklyThemeDay, today: WeeklyThemeDay | null): ChipState {
  if (d.attemptStatus === 'COMPLETED') return d.completedOnDay ? 'done' : 'late'
  if (d.attemptStatus === 'IN_PROGRESS') return 'doing'
  if (today && d.day === today.day) return 'today'
  if (d.state === 'LOCKED') return 'later'
  if (d.state === 'CLOSED') return 'closed'
  return 'missed'
}
/**
 * 칩 설명(화면 읽기). 안 푼 문제를 풀 수 있는 마지막 날: 평일은 토요일, 토요일·프리미엄 일요일(되돌아보기 열림)은 오늘(#487 45행,
 * 응답만으로는 토요일과 프리미엄 일요일을 가를 수 없어 둘 다 "오늘까지")
 */
const chipNote = (st: ChipState, until: string): string =>
  ({
    done: '그날 풀었어요',
    late: '풀었어요, 그날은 아니에요',
    missed: `아직 안 풀었어요, ${until} 풀 수 있어요`,
    closed: '풀지 못했어요',
    today: '오늘 문제',
    doing: '푸는 중',
    later: '아직 안 열렸어요',
  })[st]
const dayList = (days: WeeklyThemeDay[]) => `${days.map((d) => DAY_LABELS[d.day]).join('·')}요일`

/** "물고기방이었어" / "로봇 방이었어": 받침이 있으면 '이었어', 없으면 '였어' */
function wasWord(word: string) {
  const code = word.charCodeAt(word.length - 1) - 0xac00
  return code >= 0 && code <= 11171 && code % 28 !== 0 ? '이었어' : '였어'
}

/** 말풍선 대사(규칙 기반, AI 호출 없음). 마지막 줄은 늘 테마 장소 인사 */
function lines(theme: WeeklyTheme | null, place: string, missed: WeeklyThemeDay[], today: WeeklyThemeDay | null, until: string) {
  const first = !theme
    ? '새 테마를 준비하고 있어. 그동안 내 공책을 볼까?'
    : theme.ending === 'ENDED'
      ? // 엔딩 뒤에만 정답이 오므로(P23) 그때만 정답을 말한다. 엔딩 전이면 일요일이어도 정답을 말하지 않는다
        theme.answer
        ? `정답은 ${theme.answer}${wasWord(theme.answer)}! 이번 주 이야기가 끝났어.`
        : '이번 주 이야기가 끝났어! 언제든 다시 볼 수 있어.'
      : themeClosed(theme)
        ? '이번 주 테마가 끝났어. 다음 테마는 월요일에 열려!'
      : missed.length
        ? // 둘 이상이면 요일 칩을 눌러 골라 풀 수 있다고 알려 준다(#487 42행)
          `${dayList(missed)} 문제를 아직 안 풀었어. ${missed.length > 1 ? '아래 요일을 눌러 골라 풀 수 있어!' : `${until} 풀 수 있어!`}`
        : today?.attemptStatus === 'IN_PROGRESS'
          ? '쓰던 답이 저장돼 있어. 이어서 써 볼까?'
          : today && today.attemptStatus !== 'COMPLETED'
            ? '오늘 문제를 풀면 단서가 하나 더 생겨!'
            : theme.review.open
              ? '주말이야! 안 푼 문제를 풀거나 다시 풀어 볼까?'
              : // #1243: 더 풀어 보기 중에도 하루가 끝난 것처럼 들리지 않게 '테마 문제'만 끝났다고 말한다. 학생 화면은 이용권을
                // 모르고 무료 학생은 더 풀어 보기에서 프리미엄 안내를 받으므로, 대사로 누르라고 권하지 않는다(단추는 아래에 그대로)
                '오늘 테마 문제는 다 풀었어! 내일 새 문제가 열려.'
  return [first, `우리 ${place}에 와 줘서 고마워!`]
}

/**
 * 학생 홈(SC-02-004, #589·#648·#487). 왼쪽은 이번 주 테마·오늘 문제·모은 단서·포인트, 오른쪽은 "우리 집" 장면과 요일 칩.
 * 1440×900에서 스크롤 없이 보이게 장면 크기를 창 높이에 맞춘다.
 */
export function StudentHome({
  child,
  onStartTheme,
  onJournal,
  onRoom,
  onMissions,
  onPoints,
  onClues,
  onPick,
  onStory,
  onIntroThen,
  onReview,
}: {
  child: Child
  /** 테마 문제 열기(새로 시작·이어 풀기 모두, 오늘 장면 #807) */
  onStartTheme: (missionId: string, context: AttemptContext) => void
  onJournal: () => void
  onRoom: () => void
  /** 더 풀어 보기(생각 유형별 미션 고르기). 무료 학생은 미션을 시작할 때 403 PREMIUM_REQUIRED를 받아 안내 창이 프리미엄 안내를 띄운다(#487, 결제 유도 문구 없음) */
  onMissions: () => void
  /** 내 포인트 카드 → 뭉치 친구들(#648 구현 전에는 설정의 포인트) */
  onPoints: () => void
  onClues: () => void
  onPick: () => void
  /** 시작 이야기·이야기의 끝(#440). replace는 홈에 들어오자마자 자동으로 띄울 때(뒤로 가기로 홈에 갇히지 않게) */
  onStory: (kind: StoryKind, replace?: boolean) => void
  /** 그 주 시작 이야기를 아직 안 봤으면 문제를 열기 전에 시작 이야기부터(이야기를 닫으면 그 문제로 이어감) */
  onIntroThen: (missionId: string, context: AttemptContext) => void
  onReview: () => void
}) {
  const { t, companion, worn } = useLook()
  const themeQuery = useWeeklyTheme(child.id)
  const points = useMyPoints(child.id)
  const theme = themeQuery.error ? null : (themeQuery.data ?? null)
  // 푸는 중이면 오늘 장면이 이어하기를 판단한다(#807). 새로 열 때만: 그 주 처음 문제면 시작 이야기부터(사용자 결정 2026-11-13·14)
  const { byId, open, home: homeQuery } = useThemeMissions(child, onStartTheme, (missionId, context) => {
    if (context === 'THEME_DAY' && theme?.intro && !theme.introSeen && !themeClosed(theme)) onIntroThen(missionId, context)
    else onStartTheme(missionId, context)
  })
  const home = homeQuery.error ? undefined : homeQuery.data
  const ready = home && home.state !== 'FAILED' && home.state !== 'PROCESSING'
  const today = theme ? todayThemeDay(theme) : null
  // 공개됐는데 아직 시작하지 않은 지난 요일(오늘 문제는 큰 버튼). 모두 시작할 수 있다(#483 누적 공개, #487 42행)
  const missed = theme?.days.filter((d) => chipState(d, today) === 'missed') ?? []
  const closed = theme ? themeClosed(theme) : false
  const until = theme?.review.open ? '오늘까지' : '토요일까지'
  const todayTitle = today ? (today.title ?? byId.get(today.missionId)?.title ?? '오늘의 문제') : null
  const left = theme ? remainingCandidates(theme) : []
  const stage = theme ? pickStage(theme) : null
  // 시작 이야기 카드 그림(#1110 v3): 포스터 필드가 없어 시작 이야기 그림을 쓴다. 없거나 못 불러오면 카드 대신 아래 글자 링크
  const [introBroken, setIntroBroken] = useState<string | null>(null)
  const introCard = !!theme?.intro && !!theme.introImageUrl && introBroken !== theme.introImageUrl
  /** 단서 칸 아래 한 줄: 요일 순서로 가장 뒤에 열린 단서 문장 */
  const latestClue = theme ? ([...theme.days].reverse().find((d) => d.clue)?.clue ?? null) : null
  // 엔딩 뒤 아직 안 봤으면 이야기의 끝을 먼저 띄운다(시안 Home ended "엔딩 뒤 처음 들어오면 끝 영상이 먼저"). 시작 이야기는 홈에서 자동으로 띄우지 않고
  // 그 주 처음 문제를 열 때(open) 보여 준다(user-flow 사용자 결정 2026-11-13·14)
  const story = theme && storyToShow(theme) === 'OUTRO' ? 'OUTRO' : null
  // 화면 둘러보기 자동 시작(#1038): 완료 기록이 없고, 홈이 다 그려졌고, 이야기의 끝·다른 창이 없을 때.
  // data-tour-home은 wait(아직 판단 전)·start(곧 시작)·none(시작 안 함). 시험이 둘러보기를 기다릴지 이것으로 안다
  const location = useLocation()
  const navigate = useNavigate()
  const onboarding = useOnboarding('STUDENT', child.id)
  const touring = tourIndex(location.search) !== null
  const tourAuto = themeQuery.isPending || homeQuery.isPending || onboarding.isPending
    ? 'wait'
    : needsOnboarding(onboarding) && !story && !touring && !tourSeen.has(child.id) ? 'start' : 'none'
  useEffect(() => {
    if (tourAuto !== 'start') return
    const begin = () => {
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return false
      tourSeen.add(child.id)
      void navigate(TOUR_RESTART_PATH, { replace: true })
      return true
    }
    if (begin()) return
    const timer = window.setInterval(() => { if (begin()) window.clearInterval(timer) }, 500)
    return () => window.clearInterval(timer)
  }, [tourAuto, child.id, navigate])
  useEffect(() => {
    if (!theme || !story) return
    const key = `${child.id}:${theme.themeId}:${theme.weekStart}:${story}`
    if (autoShown.has(key)) return
    autoShown.add(key)
    onStory(story, true)
  }, [theme, story, child.id, onStory])

  // 섬 폭 = (홈 높이 − 섬 밑 단추 묶음 높이) × 5/4(home.css --sh-scene-w). 단추 묶음 높이는 날마다(큰 버튼·오늘 문제 끝·주말) 달라
  // 그린 뒤 잰다. CSS 변수만 바꿔 다시 그리지 않음(#1195)
  const heroRef = useRef<HTMLDivElement>(null)
  const actionsRef = useRef<HTMLDivElement>(null)
  const hasTheme = !!theme
  useLayoutEffect(() => {
    const hero = heroRef.current, actions = actionsRef.current
    if (!hero || !actions) return
    const set = () => hero.style.setProperty('--sh-act', `${actions.offsetHeight}px`)
    set()
    const ro = new ResizeObserver(set)
    ro.observe(actions)
    return () => ro.disconnect()
  }, [hasTheme])

  // 작은 글자 링크(시작 이야기 다시 보기·이야기의 끝 다시 보기·더 풀어 보기): 단추 아래 설명 줄 오른쪽에 붙여 한 줄 아낀다(#1110 v2,
  // 1280에서도 시작 이야기 카드를 크게). 테마가 있을 때만 쓴다
  const links = (missions = true) => theme && (
    <div className="sh-links">
      {theme.intro && !introCard && (
        <button type="button" onClick={() => onStory('INTRO')}>
          {theme.introVideoUrl ? '시작 영상 다시 보기' : '시작 이야기 다시 보기'}
        </button>
      )}
      {/* 토요일·프리미엄 일요일은 큰 버튼이 되돌아보기라 엔딩 다시 보기를 여기에(평일은 큰 버튼, 무료 일요일은 되돌아보기 닫힘 화면) */}
      {theme.ending === 'ENDED' && theme.outro && theme.review.open && (
        <button type="button" onClick={() => onStory('OUTRO')}>
          이야기의 끝 다시 보기
        </button>
      )}
      {missions && (
        <button type="button" onClick={onMissions}>
          더 풀어 보기(미션 고르기) →
        </button>
      )}
    </div>
  )
  return (
    <main className="sh-home" data-tour-home={tourAuto}>
      {(homeQuery.isPending || themeQuery.isPending) && <QueryStateNotice state="PROCESSING" />}
      <ErrorNotice error={homeQuery.error} retry={() => void homeQuery.refetch()} />
      {/* 표본이 적다는 안내(INSUFFICIENT_SAMPLE "비율 대신 개수")는 학부모 리포트용이라 아이 홈에는 보이지 않는다(#1093) */}
      {home && home.state !== 'OK' && home.state !== 'INSUFFICIENT_SAMPLE' && <QueryStateNotice state={home.state} />}
      <div className="sh-hero" ref={heroRef}>
        {/* 둘러보기 표시: 테마가 없으면 대체 대사(오늘 문제 큰 버튼이 없는 날은 오른쪽 단추 자리 sh-actions에) */}
        <div className="sh-left" data-tour={!theme && !themeQuery.isPending ? 'home-no-theme' : undefined}>
          {theme ? (
            <>
              <p className="sh-hello">
                이번 주 사건{theme.reused && ' · 지난 테마를 다시 만나요'}
              </p>
              {/* 지난 테마를 다시 쓰는 주: 단서는 그 주에 새로 모은다는 한 줄(#1202) */}
              {theme.reused && <p className="sh-reused-note">단서는 이번 주에 처음부터 새로 모아요.</p>}
              <h1 className="sh-title">{theme.title}</h1>
              {theme.bigQuestion && <p className="sh-question">{theme.bigQuestion}</p>}
              {introCard && (
                // 시작 이야기 카드(#1110 v3): 그림은 시작 이야기 그림(introImageUrl). 포스터 필드가 없어 그림이 없거나 못 불러오면 카드를 숨긴다.
                // 그림은 자르지 않고 통째로, 남는 양옆은 같은 그림을 흐리게 깐다(#1195, 사용자 결정 2026-12-03 "E+B"). 생성 그림은 16:9(ai image_size 1536x864)
                <button type="button" className="sh-intro" onClick={() => onStory('INTRO')}>
                  <img className="sh-intro-blur" src={theme.introImageUrl!} alt="" aria-hidden="true" />
                  <img className="sh-intro-img" src={theme.introImageUrl!} alt="" onError={() => setIntroBroken(theme.introImageUrl)} />
                  <span className="sh-intro-go">
                    <span aria-hidden="true" className="sh-intro-play">▶</span>
                    {theme.introVideoUrl ? '시작 영상 보기' : '시작 이야기 보기'}
                  </span>
                </button>
              )}
              <section className="sh-clues" aria-label="모은 단서">
                <p className="sh-clues-head">
                  <b>모은 단서 {clueCount(theme)}/{theme.days.length}</b>
                  {theme.candidates.length > 0 && <span>남은 후보 {left.length}명</span>}
                </p>
                {/* 요일 칸(#1110 v3, 섬 아래 요일 칩을 합침): 단서가 열린 날은 돋보기 칸(누르면 단서 화면), 아니면 "?" 칸.
                    지금 새로 시작·이어서 할 수 있는 날의 "?" 칸은 그 요일 문제를 연다(예전 요일 칩, #487 42행) */}
                <ol className="sh-clue-row" aria-label="이번 주 진행" data-tour="home-days">
                  {theme.days.map((d) => {
                    const st = chipState(d, today)
                    const action = ready && !closed ? dayAction(theme, d) : null
                    const can = action === 'START' || action === 'RESUME'
                    const name = DAY_LABELS[d.day]
                    const small = st === 'today' ? '오늘' : st === 'doing' ? '푸는 중' : name
                    return (
                      <li key={d.day} data-state={st} aria-label={`${name}요일 ${chipNote(st, until)}`}>
                        {d.clue && !closed ? (
                          <button type="button" className="sh-clue" data-got onClick={onClues} aria-label={`${name}요일 단서 보기`}>
                            <ClueIcon />
                            <small>{name}</small>
                          </button>
                        ) : d.clue ? (
                          <span className="sh-clue" data-got>
                            <ClueIcon />
                            <small>{name}</small>
                          </span>
                        ) : can ? (
                          <button type="button" className="sh-clue" data-open data-doing={st === 'doing' || undefined}
                            aria-label={`${name}요일 문제 ${action === 'RESUME' ? '이어서 풀기' : '풀기'}`} onClick={() => open(d.missionId, 'THEME_DAY')}>
                            <span aria-hidden="true" className="sh-clue-q">?</span>
                            <small>{small}</small>
                          </button>
                        ) : (
                          <span className="sh-clue" data-lock>
                            <span aria-hidden="true" className="sh-clue-q">?</span>
                            <small>{small}</small>
                          </span>
                        )}
                      </li>
                    )
                  })}
                </ol>
                {/* 단서 문장·개근 줄 오른쪽 옆에 "아직 안 푼 문제"(#1195, 사용자 결정 2026-12-03). 좁은 화면은 아래로 쌓음 */}
                <div className="sh-clue-foot">
                  <div className="sh-clue-texts">
                    {latestClue && <p className="sh-clue-latest">{latestClue}</p>}
                    <p className="sh-clue-bonus">
                      {theme.completed
                        ? <>이번 주 개근했어요! <b>{theme.days.length}일</b> 모두 그날 끝냈어요.</>
                        : <>이번 주 개근 <b>{onTimeCount(theme)}/{theme.days.length}일</b>{STREAK_BONUS ? <> · {theme.days.length}일 다 채우면 <b>+{STREAK_BONUS}</b></> : null}</>}
                    </p>
                  </div>
                  {ready && missed.length > 0 && !theme.review.open && (
                    // 시안 Home behind "아직 안 푼 문제 1개 · 화요일". 둘 이상이면 가장 앞 요일부터 열고, 다른 요일은 위 요일 칩으로 고른다.
                    // 되돌아보기가 열린 날(토요일·프리미엄 일요일)은 뭉치 말풍선과 같은 말이라 빼고 요일 칸 "?"로 연다(#1110 v2 6)
                    <button type="button" className="sh-missed" onClick={() => open(missed[0].missionId, 'THEME_DAY')}>
                      <b>
                        아직 안 푼 문제 {missed.length}개 · {dayList(missed)}
                      </b>
                      <span>
                        {until} 풀 수 있어요{missed.length > 1 && ` · ${DAY_LABELS[missed[0].day]}요일부터`} →
                      </span>
                    </button>
                  )}
                </div>
              </section>
            </>
          ) : themeQuery.isPending ? null /* 불러오는 동안 "테마 없음"을 잠깐 보이지 않게(점검 2026-11-15) */ : (
            <>
              <h1 className="sh-title">이번 주 테마를 준비하고 있어요</h1>
              <p className="sh-cta-note">
                <span>테마가 열리면 여기에서 오늘 문제를 풀 수 있어요.</span>
                <span>그동안 내 공책에서 지난 기록을 볼 수 있어요.</span>
              </p>
              <button type="button" className="sh-cta" onClick={onJournal}>
                내 공책 보기
              </button>
              {/* 테마가 없는 학년도 미션 고르기로 갈 수 있게(실서버 E2E 2026-11-16 발견: 버튼이 테마 있을 때만 있었음) */}
              <div className="sh-links">
                <button type="button" onClick={onMissions}>
                  더 풀어 보기(미션 고르기) →
                </button>
              </div>
            </>
          )}
        </div>
        <div className="sh-scene-col">
          <HomeScene t={t} companion={companion} worn={worn} lines={lines(theme, t.place, missed, today, until)} onRoom={onRoom}
            points={points.data ? points.data.balance : null} onPoints={onPoints} />
          {/* 큰 단추 묶음은 섬 바로 밑(#1195, 사용자 결정 2026-12-03). 둘러보기 표시: 오늘 문제 큰 버튼이 없으면(다 풀었음·주말·정답 고르기 등) 대체 대사 */}
          {theme && (
            <div className="sh-actions" ref={actionsRef} data-tour={!homeQuery.isPending && !(ready && today && today.attemptStatus !== 'COMPLETED') ? 'home-no-today' : undefined}>
              {ready && today && today.attemptStatus !== 'COMPLETED' ? (
                <div className="sh-cta-row">
                  <button type="button" className="sh-cta" onClick={() => open(today.missionId, 'THEME_DAY')}
                    data-tour={today.attemptStatus === 'IN_PROGRESS' ? 'home-resume' : 'home-today'}>
                    {today.attemptStatus === 'IN_PROGRESS' ? '이어서 풀기' : '오늘 단서 찾기'}
                    <span aria-hidden="true" className="sh-cta-play">
                      ▶
                    </span>
                  </button>
                  <div className="sh-note-row">
                    <p className="sh-cta-note">
                      <span>
                        {DAY_LABELS[today.day]}요일 · {todayTitle} · <b>오늘 안에 풀면 +5 포인트</b>
                      </span>
                    </p>
                    {links()}
                  </div>
                </div>
              ) : stage === 'READY' ? (
                // 금요일 문제까지 마쳐 단서를 다 모았으면 정답 고르기(시안 Home pick)
                <div className="sh-cta-row">
                  <button type="button" className="sh-cta" onClick={onPick}>
                    정답 고르러 가기
                    <span aria-hidden="true" className="sh-cta-play">
                      ▶
                    </span>
                  </button>
                  <div className="sh-note-row">
                    <p className="sh-cta-note">
                      {/* 다 모았을 때만 "모두"(한 요일을 건너뛰면 5장 중 4장, #715) */}
                      <span>단서 {clueCount(theme)}장을 {clueCount(theme) >= theme.days.length ? '모두 ' : ''}모았어요</span>
                      <b>정답은 한 주에 한 번 골라요</b>
                    </p>
                    {links()}
                  </div>
                </div>
              ) : theme.review.open ? (
                <div className="sh-cta-row">
                  <button type="button" className="sh-cta" onClick={onReview}>
                    주말 되돌아보기
                    <span aria-hidden="true" className="sh-cta-play">
                      ▶
                    </span>
                  </button>
                  {/* 한 줄 작은 글(#1110 v2 6): 안 푼 날은 뭉치 말풍선·요일 칸이 이미 알려 준다 */}
                  <div className="sh-note-row">
                    <p className="sh-cta-note">안 푼 문제는 지금 풀고, 푼 문제는 다시 풀 수 있어요</p>
                    {links()}
                  </div>
                </div>
              ) : theme.ending === 'ENDED' && theme.outro && !themeClosed(theme) ? (
                // 시안 Home ended: "이야기의 끝 다시 보기"
                <div className="sh-cta-row">
                  <button type="button" className="sh-cta" onClick={() => onStory('OUTRO')}>
                    이야기의 끝 다시 보기
                    <span aria-hidden="true" className="sh-cta-play">
                      ▶
                    </span>
                  </button>
                  <div className="sh-note-row">
                    <p className="sh-cta-note">
                      {theme.answer && <b>정답은 {theme.answer}{wasWord(theme.answer)}요!</b>}
                      <span>내 공책에서 이번 주 기록을 볼 수 있어요.</span>
                    </p>
                    {links()}
                  </div>
                </div>
              ) : themeClosed(theme) ? (
                // 시안 Home 일요일 상태: 주황 버튼 "이번 주 기록 보기" → 주말 되돌아보기 닫힘 화면(시안 Review sun, 기록·이야기의 끝 다시 보기)
                <div className="sh-cta-row">
                  <button type="button" className="sh-cta" onClick={onReview}>
                    이번 주 기록 보기
                    <span aria-hidden="true" className="sh-cta-play">
                      ▶
                    </span>
                  </button>
                  <div className="sh-note-row">
                    <p className="sh-cta-note">
                      <b>이번 주 테마가 끝났어요.</b>
                      <span>다음 테마는 월요일에 열려요.</span>
                    </p>
                    {links()}
                  </div>
                </div>
              ) : missed.length > 0 ? (
                // 오늘 문제는 풀었지만 지난 요일이 남음("모두 풀었어요"라고 하지 않게, #487 확인 표에서 찾음)
                <div className="sh-note-row">
                  <p className="sh-cta-note">
                    <b>오늘 문제를 풀었어요.</b>
                    <span>안 푼 문제는 {until} 풀 수 있어요.</span>
                  </p>
                  {links()}
                </div>
              ) : today?.day === 'FRI' ? (
                // 금요일 뒤에는 새 문제가 없다(토요일은 되돌아보기, #487 확인 표에서 찾음)
                <div className="sh-note-row">
                  <p className="sh-cta-note">
                    <b>이번 주 문제를 모두 풀었어요.</b>
                    <span>토요일에는 푼 문제를 다시 풀어 볼 수 있어요.</span>
                  </p>
                  {links()}
                </div>
              ) : (
                // 오늘 문제를 다 푼 날(#1110 polish opt_home): 크림 완료 묶음 + 흰 보조 단추 "더 풀어 보기"(노랑 주 단추 없음).
                // 단서 문구는 오늘 단서가 실제로 열렸을 때만. 무료 학생의 추가 문제 403 → 프리미엄 안내(#487)는 미션 고르기 쪽 그대로
                <div className="sh-done" role="group" aria-label="오늘 문제 끝">
                  <p className="sh-done-title"><span aria-hidden="true" className="sh-done-check">✓</span>{today?.clue ? '오늘 문제 끝! 단서를 하나 찾았어.' : '오늘 문제 끝!'}</p>
                  <p className="sh-done-note">다음 요일에 새 문제가 열려.</p>
                  <button type="button" className="sh-done-more" onClick={onMissions}>
                    더 풀어 보기<span aria-hidden="true"> →</span>
                  </button>
                  {links(false)}
                </div>
              )}
              {/* 모은 단서는 위 단서 칸, 내 포인트는 섬 왼쪽 위 칩(#1110 v3, 같은 정보는 한 번만) */}
              {/* 평일에만: 토요일·프리미엄 일요일은 큰 버튼이 되돌아보기, 무료 일요일은 다시 풀 수 없음(#487 45행) */}
              {stage === 'RETRY' && !theme.review.open && !closed && (
                <p className="sh-cta-note">
                  <span>정답 고르기는 아쉬웠어요.</span>
                  <b>토요일에 금요일 문제를 다시 풀면 이야기의 끝을 볼 수 있어요.</b>
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </main>
  )
}

/** 단서 칸 돋보기(#1110 v3 시안 home_F). 글자(요일)가 이름이라 그림은 숨긴다 */
function ClueIcon() {
  return (
    <svg width="30" height="30" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true" focusable="false">
      <circle cx="13" cy="13" r="8" fill="var(--st-sky)" />
      <path d="M19 19l8 8" />
    </svg>
  )
}
