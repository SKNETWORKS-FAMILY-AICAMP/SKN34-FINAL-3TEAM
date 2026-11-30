import { useEffect, useRef, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { useMyPoints, useWeeklyTheme } from '../../../data/retention/queries.ts'
import type { Child } from '../../../domain/classroom.ts'
import { onTimeCount, POINT_EVENT_LABELS, POINT_RULES, type PointEvent, type Points } from '../../../domain/retention.ts'
import { ErrorNotice } from '../../shared/ClassroomParts.tsx'
import './retention.css'

// 내역은 날짜별로 묶는다(#1110 fix2_points): 묶음 머리 "11월 7일 (토)", 올해가 아니면 앞에 연도. 날짜는 한국 시간 기준
const dayKey = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' })
function dayLabel(iso: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'short' })
      .formatToParts(new Date(iso)).map((p) => [p.type, p.value]),
  )
  const thisYear = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' }).slice(0, 4)
  return `${parts.year === thisYear ? '' : `${parts.year}년 `}${parts.month}월 ${parts.day}일 (${parts.weekday})`
}
function byDay(items: PointEvent[]) {
  const days: { key: string; label: string; items: PointEvent[] }[] = []
  for (const e of items) {
    const key = dayKey(e.createdAt)
    const last = days.at(-1)
    if (last?.key === key) last.items.push(e)
    else days.push({ key, label: dayLabel(e.createdAt), items: [e] })
  }
  return days
}
/** 처음에는 최근 것 몇 줄만, "지난 내역 더 보기"마다 이만큼 더(받아 둔 것이 모자라면 서버 다음 쪽을 받는다) */
const FIRST = 7
const MORE = 10

/**
 * 내 포인트 (/student/points, P21, API 명세 2.10, #648 시안 Points). 잔액은 나와 학부모님만 보고, 순위·소멸은 없다.
 * 왼쪽 잔액·쌓는 법, 오른쪽 내역(그 칸 안에서만 스크롤). 꾸미기 해금은 꾸미기 화면으로 간다.
 */
export function StudentPoints({ child, onSettings, onCustomize }: { child: Child; onSettings: () => void; onCustomize: () => void }) {
  const [page, setPage] = useState(0)
  const [shown, setShown] = useState(FIRST)
  const points = useMyPoints(child.id, page)
  // 받은 쪽을 쌓아 두고(쪽 번호 순서) 최근 것부터 shown 줄만 보인다
  const [pages, setPages] = useState<Record<number, PointEvent[]>>({})
  // 다음 쪽을 받는 동안(points.data 없음)에도 앞서 받은 잔액·전체 수를 그대로 보인다. 새 응답이 오면 렌더 중에 바로 쌓는다
  const fresh = points.error ? undefined : points.data
  const [lastData, setLastData] = useState<Points>()
  if (fresh && fresh !== lastData) {
    setLastData(fresh)
    setPages((prev) => ({ ...prev, [fresh.page]: fresh.items }))
  }
  const all = Object.keys(pages).map(Number).sort((a, b) => a - b).flatMap((k) => pages[k])
  const title = useRef<HTMLHeadingElement>(null)
  // 설정의 "내 포인트 보기"·옛 주소로 들어오면 제목에 초점(#583 동작 유지)
  useEffect(() => { title.current?.focus() }, [])
  const data = points.error ? undefined : fresh ?? lastData
  // 이번 주 진행(#미니룸이슈 49): 새 API 없이 주간 테마 응답(GET 이번 주 테마, days[].completedOnDay·completed)에 값이 있을 때만.
  // 못 읽었거나 이번 주 테마가 없으면 아무것도 안 그린다. 개근 포인트는 POINT_RULES THEME_COMPLETED 값
  const weekly = useWeeklyTheme(child.id)
  const week = weekly.error ? undefined : weekly.data
  const streakBonus = POINT_RULES.find((r) => r.type === 'THEME_COMPLETED')?.amount
  return (
    <main className="st-paper st-sheet st-points-page">
      <section className="st-points-left" aria-labelledby="points-h">
        <div className="st-points-head">
          <button type="button" className="st-pill-back" onClick={onSettings}><ArrowLeft aria-hidden="true" /> 설정</button>
          <h1 id="points-h" ref={title} tabIndex={-1} className="st-title-mix"><span>내 </span>포인트</h1>
        </div>
        {points.isPending && <p role="status">포인트를 확인하고 있어요.</p>}
        <ErrorNotice error={points.error} retry={() => void points.refetch()} />
        {/* 잔액 + 개근 문구 + 꾸미기 해금을 크림 묶음 하나로(#1110 fix2_points) */}
        <div className="st-points-card">
          {data && (
            <p className="st-balance">
              지금 <strong>{data.balance}</strong>포인트
            </p>
          )}
          {week && week.days.length > 0 && (
            <p className="st-week-progress">
              {week.completed
                ? <>이번 주 개근했어요! <b>{week.days.length}일</b> 모두 그날 끝냈어요.</>
                : <>이번 주 개근 <b>{onTimeCount(week)}/{week.days.length}일</b>{streakBonus ? <> · {week.days.length}일 다 채우면 <b>+{streakBonus}</b></> : null}</>}
            </p>
          )}
          <button type="button" className="st-button st-primary" onClick={onCustomize}>
            꾸미기 해금하러 가기<span aria-hidden="true"> →</span>
          </button>
        </div>
        <h2 id="rules-h">포인트는 이렇게 쌓여요</h2>
        {/* 작은 칩 묶음: 점수와 이름만 보이고, 언제 받는지(note)는 화면 읽기·마우스 올리기로 */}
        <ul className="st-rules" aria-labelledby="rules-h">
          {POINT_RULES.map((r) => (
            <li key={r.type} title={r.note}>
              <b>+{r.amount}</b>
              <span>{POINT_EVENT_LABELS[r.type]}<span className="st-visually-hidden"> · {r.note}</span></span>
            </li>
          ))}
        </ul>
      </section>
      <section className="st-points-right" aria-labelledby="ledger-h">
        <h2 id="ledger-h">쌓이고 쓴 내역</h2>
        {data && (all.length === 0 ? (
          <p className="st-meta">아직 내역이 없어요.</p>
        ) : (
          // 날짜별 묶음(머리 "11월 7일 (토)") ▸ 줄마다 이름 · +N(줄마다 긴 날짜는 뺌). 최근 것부터 shown 줄만
          <div className="st-ledger">
            {byDay(all.slice(0, shown)).map((d) => (
              <section key={d.key} className="st-ledger-day" aria-labelledby={`ledger-${d.key}`}>
                <h3 id={`ledger-${d.key}`}>{d.label}</h3>
                <ul>
                  {d.items.map((e, i) => (
                    <li key={`${e.createdAt}-${i}`}>
                      <span>{POINT_EVENT_LABELS[e.eventType]}</span>
                      <strong data-minus={e.amount < 0 || undefined}>
                        {e.amount > 0 ? `+${e.amount}` : e.amount}
                      </strong>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        ))}
        {/* 서버에 더 있는지는 받아 둔 줄 수로 본다: 쪽 번호로 보면 마지막 쪽을 받는 동안(page가 먼저 오름) 단추가 잠깐 사라졌다 다시 생겼음 */}
        {data && (shown < all.length || all.length < data.totalElements) && (
          <button type="button" className="st-ledger-more" disabled={points.isFetching}
            onClick={() => {
              // 받아 둔 줄이 모자라면 다음 쪽을 받는다(쪽 크기는 서버 응답 size)
              if (shown + MORE > all.length && all.length < data.totalElements) setPage((n) => n + 1)
              setShown((n) => n + MORE)
            }}>
            지난 내역 더 보기
          </button>
        )}
      </section>
    </main>
  )
}
