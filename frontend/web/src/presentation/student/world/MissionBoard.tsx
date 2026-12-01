import type { CSSProperties } from 'react'
import { useMyPoints } from '../../../data/retention/queries.ts'
import type { ThinkingType } from '../../../domain/classroom.ts'
import { thinkingHue } from '../../../domain/studentLook.ts'
import { Companion } from './Companion.tsx'
import { useLook } from './lookContext.ts'
import { STEPS } from './missionSteps.ts'

/**
 * 문제 푸는 흐름의 말판(보드게임 길, #1110 polish 2-2). 미션 안내·쓰기·기다리기·피드백·마무리 위에 같은 부품.
 * 칸 이름은 STEPS 그대로. 지난 칸 ✓(크림), 지금 칸 노랑 위 뭉치, 다음 칸 번호(흰 바탕). 화면 읽기는 "5단계 중 2단계, 답변 쓰기".
 * 길 끝 보상 상자는 단계가 아니라 "이 문제를 마치면 받는 것": 이번 주 테마 문제를 처음 풀 때만 단서 1개.
 * 포인트 숫자는 넣지 않는다(MissionDone과 같은 까닭: 화면은 실제로 쌓인 포인트를 알 수 없음).
 * 지금 칸 바깥 4px 테두리는 이 미션의 생각 유형 색(thinkingHue, #1110 polish B). 유형을 모르면(안내를 불러오는 중) 테두리 없음
 */
export function MissionBoard({ current, clue, type }: { current: number; clue: boolean; type?: ThinkingType }) {
  const { companion, worn } = useLook()
  return (
    <div className="sw-board" style={type ? ({ '--sw-board-type': thinkingHue[type] } as CSSProperties) : undefined}>
      <ol className="sw-board-path" aria-label="미션 단계">
        {STEPS.map((name, i) => {
          const n = i + 1
          const state = n < current ? 'done' : n === current ? 'now' : 'next'
          return (
            <li key={name} data-state={state} aria-current={state === 'now' ? 'step' : undefined}>
              <span className="sw-board-dot" aria-hidden="true">
                {state === 'done' ? '✓' : state === 'now' ? <Companion kind={companion} size={46} worn={worn} decorative /> : n}
              </span>
              <span className="sw-board-name" aria-hidden="true">{name}</span>
              <span className="st-visually-hidden">{STEPS.length}단계 중 {n}단계, {name}{state === 'done' ? ', 마침' : ''}</span>
            </li>
          )
        })}
      </ol>
      {clue && (
        <p className="sw-board-reward">
          <svg width="22" height="22" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden="true" focusable="false">
            <circle cx="13" cy="13" r="8" />
            <path d="M19 19l8 8" />
          </svg>
          <span className="st-visually-hidden">이 문제를 마치면 </span>단서 1개
        </p>
      )}
    </div>
  )
}

/** 오른쪽 위 포인트 동전(#1110 polish 2-2): 홈과 같은 잔액(useMyPoints). 값이 없으면(로딩·실패) 숨김. 읽기 전용이라 누르는 기능·테두리 없음 */
export function PointCoin({ childId }: { childId: string | undefined }) {
  const points = useMyPoints(childId)
  const balance = points.error ? null : points.data?.balance
  if (balance == null) return null
  return (
    <p className="sw-coin">
      <span className="sw-coin-p" aria-hidden="true">P</span>
      <span className="st-visually-hidden">내 포인트 </span>
      {balance}
    </p>
  )
}
