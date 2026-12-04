import { useCallback, useContext, useEffect, useRef } from 'react'
import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import { X } from 'lucide-react'
import { Link, useLocation } from 'react-router'
import { AuthContext, useSession } from '../auth/sessionContext.ts'
import { roleStart } from '../../domain/navigation.ts'
import { ApiError } from '../../data/apiClient.ts'
import { isDemo } from '../../data/classroom/useClassroom.ts'
import type { Mission } from '../../domain/classroom.ts'

/**
 * technical: 오류 코드·확인 번호(개발·문의용)를 "문제 자세히 보기"로 접어 보일지(#1093). 기본은 관리자 화면(관리자 로그인 또는 /admin)에서만 보임(#1243:
 * 학부모 화면 중 technical={false}를 빠뜨린 곳에서 영어 코드가 보이던 것을 기본값으로 막음). 학생·학부모 화면은 코드·확인 번호를 숨기고
 * 한글 설명(detail)을 바로 보여 주고, 한글 설명이 없으면 상태에 맞춘 쉬운 안내 한 줄을 보여 준다.
 */
/** 코드를 숨긴 화면에서 한글 제목·설명이 없어 「요청을 처리하지 못했습니다」만 보일 때 덧붙일 쉬운 안내(#1243). 404·연결 끊김은 아래에서 따로 안내한다 */
function plainHint(status: number | undefined): string | null {
  // 404는 아래에서 따로 안내, 409는 '이미 있음·한도·충돌' 등 뜻이 여러 가지라 틀린 말이 될 수 있어 덧붙이지 않는다
  if (!status || status === 404 || status === 409) return null
  if (status === 401) return '로그인이 끝났어요. 다시 로그인해 주세요.'
  if (status === 403) return '이 기능은 지금 계정으로 쓸 수 없어요.'
  if (status === 429) return '요청이 많아요. 잠시 뒤 다시 해 주세요.'
  if (status >= 500) return '서버에 잠깐 문제가 생겼어요. 잠시 뒤 다시 해 주세요.'
  if (status >= 400) return '입력한 내용을 다시 확인해 주세요.'
  return null
}

export function ErrorNotice({ error, retry, technical }: { error: unknown; retry?: () => void; technical?: boolean }) {
  const auth = useContext(AuthContext)
  const showTechnical = technical ?? (auth?.session?.role === 'ADMIN' || window.location.pathname.startsWith('/admin'))
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // 관리자 화면(#917): 처리 중에도 초점은 단추에 남으므로, 새 오류 글이 보이는 영역 밖이면 보이게 스크롤한다(이미 보이면 움직이지 않음). 초점은 옮기지 않는다.
    const el = box.current
    if (error && el?.closest('.admin-shell, .admin-login-page')) el.scrollIntoView({ block: 'nearest' })
  }, [error])
  if (!error) return null
  const message = error instanceof Error && /[가-힣]/.test(error.message) ? error.message : '요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.'
  const problem = error instanceof ApiError ? error.problem : null
  return (
    <div ref={box} className="ux-error" role="alert" data-query-state="FAILED">
      <strong>{problem?.title && /[가-힣]/.test(problem.title) ? problem.title : message}</strong>
      {problem?.status === 404 && (
        <p>
            요청한 기능 또는 기록을 찾지 못했습니다. 화면으로 돌아가 다시 확인해 주세요.
        </p>
      )}
      {error instanceof TypeError && (
        <p>연결이 원활하지 않습니다. 잠시 후 다시 시도해 주세요.</p>
      )}
      {showTechnical
        ? (problem?.code || problem?.detail || error instanceof Error) && <details className="error-details"><summary>문제 자세히 보기</summary>
          {problem?.detail && <p>{problem.detail}</p>}
          <small>{problem?.code ?? (error instanceof Error ? error.message : '')}{problem?.traceId ? ` · 확인 번호 ${problem.traceId}` : ''}</small>
        </details>
        : problem?.detail && /[가-힣]/.test(problem.detail) ? <p>{problem.detail}</p> : !(problem?.title && /[가-힣]/.test(problem.title)) && plainHint(problem?.status) && <p>{plainHint(problem?.status)}</p>}
      {problem?.missingFields?.length ? (
        <ul aria-label="게시 누락 항목">
          {problem.missingFields.map((field) => (
            <li key={field}>{field}</li>
          ))}
        </ul>
      ) : null}
      {retry && (!problem || (problem.retryable ?? problem.status >= 500)) && (
        <button type="button" className="cj-secondary" onClick={retry}>
          다시 시도
        </button>
      )}
    </div>
  )
}
export function Modal({
  title,
  children,
  onClose,
  scrollIndicator = false,
}: {
  title: string
  children: ReactNode
  onClose: () => void
  scrollIndicator?: boolean
}) {
  const panel = useRef<HTMLElement>(null),
    close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  }, [onClose])
  useEffect(() => {
    const old = document.activeElement as HTMLElement | null
    const blocked: { el: HTMLElement; inert: boolean }[] = []
    let branch = panel.current?.parentElement
    while (branch?.parentElement && branch.parentElement !== document.body) {
      for (const sibling of branch.parentElement.children)
        if (sibling !== branch && sibling instanceof HTMLElement) {
          blocked.push({ el: sibling, inert: sibling.inert })
          sibling.inert = true
        }
      branch = branch.parentElement
    }
    const oldOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const initialFocus = panel.current?.querySelector<HTMLElement>('[data-dialog-initial-focus]') ?? panel.current?.querySelector<HTMLButtonElement>('button')
    initialFocus?.focus({ preventScroll: true })
    panel.current?.scrollIntoView({ block: 'nearest' })
    const keydown = (e: KeyboardEvent) => {
      // Nested evidence dialogs own Escape and focus until they close.
      if (panel.current?.querySelector('[role="dialog"][aria-modal="true"]')) return
      if (e.key === 'Escape') close.current()
      if (e.key !== 'Tab') return
      const elements = [
        ...(panel.current?.querySelectorAll<HTMLElement>('a[href],button,input,textarea,select,summary,[tabindex]:not([tabindex="-1"])') ??
          []),
      ].filter((el) => !el.hasAttribute('disabled') && el.getClientRects().length)
      const first = elements[0],
        last = elements.at(-1)
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last?.focus()
      }
      if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first?.focus()
      }
    }
    document.addEventListener('keydown', keydown)
    return () => {
      document.removeEventListener('keydown', keydown)
      blocked.forEach(({ el, inert }) => {
        el.inert = inert
      })
      document.body.style.overflow = oldOverflow
      if (old?.isConnected) old.focus({ preventScroll: true })
    }
  }, [])
  return (
    <div className="cj-modal-layer">
      <section ref={panel} className={scrollIndicator ? 'cj-modal cj-modal-inner-scroll' : 'cj-modal'} role="dialog" aria-modal="true" aria-label={title}>
        <header className="cj-modal-head">
          <h2>{title}</h2>
          <button type="button" className="cj-close" onClick={onClose} aria-label="창 닫기">
            <X />
          </button>
        </header>
        {scrollIndicator ? <ModalScrollBody title={title}>{children}</ModalScrollBody> : <div className="cj-modal-body">{children}</div>}
      </section>
    </div>
  )
}
function ModalScrollBody({ title, children }: { title: string; children: ReactNode }) {
  const body = useRef<HTMLDivElement>(null)
  const marker = useRef<HTMLSpanElement>(null)
  const drag = useRef<{ y: number; top: number; scale: number } | null>(null)
  const idle = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(idle.current), [])

  function showPosition() {
    const area = body.current
    const thumb = marker.current
    if (!area || !thumb) return
    const { clientHeight, scrollHeight, scrollTop } = area
    if (scrollHeight <= clientHeight || clientHeight <= 8) return
    const track = clientHeight - 8
    const height = Math.min(track, Math.max(24, track * clientHeight / scrollHeight))
    const progress = Math.max(0, Math.min(1, scrollTop / (scrollHeight - clientHeight)))
    thumb.style.height = height + 'px'
    thumb.style.transform = 'translateY(' + (track - height) * progress + 'px)'
    thumb.dataset.visible = 'true'
    clearTimeout(idle.current)
    if (!drag.current) idle.current = setTimeout(() => { delete thumb.dataset.visible }, 700)
  }

  function startDrag(event: ReactPointerEvent<HTMLSpanElement>) {
    const area = body.current
    if (!area || event.button !== 0) return
    const travel = area.clientHeight - 8 - event.currentTarget.offsetHeight
    if (travel <= 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { y: event.clientY, top: area.scrollTop, scale: (area.scrollHeight - area.clientHeight) / travel }
    showPosition()
  }

  return <div className="cj-modal-scroll-frame">
    <div ref={body} className="cj-modal-body" role="region" aria-label={title + ' 내용'} tabIndex={0} onScroll={showPosition}>{children}</div>
    <span ref={marker} className="cj-modal-scroll-marker" aria-hidden="true"
      onPointerDown={startDrag}
      onPointerMove={event => {
        if (!drag.current || !body.current) return
        const { y, top, scale } = drag.current
        body.current.scrollTop = top + (event.clientY - y) * scale
      }}
      onLostPointerCapture={() => {
        drag.current = null
        showPosition()
      }} />
  </div>
}
export function Brand({ linked = true }: { linked?: boolean }) {
  const { session } = useSession()
  const location = useLocation()
  const scope = new URLSearchParams()
  if (session?.role === 'PARENT' && location.pathname.startsWith('/parent/')) {
    const current = new URLSearchParams(location.search)
    for (const key of ['childId', 'from', 'to']) { const value = current.get(key); if (value) scope.set(key, value) }
  }
  const home = session ? roleStart(session.role) + (scope.size ? '?' + scope : '') : '/'
  if (linked) return <Link className="app-brand" to={home} aria-label="사고뭉치 홈">
    <img src="/brand-idea-transparent.png" alt="사고뭉치 · 생각을 잇는 배움" />
  </Link>
  return (
    <span className="app-brand" role="img" aria-label="사고뭉치 · 생각을 잇는 배움">
      <img src="/brand-idea-transparent.png" alt="" aria-hidden="true" />
    </span>
  )
}
export function ActivityPaper({ mission, text = '' }: { mission: Mission; text?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    let alive = true
    const image = new Image()
    function draw() {
      if (!alive || !ref.current) return
      const ctx = ref.current.getContext('2d')
      if (!ctx) return
      ctx.clearRect(0, 0, 1000, 540)
      ctx.fillStyle = '#fffef9'
      ctx.fillRect(0, 0, 1000, 540)
      ctx.strokeStyle = '#e7ece5'
      ctx.lineWidth = 1
      for (let y = 100; y < 540; y += 39) {
        ctx.beginPath()
        ctx.moveTo(30, y)
        ctx.lineTo(970, y)
        ctx.stroke()
      }
      ctx.fillStyle = '#738477'
      ctx.font = '400 23px "Noto Sans KR",sans-serif'
      ctx.fillText(`${mission.subject} / ${mission.title}`, 38, 47)
      if (image.complete && image.naturalWidth) {
        const x =
          mission.scene === 'science' || mission.scene === 'korean' ? image.naturalWidth * 0.5 : 0
        const y =
          mission.scene === 'english' || mission.scene === 'korean' ? image.naturalHeight * 0.44 : 0
        ctx.drawImage(
          image,
          x,
          y,
          image.naturalWidth * 0.5,
          image.naturalHeight * 0.43,
          37,
          105,
          448,
          330,
        )
      }
      ctx.font = '400 38px "Gaegu","Malgun Gothic",sans-serif'
      ctx.fillStyle = '#4f7f9d'
      const value = text || '여기에 내 생각을 남겨 보세요.'
      let line = '',
        y = 151
      for (const ch of value) {
        if (ch === '\n' || ctx.measureText(line + ch).width > 426) {
          ctx.fillText(line, 535, y)
          y += 54
          line = ch === '\n' ? '' : ch
          if (y > 475) {
            line = '…'
            break
          }
        } else line += ch
      }
      ctx.fillText(line, 535, Math.min(480, y))
    }
    image.onload = draw
    if (isDemo) image.src = '/demo/atlas.jpg'
    draw()
    void document.fonts.ready.then(draw)
    return () => {
      alive = false
    }
  }, [mission, text])
  return (
    <canvas
      ref={ref}
      className="cj-art"
      width={1000}
      height={540}
      role="img"
      aria-label={`${mission.title} 활동지. 답변 원문은 그림 아래에도 표시됩니다.`}
    />
  )
}
/** 메모 그림 한 획. erase면 지우개 획(그린 것을 지움) */
export type MemoStroke = { color: string; erase: boolean; points: { x: number; y: number }[] }
const MEMO_INK = '#4487af'
/**
 * 그림 메모(저장하지 않음). 속성을 주지 않으면 예전 모양 그대로(파란 펜, "마지막 획 지우기", 안내 글).
 * 학생 생각 메모 쪽지(#1110 help)는 선 목록을 밖에 두고(strokes, 탭을 바꾸거나 쪽지를 닫아도 남게) 펜 색·지우개를 고르며
 * 도구 단추는 쪽지 쪽에서 그린다(tools=false). 밖에서 선 목록을 바꾸면 redraw 값을 바꿔 다시 그리게 한다.
 */
export function MemoCanvas({ strokes, color = MEMO_INK, erase = false, redraw = 0, tools = true }: {
  strokes?: { current: MemoStroke[] }
  color?: string
  erase?: boolean
  redraw?: number
  tools?: boolean
} = {}) {
  const ref = useRef<HTMLCanvasElement>(null),
    own = useRef<MemoStroke[]>([]),
    active = useRef(false)
  const lines = strokes ?? own
  // 펜 색·지우개는 새 획을 시작할 때 읽는다(렌더 중 ref를 건드리지 않게 effect에서 넣음)
  const pen = useRef({ color, erase })
  useEffect(() => { pen.current = { color, erase } }, [color, erase])
  // 캔버스·선 목록(ref)만 쓴다. 선 목록이 바뀔 때만 새 함수
  const paint = useCallback(() => {
    const c = ref.current
    if (!c) return
    const r = c.getBoundingClientRect()
    c.width = Math.round(r.width * 2)
    c.height = Math.round(r.height * 2)
    const ctx = c.getContext('2d')!
    ctx.clearRect(0, 0, c.width, c.height)
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    for (const s of lines.current) {
      ctx.globalCompositeOperation = s.erase ? 'destination-out' : 'source-over'
      ctx.strokeStyle = s.color
      ctx.lineWidth = s.erase ? 28 : 5
      ctx.beginPath()
      s.points.forEach((p, i) => (i ? ctx.lineTo(p.x * c.width, p.y * c.height) : ctx.moveTo(p.x * c.width, p.y * c.height)))
      ctx.stroke()
    }
    ctx.globalCompositeOperation = 'source-over'
  }, [lines])
  useEffect(() => {
    const c = ref.current!
    const p = (e: PointerEvent) => {
      const r = c.getBoundingClientRect()
      return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }
    }
    const down = (e: PointerEvent) => {
      c.setPointerCapture(e.pointerId)
      active.current = true
      lines.current.push({ color: pen.current.color, erase: pen.current.erase, points: [p(e)] })
      e.preventDefault()
    }
    const move = (e: PointerEvent) => {
      if (!active.current) return
      lines.current.at(-1)!.points.push(p(e))
      paint()
    }
    const up = () => {
      active.current = false
    }
    c.addEventListener('pointerdown', down)
    c.addEventListener('pointermove', move)
    c.addEventListener('pointerup', up)
    c.addEventListener('pointercancel', up)
    const observer = new ResizeObserver(() => paint())
    observer.observe(c)
    return () => {
      observer.disconnect()
      c.removeEventListener('pointerdown', down)
      c.removeEventListener('pointermove', move)
      c.removeEventListener('pointerup', up)
      c.removeEventListener('pointercancel', up)
    }
  }, [lines, paint])
  // 밖에서 선 목록을 바꾸면(하나 지우기·다 지우기) 다시 그린다
  useEffect(() => { paint() }, [redraw, paint])
  return (
    <div className="ux-memo-drawing">
      <canvas
        ref={ref}
        aria-label="그림 연습"
      />
      {tools && (
        <>
          <button
            type="button"
            className="cj-secondary"
            onClick={() => {
              lines.current.pop()
              ref.current?.dispatchEvent(new Event('pointerup'))
              paint()
            }}
          >
            마지막 획 지우기
          </button>
          <small>그림은 이 화면을 나가면 사라져요.</small>
        </>
      )}
    </div>
  )
}
