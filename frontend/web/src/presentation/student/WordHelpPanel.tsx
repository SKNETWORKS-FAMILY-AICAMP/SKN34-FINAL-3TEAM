import { Fragment, useEffect, useRef, useState } from 'react'
import { BookOpen, X } from 'lucide-react'
import type { CompanionId } from '../../domain/studentLook.ts'
import { companionLabel } from '../../domain/studentLook.ts'
import type { WordHelp, WordSense } from '../../domain/learning.ts'
import { WORD_QUESTION_MAX } from '../../domain/learning.ts'
import { useAskWord } from '../../data/classroom/useClassroom.ts'
import { ErrorNotice } from '../shared/ClassroomParts.tsx'
import { Companion } from './world/Companion.tsx'
import { useLook } from './world/lookContext.ts'

type Turn = { id: number; question: string; answer: WordHelp }
const KEEP = 5

/** 사전 이름·라이선스 링크 한 줄(출처 목록의 한 칸) */
function SenseSource({ sense }: { sense: WordSense }) {
  const name = sense.attribution ?? sense.source
  return <small className="st-word-cite">
    {sense.sourceUrl?.startsWith('https://')
      ? <a href={sense.sourceUrl} target="_blank" rel="noopener noreferrer">{name}</a>
      : name}
    {sense.license?.startsWith('https://') && <>
      {' · '}<a href={sense.license} target="_blank" rel="noopener noreferrer">
        {sense.license.includes('creativecommons.org') ? 'CC BY-SA 2.0 KR' : '공공누리 1유형'}
      </a>
    </>}
  </small>
}
/** 이번 대화에 나온 사전(이름·주소·라이선스가 같으면 한 번만). easy: 그 사전 뜻을 쉬운 말로 바꾼 답(EXPLAINED)이 있었는지 */
function usedSources(turns: Turn[]) {
  const seen = new Map<string, { sense: WordSense; easy: boolean }>()
  for (const turn of turns)
    for (const sense of turn.answer.senses) {
      const key = [sense.attribution ?? sense.source, sense.sourceUrl ?? '', sense.license ?? ''].join('|')
      const easy = turn.answer.state === 'EXPLAINED'
      const found = seen.get(key)
      if (!found) seen.set(key, { sense, easy })
      else if (easy) found.easy = true
    }
  return [...seen.values()]
}

/**
 * 낱말 도우미 (FN-LRN-21, #599 → #1110 help 대화형 쪽지). 동행 캐릭터가 국립국어원 사전 뜻을 쉬운 말로 알려 준다.
 * 묻고 답한 내용은 이 화면에만 두고 저장하지 않는다(최근 5개). 작성 중인 답·초안은 건드리지 않는다.
 * 화면만 바뀜: 대화 칸(뭉치 말풍선 · 내 말풍선), 찾는 중 점 세 개, 출처는 입력 줄 위 한 줄. 응답 모양·요청은 그대로.
 */
export function WordHelpPanel({ attemptId, companion, onClose }: { attemptId: string; companion: CompanionId; onClose: () => void }) {
  const ask = useAskWord(attemptId)
  const { worn } = useLook()
  const [question, setQuestion] = useState('')
  const [turns, setTurns] = useState<Turn[]>([])
  const serial = useRef(0)
  const input = useRef<HTMLInputElement>(null)
  const log = useRef<HTMLDivElement>(null)
  useEffect(() => { input.current?.focus() }, [])
  // 새 말이 오면 대화 칸 맨 아래로
  useEffect(() => { log.current?.scrollTo({ top: log.current.scrollHeight }) }, [turns.length, ask.isPending, ask.error])
  const name = companionLabel(companion)
  const sources = usedSources(turns)
  const face = <span className="st-word-face" aria-hidden="true"><Companion kind={companion} size={40} worn={worn} decorative /></span>
  function send() {
    const text = question.trim()
    if (!text || ask.isPending) return
    void ask.mutateAsync(text).then(answer => {
      setTurns(list => [...list, { id: ++serial.current, question: text, answer }].slice(-KEEP))
      setQuestion('')
    }).catch(() => {})
  }
  return <section id="student-word-help" className="st-word-help" aria-label="낱말 도우미">
    <header className="sw-sheet-head">
      <BookOpen className="sw-sheet-ico" aria-hidden="true" />
      <strong>낱말 도우미</strong>
      <span className="sw-sheet-sub">사전에서 찾아 쉬운 말로</span>
      <button type="button" className="sw-sheet-close" aria-label="낱말 도우미 닫기" onClick={onClose}><X aria-hidden="true" /></button>
    </header>
    <div className="st-word-log" ref={log}>
      <ol className="st-word-turns" aria-live="polite">
        <li className="st-word-bot">
          {face}
          <p className="st-word-bubble"><span className="st-visually-hidden">{name}: </span>문제에서 모르는 낱말 있어? 적어 봐!</p>
        </li>
        {turns.map(turn => <Fragment key={turn.id}>
          <li className="st-word-mine">
            <p className="st-word-me"><span className="st-visually-hidden">내 질문</span>{turn.question}</p>
          </li>
          <li className="st-word-bot">
            {face}
            <div className="st-word-bubble st-word-answer">
              <span className="st-visually-hidden">{name}의 대답</span>
              {turn.answer.headword && turn.answer.state !== 'NOT_FOUND' && <strong>{turn.answer.headword}</strong>}
              <p>{turn.answer.text}</p>
              {turn.answer.example && <p className="st-word-example">예: {turn.answer.example}</p>}
              {/* 출처는 말풍선마다 붙이지 않고 입력 줄 위 한 줄로 모은다(사전 원문을 그대로 보이는 DICTIONARY_ONLY도 같음) */}
              {turn.answer.state === 'DICTIONARY_ONLY'
                ? <ul className="st-word-source">{turn.answer.senses.map((sense, index) => <li key={index}>{sense.definition}</li>)}</ul>
                : turn.answer.senses.length > 0 && (
                  <details className="st-word-source">
                    <summary>사전에 적힌 뜻 보기</summary>
                    <p>{turn.answer.senses[0].definition}</p>
                  </details>
                )}
            </div>
          </li>
        </Fragment>)}
        {ask.isPending && (
          <li className="st-word-bot">
            {face}
            <p className="st-word-bubble st-word-typing">
              <span className="st-word-dots" aria-hidden="true"><i /><i /><i /></span>
              <span className="st-visually-hidden">사전을 찾고 있어요.</span>
            </p>
          </li>
        )}
      </ol>
      <ErrorNotice error={ask.error} retry={send} />
    </div>
    {/* 출처 한 줄(작은 회색): 누르면 이번 대화에 나온 사전 이름·라이선스·링크 목록. 쉬운 말로 바꾼 답에 쓰인 사전은 옆에 "쉬운 말로 바꿈" */}
    {sources.length > 0 && (
      <details className="st-word-cites">
        <summary>뜻은 국립국어원 사전에서 가져왔어요 · <span className="st-word-cites-open">출처 보기</span></summary>
        <ul>{sources.map(({ sense, easy }, index) => <li key={index}>
          <SenseSource sense={sense} />{easy && <small className="st-word-easy"> · 쉬운 말로 바꿈</small>}
        </li>)}</ul>
      </details>
    )}
    <form className="st-word-form" onSubmit={event => { event.preventDefault(); send() }}>
      <label>
        <span className="st-visually-hidden">물어볼 낱말</span>
        <input ref={input} value={question} maxLength={WORD_QUESTION_MAX} placeholder="모르는 낱말을 적어 봐" aria-label="물어볼 낱말"
          onChange={event => setQuestion(event.target.value)} />
      </label>
      <button type="submit" className="st-word-send" disabled={!question.trim() || ask.isPending}>물어보기</button>
    </form>
  </section>
}
