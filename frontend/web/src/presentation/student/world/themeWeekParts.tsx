import { useState } from 'react'
import type { ReactNode } from 'react'
import { candidateFacts } from '../../../domain/retention.ts'
import { candidateFace } from './candidateFace.ts'
import type { WeeklyTheme, WeeklyThemeDay } from '../../../domain/retention.ts'
import { Companion } from './Companion.tsx'
import { useLook } from './lookContext.ts'
import { SpeechBubble } from './SpeechBubble.tsx'

/** 그날 단서의 근거(#647): 특징 이름과 후보별 값. 특징 표가 없으면 그리지 않는다. */
export function ClueFacts({ day, compact = false }: { day: WeeklyThemeDay; compact?: boolean }) {
  if (!day.clueFeature || !day.clueFacts?.length) return null
  return (
    // 한 문단으로(한 화면에 담기게): "도토리를 먹나요 · 다람쥐 우체부 먹어요 · 고양이 빵집 주인 안 먹어요 …"
    <p className={compact ? 'tw-facts tw-facts-compact' : 'tw-facts'}>
      <b className="tw-facts-name">{day.clueFeature}</b>
      {day.clueFacts.map((f) => (
        <span key={f.candidate} data-out={day.rulesOut?.includes(f.candidate) || undefined}>
          {f.candidate} <b>{f.value}</b>
        </span>
      ))}
    </p>
  )
}

/** 후보 카드에 붙는 "알아낸 것"(#647). */
export function CandidateFacts({ theme, candidate }: { theme: WeeklyTheme; candidate: string }) {
  // 엔딩 뒤에는 특징 표 전체(#715 1번): 단서로 못 얻은 특징은 "엔딩 뒤 공개"로 구분
  const facts = candidateFacts(theme, candidate)
  if (!facts.length) return null
  return (
    <ul className="tw-known" aria-label={`${candidate}에 대해 알아낸 것`}>
      {facts.map((f) => (
        <li key={f.feature} data-revealed={!f.learned || undefined}>
          {/* 단서 모음은 두 칸(왼쪽 질문 회색 · 오른쪽 값 굵게), 가운데 점은 화면 읽기용(#1110 clues) */}
          <span className="tw-known-q">{f.feature}</span><span className="tw-known-dot"> · </span><b>{f.value}</b>
          {!f.learned && <small className="tw-known-tag"> 엔딩 뒤 공개</small>}
        </li>
      ))}
    </ul>
  )
}

/**
 * 후보 얼굴 동그라미(#1110 clues 수사 보드): 목업 테마 후보는 얼굴 그림(candidateFace), 그 밖에는 이름 첫 글자.
 * 이름은 옆 글이 알려 주므로 그림은 화면 읽기에서 숨긴다.
 */
export function CandidateFace({ name, size }: { name: string; size: number }) {
  const src = candidateFace(name)
  return (
    <span className="tw-face" style={{ width: size, height: size }} data-letter={src ? undefined : true} aria-hidden="true">
      {src ? <img src={src} alt="" /> : name.trim().slice(0, 1)}
    </span>
  )
}

/** 화면 아래 동행 캐릭터 말풍선(시안 mb-dock). "괜찮아"로 접으면 "도와줘" 작은 버튼으로 다시 부른다. */
export function BuddyBubble({ text, children }: { text: string; children?: ReactNode }) {
  const { companion, worn } = useLook()
  const [hidden, setHidden] = useState(false)
  if (hidden)
    return (
      <button type="button" className="tw-buddy-mini" onClick={() => setHidden(false)} aria-label="동행 캐릭터 부르기">
        <span aria-hidden="true">
          <Companion kind={companion} worn={worn} size={48} decorative />
        </span>
        도와줘
      </button>
    )
  return (
    <div className="tw-buddy">
      <span className="tw-buddy-face" aria-hidden="true">
        <Companion kind={companion} worn={worn} size={84} decorative />
      </span>
      <SpeechBubble tail="left" className="tw-bubble" role="status" aria-live="polite">
        <p>{text}</p>
        <div className="tw-bubble-actions">
          {children}
          <button type="button" className="tw-bubble-btn" onClick={() => setHidden(true)}>
            괜찮아
          </button>
        </div>
      </SpeechBubble>
    </div>
  )
}
