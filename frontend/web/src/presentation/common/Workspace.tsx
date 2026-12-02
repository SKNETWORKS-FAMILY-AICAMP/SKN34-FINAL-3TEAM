import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowUp } from 'lucide-react'
// 메뉴 이동 때는 자녀·기간 같은 쿼리만 이어가고, 화면 안에서 연 리포트(reportId)는 버린다.
// 남기면 메뉴를 눌러도 같은 리포트 상세가 다시 열려 목록으로 못 돌아간다.
function menuSearch(search: string, parent = false) {
  if (parent) return parentMenuSearch(search)
  const next = new URLSearchParams(search)
  next.delete('reportId')
  const value = next.toString()
  return value ? '?' + value : ''
}
function ServiceLinks({ role, onNavigate }: { role?: string; onNavigate?: () => void }) {
  const location = useLocation()
  if (!role) return null
  const root = '/' + role.toLowerCase()
  return <nav aria-label="이용 지원" data-parent-tour={role === 'PARENT' ? 'support-links' : undefined} className="ws-actions" style={{ marginBottom: 20, flexWrap: 'wrap', gap: 16 }}>
    {role === 'PARENT' && <Link to="/" target="_blank" rel="noopener">서비스 소개</Link>}
    {[['help', '도움말'], ['support', '문의·오류 신고'], ['notices', '공지']].map(([path, label]) => <Link key={path} to={root + '/' + path + menuSearch(location.search, role === 'PARENT')} onClick={onNavigate} aria-current={location.pathname === root + '/' + path ? 'page' : undefined}>{label}</Link>)}
    {isDemo && <Link to="/review" onClick={onNavigate}>개발 점검표</Link>}
  </nav>
}
import type { ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { useAuthentication, isDemo } from '../../data/classroom/useClassroom.ts'
import { AuthContext, useSession } from '../auth/sessionContext.ts'
import { NotificationBell } from './NotificationBell.tsx'
import { Brand, ErrorNotice, Modal } from '../shared/ClassroomParts.tsx'
import { QueryStateNotice } from './QueryStateNotice.tsx'
import type { Metric } from '../../domain/classroom.ts'
import type { Evidence } from '../../domain/parent.ts'
import { metricText } from '../../domain/parent.ts'
import { metricSourceLabel, parentMenuSearch } from './parentDisplay.ts'
import { formatKoreanDateTime } from './dateTime.ts'
import '../classroom.css'
import './workspace.css'
import './workspace-parent.css'
export function Workspace({
  title,
  nav,
  children,
  actions,
  variant,
  fullScreen = false,
  aside,
}: {
  title: string
  /** short·icon이 있으면 학부모 폰 크기에서 하단 바에 표시 */
  nav: { path: string; label: string; short?: string; icon?: ReactNode }[]
  children: ReactNode
  actions?: ReactNode
  /** parent: 왼쪽 메뉴 + 본문 배치(학부모 대시보드 시안). 관리자는 기존 위쪽 메뉴 배치. */
  variant?: 'parent'
  fullScreen?: boolean
  /** 왼쪽 메뉴 아래에 붙는 보조 정보(학부모: 이용권) */
  aside?: ReactNode
}) {
  const { session, setSession, expired, setExpired } = useSession(),
    auth = useAuthentication(),
    navigate = useNavigate(),
    location = useLocation(),
    cache = useQueryClient()
  const [scenario, setScenario] = useState('normal')
  const [menuOpen, setMenuOpen] = useState(false)
  const topbar = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    // 메뉴 이동은 새 화면 맨 위에서 시작한다. 명시적 앵커 이동은 보존한다.
    if (variant === 'parent' && !location.hash) window.scrollTo({ top: 0, behavior: 'instant' })
  }, [variant, fullScreen, location.pathname, location.hash])
  useLayoutEffect(() => {
    const element = topbar.current
    if (variant !== 'parent' || !element) return
    const update = () => element.parentElement?.style.setProperty('--parent-topbar-height', `${element.getBoundingClientRect().height}px`)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => observer.disconnect()
  }, [variant, fullScreen])
  async function leave() {
    try {
      await auth.logout.mutateAsync()
    } finally {
      setSession(null)
      setExpired(false)
      cache.clear()
      navigate('/login', { replace: true })
    }
  }
  const logout = session && (
    <button
      className="cj-secondary ws-logout"
      onClick={() => {
        void leave().catch(() => {})
      }}
    >
      로그아웃
    </button>
  )
  const demo = isDemo && (
    <div className="ws-demo">
      <span>{import.meta.env.VITE_PAYMENT_TEST === 'true' ? '결제 테스트 모드 · 학습 데이터는 가상 · 결제는 토스 테스트 API 사용' : '개발 목업 · 가상 데이터만 사용 · 실제 서버·AI 호출 없음'}</span>
      <label>
        상태 시연{' '}
        <select
          aria-label="상태 시연"
          value={scenario}
          onChange={(e) => {
            setScenario(e.target.value)
            window.dispatchEvent(
              new CustomEvent('sagomungchi:workspace-scenario', { detail: e.target.value }),
            )
            void cache.invalidateQueries({ queryKey: ['parent'] })
            void cache.invalidateQueries({ queryKey: ['admin'] })
          }}
        >
          {[
            ['normal', '정상'],
            ['payment-confirming', '결제 승인 확인 중'],
            ['payment-renewal-failed', '구독 갱신 실패·유예'],
            ['payment-refund-failed', '환불 처리 실패'],
            ['no-children', '자녀 없음'],
            ['empty', '기록 없음'],
            ['small', '표본 부족'],
            ['query-fail', '조회 실패'],
            ['clarification', '대화 범위 확인'],
            ['verification-error', '대조 실패 오류'],
            ['verification-fallback', '대조 실패·규칙 응답'],
            ['analysis-fail', '대화 처리 실패'],
            ['analysis-slow', '대화 처리 지연'],
            ['analysis-rating', '분석 답변 평가'],
            ['scope-change', '응답 범위 변경'],
            ['report-running', '리포트 생성 중'],
            ['report-failed', '리포트 생성 실패'],
            ['explanation-missing', '주간 리포트 설명 미포함'],
            ['deleted-evidence', '삭제된 근거'],
            ['gone-evidence', '근거 410'],
            ['unlinked', '연결 안 된 자녀'],
            ['retry-fail', '작업 재처리 실패'],
            ['publish-missing', '게시 필수 누락'],
            ['forbidden', '권한 거부 403'],
          ].map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </label>
    </div>
  )
  function navigateFromMenu() {
    setMenuOpen(false)
    if (menuOpen && variant === 'parent') requestAnimationFrame(() => document.getElementById('parent-main')?.focus())
  }
  const menu = (
    <nav className="ws-nav" aria-label={`${title} 메뉴`}>
      {nav.map((n) => (
        <Link
          key={n.path}
          data-parent-tour={variant === 'parent' ? `menu-${n.path.replace('/parent/', '')}` : undefined}
          to={n.path + menuSearch(location.search, variant === 'parent')}
          aria-current={location.pathname === n.path ? 'page' : undefined}
          onClick={navigateFromMenu}
        >
          {n.label}
        </Link>
      ))}
    </nav>
  )
  const footer = (
    <footer className="ws-footer">
      {isDemo ? '개발 목업 · 학습 기록과 결제는 가상 데이터입니다.' : '사고뭉치 · 아이의 생각이 쌓이는 곳'}
    </footer>
  )
  const expiredModal = expired && session && (
    <Modal title="다시 로그인해 주세요." onClose={() => {}}>
      <p>인증 갱신에 실패해 조회·변경을 중단했습니다. 저장된 기록은 유지됩니다.</p>
      <button
        className="cj-primary"
        onClick={() => {
          void leave().catch(() => {})
        }}
      >
        로그인 화면으로
      </button>
    </Modal>
  )
  if (variant === 'parent' && fullScreen) {
    return <div id="class-journal">
      <div className="ws-shell ws-parent ws-parent-fullscreen">
        <main className="ws-fullscreen-main" id="parent-main" tabIndex={-1}>{children}</main>
        {expiredModal}
      </div>
    </div>
  }

  if (variant === 'parent')
    return (
      <div id="class-journal">
        <div className="ws-shell ws-parent">
          <a className="parent-skip" href="#parent-main">본문으로 건너뛰기</a>
          <div className="ws-parent-topbar" ref={topbar}>
            <div className="ws-topbar-card">
            <header className="ws-header">
              <div className="ws-top-brand"><Brand /></div>
              <div className="ws-header-actions">{actions}</div>
              <NotificationBell />
              {logout}
              <button className="cj-secondary ws-menu-toggle" aria-label="학부모 메뉴 열기" aria-expanded={menuOpen} onClick={() => setMenuOpen(true)}>메뉴</button>
            </header>
            </div>
          </div>
          <aside className="ws-side">
            {menu}
            <section className="ws-support"><h2>이용 지원</h2><ServiceLinks role={session?.role} /></section>
            {aside}
          </aside>
          <div className="ws-body">
            <main className="ws-main" id="parent-main" tabIndex={-1}>{children}</main>
            {footer}
          </div>
          {nav.some(n => n.short) && <nav className="ws-bottom-nav" aria-label="학부모 하단 메뉴">
            {nav.filter(n => n.short).map(n => (
              <Link key={n.path} data-parent-tour={`menu-${n.path.replace('/parent/', '')}`} to={n.path + menuSearch(location.search, true)} aria-label={n.label} aria-current={location.pathname === n.path ? 'page' : undefined}>
                {n.icon}<span>{n.short}</span>
              </Link>
            ))}
          </nav>}
          {expiredModal}
          {menuOpen && <Modal title="학부모 메뉴" onClose={() => setMenuOpen(false)}><div className="ws-parent-menu">{menu}<div className="ws-menu-actions" onClick={event => { if ((event.target as Element).closest('button')) setMenuOpen(false) }}>{logout}</div><ServiceLinks role={session?.role} onNavigate={navigateFromMenu} /></div></Modal>}
          <ParentScrollTop />
        </div>
      </div>
    )
  return (
    <div id="class-journal">
      <div className="ws-shell">
        <header className="ws-header">
          {session?.role !== 'STUDENT' && <Brand />}
          <span>{title}</span>
          <div className="ws-header-actions">
            {actions}
            {logout}
            <NotificationBell />
          </div>
        </header>
        {demo}
        {menu}
        <main className="ws-main"><ServiceLinks role={session?.role} />{children}</main>
        {footer}
        {expiredModal}
      </div>
    </div>
  )
}
function ParentScrollTop() {
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const update = () => setVisible(window.scrollY > 280)
    update()
    window.addEventListener('scroll', update, { passive: true })
    return () => window.removeEventListener('scroll', update)
  }, [])
  if (!visible) return null
  return <button type="button" className="parent-scroll-top" aria-label="맨 위로 이동" title="맨 위로" onClick={() => {
    document.getElementById('parent-main')?.focus({ preventScroll: true })
    window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
  }}><ArrowUp size={22} aria-hidden="true" /></button>
}

export function QueryFeedback({
  query,
}: {
  query: { isPending: boolean; error: unknown; refetch: () => unknown }
}) {
  const auth = useContext(AuthContext)
  return (
    <>
      {query.isPending && <p role="status">불러오고 있습니다.</p>}
      <ErrorNotice
        technical={auth?.session?.role === 'PARENT' ? false : undefined}
        error={query.error}
        retry={() => {
          void query.refetch()
        }}
      />
    </>
  )
}
export function MetricCards({ metrics, highlighted }: { metrics: Metric[]; highlighted?: number[] }) {
  return (
    <div className="ws-metrics">
      {metrics.map((m, i) => (
        <article className={highlighted ? 'ws-card report-highlight-target' : 'ws-card'} key={i}
          data-answer-highlight={highlighted?.includes(i) ? 'true' : undefined} tabIndex={highlighted ? -1 : undefined}>
          {highlighted?.includes(i) && <span className="report-highlight-label">선택한 답변의 근거</span>}
          <h3>{m.label}</h3>
          <strong className="ws-number">{metricText(m)}</strong>
          <QueryStateNotice state={m.state} />
          <p>
            {m.period.from} ~ {m.period.to}
          </p>
          <details>
            <summary>계산 근거</summary>
            <p>
              분자 {m.numerator} · 분모 {m.denominator}
            </p>
            <p>{m.formula}</p>
            <p>출처: {metricSourceLabel(m.sourceType)}</p>
          </details>
        </article>
      ))}
    </div>
  )
}
export function EvidenceItems({ items }: { items: Evidence[] }) {
  return (
    <div className="ws-stack">
      {!items.length && <p>연결된 근거가 없습니다.</p>}
      {items.map((e, i) => (
        <article className="ws-card" key={i}>
          <strong>{e.missionTitle ?? '관련 미션'}</strong>
          <p>
            {e.kind === 'REFLECTION' ? '돌아보기' : `답변 ${e.answerVersion ?? '확인 전'}`} · {e.submittedAt ? formatKoreanDateTime(e.submittedAt) : '시점 정보 없음'}
          </p>
          {e.available ? (
            <blockquote>{e.quote ?? '인용 정보 없음'}</blockquote>
          ) : (
            <p role="status">이용 불가 · 삭제된 근거입니다. 다른 기록으로 대체하지 않습니다.</p>
          )}
        </article>
      ))}
    </div>
  )
}
