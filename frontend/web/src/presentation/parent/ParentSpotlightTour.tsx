import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocation, useNavigate } from 'react-router'
import { ChevronDown, ChevronLeft, ChevronRight, List, X } from 'lucide-react'
import { spotlightSteps, spotlightSections, nextSectionIndex, sectionStartIndex, type ParentTourSectionId } from './parentSpotlightTour.ts'
import './parent-spotlight-tour.css'

type Rect = { left: number; top: number; right: number; bottom: number; width: number; height: number }
type Layout = { rect: Rect | null; width: number; height: number; fallback: 'open' | 'close' | null }
const replayStorage = 'parent-spotlight:consumed-replays'
const welcomeStorage = 'parent-spotlight:welcome-seen:v1'
// Fixed-position CSS uses the layout viewport, excluding a classic scrollbar.
// innerWidth includes that scrollbar and would scale the SVG hole to the left.
function viewportSize() {
  return { width: document.documentElement.clientWidth, height: document.documentElement.clientHeight }
}
const focusable = 'a[href],button:not(:disabled),input:not(:disabled):not([type="hidden"]),select:not(:disabled),textarea:not(:disabled),summary,[tabindex]:not([tabindex="-1"])'
function visible(el: HTMLElement) {
  return el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden' && !el.closest('[inert]')
}
function targetBounds(el: HTMLElement) {
  const bounds = el.getBoundingClientRect()
  // The unread badge deliberately extends outside its button. Include its
  // rendered bounds rather than adding arbitrary padding around every target.
  const badge = el.querySelector<HTMLElement>('.notification-count')
  if (!badge || !visible(badge)) return bounds
  const badgeBounds = badge.getBoundingClientRect()
  const left = Math.min(bounds.left, badgeBounds.left), top = Math.min(bounds.top, badgeBounds.top)
  return new DOMRect(left, top, Math.max(bounds.right, badgeBounds.right) - left, Math.max(bounds.bottom, badgeBounds.bottom) - top)
}
function clipRect(rect: DOMRect, width: number, height: number): Rect {
  const left = Math.max(0, rect.left), top = Math.max(0, rect.top)
  const right = Math.min(width, rect.right), bottom = Math.min(height, rect.bottom)
  return { left, top, right, bottom, width: Math.max(0, right - left), height: Math.max(0, bottom - top) }
}
function positionCard(rect: Rect | null, width: number, height: number, cardWidth: number, cardHeight: number) {
  const margin = 12, gap = 16
  const clampX = (x: number) => Math.max(margin, Math.min(width - cardWidth - margin, x))
  const clampY = (y: number, h = cardHeight) => Math.max(margin, Math.min(height - h - margin, y))
  if (!rect) return { left: clampX((width - cardWidth) / 2), top: clampY((height - cardHeight) / 2), maxHeight: height - 24 }
  if (rect.right + gap + cardWidth <= width - margin)
    return { left: rect.right + gap, top: clampY(rect.top), maxHeight: height - 24 }
  if (rect.left - gap - cardWidth >= margin)
    return { left: rect.left - gap - cardWidth, top: clampY(rect.top), maxHeight: height - 24 }
  const above = rect.top - gap - margin, below = height - rect.bottom - gap - margin
  const maxHeight = Math.max(80, Math.max(above, below))
  const h = Math.min(cardHeight, maxHeight)
  return { left: clampX((rect.left + rect.right - cardWidth) / 2),
    top: below >= above ? rect.bottom + gap : rect.top - gap - h, maxHeight }
}

function tourRouteKey(pathname: string, search: string) {
  const params = new URLSearchParams(search)
  return `${pathname}:${params.get('view') ?? ''}:${params.get('section') ?? ''}`
}

/** Fixed sections. Section changes navigate to read-only pages; form actions remain user-operated. */
export function ParentSpotlightTour({ entryTarget }: { entryTarget: HTMLElement | null }) {
  const location = useLocation()
  const navigate = useNavigate()
  const [index, setIndex] = useState(0), [running, setRunning] = useState(false), [paused, setPaused] = useState(false)
  const [listOpen, setListOpen] = useState(false)
  const [expandedSections, setExpandedSections] = useState<Set<ParentTourSectionId>>(() => new Set(['header']))
  const [welcome, setWelcome] = useState(false)
  const checkedFirstVisit = useRef(false)
  const [host, setHost] = useState<HTMLElement>(document.body)
  const [layout, setLayout] = useState<Layout>({ rect: null, ...viewportSize(), fallback: null })
  const [cardSize, setCardSize] = useState({ width: 360, height: 400 })
  const target = useRef<HTMLElement | null>(null), card = useRef<HTMLElement>(null), heading = useRef<HTMLHeadingElement>(null)
  const trigger = useRef<HTMLButtonElement>(null), priorFocus = useRef<HTMLElement | null>(null)
  const previousRoute = useRef(tourRouteKey(location.pathname, location.search))
  const expectedRoute = useRef<string | null>(null)
  const consumedReplay = useRef(new Set<string>())
  const step = spotlightSteps[index]
  const section = spotlightSections.find(item => item.id === step.section)!
  const sectionSteps = spotlightSteps.filter(item => item.section === step.section)
  const positionInSection = index - sectionStartIndex(step.section) + 1

  const showStep = useCallback((at: number) => {
    const next = spotlightSteps[at]
    const fullScreen = location.pathname === '/parent/report' && new URLSearchParams(location.search).get('view') === 'chat'
    const route = next.route ?? (fullScreen ? '/parent/journal' : undefined)
    if (route) {
      // Close only the navigation drawer. Never submit or dismiss a user's form.
      document.querySelector<HTMLElement>('.ws-parent-menu')?.closest('.cj-modal')?.querySelector<HTMLButtonElement>('.cj-close')?.click()
      const current = new URLSearchParams(location.search)
      const changingPage = next.section !== spotlightSteps[index].section || location.pathname !== route || fullScreen
      const params = changingPage ? new URLSearchParams() : new URLSearchParams(current)
      if (changingPage) for (const key of ['childId', 'from', 'to']) { const value = current.get(key); if (value) params.set(key, value) }
      const search = params.size ? '?' + params : ''
      const nextKey = tourRouteKey(route, search)
      if (location.pathname + location.search !== route + search || location.hash) {
        expectedRoute.current = nextKey === tourRouteKey(location.pathname, location.search) ? null : nextKey
        navigate(route + search)
      }
      if (at === sectionStartIndex(next.section)) window.scrollTo({ top: 0, behavior: 'instant' })
    }
    setWelcome(false); setIndex(at); setListOpen(false); setPaused(false); setRunning(true)
  }, [index, location.pathname, location.search, location.hash, navigate])

  const start = useCallback(() => {
    priorFocus.current = document.activeElement as HTMLElement | null
    try { localStorage.setItem(welcomeStorage, 'true') } catch { /* Optional across visits. */ }
    setWelcome(true); setIndex(0); setListOpen(false); setPaused(false); setRunning(true)
  }, [])
  const finish = useCallback(() => {
    setWelcome(false); setRunning(false); setPaused(false); setListOpen(false)
    requestAnimationFrame(() => {
      const old = priorFocus.current
      const destination = old?.isConnected && visible(old) ? old : trigger.current
      if (destination && visible(destination)) destination.focus({ preventScroll: true })
    })
  }, [])
  function resume() {
    if (welcome) { setPaused(false); setRunning(true) }
    else showStep(index)
  }
  function advance() {
    if (index === spotlightSteps.length - 1) finish()
    else showStep(index + 1)
  }
  function skipSection() {
    const next = nextSectionIndex(index)
    if (next === spotlightSteps.length) finish()
    else showStep(next)
  }
  function toggleContents() {
    if (!listOpen) setExpandedSections(new Set([step.section]))
    setListOpen(!listOpen)
  }
  function toggleSection(id: ParentTourSectionId) {
    setExpandedSections(current => new Set(current.has(id) ? [] : [id]))
  }

  useEffect(() => {
    if (!entryTarget || checkedFirstVisit.current) return
    const frame = requestAnimationFrame(() => {
      checkedFirstVisit.current = true
      let seen = false
      try { seen = localStorage.getItem(welcomeStorage) === 'true' } catch { /* Show once in this mount. */ }
      if (!seen) start()
    })
    return () => cancelAnimationFrame(frame)
  }, [entryTarget, start])

  useEffect(() => {
    if (location.state?.parentGuide !== 'replay' || consumedReplay.current.has(location.key)) return
    let keys: string[] = []
    try {
      const stored: unknown = JSON.parse(sessionStorage.getItem(replayStorage) ?? '[]')
      if (Array.isArray(stored)) keys = stored.filter((key): key is string => typeof key === 'string')
    } catch { /* Storage is optional; the in-memory guard still works. */ }
    if (keys.includes(location.key)) return
    const frame = requestAnimationFrame(() => {
      consumedReplay.current.add(location.key)
      try { sessionStorage.setItem(replayStorage, JSON.stringify([...keys, location.key].slice(-50))) } catch { /* Optional. */ }
      start()
    })
    return () => cancelAnimationFrame(frame)
  }, [location.key, location.state, start])

  useEffect(() => {
    let frame = 0
    const current = tourRouteKey(location.pathname, location.search)
    if (previousRoute.current !== current) {
      if (expectedRoute.current === current) expectedRoute.current = null
      else if (running) frame = requestAnimationFrame(() => { setRunning(false); setPaused(true) })
    }
    previousRoute.current = current
    return () => cancelAnimationFrame(frame)
  }, [location.pathname, location.search, running])

  useLayoutEffect(() => {
    if (!running && !paused) return
    let frame = 0, trackingFrame = 0, lastTarget: HTMLElement | null = null, shouldReveal = true
    const measure = () => {
      frame = 0
      const menu = [...document.querySelectorAll<HTMLElement>('.ws-parent-menu')].find(visible)
      const modal = menu?.closest<HTMLElement>('.cj-modal')
        ?? [...document.querySelectorAll<HTMLElement>('.cj-modal')].filter(visible).at(-1)
      setHost(modal ?? document.body)
      if (!running) return
      const candidates = welcome ? [] : [...document.querySelectorAll<HTMLElement>(step.target)].filter(visible)
      let el: HTMLElement | null = candidates.find(candidate => menu?.contains(candidate)) ?? candidates[0] ?? null
      let fallback: Layout['fallback'] = null
      if (!welcome && !el && modal) {
        el = modal?.querySelector<HTMLElement>('.cj-close') ?? null
        fallback = 'close'
      } else if (!welcome && !el && step.menuPath) {
        el = [...document.querySelectorAll<HTMLElement>('.ws-menu-toggle')].find(visible) ?? null
        fallback = el ? 'open' : null
      }
      if (target.current !== el) {
        target.current?.removeAttribute('data-parent-spotlight-target')
        target.current = el
      }
      if (el && !listOpen) el.setAttribute('data-parent-spotlight-target', 'true')
      else el?.removeAttribute('data-parent-spotlight-target')
      if (el && (lastTarget !== el || shouldReveal) && !listOpen) {
        const bounds = targetBounds(el)
        // 좁은 화면 하단 메뉴 줄(fixed)에 깔린 본문 대상도 가운데로 올린다(#1195). 메뉴 안의 대상은 그대로
        const bar = [...document.querySelectorAll<HTMLElement>('.ws-bottom-nav')].find(visible)
        const bottom = bar && !bar.contains(el) ? Math.min(viewportSize().height, bar.getBoundingClientRect().top) : viewportSize().height
        const nearEdge = bounds.top < 12 || bounds.bottom > bottom - 12
        el.scrollIntoView({ behavior: 'instant', block: nearEdge ? 'center' : 'nearest', inline: 'nearest' })
        lastTarget = el
      }
      shouldReveal = false
      const { width, height } = viewportSize()
      const rect = el && !listOpen ? clipRect(targetBounds(el), width, height) : null
      const next = { rect: rect && rect.width > 0 && rect.height > 0 ? rect : null, width, height, fallback }
      setLayout(old => JSON.stringify(old) === JSON.stringify(next) ? old : next)
    }
    const schedule = () => { if (!frame) frame = requestAnimationFrame(measure) }
    const viewportChanged = () => { shouldReveal = true; schedule() }
    // Follow the actual element while fonts, flex layout or transitions move it.
    // Only geometry changes update React; no cached screen coordinates are used.
    let previousGeometry = ''
    const followTarget = () => {
      if (running) {
        const { width, height } = viewportSize()
        const el = target.current
        const bounds = el && !listOpen && !welcome ? clipRect(targetBounds(el), width, height) : null
        const rect = bounds && bounds.width > 0 && bounds.height > 0 ? bounds : null
        const signature = JSON.stringify({ rect, width, height })
        if (signature !== previousGeometry) {
          previousGeometry = signature
          setLayout(old => old.width === width && old.height === height && JSON.stringify(old.rect) === JSON.stringify(rect) ? old : { ...old, rect, width, height })
        }
      }
      trackingFrame = requestAnimationFrame(followTarget)
    }
    const observer = new MutationObserver(schedule)
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden', 'inert'] })
    const resize = new ResizeObserver(schedule)
    resize.observe(document.documentElement)
    window.addEventListener('resize', viewportChanged)
    window.addEventListener('scroll', schedule, true)
    window.visualViewport?.addEventListener('resize', viewportChanged)
    measure()
    if (running) trackingFrame = requestAnimationFrame(followTarget)
    return () => {
      cancelAnimationFrame(frame); cancelAnimationFrame(trackingFrame); observer.disconnect(); resize.disconnect()
      window.removeEventListener('resize', viewportChanged); window.removeEventListener('scroll', schedule, true)
      window.visualViewport?.removeEventListener('resize', viewportChanged)
      target.current?.removeAttribute('data-parent-spotlight-target'); target.current = null
    }
  }, [running, paused, step, listOpen, welcome])

  useLayoutEffect(() => {
    if (!running || !card.current) return
    const measure = () => {
      if (!card.current) return
      const { width, height } = card.current.getBoundingClientRect()
      setCardSize(old => old.width === width && old.height === height ? old : { width, height })
    }
    const observer = new ResizeObserver(measure)
    observer.observe(card.current); measure()
    heading.current?.focus({ preventScroll: true })
    return () => observer.disconnect()
  }, [running, index, listOpen, host, welcome])

  useEffect(() => {
    if (!running) return
    function useOutside(event: Event) {
      if (!(event.target instanceof Node) || card.current?.contains(event.target) || trigger.current?.contains(event.target)) return
      // Any outside click pauses, including the shade and non-interactive target text.
      // Keep native control actions intact, including keyboard-driven value changes.
      if (event.type === 'change' && !target.current?.contains(event.target)) return
      setRunning(false); setPaused(true); setListOpen(false)
    }
    function keydown(event: KeyboardEvent) {
      if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); finish(); return }
      if (event.key !== 'Tab') return
      const controls = [...(card.current?.querySelectorAll<HTMLElement>(focusable) ?? [])].filter(visible)
      const targetControls = !listOpen && target.current ? (target.current.matches(focusable)
        ? [target.current] : [...target.current.querySelectorAll<HTMLElement>(focusable)].filter(el => el.tabIndex >= 0)).filter(visible) : []
      const elements = [...targetControls, ...controls]
      if (!elements.length) return
      const current = elements.indexOf(document.activeElement as HTMLElement)
      const next = current < 0 ? (event.shiftKey ? elements.length - 1 : 0) : (current + (event.shiftKey ? -1 : 1) + elements.length) % elements.length
      event.preventDefault(); event.stopImmediatePropagation(); elements[next].focus({ preventScroll: true })
    }
    document.addEventListener('click', useOutside, true)
    document.addEventListener('change', useOutside, true)
    document.addEventListener('keydown', keydown, true)
    return () => { document.removeEventListener('click', useOutside, true); document.removeEventListener('change', useOutside, true); document.removeEventListener('keydown', keydown, true) }
  }, [running, listOpen, finish])

  const { width, height } = layout
  const rect = welcome ? null : layout.rect
  const radius = rect ? Math.min(6, rect.width / 2, rect.height / 2) : 0
  const maskPath = `M0 0H${width}V${height}H0Z` + (rect ?
    `M${rect.left + radius} ${rect.top}H${rect.right - radius}A${radius} ${radius} 0 0 1 ${rect.right} ${rect.top + radius}V${rect.bottom - radius}A${radius} ${radius} 0 0 1 ${rect.right - radius} ${rect.bottom}H${rect.left + radius}A${radius} ${radius} 0 0 1 ${rect.left} ${rect.bottom - radius}V${rect.top + radius}A${radius} ${radius} 0 0 1 ${rect.left + radius} ${rect.top}Z` : '')
  const cardPosition = positionCard(rect, width, height, Math.min(cardSize.width, width - 24), cardSize.height)
  const shades = rect ? [
    { left: 0, top: 0, width, height: rect.top },
    { left: 0, top: rect.bottom, width, height: height - rect.bottom },
    { left: 0, top: rect.top, width: rect.left, height: rect.height },
    { left: rect.right, top: rect.top, width: width - rect.right, height: rect.height },
  ] : [{ left: 0, top: 0, width, height }, ...Array.from({ length: 3 }, () => ({ left: 0, top: 0, width: 0, height: 0 }))]

  return <>
    {entryTarget && createPortal(<div className="parent-tour-entry">
      <button ref={trigger} type="button" className="pt-primary" onClick={() => start()}>안내받기</button>
    </div>, entryTarget)}
    {running && createPortal(<div className="parent-spotlight-layer">
      <svg className="parent-spotlight-mask" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true"><path d={maskPath} fill={welcome ? 'rgba(10, 24, 19, .9)' : 'rgba(10, 24, 19, .72)'} fillRule="evenodd" pointerEvents="fill" /></svg>
      {shades.map((style, i) => <div key={i} className="parent-spotlight-shade" style={style} aria-hidden="true" />)}
      {welcome ? <section ref={card} className="parent-spotlight-card pt-welcome" role="dialog" aria-modal="true" aria-label="학부모 화면 둘러보기" aria-describedby="parent-tour-welcome-title">
        <img className="pt-welcome-mascot" src="/parent-assets/onboarding-detective.png?v=1" alt="" aria-hidden="true" onError={event => { event.currentTarget.style.visibility = 'hidden' }} onLoad={event => { event.currentTarget.style.visibility = 'visible' }} />
        <div className="pt-welcome-bubble">
          <h2 id="parent-tour-welcome-title" ref={heading} tabIndex={-1}>사고뭉치 학부모 페이지 안내를 시작하겠습니다.</h2>
          <div className="pt-controls">
            <button type="button" className="pt-primary" onClick={() => showStep(0)}>안내 시작<ChevronRight size={16} aria-hidden="true" /></button>
            <button type="button" className="pt-secondary" onClick={finish}>안내 종료</button>
          </div>
        </div>
      </section> : <section ref={card} className="parent-spotlight-card" style={cardPosition} role="dialog" aria-modal="false" aria-label="학부모 화면 둘러보기" aria-describedby="parent-tour-description">
        <header className="pt-header"><p className="pt-progress">{section.title} · {positionInSection} / {sectionSteps.length}</p>
          <button type="button" className="pt-close" onClick={finish}><X size={16} aria-hidden="true" />안내 종료</button></header>
        <h2 ref={heading} tabIndex={-1}>{listOpen ? '전체 안내 목록' : step.title}</h2>
        <p id="parent-tour-description" className={listOpen ? 'pt-body' : 'pt-body pt-description-box'}>{listOpen ? '설명을 확인할 메뉴를 선택하세요.' : step.body}</p>
        {listOpen && <ol className="pt-list">{spotlightSections.map((group, groupIndex) => <li key={group.id}>
          <button type="button" className="pt-list-item pt-section-item" aria-label={`${group.title} 세부 안내`} aria-expanded={expandedSections.has(group.id)} aria-controls={`parent-tour-section-${group.id}`} aria-current={step.section === group.id ? 'step' : undefined} onClick={() => toggleSection(group.id)}><span aria-hidden="true">{groupIndex + 1}</span><span>{group.title}</span><ChevronDown className="pt-section-chevron" size={16} aria-hidden="true" /></button>
          {expandedSections.has(group.id) && <ol id={`parent-tour-section-${group.id}`} className="pt-section-steps" aria-label={`${group.title}의 세부 안내`}>{spotlightSteps.map((item, i) => item.section === group.id && <li key={item.id}>
            <button type="button" className="pt-list-item" aria-label={item.title} aria-current={index === i ? 'step' : undefined} onClick={() => showStep(i)}>{item.title}</button>
          </li>)}</ol>}
        </li>)}</ol>}
        <div className="pt-controls">
          <button type="button" className="pt-secondary" disabled={index === 0} onClick={() => showStep(index - 1)}><ChevronLeft size={16} aria-hidden="true" />이전</button>
          <button type="button" className="pt-primary" onClick={advance}>{index === spotlightSteps.length - 1 ? '안내 마치기' : '다음'}<ChevronRight size={16} aria-hidden="true" /></button>
          <button type="button" className="pt-list-button" onClick={skipSection} title={`${section.title} 설명 전체 건너뛰기`}>이 단계 건너뛰기</button>
        </div>
        <button type="button" className="pt-list-button" aria-expanded={listOpen} onClick={toggleContents}><List size={16} aria-hidden="true" />{listOpen ? '설명으로 돌아가기' : '전체 안내 목록'}</button>
      </section>}
    </div>, host)}
    {paused && createPortal(<section className="parent-tour-paused" role="region" aria-label="일시 정지한 안내">
      <p>안내를 잠시 멈췄어요.<br /><strong>{welcome ? '시작 안내' : `${section.title} · ${positionInSection} / ${sectionSteps.length}`}</strong></p>
      <div><button type="button" className="pt-primary" onClick={resume}>안내 계속</button>
        {!welcome && <>
          <button type="button" className="pt-secondary" onClick={advance}>{index === spotlightSteps.length - 1 ? '안내 마치기' : '다음 안내'}</button>
          <button type="button" className="pt-list-button" onClick={skipSection}>이 단계 건너뛰기</button>
        </>}
        <button type="button" className="pt-list-button" onClick={finish}>안내 종료</button></div>
    </section>, host)}
  </>
}
