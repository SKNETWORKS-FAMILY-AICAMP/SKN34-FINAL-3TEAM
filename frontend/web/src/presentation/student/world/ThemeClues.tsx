import { useState } from 'react'
import type { CSSProperties } from 'react'
import { displayPeriods, useRecords } from '../../../data/classroom/useClassroom.ts'
import { useWeeklyTheme } from '../../../data/retention/queries.ts'
import type { Child } from '../../../domain/classroom.ts'
import { clueAttempt, clueCount, pickStage, remainingCandidates, ruledOutOn } from '../../../domain/retention.ts'
import type { WeeklyTheme } from '../../../domain/retention.ts'
import { QueryStateNotice } from '../../common/QueryStateNotice.tsx'
import { ErrorNotice } from '../../shared/ClassroomParts.tsx'
import { shortName } from './candidateFace.ts'
import { BuddyBubble, CandidateFace, CandidateFacts, ClueFacts } from './themeWeekParts.tsx'
import { clueEffect, dayName, josa, latestClueDay, list } from './themeWeek.ts'
import './theme-week.css'

/** 말풍선(규칙 기반, AI 호출 없음): 가장 최근 단서가 후보에서 뺀 친구와 남은 후보, 금요일까지 모았으면 정답 고르기 권유 */
function buddyLine(theme: WeeklyTheme) {
  if (theme.ending === 'ENDED')
    return theme.answer ? `정답은 ${josa.was(theme.answer)}! 단서를 다시 보며 이야기를 떠올려 봐.` : '이번 주 이야기가 끝났어! 단서를 다시 볼 수 있어.'
  const last = latestClueDay(theme)
  if (!last) return '문제를 하나 풀 때마다 단서가 하나씩 생겨. 오늘 문제부터 풀어 볼까?'
  const day = theme.days.find((d) => d.day === last)!
  const left = remainingCandidates(theme)
  const { fresh } = clueEffect(theme, day)
  // 뭉치 말풍선만 말하듯(#1110 clues 1-5): 도장·카드·알약은 "제외", 말풍선은 "후보에서 뺐어"
  let line = fresh.length && theme.candidates.length
    ? `${dayName(last)} 단서로 ${josa.object(list(fresh))} 후보에서 뺐어! 남은 후보는 ${josa.is(list(left))}.`
    : `${dayName(last)} 단서로는 후보에서 뺀 친구가 없어. 그래도 정답을 고를 때 도움이 될 거야.`
  if (pickStage(theme) === 'READY') line += ' 이제 정답을 골라 볼까?'
  return line
}

const { previousWeek, thisWeek } = displayPeriods
/** 단서 칸 "푼 문제 보기"가 찾는 기록 기간: 지난주~이번 주(목업은 미리 마친 요일 기록이 지난주 날짜라서) */
const CLUE_PERIOD = { from: previousWeek.from, to: thisWeek.to }

/** 돋보기·자물쇠 작은 그림(글이 이름이라 그림은 숨김) */
const Magnifier = () => (
  <svg className="tw-ico" width="18" height="18" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" aria-hidden="true" focusable="false">
    <circle cx="13" cy="13" r="8" />
    <path d="M19 19l8 8" />
  </svg>
)
const Lock = () => (
  <svg className="tw-ico" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <rect x="5" y="11" width="14" height="10" rx="2" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </svg>
)

/**
 * 단서 모음 수사 보드(#1110 clues, 시안 clues_board2 — 앞선 #589·#487 시안 Clues, #647 단서 근거).
 * 머리(테마 그림 · 큰 질문 · 모은 단서·남은 후보) → 후보 카드(제외된 후보에 "제외" 도장) → 요일별 단서 길.
 * 단서·제외되는 후보·근거는 그날 문제를 학습 완료한 요일만 응답에 오므로 받은 것만 그린다. 숫자 점수·순위는 없다.
 * 데이터·기능은 예전 그대로이고 모양과 말만 바꿨다. 후보 얼굴은 목업 테마만(candidateFace), 나머지는 이름 첫 글자.
 */
export function ThemeClues({ child, onHome, onPick, onAttempt }: {
  child: Child
  onHome: () => void
  onPick: () => void
  /** 단서 칸 "푼 문제 보기": 그 단서를 연 시도의 기록 상세(#1195, 사용자 의견 2026-12-03) */
  onAttempt: (attemptId: string) => void
}) {
  const query = useWeeklyTheme(child.id)
  const theme = query.error ? null : (query.data ?? null)
  const records = useRecords(child, 'STUDENT', CLUE_PERIOD)
  const [coverBroken, setCoverBroken] = useState<string | null>(null)
  if (query.isPending) return <main className="st-paper st-sheet tw-page"><QueryStateNotice state="PROCESSING" /></main>
  if (!theme)
    return (
      <main className="st-paper st-sheet tw-page">
        <ErrorNotice error={query.error} retry={() => void query.refetch()} />
        {!query.error && <p className="st-empty">이번 주 테마를 준비하고 있어요. 테마가 열리면 여기에 단서가 모여요.</p>}
        <button type="button" className="tw-go tw-go-plain" onClick={onHome}>홈으로</button>
      </main>
    )
  const last = latestClueDay(theme)
  const left = remainingCandidates(theme)
  const stage = pickStage(theme)
  const cover = theme.introImageUrl && theme.introImageUrl !== coverBroken ? theme.introImageUrl : null
  return (
    <main className="st-paper st-sheet tw-page tw-clues">
      <header className="tw-head tw-board-head" data-cover={cover ? true : undefined}>
        {/* 테마 시작 그림(없거나 못 불러오면 칸째 빼고 글만) */}
        {cover && <img className="tw-board-cover" src={cover} alt="" onError={() => setCoverBroken(cover)} />}
        <div className="tw-board-title">
          <p className="tw-kicker">{theme.title}{last ? ` · ${dayName(last)} 단서까지` : ''}</p>
          <h1 className="st-title-mix">단서 <span>모음</span></h1>
          {theme.bigQuestion && <p className="tw-question">{theme.bigQuestion}</p>}
        </div>
        <div className="tw-board-pills">
          <span className="tw-board-pill"><Magnifier />모은 단서 {clueCount(theme)} / {theme.days.length}</span>
          {/* 엔딩 뒤: 마지막으로 고른 답이 정답이면 "정답을 찾았어요", 틀린 채 엔딩(틀린 뒤 토·일에 금요일 문제를 다시 풀어 마무리, 다시 고르지 않음)이면
              맞힌 것처럼 들리지 않게 "정답을 확인했어요"(#1131 확인 필요 3번, 사용자 결정 2026-11-30) */}
          {theme.candidates.length > 0 && <span className="tw-board-pill">
            {theme.ending === 'ENDED' ? (theme.answerPick?.correct ? '정답을 찾았어요' : '정답을 확인했어요') : `남은 후보 ${left.length}명`}
          </span>}
        </div>
      </header>

      {theme.candidates.length > 0 && (
        <section aria-labelledby="tw-cand-h" className="tw-section">
          <div className="tw-board-sub">
            <h2 id="tw-cand-h">후보</h2>
            <p>단서로 한 명씩 지워 가요</p>
          </div>
          {/* 칸 폭(시안 clues_board3): 제외된 후보 0.8, 남은 후보 1.35 */}
          <ul className="tw-cands" style={{ '--tw-cand-cols': theme.candidates.map((c) => (ruledOutOn(theme, c) ? 'minmax(0, 0.8fr)' : 'minmax(0, 1.35fr)')).join(' ') } as CSSProperties}>
            {theme.candidates.map((c) => {
              const out = ruledOutOn(theme, c)
              const answer = theme.ending === 'ENDED' && theme.answer === c
              return (
                <li key={c} data-out={out ? true : undefined} data-answer={answer || undefined}>
                  {/* 엔딩 뒤 정답 카드: 노란 테두리 + 작은 별(장식), 알약 대신 초록 "정답!" 도장(제외 도장과 같은 크기, 화면 읽기도 읽음) */}
                  {answer && <span className="tw-answer-star" aria-hidden="true">★</span>}
                  <CandidateFace name={c} size={88} />
                  <strong>{c}</strong>
                  {answer
                    ? <span className="tw-stamp tw-stamp-answer">정답!</span>
                    : <span className="tw-cand-note">{out ? `${dayName(out)} 단서로 제외` : '아직 남아 있어요'}</span>}
                  {/* 제외된 후보는 얼굴·이름·"제외"만(특징 표 없음, 시안 clues_board3) */}
                  {!out && <CandidateFacts theme={theme} candidate={c} />}
                  {out && (
                    <span className="tw-stamp" data-new={out === last || undefined} aria-hidden="true">
                      제외
                    </span>
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      )}

      <section aria-labelledby="tw-clue-h" className="tw-section">
        <div className="tw-board-sub">
          <h2 id="tw-clue-h">요일별 단서</h2>
          <p>문제를 하나 풀 때마다 하나씩</p>
        </div>
        {/* 칸 폭(시안 clues_board3): 잠긴 칸은 얻은 칸의 약 0.6 */}
        <ol className="tw-clue-cards" style={{ '--tw-clue-cols': theme.days.map((d) => (d.clue || (theme.ending === 'ENDED' && !!theme.features?.length) ? 'minmax(0, 1fr)' : 'minmax(0, 0.6fr)')).join(' ') } as CSSProperties}>
          {theme.days.map((d) => {
            const got = !!d.clue
            const ended = theme.ending === 'ENDED' && !!theme.features?.length
            const isNew = got && d.day === last && theme.ending !== 'ENDED'
            const { fresh, again } = clueEffect(theme, d)
            return (
              <li key={d.day} data-state={!got ? 'locked' : isNew ? 'new' : 'got'}>
                {!got && !ended ? (
                  // 아직 못 얻은 칸(시안 clues_board3): 좁게, 자물쇠 + 요일 이름과 "문제를 마치면 열려요"만 가운데
                  <>
                    <span className="tw-clue-top"><Lock />{dayName(d.day)}</span>
                    <p className="tw-clue-text">문제를 마치면 열려요</p>
                  </>
                ) : (
                  <>
                    <span className="tw-clue-top">
                      <span className="tw-day">{dayName(d.day).slice(0, 1)}</span>
                      {got ? <><Magnifier />{isNew ? '새 단서!' : '단서'}</> : '못 얻은 단서'}
                    </span>
                    {/* 엔딩 뒤에는 "마치면 열려요" 대신 위 후보 카드에 공개된 것을 알림(#715 1번과 같은 화면) */}
                    <p className="tw-clue-text">{got ? d.clue : '정답이 나와서 이 날 특징은 위 후보 카드에 ‘엔딩 뒤 공개’로 보여요.'}</p>
                  </>
                )}
                {/* 단서 근거는 기본 접힘: 작은 "근거 보기 ▾" 글 단추만, 누르면 지금 상자(#1110 clues) */}
                {got && d.clueFeature && (d.clueFacts?.length ?? 0) > 0 && (
                  <details className="tw-facts-toggle">
                    <summary>근거 보기<span aria-hidden="true"> ▾</span></summary>
                    <ClueFacts day={d} />
                  </details>
                )}
                {got && theme.candidates.length > 0 && (
                  <span className="tw-effects">
                    {fresh.map((c) => (
                      <span key={c} className="tw-effect" data-fresh>
                        <span className="tw-effect-face">
                          <CandidateFace name={c} size={30} />
                          <i aria-hidden="true">×</i>
                        </span>
                        <span aria-hidden="true">{shortName(c)} 제외</span>
                        <span className="st-visually-hidden">{c} 제외</span>
                      </span>
                    ))}
                    {again.length > 0 && <span className="tw-effect">{again.map((c) => `${josa.topic(shortName(c))} 이미 제외`).join(' · ')}</span>}
                    {/* 좁은 칸(1280 엔딩 뒤 다섯 칸·768)에서 "정답 / 힌트"로 꺾이지 않게 두 줄로 나눔(가운데 점은 화면 읽기용으로만) */}
                    {fresh.length === 0 && again.length === 0 && (
                      <span className="tw-effect tw-effect-none">
                        <span>제외된 후보 없음</span><span className="st-visually-hidden"> · </span><span>정답 힌트</span>
                      </span>
                    )}
                  </span>
                )}
                {got && (() => {
                  const a = clueAttempt(records.data, d.missionId, thisWeek.from)
                  return a ? (
                    <button type="button" className="tw-clue-attempt" onClick={() => onAttempt(a.attemptId)}
                      aria-label={`${dayName(d.day)} 단서를 받은 문제 보기`}>
                      푼 문제 보기 <span aria-hidden="true">→</span>
                    </button>
                  ) : null
                })()}
              </li>
            )
          })}
        </ol>
      </section>

      <div className="tw-bottom">
        <BuddyBubble text={buddyLine(theme)} />
        <div className="tw-actions">
          {stage === 'READY' && (
            <button type="button" className="tw-go" onClick={onPick}>
              정답 고르러 가기 →
            </button>
          )}
          <button type="button" className="tw-go tw-go-plain" onClick={onHome}>
            홈으로
          </button>
        </div>
      </div>
    </main>
  )
}
