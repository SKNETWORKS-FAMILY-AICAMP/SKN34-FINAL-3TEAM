import { useEffect, useRef } from 'react'
import { ThinkingTag } from './ThinkingTag.tsx'
import { useRecordReviewView, useWeeklyTheme } from '../../../data/retention/queries.ts'
import type { Child } from '../../../domain/classroom.ts'
import { studentThinkingLabels } from '../../../domain/classroom.ts'
import { POINT_RULES, themeClosed } from '../../../domain/retention.ts'
import type { AttemptContext } from '../../../domain/retention.ts'
import { QueryStateNotice } from '../../common/QueryStateNotice.tsx'
import { ErrorNotice } from '../../shared/ClassroomParts.tsx'
import { Companion } from './Companion.tsx'
import { useLook } from './lookContext.ts'
import { dayName, useThemeMissions } from './themeWeek.ts'
import './theme-week.css'

const REVIEW_POINTS = POINT_RULES.find((r) => r.type === 'REVIEW_VIEWED')!.amount

/**
 * 주말 되돌아보기(#487 시안 Review). 토요일·프리미엄 일요일: 안 푼 문제 "지금 풀기", 마무리한 문제 "다시 풀기"(열면 주 1회 기록).
 * 무료 일요일(테마 닫힘): "다음 테마는 월요일에 열려요" + 이번 주 기록·이야기의 끝 다시 보기. 아이 화면에 결제 안내는 넣지 않는다.
 */
export function ThemeReview({ child, onJournal, onEnding, onHome, onStartTheme }: {
  child: Child
  onJournal: () => void
  onEnding: () => void
  onHome: () => void
  /** 요일 문제 열기(새로 시작·이어 풀기·다시 풀기 모두, 오늘 장면 #807) */
  onStartTheme: (missionId: string, context: AttemptContext) => void
}) {
  const query = useWeeklyTheme(child.id)
  const record = useRecordReviewView(child.id)
  const { open, image } = useThemeMissions(child, onStartTheme)
  const { companion, worn } = useLook()
  const theme = query.error ? null : (query.data ?? null)
  const sent = useRef('')
  useEffect(() => {
    if (!theme?.review.open) return
    const key = `${child.id}:${theme.weekStart}`
    if (sent.current === key) return
    sent.current = key
    // 같은 주에는 한 번만 보낸다(서버도 주 1회 멱등).
    record.mutate()
  }, [child.id, theme?.review.open, theme?.weekStart, record])

  if (query.isPending) return <main className="st-paper st-sheet tw-page"><QueryStateNotice state="PROCESSING" /></main>
  if (!theme)
    return (
      <main className="st-paper st-sheet tw-page">
        <ErrorNotice error={query.error} retry={() => void query.refetch()} />
        <button type="button" className="tw-go tw-go-plain" onClick={onHome}>홈으로</button>
      </main>
    )
  const closed = themeClosed(theme)
  const endingSeen = theme.ending === 'ENDED' && theme.outroSeen
  const reviewOpen = theme.review.open
  const next = theme.days.find((d) => d.attemptStatus === 'IN_PROGRESS') ?? theme.days.find((d) => d.attemptStatus === 'NOT_STARTED') ?? null
  if (!reviewOpen && !closed)
    return (
      <main className="st-paper st-sheet tw-page">
        <p className="st-empty">주말 되돌아보기는 토요일에 열려요.</p>
        <button type="button" className="tw-go tw-go-plain" onClick={onHome}>홈으로</button>
      </main>
    )
  // 주 단추 하나: 이어서 풀 것 → 가장 앞의 안 푼 날 → 다 했으면 없음. 넓은 화면은 카드 아래, 좁은 화면(900 이하)은 안내 문장 바로 아래(#1110 v2 8).
  // CSS order로 옮기면 초점 순서와 보이는 순서가 어긋나서, 두 자리에 두고 폭마다 하나만 보인다(display: none이라 읽기·초점에서도 빠짐)
  const nextButton = (at: 'is-top' | 'is-bottom') => next && (
    <button type="button" className={`tw-go tw-review-next ${at}`} onClick={() => open(next.missionId, 'THEME_DAY')}>
      {dayName(next.day)} 문제 {next.attemptStatus === 'IN_PROGRESS' ? '이어서 풀기' : '풀기'}
      <span aria-hidden="true"> ▶</span>
    </button>
  )
  return (
    <main className="st-paper st-sheet tw-page tw-review">
      <header className="tw-head">
        <div>
          {/* 토요일과 프리미엄 일요일은 응답이 같아 요일 대신 "주말"(무료 일요일만 닫힘) */}
          <p className="tw-kicker">이번 주 사건 · {reviewOpen ? '주말' : '일요일'}</p>
          <h1 className="st-title-mix">{reviewOpen ? <>주말 <span>되돌아보기</span></> : <>이번 주 테마는 <span>끝났어요</span></>}</h1>
          <p className="tw-lead">{reviewOpen ? '안 푼 문제는 지금 풀고, 마무리한 문제는 다시 풀어 볼 수 있어요.' : `「${theme.title}」 한 주를 함께 했어요.`}</p>
        </div>
        {/* 포인트 칩(#1110 v3): 반듯하게, 제목 줄 오른쪽 */}
        {reviewOpen && (
          <span className="tw-review-points" aria-label={`되돌아보기 열면 ${REVIEW_POINTS}포인트, 한 주에 한 번`}>
            <i aria-hidden="true">P</i>
            <span aria-hidden="true">열면 <b>+{REVIEW_POINTS}</b> <small>한 주에 한 번</small></span>
          </span>
        )}
      </header>

      {reviewOpen ? (
        <>
          {nextButton('is-top')}
          {/* 카드 전체를 누른다(#1110 v3 A4). 그림이 없으면 빈 네모 대신 하늘 바탕 돋보기 칸 */}
          <section aria-label="이번 주 문제" className="tw-review-days">
            {theme.days.map((d) => {
              const done = d.attemptStatus === 'COMPLETED'
              const doing = d.attemptStatus === 'IN_PROGRESS'
              const src = image(d.missionId)
              const title = d.title ?? '이번 주 문제'
              const act = done ? '다시 풀기' : doing ? '이어서 풀기' : '지금 풀기'
              return (
                <article key={d.day} data-done={done || undefined}>
                  <button type="button" className="tw-review-card" aria-label={`${dayName(d.day)} ${title} ${act}`}
                    onClick={() => open(d.missionId, done ? 'THEME_REVIEW' : 'THEME_DAY')}>
                    {src ? <img src={src} alt="" /> : <span className="tw-row-art" aria-hidden="true"><ReviewClueIcon /></span>}
                    <ThinkingTag type={d.thinkingType} className="tw-review-meta">{dayName(d.day)} · {studentThinkingLabels[d.thinkingType]}</ThinkingTag>
                    <strong>{title}</strong>
                    <span className="tw-review-state" data-state={done ? 'done' : doing ? 'doing' : 'todo'}>
                      <i aria-hidden="true" />{done ? '마무리했어요' : doing ? '푸는 중이에요' : '아직 안 풀었어요'}
                    </span>
                    <span className="tw-review-act">{act}<span aria-hidden="true">→</span></span>
                  </button>
                </article>
              )
            })}
          </section>
          {nextButton('is-bottom')}
          {/* "마무리한 문제는 다시…"는 위 안내와 같은 말이라 뺌. 금요일 정답을 틀렸을 때 안내만 그 조건에서 */}
          {theme.answerPick && !theme.answerPick.correct && theme.ending !== 'ENDED' && (
            <p className="tw-review-note">금요일 정답 고르기를 틀렸다면, 그 문제를 다시 풀어 마무리하면 맞든 틀리든 이야기의 끝을 볼 수 있어요.</p>
          )}
          <ErrorNotice error={record.error} />
        </>
      ) : (
        <section className="tw-closed">
          <span aria-hidden="true"><Companion kind={companion} worn={worn} size={150} decorative /></span>
          <div>
            <strong>다음 테마는 월요일에 열려요</strong>
            {/* 무료 일요일에는 이미 본 엔딩 다시 보기만(state-diagram 3.2.2) */}
            <p>일요일에는 문제를 풀 수 없어요. 이번 주에 쓴 기록{endingSeen ? '과 본 이야기의 끝은' : '은'} 다시 볼 수 있어요.</p>
            <div className="tw-actions">
              <button type="button" className="tw-go tw-go-plain" onClick={onJournal}>이번 주 기록 보기</button>
              {endingSeen && <button type="button" className="tw-go tw-go-yellow" onClick={onEnding}>이야기의 끝 다시 보기</button>}
            </div>
          </div>
        </section>
      )}
    </main>
  )
}

/** 그림 없는 카드의 대체 칸 돋보기(홈 단서 칸과 같은 그림) */
function ReviewClueIcon() {
  return (
    <svg width="40" height="40" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true" focusable="false">
      <circle cx="13" cy="13" r="8" fill="#ffffff" />
      <path d="M19 19l8 8" />
    </svg>
  )
}
