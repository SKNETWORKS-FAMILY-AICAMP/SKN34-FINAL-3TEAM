import { useLayoutEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link, Navigate, useLocation, useNavigate } from 'react-router'
import { EntitlementName } from './parent/EntitlementSummary.tsx'
import { useSession } from './auth/sessionContext.ts'
import './student/pinpad.css'
import { roleStart } from '../domain/navigation.ts'
import { gradeLabel } from '../domain/grade.ts'
import { StudentWorld } from './student/world/StudentWorld.tsx'
import type { StudentPage } from './student/world/StudentWorld.tsx'
import { StudentHome } from './student/world/StudentHome.tsx'
import { StudentMissions } from './student/world/StudentMissions.tsx'
import { ThinkingActivitiesPage } from './student/world/ThinkingActivities.tsx'
import { isThinkingType } from '../domain/studentLook.ts'
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Check,
  Lightbulb,
  LogOut,
  MessagesSquare,
  NotebookPen,
  Play,
  Shapes,
} from 'lucide-react'
import {
  useAuthentication,
  useChildren,
  useLearningActions,
  useMissions,
  useMission,
  useRecords,
  usePublicRecord,
  displayPeriods,
  isDemo,
  setDemoScenario,
  useMockInvalidation,
} from '../data/classroom/useClassroom.ts'
import { inputLabels, shortRange, thinkingLabels } from '../domain/classroom.ts'
import type { Child, DemoScenario, Period, PublicAttempt } from '../domain/classroom.ts'
import { ActivityPaper, Brand, ErrorNotice, Modal } from './shared/ClassroomParts.tsx'
import { ApiError } from '../data/apiClient.ts'
import { MissionGuide } from './student/world/MissionGuide.tsx'
import { useBigScreenZoom } from './student/world/bigScreen.ts'
import { ThemeClues } from './student/world/ThemeClues.tsx'
import { AnswerPick } from './student/world/AnswerPick.tsx'
import { ThemeStory } from './student/world/ThemeStory.tsx'
import { ThemeReview } from './student/world/ThemeReview.tsx'
import { TodayScene } from './student/world/TodayScene.tsx'
import { StudentCommunity } from './student/world/StudentCommunity.tsx'
import { StudentSettings } from './student/world/StudentSettings.tsx'
import { StudentRoom } from './student/world/StudentRoom.tsx'
import { StudentAlbum, StudentEpisode } from './student/world/StudentAlbum.tsx'
import { StudentPoints } from './student/world/StudentPoints.tsx'
import { StudentCustomize } from './student/world/Customize.tsx'
import { isCustomizeTab } from './student/world/lookShop.ts'
import { StudentFriends } from './student/world/StudentFriends.tsx'
import { StudentHelp } from './student/world/StudentHelp.tsx'
import { StudentJournal, StudentJournalEntry } from './student/world/StudentJournal.tsx'
import { endingDue, THEME_DAYS } from '../domain/retention.ts'
import type { AttemptContext } from '../domain/retention.ts'
import { useFetchWeeklyTheme, useWeeklyTheme } from '../data/retention/queries.ts'
import { StudentWorkPage } from './student/StudentWorkPage.tsx'
import './classroom.css'
import { QueryStateNotice } from './common/QueryStateNotice.tsx'
import { ParentUnlock } from './auth/ParentUnlock.tsx'
import { ParentIdLogin } from './auth/ParentPasswordForms.tsx'

const { recentPeriod, previousWeek } = displayPeriods
type Page = 'home' | 'room' | 'album' | 'journal' | 'missions' | 'report' | 'analysis' | 'activities' | 'community' | 'points' | 'settings' | 'customize' | 'friends' | 'help' | 'support' | 'notices' | 'notifications' | 'theme/intro' | 'theme/clues' | 'theme/pick' | 'theme/ending' | 'theme/review'
export function ClassroomApp() {
  const auth = useAuthentication(),
    { session, setSession, selected, setSelected, expired, setExpired, scenario, setScenario } =
      useSession(),
    navigate = useNavigate(),
    location = useLocation()
  useMockInvalidation()
  // 학생 화면은 1440×900보다 큰 창에서 틀 전체를 비율대로 키운다(#1195, 27인치 모니터)
  const appRef = useRef<HTMLDivElement>(null)
  useBigScreenZoom(appRef, session?.role === 'STUDENT')
  const page = (location.pathname.split('/')[2] ?? 'journal') as Page
  const work = location.pathname.startsWith('/student/attempts/')
    ? location.pathname.split('/')[3]
    : null
  const studentPage: StudentPage = ([
    'home', 'room', 'album', 'missions', 'activities', 'community', 'points', 'settings',
    'customize', 'friends', 'help', 'support', 'notices', 'notifications', 'theme',
  ] as const).find((p) => p === page) ?? 'journal'
  // 주간 테마 화면 /student/theme/intro|clues|pick|ending|review|scene/{day} (user-flow #589 2026-11-14 URL, #440·#487, 오늘 장면 #807)
  const themeView = (['intro', 'clues', 'pick', 'ending', 'review', 'scene'] as const).find((v) => v === location.pathname.split('/')[3]) ?? 'clues'
  const sceneDay = THEME_DAYS.find((d) => d === location.pathname.split('/')[4])
  // 꾸미기 탭 /student/customize?tab=theme|friend|wear|furniture (#648 기준안)
  const customizeTab = new URLSearchParams(location.search).get('tab')
  // 추억 앨범 회차 상세 /student/album/:themeId/:weekStart (P27, #561)
  const [, , , episodeTheme, episodeWeek] = location.pathname.split('/').map((s) => { try { return decodeURIComponent(s) } catch { return s } })
  const episode = studentPage === 'album' && episodeTheme && episodeWeek ? { themeId: episodeTheme, weekStart: episodeWeek } : null
  const typeFilter = new URLSearchParams(location.search).get('type')
  const communityMission = new URLSearchParams(location.search).get('mission')
  const setPage = (page: Page) => navigate(`/${session?.role.toLowerCase() ?? 'parent'}/${page}`)
  const setWork = (id: string | null) =>
    navigate(id ? `/student/attempts/${encodeURIComponent(id)}` : '/student/journal')
  const [detail, setDetail] = useState<PublicAttempt | null>(null)
  const [period, setPeriod] = useState<Period>(recentPeriod)
  // 그 주 처음 '오늘 문제 풀기'를 누르면 시작 이야기를 먼저 보고 그 문제로 이어간다(user-flow 사용자 결정 2026-11-13·14)
  const [introThen, setIntroThen] = useState<{ missionId: string; context: AttemptContext } | null>(null)
  const [instructions, setInstructions] = useState<{ id: string; context?: AttemptContext } | null>(null)
  // 미션 안내는 주소 없이 여는 화면이라, 연 뒤 기록 항목이 바뀌면(뒤로·앞으로 가기, 다른 화면 이동) 닫는다(#1179 DEF-10).
  // 연 순간이 아니라 열린 뒤 처음 그린 기록 항목을 기준으로 삼아, 이동과 함께 여는 경우(시작 이야기 → 문제)도 닫히지 않는다
  const instructionsAt = useRef<string | null>(null)
  useLayoutEffect(() => {
    if (!instructions) instructionsAt.current = null
    else if (instructionsAt.current == null) instructionsAt.current = location.key
    else if (instructionsAt.current !== location.key) setInstructions(null)
  }, [instructions, location.key])
  const [email, setEmail] = useState(isDemo ? 'parent@example.test' : ''),
    [password, setPassword] = useState(isDemo ? 'demo-only' : '')
  const [subject, setSubject] = useState('all'),
    [message, setMessage] = useState(''),
    [showPlan, setShowPlan] = useState(false)
  const [evidenceId, setEvidenceId] = useState<string | null>(null)
  const children = useChildren(session?.role === 'PARENT'),
    child =
      session?.role === 'STUDENT'
        ? session.child
        : (children.data?.find((c) => c.id === selected) ?? children.data?.[0])
  const missions = useMissions(session?.role === 'STUDENT' ? child : undefined)
  const fetchWeeklyTheme = useFetchWeeklyTheme(session?.role === 'STUDENT' ? child?.id : undefined)
  // 테마 문제를 열 때 그 미션의 요일을 찾아 오늘 장면으로 보낸다(#807)
  const weeklyTheme = useWeeklyTheme(session?.role === 'STUDENT' ? child?.id : undefined)
  const records = useRecords(child, session?.role === 'STUDENT' ? 'STUDENT' : 'PARENT', period)
  const sourceRecord = usePublicRecord(session?.role === 'PARENT' ? child : undefined, evidenceId, period)
  const learning = useLearningActions()
  async function login() {
    try {
      const next = await auth.login.mutateAsync({ email, password })
      setSession(next)
      setPassword('')
      navigate(roleStart(next.role), { replace: true })
      setSelected('')
    } catch {
      setPassword('')
    }
  }
  // 학생 → 학부모 화면 전환은 학부모 로그인을 다시 거친다 (FN-ACC-05). 학생 세션으로 학부모 화면을 열지 않는다.
  async function leave() {
    try {
      await auth.logout.mutateAsync()
    } catch {
      if (session?.role === 'STUDENT') return // Keep the student session and show the mutation error.
      /* 세션은 항상 정리, 시연 데이터로 대체하지 않는다. */
    }
    setSession(null)
    setExpired(false)
    navigate('/login', { replace: true })
    setDetail(null)
    setPassword(isDemo ? 'demo-only' : '')
  }
  async function enter(c: Child) {
    try {
      setSession(await auth.enter.mutateAsync(c))
      navigate('/student/home')
      setDetail(null)
    } catch {
      /* mutation 오류를 화면에 표시 */
    }
  }
  /**
   * 테마 문제를 연다(user-flow 3.2, #807): 미션 안내 대신 그 요일 오늘 장면 `/student/theme/scene/{day}`.
   * 오늘 장면이 시도를 시작·이어 하고 대화가 없거나 이미 답을 쓴 시도면 바로 답변 작성으로 넘긴다.
   * 주간 테마에서 요일을 못 찾으면(응답 전·실패) 맥락을 붙인 미션 안내(푸는 중이면 learning이 그 시도를 돌려줌, #882)
   */
  function openTheme(missionId: string, context: AttemptContext) {
    const day = weeklyTheme.data?.days.find((d) => d.missionId === missionId)?.day
    if (day) return navigate(`/student/theme/scene/${day}`)
    openMission(missionId, context)
  }
  /** 안내와 시도 생성에 같은 맥락을 보내 주간 테마 게시 버전을 이어서 사용한다. */
  function openMission(id: string, context?: AttemptContext) {
    learning.start.reset()
    setInstructions({ id, context })
  }
  async function start(mission: import('../domain/classroom.ts').Mission) {
    if (!child) return
    try {
      const a = await learning.start.mutateAsync({ mission, child, context: instructions?.context })
      setWork(a.attemptId)
      setInstructions(null)
    } catch {
      /* 시작 실패를 시작 전/빈 화면으로 숨기지 않는다. */
    }
  }
  const rows = records.data?.filter((a) => subject === 'all' || a.mission.subject === subject) ?? []
  const subjects = [
    ...new Set((missions.data ?? records.data?.map((a) => a.mission) ?? []).map((m) => m.subject)),
  ]
  const menu: { page: Page; label: string; icon: typeof NotebookPen }[] =
    session?.role === 'STUDENT'
      ? [
          { page: 'home', label: '학습 홈', icon: BookOpen },
          { page: 'journal', label: '내 공책', icon: NotebookPen },
          { page: 'missions', label: '미션', icon: Shapes },
        ]
      : [
          { page: 'journal', label: '아이의 공책', icon: NotebookPen },
          { page: 'report', label: '주간 리포트', icon: BookOpen },
          { page: 'analysis', label: '기록에 물어보기', icon: MessagesSquare },
        ]
  const switchChild = (id: string) => {
    setSelected(id)
    setDetail(null)
    setEvidenceId(null)
    setSubject('all')
    setMessage('')
  }
  return (
    <div id="class-journal">
      {isDemo && <div className="ux-preview">
        <span>
          {import.meta.env.VITE_PAYMENT_TEST === 'true' ? '결제 테스트 모드 · 학습 데이터는 가상 · 토스 테스트 결제 연동' : 'MSW 목업 모드 · 실제 API 요청을 가로채는 가상 응답 · 운영 서버 호출 없음'}
        </span>
        {isDemo && (
          <label>
            상태 시연
            <select
              aria-label="상태 시연"
              value={scenario}
              onChange={(e) => {
                const s = e.target.value as DemoScenario
                setScenario(s)
                setDemoScenario(s)
              }}
            >
              {[
                ['normal', '정상 흐름'],
                ['draft-fail', '초안 저장 실패'],
                ['draft-conflict', '초안 충돌'],
                ['submit-fail', '답변 저장 실패'],
                ['submit-inappropriate', '답변 표현 차단'],
                ['ai-fail', '피드백 처리 실패'],
                ['ai-fail-final', '피드백 처리 실패(다시 요청 불가)'],
                ['held', '판정 보류'],
                ['bank', '질문 은행'],
                ['report-fail', '리포트 생성 실패'],
                ['correct', '정답'],
                ['partial', '부분 정답'],
                ['rethink', '다시 생각'],
                ['running', 'RUNNING 응답 후 재조회'],
                ['feedback-slow', '피드백 40초 지연'],
                ['finish-unmet', '마무리 조건 미충족'],
                ['home-empty', '홈 기록 없음'],
                ['home-processing', '홈 처리 중'],
                ['home-small', '홈 표본 부족'],
                ['home-fail', '홈 조회 실패'],
                ['input-fixtures', '6종 입력 시험 문항'],
                ['token-expired', '토큰 만료·갱신'],
                ['refresh-fail', '갱신 실패·재로그인'],
              ].map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        )}
        {isDemo && session?.role === 'STUDENT' && <MockThemeState />}
        <small>화면 동작 확인용 개발 시연</small>
      </div>}
      <div ref={appRef} className={session?.role === 'STUDENT' ? 'cj-app cj-app-student' : 'cj-app'}>
        {expired && session && (
          <Modal title="다시 로그인해 주세요." onClose={() => {}}>
            <p>
              인증 갱신에 실패하여 기록 조회·변경을 중단했습니다. 저장된 답변과 초안은 유지됩니다.
            </p>
            <p>아직 저장하지 못한 입력이 있다면 이 화면을 나가기 전에 별도로 보관해 주세요.</p>
            <button
              className="cj-primary"
              type="button"
              onClick={() => {
                void leave()
              }}
            >
              로그인 화면으로
            </button>
          </Modal>
        )}
        {!session ? (
          <main className="ux-login">
            <div className="ux-login-intro">
              <Brand />
              <h1>
                내 생각을 남기고,
                <br />
                공책에서 다시 만나요.
              </h1>
              <p>
                학생 별도 계정 없이, 보호자가 등록한 기기에서 PIN으로<br />
                들어오거나 학부모 로그인 후 자녀를 골라 시작합니다.
              </p>
              <button
                type="button"
                className="cj-secondary"
                onClick={() => navigate('/student/login')}
              >
                자녀 기기로 시작하기 (PIN)
              </button>
              <span className="cj-tag">초등 3~6학년</span>
              <p className="ux-help">
                {isDemo
                  ? '화면 시연용 계정입니다. 실제 이메일·아동 개인정보를 입력하지 마세요.'
                  : 'Google 계정이나 아이디로 로그인하고 자녀를 등록해 주세요.'}
              </p>
            </div>
            <div className="ux-login-forms">
            <ParentUnlock onUnlocked={(next) => {
              setSession(next)
              setSelected('')
              navigate(roleStart(next.role), { replace: true })
            }} />
            {!isDemo ? (
              <section className="ux-login-form">
                <h2>학부모 로그인</h2>
                <a className="cj-primary" href="/api/v1/auth/google/authorize">Google 계정으로 계속하기</a>
                <ParentIdLogin />
                <nav className="ux-login-links" aria-label="로그인 도움 메뉴">
                  <Link to="/login-help">로그인 도움말</Link>
                  <Link to="/signup">아이디로 가입</Link>
                </nav>
                <p>처음 로그인하면 이용 동의와 자녀 등록을 진행합니다.</p>
                {new URLSearchParams(location.search).has('oauthError') &&
                  <p role="alert">{new URLSearchParams(location.search).get('oauthError') === 'CANCELLED'
                    ? 'Google 로그인을 취소했습니다.' : 'Google 로그인을 완료하지 못했습니다. 다시 시도해 주세요.'}</p>}
              </section>
            ) : <form
              className="ux-login-form"
              onSubmit={(e) => {
                e.preventDefault()
                void login()
              }}
            >
              <h2>학부모 로그인</h2>
              <label className="cj-field">
                이메일
                <input
                  aria-label="이메일"
                  type="email"
                  autoComplete={isDemo ? 'off' : 'username'}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </label>
              <label className="cj-field">
                비밀번호
                <input
                  aria-label="비밀번호"
                  type="password"
                  autoComplete={isDemo ? 'off' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </label>
              <button className="cj-primary" type="submit" disabled={auth.login.isPending}>
                {auth.login.isPending ? '확인 중' : isDemo ? '시연 계정으로 로그인' : '로그인'}
                <ArrowRight />
              </button>
              <ErrorNotice error={auth.login.error} />
              <nav className="ux-login-links" aria-label="로그인 도움 메뉴">
                  <Link to="/login-help">로그인 도움말</Link>
                </nav>
              <button type="button" className="cj-secondary ux-login-signup" onClick={() => navigate('/signup')}>
                처음이신가요? 이용 등록
              </button>
            </form>}
            </div>
          </main>
        ) : session.role === 'ADMIN' ? (
          <main className="cj-sheet">
            <h1>관리자 운영 화면</h1>
            <p>
              현재 작업은 학생·학부모 UX 범위입니다. 운영 권한이나 학생 원문 접근을 임의로 부여하지
              않습니다.
            </p>
            <button
              className="cj-secondary"
              type="button"
              onClick={() => {
                void leave()
              }}
            >
              로그아웃
            </button>
          </main>
        ) : session.role === 'STUDENT' && child ? (
          <StudentWorld
            child={child}
            page={work || instructions ? null : studentPage}
            focus={!!work || !!instructions || (studentPage === 'theme' && (themeView === 'intro' || themeView === 'ending' || themeView === 'scene'))}
            onNavigate={(p) => {
              setPage(p === 'theme' ? 'home' : p)
              setDetail(null)
            }}
          >
            <ErrorNotice error={auth.logout.error} />
            {work ? (
              <StudentWorkPage
                key={work}
                attemptId={work}
                onBack={() => {
                  setWork(null)
                  setPage('journal')
                }}
                onHome={() => setPage('home')}
                onCompleted={() => {
                  // 토요일(프리미엄 일요일) 금요일 문제 다시 풀기를 마무리해 엔딩이 되면 공책 대신 그 자리에서 이야기의 끝
                  // (user-flow 3.2 RV → ENDING, #440). 테마를 못 받으면 예전처럼 공책
                  void fetchWeeklyTheme()
                    .then((theme) => !!theme && endingDue(theme), () => false)
                    .then((due) => setPage(due ? 'theme/ending' : 'journal'))
                }}
              />
            ) : instructions ? (
              // 학생 미션 안내는 작은 창 대신 학생 틀 안 전체 화면(시안 MissionGuide, #648)
              <MissionGuide
                key={instructions.id + ':' + (instructions.context ?? '')}
                id={instructions.id}
                context={instructions.context}
                child={child}
                backLabel={studentPage === 'missions' ? '미션 고르기' : studentPage === 'home' ? '홈' : '돌아가기'}
                onClose={() => {
                  const opened = instructions.id
                  setInstructions(null)
                  // 닫으면 그 미션을 연 버튼으로 초점을 돌려준다(예전 안내 창처럼, #640)
                  requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-open-mission="${CSS.escape(opened)}"]`)?.focus())
                }}
                onStart={start}
                pending={learning.start.isPending}
                error={learning.start.error}
              />
            ) : studentPage === 'theme' && themeView === 'pick' ? (
              <AnswerPick child={child} onHome={() => setPage('home')} onEnding={() => setPage('theme/ending')}
                onJournal={() => setPage('journal')} onStartTheme={openTheme} />
            ) : studentPage === 'theme' && themeView === 'scene' && sceneDay ? (
              // 오늘 장면(#807): 마지막 대사·대화 없음·이미 쓴 시도는 답변 작성으로(주소 바꿔치기, 뒤로 가기가 장면으로 오지 않게)
              <TodayScene key={sceneDay} child={child} day={sceneDay} onHome={() => setPage('home')}
                onProblem={(id) => navigate(`/student/attempts/${encodeURIComponent(id)}`, { replace: true })} />
            ) : studentPage === 'theme' && (themeView === 'intro' || themeView === 'ending') ? (
              <ThemeStory key={themeView} child={child} kind={themeView === 'ending' ? 'OUTRO' : 'INTRO'}
                onHome={() => {
                  // 시작 이야기를 '오늘 문제 풀기'에서 열었으면 그 문제로 이어간다(테마 문제는 오늘 장면, #807)
                  setPage('home')
                  if (themeView === 'intro' && introThen) openTheme(introThen.missionId, introThen.context)
                  setIntroThen(null)
                }}
                onAlbum={() => setPage('album')} onCommunity={() => setPage('community')} />
            ) : studentPage === 'theme' && themeView === 'review' ? (
              <ThemeReview child={child} onJournal={() => setPage('journal')} onEnding={() => setPage('theme/ending')}
                onHome={() => setPage('home')} onStartTheme={openTheme} />
            ) : studentPage === 'theme' ? (
              <ThemeClues child={child} onHome={() => setPage('home')} onPick={() => setPage('theme/pick')} onAttempt={setWork} />
            ) : studentPage === 'help' || studentPage === 'support' || studentPage === 'notices' || studentPage === 'notifications' ? (
              // 학생 도움말·문의·공지·알림도 학생 틀 안에서(#648)
              <StudentHelp page={studentPage === 'support' && location.pathname.split('/')[3] === 'results' ? 'results' : studentPage} />
            ) : studentPage === 'settings' ? (
              // 공개 설정·내 포인트·로그아웃은 설정 한 곳(#583). 포인트 내역은 "내 포인트 보기"(/student/points, #648)
              <StudentSettings
                key={child.id}
                child={child}
                onPoints={() => setPage('points')}
                leaving={auth.logout.isPending}
                onLogout={() => {
                  void leave()
                }}
              />
            ) : studentPage === 'points' ? (
              <StudentPoints key={child.id} child={child} onSettings={() => setPage('settings')} onCustomize={() => navigate('/student/customize')} />
            ) : studentPage === 'customize' ? (
              <StudentCustomize
                child={child}
                tab={isCustomizeTab(customizeTab) ? customizeTab : 'theme'}
                onTab={(tab) => navigate(`/student/customize?tab=${tab}`, { replace: true })}
                onBack={() => setPage('room')}
              />
            ) : studentPage === 'friends' ? (
              <StudentFriends child={child} />
            ) : studentPage === 'community' ? (
              // ?mission=: 미션 완료 화면 "같은 미션 친구 생각 보기"로 그 미션을 골라 연다(#807)
              <StudentCommunity key={`${child.id}:${communityMission ?? ''}`} child={child} initialMission={communityMission} onSettings={() => setPage('settings')} />
            ) : studentPage === 'room' ? (
              <StudentRoom
                key={child.id}
                child={child}
                onTheme={() => setPage('home')}
                onAlbum={() => setPage('album')}
                onCustomize={(tab) => navigate(tab ? `/student/customize?tab=${tab}` : '/student/customize')}
                onFriends={() => setPage('friends')}
                onStory={() => setPage('theme/intro')}
                onJournal={() => setPage('journal')}
                onCommunity={() => setPage('community')}
              />
            ) : studentPage === 'album' && episode ? (
              <StudentEpisode
                key={`${child.id}:${episode.themeId}:${episode.weekStart}`}
                child={child}
                themeId={episode.themeId}
                weekStart={episode.weekStart}
                onBack={() => setPage('album')}
                onRoom={() => setPage('room')}
                onAttempt={setWork}
              />
            ) : studentPage === 'album' ? (
              <StudentAlbum
                key={child.id}
                child={child}
                onRoom={() => setPage('room')}
                onOpen={(e) => navigate(`/student/album/${encodeURIComponent(e.themeId)}/${encodeURIComponent(e.weekStart)}`)}
              />
            ) : studentPage === 'activities' ? (
              <ThinkingActivitiesPage key={child.id} child={child} onMissions={() => setPage('missions')} />
            ) : studentPage === 'home' ? (
              <StudentHome
                child={child}
                onStartTheme={openTheme}
                onJournal={() => setPage('journal')}
                onRoom={() => setPage('room')}
                onMissions={() => navigate('/student/missions')}
                onPoints={() => setPage('friends')}
                onClues={() => setPage('theme/clues')}
                onPick={() => setPage('theme/pick')}
                onStory={(kind, replace) => navigate(`/student/theme/${kind === 'OUTRO' ? 'ending' : 'intro'}`, { replace })}
                onIntroThen={(missionId, context) => {
                  setIntroThen({ missionId, context })
                  setPage('theme/intro')
                }}
                onReview={() => setPage('theme/review')}
              />
            ) : studentPage === 'missions' ? (
              <StudentMissions
                child={child}
                type={isThinkingType(typeFilter) ? typeFilter : null}
                onType={(t) => navigate(t ? `/student/missions?type=${t}` : '/student/missions')}
                onOpen={(m) => openMission(m.id, 'EXTRA')}
              />
            ) : detail ? (
              <StudentJournalEntry key={detail.attemptId} record={detail} child={child} onBack={() => setDetail(null)} onWork={(id) => { setDetail(null); setWork(id) }}
                onScene={(day) => { setDetail(null); navigate(`/student/theme/scene/${day}`) }} />
            ) : (
              <StudentJournal key={child.id} child={child} onDetail={setDetail} onContinue={setWork} onMissions={() => setPage('missions')} />
            )}
          </StudentWorld>
        ) : (
          <>
            <header className="cj-top">
              <div className="cj-top-left">
                <button
                  type="button"
                  className="cj-brand"
                  onClick={() => {
                    setPage('journal')
                    setDetail(null)
                  }}
                >
                  <Brand linked={false} />
                </button>
                {session.role === 'PARENT' ? (
                  <select
                    className="ux-child-select"
                    aria-label="자녀 선택"
                    value={child?.id ?? ''}
                    onChange={(e) => switchChild(e.target.value)}
                  >
                    {children.data?.map((c) => (
                      <option value={c.id} key={c.id}>
                        {c.nickname} · {gradeLabel(c.grade)}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="cj-top-context">{child?.nickname}의 학습 공간</span>
                )}
              </div>
              <div className="cj-top-right">
                {menu.map((m) => (
                  <button
                    type="button"
                    key={m.page}
                    className="cj-plain"
                    aria-pressed={page === m.page && !detail}
                    onClick={() => {
                      setPage(m.page)
                      setDetail(null)
                    }}
                  >
                    <m.icon />
                    <span>{m.label}</span>
                  </button>
                ))}
                <button
                  type="button"
                  className="cj-plain"
                  aria-label="로그아웃"
                  onClick={() => {
                    void leave()
                  }}
                >
                  <LogOut />
                </button>
              </div>
            </header>
            <div className="cj-shell">
              <main className="cj-main">
                <ErrorNotice
                  error={children.error}
                  retry={() => {
                    void children.refetch()
                  }}
                />
                {children.isPending && session.role === 'PARENT' && (
                  <div role="status" className="cj-empty">
                    연결된 자녀를 확인하는 중입니다.
                  </div>
                )}
                {session.role === 'PARENT' && children.data?.length === 0 && (
                  <div className="cj-empty">
                    등록된 자녀가 없습니다. 자녀 등록은 별명·학년·출생연도·법정대리인 동의가
                    필요하며 최대 3명입니다.
                  </div>
                )}
                {message && (
                  <div className="ux-help" role="status">
                    {message}
                  </div>
                )}
                {child && detail ? (
                  <RecordDetail record={detail} child={child} onClose={() => setDetail(null)} />
                ) : child && session.role === 'PARENT' && (page === 'report' || page === 'analysis') ? (
                  <Navigate to={'/parent/' + page + '?' + new URLSearchParams({ childId: child.id })} replace />
                ) : (
                  <>
                    <div className="cj-feedbar">
                      <h1>
                        {page === 'missions' ? <Shapes /> : <NotebookPen />}
                        {page === 'missions'
                          ? '미션'
                          : session.role === 'STUDENT'
                            ? '내 공책'
                            : '아이의 공책'}
                      </h1>
                      <div className="cj-filters">
                        <select
                          aria-label="과목 필터"
                          value={subject}
                          onChange={(e) => setSubject(e.target.value)}
                        >
                          <option value="all">모든 과목</option>
                          {subjects.map((s) => (
                            <option key={s}>{s}</option>
                          ))}
                        </select>
                        {page !== 'missions' && (
                          <select
                            aria-label="공책 기간"
                            value={period.from}
                            onChange={(e) =>
                              setPeriod(
                                e.target.value === recentPeriod.from ? recentPeriod : previousWeek,
                              )
                            }
                          >
                            <option value={recentPeriod.from}>
                              최근 7일 · {shortRange(recentPeriod)}
                            </option>
                            <option value={previousWeek.from}>
                              지난주 · {shortRange(previousWeek)}
                            </option>
                          </select>
                        )}
                      </div>
                    </div>
                    <div className="cj-feed">
                      {session.role === 'PARENT' && child && (
                        <div className="ux-parent-entry">
                          <span>
                            <strong>{child.nickname}</strong> · {gradeLabel(child.grade)} ·{' '}
                            <EntitlementName childId={child.id} />
                          </span>
                          <button
                            type="button"
                            className="cj-primary"
                            disabled={auth.enter.isPending}
                            onClick={() => {
                              void enter(child)
                            }}
                          >
                            <Play />이 자녀로 학습 시작
                          </button>
                          <ErrorNotice error={auth.enter.error} />
                        </div>
                      )}
                      {page === 'missions' ? (
                        <>
                          {missions.isPending && (
                            <div className="cj-empty" role="status">
                              공개 미션을 읽는 중입니다.
                            </div>
                          )}
                          <ErrorNotice
                            error={missions.error}
                            retry={() => {
                              void missions.refetch()
                            }}
                          />
                          {missions.data
                            ?.filter((m) => subject === 'all' || m.subject === subject)
                            .map((m) => (
                              <article className="cj-post cj-activity" key={m.id}>
                                <div className="cj-thumb">
                                  <ActivityPaper mission={m} />
                                </div>
                                <div>
                                  <span className="cj-badge">
                                    {m.subject} · {thinkingLabels[m.thinkingType]} ·{' '}
                                    {inputLabels[m.inputType]}
                                  </span>
                                  <h2>{m.title}</h2>
                                  <p className="ux-mission-position">
                                    활동 {m.position} / {m.total} ·{' '}
                                    {m.status === 'COMPLETED'
                                      ? '완료'
                                      : m.status === 'IN_PROGRESS'
                                        ? '진행 중'
                                        : '시작 전'}
                                  </p>
                                  <p>{m.question}</p>
                                  <button
                                    type="button"
                                    className="cj-primary"
                                    onClick={() => openMission(m.id)}
                                  >
                                    미션 열기 <ArrowRight />
                                  </button>
                                </div>
                              </article>
                            ))}
                        </>
                      ) : (
                        <>
                          {records.isPending && (
                            <QueryStateNotice state="PROCESSING">
                              기록을 읽는 중입니다.
                            </QueryStateNotice>
                          )}
                          <ErrorNotice
                            error={records.error}
                            retry={() => {
                              void records.refetch()
                            }}
                          />
                          {records.isSuccess && rows.length === 0 && (
                            <QueryStateNotice state="NO_RECORD">
                              이 기간·과목에 제출한 답변이 없습니다.
                              {session.role === 'STUDENT' && (
                                <button
                                  type="button"
                                  className="cj-primary"
                                  onClick={() => setPage('missions')}
                                >
                                  첫 미션 고르기
                                </button>
                              )}
                            </QueryStateNotice>
                          )}
                          {rows.map((r) => (
                            <RecordCard
                              key={r.attemptId}
                              record={r}
                              child={child!}
                              onDetail={() => setDetail(r)}
                              onContinue={
                                session.role === 'STUDENT' ? () => setWork(r.attemptId) : undefined
                              }
                            />
                          ))}
                        </>
                      )}
                    </div>
                  </>
                )}
              </main>
              <aside className="cj-rail">
                <div className="cj-rail-avatar">{child?.nickname[0] ?? '나'}</div>
                <div className="cj-rail-title">
                  <h2>{child?.nickname ?? '자녀'}의 공책</h2>
                  <p>
                    {child
                      ? `${gradeLabel(child.grade)} · ${session.role === 'STUDENT' ? '학생' : '학부모'}`
                      : '자녀 선택'}
                  </p>
                </div>
                {session.role === 'STUDENT' && (
                  <button
                    type="button"
                    className="cj-add"
                    onClick={() => {
                      setPage('missions')
                      setDetail(null)
                    }}
                  >
                    <Shapes />
                    미션 고르기
                  </button>
                )}
                <nav className="cj-rail-nav" aria-label="교실 메뉴">
                  {menu.map((m) => (
                    <button
                      type="button"
                      key={m.page}
                      aria-current={page === m.page ? 'page' : undefined}
                      onClick={() => {
                        setPage(m.page)
                        setDetail(null)
                      }}
                    >
                      <m.icon />
                      {m.page === 'home'
                        ? '홈'
                        : m.page === 'analysis'
                          ? '물어보기'
                          : m.page === 'journal'
                            ? '공책'
                            : m.page === 'report'
                              ? '리포트'
                              : '미션'}
                    </button>
                  ))}
                </nav>
                <div className="cj-rail-label">다섯 가지 생각 활동</div>
                <div className="cj-subjects">
                  {Object.values(thinkingLabels).map((t, i) => (
                    <div className="cj-subject" key={t}>
                      <i>{i + 1}</i>
                      {t}
                    </div>
                  ))}
                </div>
                <p className="cj-rail-note">
                  {session.role === 'STUDENT'
                    ? '처음 답과 덧붙인 답은 따로 남아요. 생각 메모는 나만 볼 수 있어요.'
                    : '자녀를 바꾸면 기록·대화·리포트의 대상도 함께 바뀝니다.'}
                </p>
                {child && session.role === 'PARENT' && (
                  <button type="button" className="cj-plain" onClick={() => setShowPlan(true)}>
                    이용권 안내
                  </button>
                )}
              </aside>
            </div>
            <footer className="cj-app-foot">
              <span>
                {child?.nickname} · {period.from}~{period.to} · 관찰 기록이지 사고력 진단이
                아닙니다.
              </span>
              <span>초안·제출·피드백·완료 상태를 구분합니다.</span>
            </footer>
          </>
        )}
        {instructions && child && session?.role !== 'STUDENT' && (
          <MissionInstructions
            id={instructions.id}
            child={child}
            onClose={() => setInstructions(null)}
            onStart={start}
            pending={learning.start.isPending}
            error={learning.start.error}
          />
        )}
        {evidenceId && child && session?.role === 'PARENT' && (
          <Modal title="인용한 학습 원문" onClose={() => setEvidenceId(null)}>
            {sourceRecord.isPending && <p role="status">이 자녀의 원문을 확인합니다.</p>}
            <ErrorNotice
              error={sourceRecord.error}
              retry={() => {
                void sourceRecord.refetch()
              }}
            />
            {sourceRecord.data && (
              <RecordDetail
                record={sourceRecord.data}
                child={child}
                onClose={() => setEvidenceId(null)}
              />
            )}
          </Modal>
        )}
        {showPlan && (
          <Modal title="이용권 안내 · 테스트 범위" onClose={() => setShowPlan(false)}>
            <p>무료: 자녀별 하루 미션 3개, 리포트 수치 제공.</p>
            <p>프리미엄: 자녀별 월 14,900원, 하루 피드백 50회·기록에 물어보기 30회, 전체 리포트.</p>
            <p className="ux-help">
              현재 develop에는 상품·결제 공개 Controller가 아직 없습니다. 이 화면은 정책 안내이며
              결제를 요청하거나 카드 정보를 받지 않습니다. 결제 구현은 토스 테스트 환경만
              대상입니다.
            </p>
          </Modal>
        )}
      </div>
      {isDemo && <div className="cj-announcement" role="status">실제 아동 정보·음성·AI Hub 원본을 사용하지 않는 UX 검증용 예시입니다.</div>}
    </div>
  )
}
function MissionInstructions({
  id,
  child,
  onClose,
  onStart,
  pending,
  error,
}: {
  id: string
  child: Child
  onClose: () => void
  onStart: (m: import('../domain/classroom.ts').Mission) => Promise<void>
  pending: boolean
  error: unknown
}) {
  const query = useMission(id, child),
    m = query.data
  const premiumOnly = error instanceof ApiError && error.problem?.code === 'PREMIUM_REQUIRED'
  return (
    <Modal title={m?.title ?? '미션 안내'} onClose={onClose}>
      {query.isPending && <p role="status">미션을 불러오고 있어요.</p>}
      <ErrorNotice
        error={query.error}
        retry={() => {
          void query.refetch()
        }}
      />
      {m && (
        <>
          <span className="cj-badge">
            초{m.grade} · {inputLabels[m.inputType]}
          </span>
          <ActivityPaper mission={m} />
          <p>{m.question}</p>
          {premiumOnly ? (
            // 무료 학생의 추가 문제(EXTRA) 403 PREMIUM_REQUIRED(#487). 학생은 이용권을 미리 알 수 없어 시작할 때 안내한다.
            // 아이 화면에는 결제 유도 문구를 넣지 않는다(구매 안내는 보호자 화면에서만, #487·FN-DSH-01)
            <div className="st-premium-note" role="status">
              <strong>생각 유형별 더 풀어 보기는 프리미엄에서 열려요.</strong>
              <p>이번 주 테마 문제는 그대로 풀 수 있어요. 홈에서 오늘 문제를 풀어 볼까요?</p>
            </div>
          ) : (
            <ErrorNotice error={error} />
          )}
          <div className="cj-modal-actions">
            {premiumOnly ? (
              <button type="button" className="cj-primary" onClick={onClose}>
                닫기
              </button>
            ) : (
              <button
                type="button"
                className="cj-primary"
                disabled={pending}
                onClick={() => {
                  void onStart(m)
                }}
              >
                미션 시작하기
              </button>
            )}
          </div>
        </>
      )}
    </Modal>
  )
}
function RecordCard({
  record: r,
  child,
  onDetail,
  onContinue,
}: {
  record: PublicAttempt
  child: Child
  onDetail: () => void
  onContinue?: () => void
}) {
  const latest = r.answers.at(-1)
  return (
    <article className="cj-post">
      <header className="cj-post-head">
        <div className="cj-author">
          <span className="cj-avatar">{child.nickname[0]}</span>
          <span>
            {child.nickname}
            <small>
              {latest?.submittedAt.slice(0, 10)} ·{' '}
              {r.status === 'COMPLETED' ? '완료' : r.finishedAt ? '돌아보기 대기' : '진행 중'}
            </small>
          </span>
        </div>
        <button type="button" className="cj-plain" onClick={onDetail} aria-label="전체 과정 보기">
          <ArrowUpRight />
        </button>
      </header>
      <div className="cj-post-context">
        {r.mission.subject} · {r.mission.title}
      </div>
      <button
        type="button"
        className="cj-post-art"
        onClick={onDetail}
        aria-label="작업물 크게 보기"
      >
        <ActivityPaper mission={r.mission} text={latest?.text} />
      </button>
      <p className="cj-caption">{latest?.text}</p>
      <div className="cj-post-tags">
        <span className="cj-tag">{thinkingLabels[r.mission.thinkingType]}</span>
        <span>
          {r.reflection
            ? `돌아보기 · ${r.reflection.text || r.reflection.difficulty}`
            : '아직 돌아보기를 남기지 않았어요.'}
        </span>
      </div>
      <footer className="cj-post-actions">
        <button type="button" className="cj-plain" onClick={onDetail}>
          <MessagesSquare />
          처음 답·질문·추가 답
        </button>
        {onContinue ? (
          <button type="button" className="cj-primary" onClick={onContinue}>
            {r.finishedAt ? '결과 다시 보기' : '이어서 하기'}
          </button>
        ) : (
          <span className="cj-badge">
            <Check />
            기록 보기
          </span>
        )}
      </footer>
      {latest?.feedback.followup && !r.finishedAt && (
        <div className="cj-comment">
          <span className="cj-avatar">?</span>
          <div>
            <strong>
              추가 질문 ·{' '}
              {isDemo
                ? '시연 예시'
                : latest.feedback.followup.source === 'BANK'
                  ? '질문 은행'
                  : 'AI'}
            </strong>
            <p>{latest.feedback.followup.question}</p>
          </div>
        </div>
      )}
    </article>
  )
}
function RecordDetail({
  record,
  child,
  onClose,
}: {
  record: PublicAttempt
  child: Child
  onClose: () => void
}) {
  return (
    <div className="cj-feed">
      <button type="button" className="cj-back" onClick={onClose}>
        <ArrowLeft />
        돌아가기
      </button>
      <article className="cj-sheet">
        <small>
          {child.nickname} · {record.mission.subject} · 학습 당시 초{record.mission.grade}
        </small>
        <h2>{record.mission.title}</h2>
        {record.answers.map((a) => (
          <section className="cj-version" key={a.answerId}>
            <small>
              답변 {a.version} · {a.submittedAt}
            </small>
            <p className="cj-quote">{a.text}</p>
            {a.feedback.followup && (
              <div className="ux-help">
                <Lightbulb />
                {a.feedback.followup.question}
              </div>
            )}
            <small>
              피드백 처리 {a.feedback.status}
              {a.feedback.judgment
                ? ` · ${a.feedback.judgment.result === 'HELD' ? '판정 보류' : '판정 결과 있음'}`
                : ''}
            </small>
          </section>
        ))}
        <h3>돌아보기</h3>
        <p>
          {record.reflection
            ? `${record.reflection.difficulty} · ${record.reflection.text || '별도 문장 없음'}`
            : '아직 작성하지 않았어요.'}
        </p>
        <small>생각 메모는 이 학습 원문 조회에 포함되지 않습니다.</small>
      </article>
    </div>
  )
}

const MOCK_THEME_STATE_KEY = 'sagomungchi:msw-theme-state'
const THEME_STATES: [string, string][] = [
  ['', '실제 날짜'], ['today', '오늘 문제'], ['behind', '안 푼 지난 문제'], ['resume', '이어하기'], ['pick', '정답 고르기'],
  ['ended', '엔딩 뒤'], ['sat', '토요일'], ['sun', '일요일(무료)'], ['none', '테마 없음'],
]
/**
 * 목업 "홈 상태" 바꿔 보기(캔버스 Home 보드 homeState와 같은 8가지 + 프리미엄, #440·#487 "MSW 요일 바꿔 보기").
 * 고르면 그 요일·이번 주 다섯 문제 푼 상태·정답 고르기를 목업에 만들고 화면을 다시 받는다(문제를 직접 풀지 않아도 됨).
 */
function MockThemeState() {
  const cache = useQueryClient()
  const read = () => { try { return JSON.parse(sessionStorage.getItem(MOCK_THEME_STATE_KEY) ?? '{}') as { state?: string; premium?: boolean } } catch { return {} } }
  const [value, setValue] = useState(() => ({ state: read().state ?? '', premium: read().premium ?? false }))
  const apply = (next: { state: string; premium: boolean }) => {
    setValue(next)
    try { sessionStorage.setItem(MOCK_THEME_STATE_KEY, JSON.stringify(next)) } catch { /* 저장소를 못 쓰면 이번 화면만 */ }
    const done = () => { window.removeEventListener('sagomungchi:mock-theme-state-applied', done); void cache.invalidateQueries() }
    window.addEventListener('sagomungchi:mock-theme-state-applied', done)
    window.dispatchEvent(new CustomEvent('sagomungchi:mock-theme-state', { detail: next }))
  }
  return (
    <>
      <label>
        홈 상태
        <select aria-label="목업 홈 상태" value={value.state} onChange={(e) => apply({ ...value, state: e.target.value })}>
          {THEME_STATES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </label>
      <label>
        <input type="checkbox" checked={value.premium} onChange={(e) => apply({ ...value, premium: e.target.checked })} /> 프리미엄
      </label>
    </>
  )
}
