import type { LearningMission } from '../../domain/learning.ts'
import { ThinkingTag } from './world/ThinkingTag.tsx'
import { BookOpen, Lightbulb, Pencil, Volume2, X } from 'lucide-react'
import { comparisonAnswerText } from '../../domain/learning.ts'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useSession } from '../auth/sessionContext.ts'
import { useBlocker, useNavigate } from 'react-router'
import { ReportProblem } from '../service/ReportProblem.tsx'
import { useAttempt, useAttemptComparison, useLearningActions, isDemo } from '../../data/classroom/useClassroom.ts'
import { DraftConflictError } from '../../data/classroom/errors.ts'
import {
  answerText,
  blankAnswer,
  canAddAnswer,
  canFinish,
  latestFeedback,
  revealText,
  validateAnswer,
  studentThinkingLabels,
} from '../../domain/classroom.ts'
import type { AnswerContent, Attempt, Draft, Reflection } from '../../domain/classroom.ts'
import { ErrorNotice, MemoCanvas, Modal } from '../shared/ClassroomParts.tsx'
import type { MemoStroke } from '../shared/ClassroomParts.tsx'
import { StartError } from './startBlock.tsx'
import { startBlockedMessage } from '../../domain/studentStart.ts'
import { MissionScene } from './MissionScene.tsx'
import { Companion } from './world/Companion.tsx'
import { MissionDone } from './world/MissionDone.tsx'
import { MissionBoard, PointCoin } from './world/MissionBoard.tsx'
import { Pause, Play } from 'lucide-react'
import { useRetryPlan } from './world/useRetryPlan.ts'
import { useSpeech } from './useSpeech.ts'
import { Bulb, FeedbackWaiting } from './world/FeedbackWaiting.tsx'
import { WordHelpPanel } from './WordHelpPanel.tsx'
import { useLook } from './world/lookContext.ts'
import { companionLabel } from '../../domain/studentLook.ts'
import { WAITING_HEADLINE, difficultyLabel, feedbackHeadline, followupLabel } from './world/missionSteps.ts'
import './world/mission-guide.css'
import './world/work.css'
import { ApiError } from '../../data/apiClient.ts'
import { appendMemo, memoTargets } from '../../domain/memoTransfer.ts'
import { hasTypedText, markInput, measureTiming, startRound } from '../../domain/answerTiming.ts'
import type { AnswerTiming, TimingRound } from '../../domain/answerTiming.ts'

/** onCompleted: 돌아보기까지 저장해 학습을 마무리한 직후(없으면 onBack). 엔딩이 되면 이야기의 끝으로 보내는 데 쓴다(#440). */
export function StudentWorkPage({ attemptId, onBack, onHome, onCompleted }: { attemptId: string; onBack: () => void; onHome?: () => void; onCompleted?: () => void }) {
  // 한 화면 고정(st-fit)을 뺌: 낮은 창의 마무리·돌아보기에서 흰 종이가 틀 안에서 스크롤하던 것을 페이지 전체 스크롤로(사용자 결정 2026-11-16)
  return <main className="sw-page" aria-label="미션 풀이"><StudentWorkContent attemptId={attemptId} onBack={onBack} onHome={onHome ?? onBack} onCompleted={onCompleted ?? onBack} /></main>
}
function StudentWorkContent({ attemptId, onBack, onHome, onCompleted }: { attemptId: string; onBack: () => void; onHome: () => void; onCompleted: () => void }) {
  const query = useAttempt(attemptId)
  if (query.isPending)
    return (
      <div className="cj-empty" role="status">
        저장된 활동을 읽고 있어요.
      </div>
    )
  if (!query.data || query.error)
    // 없는 시도 등으로 열지 못하면 메뉴가 숨겨진 막다른 화면이 되므로 돌아가는 버튼을 둔다(#648)
    return (
      <div className="st-work-missing">
        <ErrorNotice
          error={query.error}
          retry={() => {
            void query.refetch()
          }}
        />
        <div className="st-work-missing-actions">
          <button type="button" className="st-button st-primary" onClick={onHome}>홈으로</button>
          <button type="button" className="st-button" onClick={onBack}>내 공책으로</button>
        </div>
      </div>
    )
  return <StudentEditor key={attemptId} a={query.data} onBack={onBack} onCompleted={onCompleted} />
}
function StudentEditor({ a, onBack, onCompleted }: { a: Attempt; onBack: () => void; onCompleted: () => void }) {
  const { session } = useSession()
  const navigate = useNavigate()
  const attemptId = a.attemptId,
    actions = useLearningActions(),
    saveDraft = actions.save.mutateAsync
  const [draft, setDraft] = useState<Draft | null>(
    () =>
      a?.draft ?? (a ? { answer: blankAnswer(a.mission.inputType), memo: '', version: '0' } : null),
  )
  const [dirty, setDirty] = useState(false),
    [saveState, setSaveState] = useState<'SAVED' | 'DIRTY' | 'SAVING' | 'FAILED' | 'CONFLICT'>(
      'SAVED',
    )
  const [saveError, setSaveError] = useState<unknown>(null),
    [error, setError] = useState<unknown>(null)
  // 오른쪽 쪽지(#1110 help): 낱말 도우미·생각 메모는 같은 자리에 한 번에 하나만
  const [sheet, setSheet] = useState<'word' | 'memo' | null>(null),
    [hint, setHint] = useState(''),
    // 생각 열기(#1243): 지금까지 연 가장 뒤 순서와, 다 연 뒤 또 눌렀을 때 보여 줄 질문 수(0이면 안내 없음)
    [hintSeen, setHintSeen] = useState(0),
    [hintLimit, setHintLimit] = useState(0),
    [more, setMore] = useState(false)
  const memo = sheet === 'memo', words = sheet === 'word'
  // 생각 메모 탭(글 메모가 있으면 글, 없으면 그림)과 그림 선 목록(쪽지를 닫거나 탭을 바꿔도 이 화면 안에서는 남게, 저장은 안 함)
  const [memoTab, setMemoTab] = useState<'draw' | 'text'>('draw')
  const strokes = useRef<MemoStroke[]>([])
  const [inkVersion, setInkVersion] = useState(0)
  const [pen, setPen] = useState<{ color: string; erase: boolean }>({ color: PEN_COLORS[0].value, erase: false })
  const wordOpener = useRef<HTMLButtonElement>(null),
    memoOpener = useRef<HTMLButtonElement>(null)
  const [memoTarget, setMemoTarget] = useState(''),
    [memoError, setMemoError] = useState('')
  const [conflict, setConflict] = useState<Draft | null>(null),
    [backup, setBackup] = useState<Draft | null>(null)
  const [doneNow, setDoneNow] = useState(false),
    // 돌아보기를 막 저장함: 미션 완료 화면(#807, 시안 SC-02-012)을 띄운다
    [difficulty, setDifficulty] = useState<Reflection['difficulty'] | ''>(''),
    [reflection, setReflection] = useState('')
  const editVersion = useRef(0),
    // 같은 키로 다시 보낼 때 처음 잰 시간을 그대로 보낸다(core 멱등 비교가 본문 전체라 값이 바뀌면 422, P28)
    submission = useRef<{ signature: string; key: string; timing: AnswerTiming } | null>(null)
  // 생각·작성 시간 측정(P28): 답변 차례(최초·되묻기마다)의 표시 시각과 첫 입력 시각
  const timing = useRef<TimingRound | null>(null)
  const timingRound = latestFeedback(a)?.followup?.followupId ?? `v${a.answers.length}`
  const draftRef = useRef(draft)
  draftRef.current = draft
  useEffect(() => {
    if (timing.current?.round === timingRound) return
    // 화면을 열 때 답 칸에 복원된 글이 있으면 새로고침 뒤 이어하기라 첫 입력 시각을 모른다(null)
    const resumed = !timing.current && !!draftRef.current && hasTypedText(draftRef.current.answer)
    timing.current = startRound(timingRound, performance.now(), resumed)
  }, [timingRound])
  const resumedFeedback = useRef<string | null>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const result = useRef<HTMLDivElement>(null)
  const [focusAnswerId, setFocusAnswerId] = useState<string | null>(null)
  useEffect(() => { title.current?.focus() }, [])
  const requestFeedback = actions.feedback.mutateAsync
  useEffect(() => {
    const last = a.answers.at(-1)
    if (
      !last ||
      // feedback은 공개 계약상 필수지만, 화면을 연 채로 시도 기록이 바뀌어(목업 시험의 feedback: null 등) 비어 와도
      // 이어받기 효과가 화면 전체를 오류 화면으로 바꾸지 않게 한다(#847 렌더 오류 "reading 'status'")
      !['PENDING', 'RUNNING'].includes(last.feedback?.status ?? '') ||
      resumedFeedback.current === last.answerId ||
      actions.submit.isPending ||
      actions.feedback.isPending
    )
      return
    resumedFeedback.current = last.answerId
    void requestFeedback({ attempt: a, answerId: last.answerId }).catch(setError)
  }, [a, requestFeedback, actions.submit.isPending, actions.feedback.isPending])
  const [notice, setNotice] = useState('')
  const speech = useSpeech()
  const [retryAction, setRetryAction] = useState<(() => Promise<unknown>) | null>(null)
  const [leaveOpen, setLeaveOpen] = useState(false)
  const blocker = useBlocker((dirty || saveState === 'SAVING') && !a.finishedAt)
  const stay = () => {
    setLeaveOpen(false)
    if (blocker.state === 'blocked') blocker.reset()
  }
  const exit = () => {
    if (blocker.state === 'blocked') blocker.proceed()
    else onBack()
  }
  useEffect(() => {
    if (!dirty) return
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', beforeUnload)
    return () => window.removeEventListener('beforeunload', beforeUnload)
  }, [dirty])
  function back() {
    if (dirty || saveState === 'SAVING') setLeaveOpen(true)
    else onBack()
  }
  const store = useCallback(
    async (snapshot: Draft, version: number) => {
      setSaveState('SAVING')
      setSaveError(null)
      try {
        const saved = await saveDraft({ id: attemptId, draft: snapshot })
        setDraft((current) =>
          current ? { ...current, version: saved.version, savedAt: saved.savedAt } : saved,
        )
        if (editVersion.current === version) {
          setDirty(false)
          setSaveState('SAVED')
          return true
        } else {
          setSaveState('DIRTY')
          return false
        }
      } catch (e) {
        setSaveError(e)
        if (e instanceof DraftConflictError) {
          setConflict(e.latest)
          setLeaveOpen(false)
          setSaveState('CONFLICT')
        } else setSaveState('FAILED')
        return false
      }
    },
    [attemptId, saveDraft],
  )
  useEffect(() => {
    if (
      !dirty ||
      !draft ||
      !a ||
      a.finishedAt ||
      a.status === 'COMPLETED' ||
      ['FAILED', 'CONFLICT', 'SAVING'].includes(saveState) ||
      actions.submit.isPending
    )
      return
    const timer = setTimeout(() => {
      void store(structuredClone(draft), editVersion.current)
    }, 600)
    return () => clearTimeout(timer)
    // 저장 요청의 내부 상태가 아니라 입력과 명시적인 저장 상태로 제어합니다.
  }, [dirty, draft, a, saveState, actions.submit.isPending, store])
  const change = (answer: AnswerContent) => {
    // 직접 입력·'시작 문장'·'메모를 답에 넣기' 모두 첫 입력으로 본다(보호자 받아쓰기 표시·고르기는 글이 아니라 제외)
    if (timing.current && draft) timing.current = markInput(timing.current, draft.answer, answer, performance.now())
    editVersion.current++
    setDraft((current) => (current ? { ...current, answer } : current))
    setDirty(true)
    if (!['FAILED', 'CONFLICT', 'SAVING'].includes(saveState)) setSaveState('DIRTY')
  }
  // 대기 표시 시작 시각(#847): 처음 요청·"피드백 다시 받기"는 요청을 보낸 시각. 없으면 마지막 답의 submittedAt(이어받기)
  const [waitStart, setWaitStart] = useState<{ answerId: string; at: number } | null>(null)
  async function feedback() {
    if (!a?.answers.length) return
    setError(null)
    // "다시 확인하기"(RUNNING)는 같은 처리를 다시 보는 것이라 시작 시각을 그대로 둔다
    const last = a.answers.at(-1)!
    if (last.feedback?.status === 'FAILED') setWaitStart({ answerId: last.answerId, at: Date.now() })
    try {
      await actions.feedback.mutateAsync({ attempt: a, answerId: a.answers.at(-1)!.answerId })
    } catch (e) {
      setRetryAction(() => feedback)
      setError(e)
    }
  }
  // 자동 저장(입력 600ms 뒤) 중에 "다 썼어요"를 누르면 그 클릭을 기억해 두었다가 저장이 끝나면 보낸다.
  // 예전에는 저장 중 버튼이 잠겨 그 사이 누른 클릭이 아무 반응 없이 사라졌다(실서버 E2E 2026-11-16 발견).
  // 저장과 제출이 동시에 나가지 않게 하는 원래 목적은 그대로다
  const [submitQueued, setSubmitQueued] = useState(false)
  useEffect(() => {
    // 저장이 끝나는 순간 한 번만 보낸다(sendQueued는 렌더마다 새로 만들어지는 함수라 의존성에 넣지 않음)
    if (submitQueued && saveState !== 'SAVING' && !actions.save.isPending) void sendQueued()
  }, [submitQueued, saveState, actions.save.isPending]) // eslint-disable-line react-hooks/exhaustive-deps
  async function sendQueued() {
    setSubmitQueued(false)
    if (saveState !== 'CONFLICT') await submit()
  }
  async function submit() {
    if (!draft || !a) return
    const message = validateAnswer(draft.answer, a.mission)
    if (message) {
      setError(
        new ApiError({ status: 422, code: 'ANSWER_INCOMPLETE', title: message, retryable: false }),
      )
      return
    }
    const signature = JSON.stringify({
      answer: draft.answer,
      followupId: latestFeedback(a)?.followup?.followupId,
    })
    if (submission.current?.signature !== signature)
      submission.current = {
        signature,
        key: crypto.randomUUID(),
        timing: measureTiming(timing.current, draft.answer, performance.now()),
      }
    setError(null)
    setNotice('')
    try {
      const saved = await actions.submit.mutateAsync({
        id: a.attemptId,
        answer: draft.answer,
        key: submission.current!.key,
        followupId: latestFeedback(a)?.followup?.followupId,
        timing: submission.current!.timing,
      })
      resumedFeedback.current = saved.answers.at(-1)!.answerId
      setFocusAnswerId(saved.answers.at(-1)!.answerId)
      setDirty(false)
      setSaveState('SAVED')
      setMore(false)
      setDraft((current) =>
        current
          ? {
              ...current,
              version: saved.draft?.version ?? current.version,
              answer: blankAnswer(a.mission.inputType),
            }
          : null,
      )
      // 답변 저장이 끝난 뒤 같은 answerId의 피드백을 별도 요청한다.
      setWaitStart({ answerId: saved.answers.at(-1)!.answerId, at: Date.now() })
      try {
        await actions.feedback.mutateAsync({
          attempt: saved,
          answerId: saved.answers.at(-1)!.answerId,
        })
      } catch (e) {
        setRetryAction(() => feedback)
        setError(e)
      }
    } catch (e) {
      setRetryAction(() => submit)
      setError(e)
    }
  }
  async function finish() {
    if (!a) return
    setError(null)
    try {
      if (dirty && draft && !(await store(structuredClone(draft), editVersion.current))) return
      await actions.finish.mutateAsync(a.attemptId)
    } catch (e) {
      setRetryAction(() => finish)
      setError(e)
    }
  }
  async function complete() {
    if (!a || !difficulty) {
      setNotice('이번 활동이 어땠는지 하나 골라 주세요.')
      return
    }
    try {
      await actions.reflect.mutateAsync({
        id: a.attemptId,
        reflection: { difficulty, text: reflection },
      })
      // 바로 공책으로 가지 않고 미션 완료 화면(엔딩이 됐으면 그 화면이 onCompleted로 이야기의 끝으로 보냄, #807)
      setDoneNow(true)
    } catch (e) {
      setRetryAction(() => complete)
      setError(e)
    }
  }
  const { companion, worn } = useLook()
  const finishRef = useRef<HTMLDivElement>(null)
  const howwasAlert = useRef<HTMLParagraphElement>(null)
  // 끝낸 문제의 다시 풀기: 테마 문제는 토요일·프리미엄 일요일만 오늘 장면으로 THEME_REVIEW, 평일은 안내(#807, 사용자 결정 2026-11-23)
  const retry = useRetryPlan(!!a.themeScene, a.mission.id, session?.child?.id, a.status === 'COMPLETED')
  useEffect(() => { if (notice) howwasAlert.current?.scrollIntoView({ block: 'nearest' }) }, [notice])
  // '더 보기'는 창 대신 그 칸을 펼침: 펼친 동안은 한 화면 맞춤을 풀어 이어 붙임(칸 안 자름), '접기'로 되돌림(사용자 결정 2026-11-23)
  const [expandedBy, setExpandedBy] = useState<string | null>(null)
  // 판정 신고는 판정 ID로, 판정 전이면 신고하지 않음 (learning #146)
  const reportJudgmentId = latestFeedback(a)?.judgment?.judgmentId
  // retryable:false면 다시 요청해도 같은 실패라 재요청 버튼 대신 안내 (api-spec 3.2)
  const feedbackFinal = error instanceof ApiError && error.problem.retryable === false
  const f = latestFeedback(a),
    writing = !a.finishedAt && (a.answers.length === 0 || more) && canAddAnswer(a),
    guide = writing && draft ? writingGuide(draft.answer, more, a.mission.choices?.length ?? 0) : null,
    // 테마 문제의 그날 대화 마지막 줄(뭉치가 오늘 문제로 잇는 말, 마지막 줄은 늘 뭉치 — #782·#807). 대화가 없거나 EXTRA면 없음
    hook = a.themeScene?.dialogue.at(-1) ?? null
  useEffect(() => {
    if (!focusAnswerId || writing || !result.current) return
    result.current.focus()
    setFocusAnswerId(null)
  }, [focusAnswerId, writing])
  // 피드백 대기(#847): 마지막 답이 PENDING·RUNNING이거나 피드백 요청 중. 저장 중 눌러 기다리는 것(submitQueued)과
  // 답을 보내는 중(submit)은 아직 답 쓰기 화면이라 버튼 문구만 바꾼다. "다시 확인하기"가 뜬 RUNNING도 대기 표시를 같이 보인다
  const lastAnswer = a.answers.at(-1)
  // 말판 지금 칸(#1110 polish 2-2): 쓰기 2, 기다리기·피드백 3, 마무리 4. 길 끝 단서 상자·"단서 받기" 문구는 테마 문제 처음 풀이만(MissionDone과 같은 규칙)
  const boardStep = writing ? 2 : !a.finishedAt ? 3 : 4
  const clueReward = !!a.themeScene && a.context !== 'THEME_REVIEW'
  const waiting = !a.finishedAt && !!f && (f.status === 'PENDING' || f.status === 'RUNNING' || actions.feedback.isPending)
  // 바로 이어 쓰기(#1110 v2 add1 B): 서술형(테마 서술형 포함)이고 되묻기에 답할 수 있을 때만. 고르기 등은 예전처럼 쓰기 화면
  const inlineAnswer = !waiting && canAddAnswer(a) && a.answers.length > 0 && a.mission.inputType === 'NARRATIVE' && draft?.answer.inputType === 'NARRATIVE'
    ? draft.answer : null
  // 제목: 아직 못 찾은 요소가 있으면 그 이름 + " 쓰기"(예: 까닭 하나 더 쓰기), 없으면 되묻기 종류, 그것도 없으면 기본
  const inlineTodo = f?.judgment?.elements?.find((e) => !e.satisfied)?.label
  const inlineTitle = inlineTodo ? `${inlineTodo} 쓰기` : f?.followup ? followupLabel(f.followup.type) : '까닭 하나 더 쓰기'
  const waitStartedAt = waitStart && waitStart.answerId === lastAnswer?.answerId ? waitStart.at : undefined
  // 대기 화면 "움직임 줄이기"(#847, WCAG 2.2.2 "5초 넘게 움직이는 것은 멈출 수 있어야", 이슈 지침 "MissionScene 방식"):
  // 기본은 OS 설정을 따르고, 체크하면 멈춘 그림 + 문구만. MissionScene처럼 OS가 줄이기면 체크를 풀 수 없다.
  // 이 화면에 머무는 동안은 다음 답의 대기에도 그대로 둔다
  const [reduceMotion, setReduceMotion] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const changed = () => setReduceMotion(media.matches)
    media.addEventListener('change', changed)
    return () => media.removeEventListener('change', changed)
  }, [])
  // 결과가 오면 상자는 바로 보여 주고 그 위에 "찾았다!"와 켜지는 전구("?"가 전구로)를 0.5초 겹친다(움직임 줄이기면 켜진 전구 그림만)
  const wasWaiting = useRef(false)
  const [found, setFound] = useState(false)
  useEffect(() => {
    const arrived = wasWaiting.current && !waiting && f?.status === 'DONE'
    wasWaiting.current = waiting
    if (!arrived) return
    setFound(true)
    const timer = setTimeout(() => setFound(false), 550)
    return () => {
      clearTimeout(timer)
      setFound(false)
    }
  }, [waiting, f?.status])
  /** 고르기 문제를 맞힌 피드백: 뭉치는 해냈어 얼굴, "찾았다!"·"?"는 쓰지 않는다(찾는 중일 때만) */
  const solved = f?.status === 'DONE' && f.judgment?.result === 'CORRECT'
  /** 되묻기 없이 정답으로 끝난 피드백: 큰 "정답이야!" + 칭찬 한 줄(#1110 fix_fbok) */
  const okOnly = solved && !f?.followup
  const pending =
    actions.submit.isPending ||
    actions.feedback.isPending ||
    actions.finish.isPending ||
    actions.reflect.isPending ||
    actions.save.isPending
  const targets = draft ? memoTargets(draft.answer) : []
  const selectedMemoTarget = targets.some((t) => t.id === memoTarget)
    ? memoTarget
    : targets[0]?.id ?? ''
  // 읽는 중에 같은 단추를 다시 누르면 멈춘다(#1179 DEF-11). 화면을 떠나면 useSpeech가 멈춘다
  const read = (text: string = a.mission.question) => {
    if (!speech.toggle(text)) setNotice('이 화면에서는 읽어 주기를 쓸 수 없어요.')
  }
  const saveLine = (
    <div className="ux-save-line sw-save" role="status">
      {!a.finishedAt && draft && (
        <span>
          {
            {
              SAVED: isDemo ? '저장했어요(모의)' : '저장했어요',
              DIRTY: '아직 저장 전이에요',
              SAVING: '저장하고 있어요',
              FAILED: '저장하지 못했어요. 쓴 글은 그대로 있어요.',
              CONFLICT: '다른 곳에서 쓴 글이 있어요. 어느 쪽을 쓸지 골라 주세요.',
            }[saveState]
          }
        </span>
      )}
      {!a.finishedAt && draft?.savedAt && (
        <time dateTime={draft.savedAt}>
          마지막 저장 ·{' '}
          {new Date(draft.savedAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })}
        </time>
      )}
    </div>
  )
  // 쪽지 닫기: 닫으면 그 쪽지를 연 단추로 초점을 돌려준다(Esc·× 같음)
  const closeSheet = () => {
    const opener = sheet === 'word' ? wordOpener : memoOpener
    setSheet(null)
    requestAnimationFrame(() => opener.current?.focus())
  }
  const closeRef = useRef(closeSheet)
  closeRef.current = closeSheet
  // 쪽지는 모달이 아니라 초점이 쪽지 밖(답 칸 등)에 있어도 Esc로 닫는다. 모달(role=dialog)이 떠 있으면 모달 몫으로 둔다
  useEffect(() => {
    if (!sheet) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('[role="dialog"]')) return
      e.preventDefault()
      closeRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [sheet])
  const toggleMemo = () => {
    if (memo) return closeSheet()
    const tab = draft?.memo.trim() ? 'text' : 'draw'
    setMemoTab(tab)
    setSheet('memo')
    // 열면 고른 탭으로 초점(쪽지 안에서 바로 탭·Esc를 쓸 수 있게)
    requestAnimationFrame(() => document.getElementById(`sw-memo-tab-${tab}`)?.focus())
  }
  const memoToggle = (
    <button ref={memoOpener} type="button" className="sw-memo-toggle" aria-pressed={memo} disabled={!!a.finishedAt} onClick={toggleMemo}>
      <Pencil aria-hidden="true" />생각 메모 · 나만 보기
    </button>
  )
  // 탭 키보드(왼쪽·오른쪽 화살표, Home·End): 두 탭 사이를 옮기고 그 탭으로 초점
  const memoTabKey = (e: { key: string; preventDefault: () => void }) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return
    e.preventDefault()
    const next = e.key === 'Home' ? 'draw' : e.key === 'End' ? 'text' : memoTab === 'draw' ? 'text' : 'draw'
    setMemoTab(next)
    requestAnimationFrame(() => document.getElementById(`sw-memo-tab-${next}`)?.focus())
  }
  // 생각 메모 쪽지(#1110 help, 시안 help_memo): 연노랑 쪽지, [그림] [글] 탭. 글 메모·옮기기 기능은 그대로
  const memoPanel = memo && draft && (
    <section className="sw-memo" aria-label="생각 메모">
      <span className="sw-memo-tape" aria-hidden="true" />
      <header className="sw-sheet-head">
        <Pencil className="sw-sheet-ico" aria-hidden="true" />
        <strong>생각 메모</strong>
        <span className="sw-sheet-sub">나만 봐요 · 부모님도 못 봐요</span>
        <button type="button" className="sw-sheet-close" aria-label="생각 메모 닫기" onClick={closeSheet}><X aria-hidden="true" /></button>
      </header>
      <div className="sw-memo-tabs" role="tablist" aria-label="메모 종류" onKeyDown={memoTabKey}>
        {(['draw', 'text'] as const).map((t) => (
          <button key={t} type="button" role="tab" id={`sw-memo-tab-${t}`} aria-selected={memoTab === t} aria-controls={`sw-memo-${t}`}
            tabIndex={memoTab === t ? 0 : -1} onClick={() => setMemoTab(t)}>
            {t === 'draw' ? '그림' : '글'}
          </button>
        ))}
      </div>
      {memoTab === 'draw' ? (
        <div className="sw-memo-draw" role="tabpanel" id="sw-memo-draw" aria-labelledby="sw-memo-tab-draw">
          <MemoCanvas strokes={strokes} color={pen.color} erase={pen.erase} redraw={inkVersion} tools={false} />
          <div className="sw-memo-tools" role="group" aria-label="그리기 도구">
            {PEN_COLORS.map((c) => (
              <button key={c.value} type="button" className="sw-pen" style={{ background: c.value }} aria-label={`${c.name} 펜`}
                aria-pressed={!pen.erase && pen.color === c.value} onClick={() => setPen({ color: c.value, erase: false })} />
            ))}
            <button type="button" className="sw-tool" aria-pressed={pen.erase} onClick={() => setPen((p) => ({ ...p, erase: true }))}>지우개</button>
            <button type="button" className="sw-tool" onClick={() => { strokes.current.pop(); setInkVersion((v) => v + 1) }}>
              <span aria-hidden="true">↶ </span>하나 지우기
            </button>
            <button type="button" className="sw-tool" onClick={() => { strokes.current = []; setInkVersion((v) => v + 1) }}>다 지우기</button>
          </div>
          <small className="sw-memo-note">그림은 이 화면에서만 보여요. 글 메모는 저장돼요.</small>
        </div>
      ) : (
      <div className="sw-memo-text" role="tabpanel" id="sw-memo-text" aria-labelledby="sw-memo-tab-text">
      <label className="cj-field">
        글 메모
        <textarea
          data-testid="private-memo"
          value={draft.memo}
          maxLength={1200}
          disabled={!!a.finishedAt}
          onChange={(e) => {
            editVersion.current++
            setDraft({ ...draft, memo: e.target.value })
            setDirty(true)
            if (!['FAILED', 'CONFLICT', 'SAVING'].includes(saveState))
              setSaveState('DIRTY')
          }}
        />
      </label>
      {targets.length ? (
        <>
          <label className="cj-field">
            옮길 답변 칸
            <select
              aria-label="옮길 답변 칸"
              value={selectedMemoTarget}
              onChange={(e) => {
                setMemoTarget(e.target.value)
                setMemoError('')
              }}
            >
              {targets.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
          </label>
          {!writing && (
            <p>답을 쓰는 중에만 옮길 수 있어요.</p>
          )}
          <button
            type="button"
            className="sw-memo-move"
            disabled={!writing || pending || saveState === 'CONFLICT' || !draft.memo.trim()}
            onClick={() => {
              try {
                change(appendMemo(draft.answer, draft.memo, selectedMemoTarget))
                setMemoError('')
                setNotice('메모를 답에 붙였어요.')
                closeSheet()
              } catch (e) {
                setMemoError(e instanceof Error ? e.message : '메모를 옮기지 못했어요. 다시 해 볼까요?')
              }
            }}
          >
            메모를 답에 옮기기
          </button>
          {memoError && <p role="alert">{memoError}</p>}
        </>
      ) : (
        <p>이 문제는 답 칸에서 직접 골라 주세요.</p>
      )}
      </div>
      )}
    </section>
  )
  const alerts = (
    <>
      {/* 마무리 화면의 안내(난이도 안 고름)는 어땠나요 칸 안에 띄운다 */}
      {notice && !(a.finishedAt && a.status !== 'COMPLETED') && (
        <p className="ux-error" role="alert">
          {notice}
        </p>
      )}
      <ErrorNotice
        error={error}
        retry={
          retryAction
            ? () => {
                void retryAction()
              }
            : undefined
        }
      />
      <ErrorNotice
        error={saveError}
        retry={
          saveState === 'FAILED'
            ? () => {
                setSaveState('DIRTY')
                setDirty(true)
              }
            : undefined
        }
      />
      {saveState === 'CONFLICT' && !conflict && (
        <button
          type="button"
          className="cj-secondary"
          onClick={() => {
            if (saveError instanceof DraftConflictError) setConflict(saveError.latest)
          }}
        >
          다시 비교하기
        </button>
      )}
      {backup && (
        <details className="ux-backup">
          <summary>바꾸기 전 글 보기</summary>
          <p>{answerText(backup.answer)}</p>
        </details>
      )}
    </>
  )
  // 판정 결과 오류 신고(learning #146): 결과를 보여 주는 칸 아래에 둔다
  const report = reportJudgmentId && (
    <div className="sw-report">
      <ReportProblem targetType="JUDGMENT" targetId={reportJudgmentId}/>
    </div>
  )
  // 고르기·순서·분류는 정답 키로 전부 맞음/전부 아님이라 스티커·형광펜이 뜻이 없음(FeedbackFacade.withAnswerKey)
  const thoughtful = !CLOSED_TYPES.includes(a.mission.inputType)
  // 스티커를 누른 요소만 그 근거 구절에 형광펜(사용자 결정 2026-11-20). 처음에는 첫째로 찾은 스티커를 눌린 채로 보여 줘
  // 스티커와 형광펜이 짝이라는 걸 안내 글 없이 알게 한다(#1093 E2 D안: 회색 "눌러 봐"가 꺼진 단추처럼 보였다). 다시 누르면 꺼짐
  const marks = thoughtful ? foundMarks(a.checklist ?? [], a.answers.map((v) => v.text)) : []
  const firstFound = marks[0]?.id
    ?? (thoughtful && lastAnswer ? foundMarks(lastAnswer.feedback?.judgment?.elements ?? [], [lastAnswer.text])[0]?.id : undefined)
    ?? null
  const [picked, setPicked] = useState<string | null | undefined>(undefined)
  const lit = picked === undefined ? firstFound : picked
  const onLit = (id: string) => setPicked(lit === id ? null : id)
  const answerVersions = (compact = false) => a.answers.map((v, i) => (
    <section className="ux-answer-version sw-version" key={v.answerId} aria-label={v.version === 1 ? '처음 남긴 답' : `덧붙인 답 ${v.version - 1}`}
      data-reading={(!compact && waiting && i === a.answers.length - 1) || undefined}>
      {!(compact && a.answers.length === 1) && <small>{v.version === 1 ? '처음 남긴 답' : `덧붙인 답 ${v.version - 1}`}</small>}
      <p className="cj-quote">{(() => {
        const body = highlight(v.text, (compact ? marks
          : thoughtful ? foundMarks(v.feedback.judgment?.elements ?? [], [v.text]) : []).filter((m) => m.id === lit))
        // 기다리는 동안 읽는 답: 글자 줄을 따라 형광 띠(인라인 배경을 줄마다 나눠 그림, #1110 add2 11')
        return !compact && waiting && i === a.answers.length - 1 ? <span className="sw-read-text">{body}</span> : body
      })()}</p>
      {/* 마지막 답의 되묻기는 오른쪽 피드백 상자가 보여 주므로 이전 답의 되묻기만(같은 질문 두 번 방지). 마무리 칸(compact)은 글만(시안 Finish) */}
      {!compact && v.feedback.followup && i < a.answers.length - 1 && (
        <div className="ux-timeline-question sw-asked">
          <small>{followupLabel(v.feedback.followup.type)}</small>
          <p>{v.feedback.followup.question}</p>
        </div>
      )}
    </section>
  ))
  return (
    <section className="st-work sw-work" aria-label="미션 작성기">
      {/* 머리 줄(#1110 polish 2-1): 돌아가기 + 미션 이름(늘 보임) | 생각 메모 + 포인트 동전. 과목·생각 종류는 왼쪽 문제 카드 꼬리표로 */}
      <header className="mg-top sw-top sw-flow-top">
        <div className="sw-head">
          <button type="button" className="mg-back" onClick={back}>
            <span aria-hidden="true">← </span>공책으로
          </button>
          <div className="sw-title">
            <h1 ref={title} tabIndex={-1}>{a.mission.title}</h1>
          </div>
        </div>
        <div className="sw-top-side">
          {!a.finishedAt && memoToggle}
          <PointCoin childId={session?.child?.id} />
        </div>
      </header>
      <MissionBoard current={boardStep} clue={clueReward} type={a.mission.thinkingType} />
      <div className="sw-flow" data-step={boardStep}>
      {writing && draft ? (
        // 쓰기(#1110 add2 10' 뭉치와 주고받기): 왼쪽 뭉치 + 뭉치 말풍선(문제 그림·문제·읽어 주기·생각 열기·낱말 물어보기),
        // 그 아래 오른쪽에 시작 문장 줄, 내 말풍선(크림: 답 칸·저장 상태·보호자 표시·글자 수·보내기). 큰 장면 칸은 말풍선 안 작은 그림으로
        <>
            <section className="sw-side sw-mc-bubble sw-qcard" aria-label="질문">
              {/* 장면 그림(움직임 효과·움직임 줄이기 칸은 #440 그대로, 크기만 작게) */}
              <MissionScene mission={a.mission} pause />
              <div className="sw-qbox">
                <span className="sw-qtag st-visually-hidden" aria-hidden="true">{a.themeScene ? '오늘의 문제' : '문제'}</span>
                <ThinkingTag as="p" type={a.mission.thinkingType} className="sw-qcard-tag">{a.mission.subject} · {studentThinkingLabels[a.mission.thinkingType]}{isDemo ? ' · 화면 시연' : ''}</ThinkingTag>
                {/* 테마 문제는 그날 대화 마지막 줄(뭉치가 오늘 문제로 잇는 말)을 함께(#807) */}
                {hook && <p className="sw-hook">{hook.speaker} · {hook.text}</p>}
                <h2 className="sw-question">
                  <span className="st-visually-hidden">{companionLabel(companion)}의 질문</span>
                  {sentenceLines(a.mission.question)}
                </h2>
                <div className="sw-talk-links">
                  <button type="button" className="sw-read" aria-label={speech.speaking === a.mission.question ? '질문 읽기 멈추기' : '질문 읽어 주기'}
                    aria-pressed={speech.speaking === a.mission.question} onClick={() => read()}>
                    <Volume2 aria-hidden="true" />{speech.speaking === a.mission.question ? '멈추기' : '읽어 주기'}
                  </button>
                  <button
                    type="button"
                    className="sw-hint"
                    onClick={() => {
                      void actions.hint.mutateAsync(a.attemptId).then((opened) => {
                        // 질문을 다 연 뒤에는 서버가 마지막 질문을 다시 준다. 같은 글이라 눌러도 안 바뀐 것처럼 보이지 않게 한도를 알려 준다
                        setHintLimit(opened.seq >= opened.total && hintSeen >= opened.total ? opened.total : 0)
                        setHintSeen(Math.max(hintSeen, opened.seq))
                        setHint(opened.question)
                      }).catch(setError)
                    }}
                  >
                    <Lightbulb aria-hidden="true" />생각 열기
                  </button>
                  <button
                    type="button"
                    ref={wordOpener}
                    className="sw-word-trigger"
                    aria-expanded={words}
                    aria-controls={words ? 'student-word-help' : undefined}
                    onClick={() => setSheet(words ? null : 'word')}
                  >
                    <BookOpen aria-hidden="true" />낱말 도우미
                  </button>
                </div>
              </div>
            </section>
        <div className="sw-body sw-body-write sw-talk">
          {/* 뭉치 말풍선(흰 바탕·부드러운 그림자): 되묻기에 답하는 중이면 그 질문, 생각 열기 결과, 시작 말 한 줄 + 칩(기능 그대로) */}
          <div className="sw-talk-row">
            <span className="sw-talk-face" aria-hidden="true">
              <Companion kind={companion} size={104} worn={worn} decorative />
            </span>
            <div className="sw-hint-bubble">
              {more && f?.followup && (
                <div className="sw-ask">
                  <div>
                    <span className="sw-chip">{followupLabel(f.followup.type)}</span>
                    <p className="sw-ask-text">{f.followup.question}</p>
                    {report}
                  </div>
                </div>
              )}
              {hint && (
                <p className="sw-hint-text" role="status">
                  <span className="sw-chip">생각 열기</span> {hint}
                  {hintLimit > 0 && <small className="sw-hint-limit">생각 열기는 {hintLimit}번까지야. 지금 질문을 다시 읽어 봐!</small>}
                </p>
              )}
              {/* 시작 문장 줄: 지금 쓰는 글에 맞춘 안내 한 줄 + 시작 문장 칩(누르면 칸에 넣기) */}
              {guide && (
                <div className="sw-talk-starters">
                  <p className="sw-talk-line" role="status">{guide.line}</p>
                  {guide.starters.length > 0 && (
                    <div className="sw-starters" role="group" aria-label="이렇게 시작해 봐">
                      {guide.starters.map((s) => (
                        <button type="button" key={s.text} className="sw-starter" data-optional={s.optional || undefined}
                          onClick={() => change(s.apply(draft.answer))}>
                          {s.text}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
          <section className="sw-panel sw-mine" data-type={a.mission.inputType} aria-labelledby="sw-panel-title">
            <div className="sw-panel-head">
              {/* 서술형은 답 칸 이름("내 생각과 이유")이 말풍선 제목이라 이 제목은 화면 읽기용으로만 */}
              <h2 id="sw-panel-title" className={a.mission.inputType === 'NARRATIVE' ? 'st-visually-hidden' : undefined}>
                {more ? '더 말해 보기' : panelTitle[a.mission.inputType]}
              </h2>
              {/* 저장 상태는 예전처럼 "작성 도구" 묶음 안(e2e·화면 읽기가 이 이름으로 찾음) */}
              <div className="sw-toolbar" role="group" aria-label="작성 도구">{saveLine}</div>
            </div>
            <AnswerFields answer={draft.answer} mission={a.mission} onChange={change} guide
              showEmpty={error instanceof ApiError && error.problem?.code === 'ANSWER_INCOMPLETE'} />
            <div className="sw-submit-row">
              <button
                type="button"
                className="mg-start sw-submit"
                // 초안 자동 저장(actions.save) 중에는 잠그지 않고 누르면 저장 뒤 보낸다(위 submitQueued)
                disabled={(pending && !actions.save.isPending) || saveState === 'CONFLICT' || submitQueued}
                aria-busy={submitQueued}
                onClick={() => {
                  if (saveState === 'SAVING' || actions.save.isPending) setSubmitQueued(true)
                  else void submit()
                }}
              >
                {submitQueued
                  ? '저장하고 보내는 중이에요'
                  : actions.submit.isPending
                    ? '보내는 중이에요'
                    : a.answers.length ? '더해서 보내기' : doneLabel[a.mission.inputType]}
                <span aria-hidden="true"> →</span>
              </button>
            </div>
            {alerts}
          </section>
        </div>
        </>
      ) : !a.finishedAt ? (
        // 피드백(시안 Feedback): 왼쪽 내가 쓴 답, 오른쪽 피드백 상자와 되묻기
        // 기다리는 동안(#1110 add2 11'): 문제는 흐린 작은 말풍선, 내 답은 크림 말풍선(형광 띠가 한 줄씩), 아래 돋보기 뭉치 + 뭉치 말풍선
        <>
        {/* 오늘의 문제 카드(#1110 polish 2-1): 그림 + 과목·생각 종류 + 문제 문장, 왼쪽 한 곳에만 */}
        <MissionHead mission={a.mission} />
        <div className="sw-body sw-body-feedback" data-waiting={waiting || undefined} data-reduce={reduceMotion || undefined}>
          <section className="sw-answers" aria-label="내가 쓴 답">
            <div className="sw-toolbar" role="group" aria-label="작성 도구">
              {(memo || saveState !== 'SAVED') && saveLine}
            </div>
            {answerVersions()}
          </section>
          <section className="sw-feedback-panel" aria-label="피드백">
            {/* 상자와 움직임 줄이기 체크박스를 묶는 칸: 결과 때는 없는 것처럼(display: contents), 대기 중에는 그림·말풍선 너비만큼 줄어
                체크박스가 그 오른쪽 아래에 붙는다(#847). 늘 같은 칸이라 상자(읽기 영역)가 다시 그려지지 않는다 */}
            <div className="sw-feedback-group" data-waiting={waiting || undefined}>
            {f && (
              // 화면 읽기 영역은 이 상자 하나: 대기 표시도 안에 넣어 결과가 오면 같은 영역의 내용이 바뀌며 읽힌다(#847)
              <div ref={result} tabIndex={-1} className="ux-feedback sw-feedback" role="status" data-waiting={waiting || undefined} data-ok={okOnly || undefined}>
                {/* 결과 전구만(#1110 v2): "찾았다!" 글자 꼬리표는 칭찬 한 줄과 같은 말이라 뺌. 뭉치 머리 쪽에서 "?"가 전구로 켜진다 */}
                {found && !solved && (
                  <span className="sw-found" aria-hidden="true" data-reduce={reduceMotion || undefined}>
                    <Bulb />
                  </span>
                )}
                {/* 뭉치 묶음(#1110 v3): 뭉치 + 칭찬 한 줄(작게) → 질문(크게) → 칩. 대기 중에는 대기 그림이 뭉치를 대신한다.
                    표정은 상태대로: 아직 찾는 중이면 생각하는 얼굴("?"), 정답을 맞혔으면 해냈어 얼굴(#1110 v2 7) */}
                {/* 되묻기일 때만 말풍선 위 리본(#1110 polish 2-3). 읽기 영역 글이 바뀌지 않게 그림처럼 숨김 */}
                {!waiting && f.followup && <span className="sw-fb-ribbon" aria-hidden="true">한 걸음 더!</span>}
                {!waiting && (
                  <span className="sw-fb-face" aria-hidden="true">
                    <Companion kind={companion} size={120} worn={worn} decorative mood={solved ? 'happy' : 'search'} />
                  </span>
                )}
                <div className="sw-fb-body">
                <div className="sw-feedback-head">
                  {/* 대기 중에는 대기 제목("피드백 다시 받기"를 누른 직후 아직 FAILED여도 실패 제목 대신) */}
                  {/* 기다리는 동안 제목은 화면 읽기용으로만(#1110 add2, 눈에는 뭉치 말풍선이 같은 말을 함) */}
                  <h2 className={waiting ? 'st-visually-hidden' : undefined}>{waiting ? WAITING_HEADLINE : okOnly ? '정답이야!' : feedbackHeadline(f)}</h2>
                  {!waiting && f.judgment?.trial && (
                    <small className="sw-trial">AI 채점(시범)</small>
                  )}
                </div>
                {/* 되묻기 없는 정답(#1110 fix_fbok): 칭찬 한 줄은 있는 데이터(답 개수)로만 */}
                {okOnly && <p className="sw-fb-praise">{a.answers.length > 1 ? '한 번 더 생각해서 찾아냈어!' : '처음부터 잘 찾았어!'}</p>}
                {waiting && (
                  <FeedbackWaiting
                    key={`${lastAnswer?.answerId}:${waitStartedAt ?? 'resume'}`}
                    companion={companion}
                    worn={worn}
                    startedAt={waitStartedAt}
                    submittedAt={lastAnswer?.submittedAt}
                    reduce={reduceMotion}
                    // 뭉치가 찾는 것: 결과 전에 알 수 있는 기준 요소는 직전 답의 판정 요소뿐(첫 답이면 없음 → 칩 줄 없음)
                    seek={a.answers.length > 1 ? (a.answers.at(-2)?.feedback.judgment?.elements ?? []).map((e) => e.label) : []}
                  />
                )}
                {f.judgment?.m2Notices?.map((notice) => (
                  <p key={notice}>{notice}</p>
                ))}
                {/* 뭉치 묶음 글은 칭찬 한 줄(위 제목, 작게) → 질문(크게) → 칩만(#1110 v2). 되묻기 종류 꼬리표("더 말해 보기")는 아래 이어 쓰기 제목으로 옮김.
                    보류 안내("질문을 다시 읽고…")는 되묻기가 없을 때만 질문 자리에 */}
                {f.judgment?.result === 'HELD' && !f.followup && (
                  <div className="sw-ask">
                    <p className="sw-ask-text">질문을 다시 읽고 생각을 조금 더 써 볼까요?</p>
                  </div>
                )}
                {f.followup && (
                  <div className="sw-ask">
                    <div>
                      <p className="sw-ask-text">{f.followup.question}</p>
                      {/* FN-JDG-06 출처 표시는 학생 화면에서는 숨김(프론트 판단, 팀 확인 전). 근거 메모: frontend.md:340.
                          데이터(followup.source)와 학부모·관리자 화면은 그대로(#1110) */}
                    </div>
                  </div>
                )}
                {!waiting && lastAnswer?.feedback.judgment && (
                  <FeedbackEvidence feedback={lastAnswer.feedback} text={lastAnswer.text} inputType={a.mission.inputType} lit={lit} onLit={onLit} />
                )}
                </div>
              </div>
            )}
            {/* 대기 화면 움직임 줄이기(화면설계서 SC-02-010 미션 장면처럼 그림 아래 오른쪽 작게). 읽기 영역(상자) 밖에 둬서
                대기 표시가 들어올 때 체크박스 이름까지 함께 읽히지 않게 한다 */}
            {waiting && (
              // 동그란 ⏸ 토글(#1110 polish 2-3): 이름·눌림 상태는 aria. 규칙은 예전 체크박스 onChange 그대로(OS가 줄이기면 풀 수 없음)
              <button type="button" className="sw-wait-motion" aria-label="움직임 줄이기" aria-pressed={reduceMotion}
                onClick={() => setReduceMotion(!reduceMotion || window.matchMedia('(prefers-reduced-motion: reduce)').matches)}>
                {reduceMotion ? <Play aria-hidden="true" /> : <Pause aria-hidden="true" />}
              </button>
            )}
            </div>
            <div className="sw-actions">
              {f?.status === 'FAILED' && !waiting && feedbackFinal && (
                <p role="status">지금은 피드백을 받을 수 없어요. 답은 저장했어요.</p>
              )}
              {f?.status === 'FAILED' && !waiting && !feedbackFinal && (
                <button
                  type="button"
                  className="mg-start sw-go"
                  disabled={pending}
                  onClick={() => {
                    void feedback()
                  }}
                >
                  피드백 다시 받기
                </button>
              )}
              {f?.status === 'RUNNING' && !pending && (
                <button
                  type="button"
                  className="mg-read"
                  onClick={() => {
                    void feedback()
                  }}
                >
                  다시 확인하기
                </button>
              )}
              {inlineAnswer ? (
                // 바로 이어 쓰기(#1110 v2 add1 B, 서술형만): 다른 화면으로 가지 않고 뭉치 묶음 아래에서 쓰고 보낸다.
                // 쓰기 화면과 같은 draft·change()(600ms 자동 저장, 같은 초안)·submit()(같은 검사·API·followupId)을 쓴다
                <div className="sw-inline">
                  <label className="sw-inline-title" htmlFor="sw-inline-text">{inlineTitle}</label>
                  <textarea
                    id="sw-inline-text"
                    className="sw-inline-text"
                    value={inlineAnswer.text}
                    placeholder="여기에 까닭을 한 가지 더 써 봐."
                    maxLength={2400}
                    aria-describedby={inlineAnswer.text.trim() ? undefined : 'sw-inline-why'}
                    onChange={(e) => change({ ...inlineAnswer, text: e.target.value })}
                    // 답변 칸과 같게 붙여넣기·끌어다 놓기 막기(P28)
                    onPaste={(e) => e.preventDefault()}
                    onDrop={(e) => e.preventDefault()}
                  />
                  {/* 쓰기 화면 답 칸과 같은 보호자 받아쓰기 표시(같은 draft 값 dictatedByGuardian, 빼면 보낼 길이 없어짐) */}
                  <label className="ux-guardian">
                    <input
                      type="checkbox"
                      checked={inlineAnswer.dictatedByGuardian}
                      onChange={(e) => change({ ...inlineAnswer, dictatedByGuardian: e.target.checked })}
                    />
                    보호자가 아이의 말을 그대로 적었어요.
                  </label>
                  <div className="sw-inline-row">
                    <small className="sw-inline-count">{inlineAnswer.text.length} / 2400자</small>
                    <button
                      type="button"
                      className="mg-start sw-go sw-inline-send"
                      disabled={!inlineAnswer.text.trim() || (pending && !actions.save.isPending) || saveState === 'CONFLICT' || submitQueued}
                      aria-busy={submitQueued}
                      onClick={() => {
                        if (saveState === 'SAVING' || actions.save.isPending) setSubmitQueued(true)
                        else void submit()
                      }}
                    >
                      {submitQueued ? '저장하고 보내는 중이에요' : actions.submit.isPending ? '보내는 중이에요' : '뭉치에게 보내기'}
                      <span aria-hidden="true"> →</span>
                    </button>
                  </div>
                  {!inlineAnswer.text.trim() && <small id="sw-inline-why" className="sw-inline-why">한 글자라도 쓰면 보낼 수 있어요.</small>}
                </div>
              ) : null}
              {/* 단추 줄(#1110 polish 2-3): "질문에 답하기"(노랑) | "마무리 보기"(흰 보조) 같은 높이로 나란히.
                  조건은 예전 그대로: 더 답할 수 없으면 마무리가 주 단추. 결과 신고는 그 아래 작은 글 링크 */}
              <div className="sw-fb-buttons">
                {!inlineAnswer && canAddAnswer(a) && a.answers.length > 0 && (
                  <button type="button" className="mg-start sw-go sw-answer-go" onClick={() => setMore(true)}>
                    질문에 답하기 <span aria-hidden="true">→</span>
                  </button>
                )}
                {canFinish(a) && (
                  <button
                    type="button"
                    className={canAddAnswer(a) && a.answers.length > 0 ? 'mg-read sw-finish-go' : 'mg-start sw-go sw-answer-go'}
                    disabled={pending}
                    onClick={() => {
                      void finish()
                    }}
                  >
                    {a.answers.length < 3 ? '마무리 보기' : '마무리하기'}
                    {!(canAddAnswer(a) && a.answers.length > 0) && <span aria-hidden="true"> →</span>}
                  </button>
                )}
              </div>
              {report && <div className="sw-fb-links">{report}</div>}
            </div>
            {alerts}
          </section>
        </div>
        </>
      ) : (
        // 마무리(D안, 사용자 결정 2026-11-23): 오늘의 문제 → 내 답 | 예시 답(정답)·생각 스티커 → 어땠나요(난이도 필수) → '미션 완료하기'.
        // 예전의 자기 확인(FN-LRN-13)·이전 답 비교 창·돌아보기 창은 빼고, 이전 답은 '저번엔' 한 줄과 스티커 '새로!'로 보여 준다
        // #1110 v3: 920px 한 칸을 위에서부터 이어 붙인다(예전 한 화면 맞춤·세 칸 배치 useFitHeight는 뺌)
        <>
        <MissionHead mission={a.mission} />
        <div className="sw-finish" ref={finishRef}>
          <h2 className="st-visually-hidden">마무리 · {a.revealKind === 'ANSWER' ? '정답과 비교해 보세요' : '예시 답과 비교해 보세요'}</h2>
          <div className="sw-reveal">
            <ClampCard className="sw-card" label="내 답" expanded={expandedBy === '내 답'} onMore={() => setExpandedBy('내 답')} onLess={() => { setExpandedBy(null); window.scrollTo({ top: 0 }) }} head={<strong>내 답</strong>} after={<>
              <PrevAnswer attempt={a} />
              {/* 달라진 생각 한 줄(선택): 기능 그대로 내 답 칸 안 아래로(#1110 fix_finish) */}
              {a.status !== 'COMPLETED' && (
                <input className="sw-howwas-input" aria-label="달라진 점 (선택)" value={reflection} onChange={(e) => setReflection(e.target.value)} maxLength={1200}
                  placeholder="달라진 생각 한 줄 (안 써도 돼요)" />
              )}
            </>}>
              {answerVersions(true)}
              {f?.judgment?.m2Notices?.map((notice) => (
                <p key={notice}>{notice}</p>
              ))}
            </ClampCard>
            <ClampCard className="sw-card sw-card-reveal" label={a.revealKind === 'ANSWER' ? '정답' : '이렇게 쓸 수도 있어요'}
              expanded={expandedBy === 'reveal'} onMore={() => setExpandedBy('reveal')} onLess={() => { setExpandedBy(null); window.scrollTo({ top: 0 }) }}
              head={<><span className="sw-reveal-face" aria-hidden="true"><Companion kind={companion} size={64} worn={worn} decorative /></span><strong>{a.revealKind === 'ANSWER' ? '정답' : '이렇게 쓸 수도 있어요'}</strong></>}
              after={thoughtful && <ThoughtStickers attempt={a} lit={lit} onLit={onLit} />}
              foot={a.reveal && <button type="button" className="sw-read sw-read-reveal" aria-pressed={speech.speaking === a.reveal} onClick={() => read(a.reveal)}>{speech.speaking === a.reveal ? '멈추기' : '읽어 주기'}</button>}>
              {/* 정답형(고르기·순서·분류·풀이)은 게시 때 예시 답이 필수가 아니라 비어 있을 수 있다(learning Mission 게시 검사) */}
              {a.reveal ? <p className="cj-quote">{revealText(a.reveal)}</p>
                : <p className="sw-reveal-none">{a.revealKind === 'ANSWER' ? '이 문제는 정답 글이 따로 없어요.' : '이 문제는 예시 답이 따로 없어요.'}</p>}
            </ClampCard>
          </div>

          {a.status === 'COMPLETED' && (
            <section className="sw-ideas sw-howwas sw-howwas-done" aria-label="돌아보기 완료">
              <p>
                <strong>돌아보기 완료 · {a.reflection ? difficultyLabel(a.reflection.difficulty) : ''}</strong>
                {a.reflection?.text && <span>{a.reflection.text}</span>}
              </p>
              {retry.kind === 'EXTRA' && (
                <button type="button" className="mg-start sw-go" disabled={actions.start.isPending || !session?.child || !!startBlockedMessage(actions.start.error)}
                  onClick={() => { if (session?.child) void actions.start.mutateAsync({ mission: a.mission, child: session.child })
                    .then(next => navigate(`/student/attempts/${encodeURIComponent(next.attemptId)}`)).catch(() => {}) }}>
                  이 미션 다시 풀기
                </button>
              )}
              {retry.kind === 'SCENE' && (
                <button type="button" className="mg-start sw-go" onClick={() => navigate(`/student/theme/scene/${retry.day}`)}>
                  이 미션 다시 풀기
                </button>
              )}
              {retry.kind === 'SATURDAY' && <p className="sw-retry-note">이번 주 문제는 토요일에 다시 풀 수 있어요.</p>}
              <StartError error={actions.start.error} />
            </section>
          )}
          {a.status !== 'COMPLETED' && (
            <section className="sw-ideas sw-howwas" aria-labelledby="sw-howwas-title">
              {/* #1110 v3: 어땠나요 → 기분 세 칸(누르는 카드) → 아래 주 단추. 달라진 생각 한 줄은 내 답 칸 안 아래(fix_finish) */}
              <div className="sw-reflect">
                <h3 id="sw-howwas-title">이번 활동은 어땠나요? <small>하나 골라 주세요</small></h3>
                <div className="cj-difficulties" role="group" aria-label="난이도">
                  {(['쉬웠어', '보통', '어려웠어'] as const).map((d) => (
                    <button type="button" key={d} data-level={d} aria-pressed={difficulty === d} disabled={pending}
                      onClick={() => { setDifficulty(d); setNotice('') }}><MoodFace level={d} />{difficultyLabel(d)}</button>
                  ))}
                </div>
                {/* 칸 높이가 고정된 세 칸 배치에서도 안내가 보이게 그 칸 안에서 스크롤 */}
                {notice && <p role="alert" ref={howwasAlert}>{notice}</p>}
              </div>
            </section>
          )}
          {a.status !== 'COMPLETED' && (
            // 난이도는 필수(FN-LRN-12). 고르기와 넘어가기를 나눠, 카드 밖 아래 오른쪽 단추로 미션 완료(사용자 결정 2026-11-23)
            <div className="sw-finish-next">
              <button type="button" className="mg-start sw-go" disabled={pending} onClick={() => { void complete() }}>
                {clueReward ? '미션 완료하고 단서 받기' : '미션 완료하기'}<span aria-hidden="true"> →</span>
              </button>
            </div>
          )}
          {/* 결과 신고는 주 단추 아래 오른쪽 작은 글 링크 한 곳만(#1110 fix_finish) */}
          {report && <div className="sw-finish-report">{report}</div>}
          {alerts}
        </div>
        </>
      )}
        {/* 오른쪽 쪽지 자리(#1110 help): 낱말 도우미(쓰기 단계)·생각 메모(답을 다 쓰기 전) 중 하나. 모달이 아니라 뒤 화면도 조작 가능 */}
        {((words && writing) || (memo && !a.finishedAt)) && (
          <div className="sw-sheet" data-kind={sheet ?? undefined}>
            {words ? <WordHelpPanel attemptId={a.attemptId} companion={companion} onClose={closeSheet} /> : memoPanel}
          </div>
        )}
      </div>
      {(leaveOpen || blocker.state === 'blocked') && draft && (
        <Modal title="아직 저장하지 못한 입력이 있어요." onClose={stay}>
          <p>
            저장하고 나갈까요? 저장하지 않으면 쓴 글이 사라져요.
          </p>
          <ErrorNotice error={saveError} />
          <div className="cj-modal-actions">
            <button type="button" className="cj-secondary" onClick={stay}>
              계속 작성
            </button>
            <button
              type="button"
              className="cj-primary"
              disabled={saveState === 'SAVING' || saveState === 'CONFLICT'}
              onClick={() => {
                void store(structuredClone(draft), editVersion.current).then((saved) => {
                  if (saved) exit()
                })
              }}
            >
              저장하고 나가기
            </button>
            <button
              type="button"
              className="cj-secondary"
              disabled={saveState === 'SAVING'}
              onClick={exit}
            >
              저장하지 않고 나가기
            </button>
          </div>
        </Modal>
      )}
      {conflict && draft && (
        <Modal title="다른 화면에 더 최신 초안이 있어요." onClose={() => setConflict(null)}>
          <h3>현재 입력</h3>
          <p className="cj-quote">{answerText(draft.answer)}</p>
          <p>글 메모: {draft.memo || '없음'}</p>
          <h3>서버의 최신 초안</h3>
          <p className="cj-quote">{answerText(conflict.answer)}</p>
          <p>글 메모: {conflict.memo || '없음'}</p>
          <div className="cj-modal-actions">
            <button
              type="button"
              className="cj-secondary"
              onClick={() => {
                setBackup(structuredClone(draft))
                // 다른 곳에서 쓴 글로 바꾸면 이 화면의 첫 입력 시각이 맞지 않으므로 이번 답은 시간 없음(P28)
                if (timing.current && hasTypedText(conflict.answer)) timing.current = { ...timing.current, resumed: true }
                setDraft(conflict)
                setConflict(null)
                setDirty(false)
                setSaveState('SAVED')
                setSaveError(null)
              }}
            >
              다른 곳에서 쓴 글 쓰기
            </button>
            <button
              type="button"
              className="cj-primary"
              onClick={() => {
                setBackup(structuredClone(conflict))
                setDraft({ ...draft, version: conflict.version })
                setConflict(null)
                setSaveState('DIRTY')
                setSaveError(null)
                setDirty(true)
              }}
            >
              지금 쓴 글로 저장
            </button>
          </div>
        </Modal>
      )}
      {doneNow && <MissionDone attempt={a} childId={session?.child?.id} onEnding={onCompleted} />}
    </section>
  )
}

/** 생각 메모 펜 색(#1110 help): 파랑(기본)·빨강·진초록 */
const PEN_COLORS = [
  { name: '파랑', value: '#2b7bd0' },
  { name: '빨강', value: '#e0463a' },
  { name: '진초록', value: '#0f3b36' },
] as const
/** 되묻기 종류 이름(시안 Feedback의 노란 꼬리표) */
/**
 * 답 쓰기 도우미(시안 MissionWrite 말풍선, 화면 안 규칙·AI 호출 없음, 사용자 의견 2026-11-15 "칸이 커서 어떻게 써야 할지 모를 것 같아").
 * 글쓰기·주장 글에서 지금 쓴 만큼에 따라 한마디와 시작 문장 단추를 준다. 단추를 누르면 그 칸 끝에 문장이 붙는다(○○는 학생이 바꿔 씀).
 * 낱말은 권유 기준일 뿐 판정이 아니다.
 */
type Starter = { text: string; optional?: boolean; apply: (a: AnswerContent) => AnswerContent }
/** 입력 방식마다 답 칸 제목과 끝 버튼(사용자 결정 2026-11-19 #807): 고르는 문제에 "쓰기·다 썼어요"가 나오지 않게 */
const panelTitle: Record<AnswerContent['inputType'], string> = {
  NARRATIVE: '내 생각 쓰기', SOLUTION_STEPS: '풀이 쓰기', ESSAY: '내 생각 쓰기',
  CHOICE: '답 고르기', ORDERING: '순서 정하기', CLASSIFICATION: '나누기',
}
const doneLabel: Record<AnswerContent['inputType'], string> = {
  NARRATIVE: '다 썼어요', SOLUTION_STEPS: '다 썼어요', ESSAY: '다 썼어요',
  CHOICE: '이걸로 할래요', ORDERING: '이 순서로 할래요', CLASSIFICATION: '다 나눴어요',
}
const plain = (s: string) => s.replace(/\s/g, '').length
const append = (prev: string, add: string) => (prev.trim() ? prev.replace(/\s*$/, ' ') : '') + add
/** 문제 문장을 문장 끝(? . !)마다 줄바꿈(#1110 add2). 문제 글 안 원래 줄바꿈은 CSS pre-line으로 그대로 */
function sentenceLines(text: string) {
  const parts = text.split(/(?<=[?.!])[ \t]+/)
  // 줄바꿈 앞 띄어쓰기는 남겨 화면 읽기에서 문장이 붙지 않게
  return parts.map((p, i) => (i < parts.length - 1 ? <span key={i}>{p} <br /></span> : <span key={i}>{p}</span>))
}

function writingGuide(v: AnswerContent, more: boolean, choices = 0): { line: string; starters: Starter[] } | null {
  // 고르기·순서·분류: 시작 문장 없이 할 일만(사용자 의견 2026-11-19 "고르기 문제면 처음에 시작할 때 어려울 것 같아", #807)
  if (v.inputType === 'CHOICE')
    return { line: v.choiceIds.length ? '왜 그게 맞는지 한 번 더 생각해 보고 보내 줘!' : '보기를 하나씩 읽어 보고 맞는 것을 골라 봐.', starters: [] }
  if (v.inputType === 'ORDERING')
    return { line: !v.choiceIds.length ? '먼저인 것부터 차례로 눌러 봐.' : v.choiceIds.length < choices ? '다음은 무엇일까? 이어서 눌러 봐.' : '순서가 맞는지 처음부터 읽어 보고 보내 줘!', starters: [] }
  if (v.inputType === 'CLASSIFICATION')
    return { line: !v.assignments.length ? '하나씩 보고 어느 쪽인지 눌러 봐.' : v.assignments.length < choices ? '아직 안 나눈 것이 있어.' : '다 나눴어! 맞는지 한 번 더 보고 보내 줘.', starters: [] }
  if (v.inputType === 'NARRATIVE') {
    const n = plain(v.text)
    const add = (text: string, optional = false): Starter => ({ text, optional, apply: (a) => ({ ...a, text: append(a.text, text) }) })
    if (n === 0)
      return more
        ? { line: '뭉치 질문에 이렇게 시작해 봐!', starters: [add('그건 ○○ 때문이에요.')] }
        : { line: '뭐부터 쓸지 모르겠으면 이렇게 시작해 봐!', starters: [add('나는 ○○라고 생각해요.')] }
    if (!/왜냐하면|때문|이유/.test(v.text)) return { line: '왜 그렇게 생각했는지도 써 볼까?', starters: [add('왜냐하면 ○○ 때문이에요.')] }
    if (n < 10) return { line: '조금만 더 써 볼까? 한두 문장이면 충분해!', starters: [] }
    return { line: '좋아! 다 썼으면 뭉치에게 보내 줘. 더 쓰고 싶으면 이것도 좋아.', starters: /다르게|다른 친구|다른 생각/.test(v.text) ? [] : [add('다르게 생각하면 ○○일 수도 있어요.', true)] }
  }
  if (v.inputType === 'SOLUTION_STEPS') {
    const put = (i: number, text: string): Starter => ({ text, apply: (a) => ({ ...a, steps: a.steps.map((s, j) => (j === i ? append(s, text) : s)) }) })
    const empty = v.steps.findIndex((s) => !s.trim())
    if (empty === 0) return { line: '먼저 무엇을 구하는지 써 볼까?', starters: [put(0, '구하려는 것은 ○○이에요.')] }
    if (empty > 0) return { line: '어떻게 계산했는지 식으로 써 봐!', starters: [put(empty, '○○ 방법으로 계산하면 ○ = ○ 이에요.')] }
    if (!v.finalAnswer.trim()) return { line: '마지막으로 최종 답 칸에 답을 써 줘!', starters: [] }
    return { line: '좋아! 답이 맞는지 한 번 더 보고 뭉치에게 보내 줘.', starters: [] }
  }
  if (v.inputType === 'ESSAY') {
    const e = v.essay
    const set = (text: string, put: (a: AnswerContent) => AnswerContent): Starter => ({ text, apply: put })
    if (!e.claim.trim()) return { line: '먼저 내 주장을 한 문장으로 써 봐!', starters: [set('나는 ○○ 쪽이 좋다고 생각해요.', (a) => ({ ...a, essay: { ...a.essay, claim: append(a.essay.claim, '나는 ○○ 쪽이 좋다고 생각해요.') } }))] }
    const empty = e.reasons.findIndex((r) => !r.trim())
    if (empty >= 0) {
      const text = empty === 0 ? '첫째, ○○ 때문이에요.' : '둘째, ○○ 때문이에요.'
      return { line: `이유 ${empty + 1}을 써 볼까?`, starters: [set(text, (a) => ({ ...a, essay: { ...a.essay, reasons: a.essay.reasons.map((r, i) => (i === empty ? append(r, text) : r)) as [string, string] } }))] }
    }
    if (!e.rebuttal.trim()) return { line: '다르게 생각하는 친구에게 한마디 해 볼까?', starters: [set('○○라고 생각할 수도 있지만, ○○', (a) => ({ ...a, essay: { ...a.essay, rebuttal: append(a.essay.rebuttal, '○○라고 생각할 수도 있지만, ○○') } }))] }
    return { line: '좋아! 다 썼으면 뭉치에게 보내 줘.', starters: [] }
  }
  return null
}

export function AnswerFields({
  answer: v,
  mission,
  onChange,
  guide = false,
  showEmpty = false,
}: {
  answer: AnswerContent
  mission: LearningMission
  onChange: (a: AnswerContent) => void
  /** 학생 답 쓰기: 빈 칸 안내와 글자 수(시안 MissionWrite "한두 문장이면 충분해요"), 붙여넣기 막기(P28). 관리자 미리보기는 그대로 */
  guide?: boolean
  /** 빈 칸으로 제출했을 때(ANSWER_INCOMPLETE, #1093): 꼭 채울 칸 중 빈 칸 바로 아래에도 안내 */
  showEmpty?: boolean
}) {
  // 학생 답변 칸만 붙여넣기·끌어다 놓기 막기(P28, 안내 문구 없음·입력 내용 유지). 관리자 미리보기(guide 없음)와 메모·돌아보기는 그대로
  const noPaste = guide
    ? { onPaste: (e: { preventDefault: () => void }) => e.preventDefault(), onDrop: (e: { preventDefault: () => void }) => e.preventDefault() }
    : {}
  const field = (label: string, value: string, setter: (value: string) => void, placeholder?: string, required = false) => (
    <label className="cj-field">
      {label}
      <textarea
        aria-label={label}
        value={value}
        placeholder={guide ? placeholder : undefined}
        onChange={(e) => setter(e.target.value)}
        maxLength={2400}
        {...noPaste}
      />
      {required && showEmpty && guide && !value.trim() && <small className="sw-field-empty">‘{label}’ 칸을 채워 주세요.</small>}
    </label>
  )
  return (
    <div className="ux-answer-fields">
      {v.inputType === 'NARRATIVE' &&
        field('내 생각과 이유', v.text, (text) => onChange({ ...v, text }), '여기에 내 생각과 그렇게 생각한 까닭을 써 봐.', true)}
      {v.inputType === 'NARRATIVE' && guide && (
        <small className="sw-count" aria-live="polite">{v.text.replace(/\s/g, '').length ? `공백 빼고 ${v.text.replace(/\s/g, '').length}자` : '한두 문장이면 충분해요'}</small>
      )}
      {v.inputType === 'SOLUTION_STEPS' && (
        <>
          {/* 시안 Main·Problems 순서: 풀이 단계 다음에 최종 답 */}
          {Array.from({ length: Math.max(v.steps.length, mission.inputTemplate?.length ?? 0) }, (_, i) => v.steps[i] ?? '').map((step, i) => (
            <div key={i}>
              {field(mission.inputTemplate?.[i] || `풀이 ${i + 1}`, step, (value) =>
                onChange({ ...v, steps: Array.from({ length: Math.max(v.steps.length, mission.inputTemplate?.length ?? 0) }, (_, j) => i === j ? value : v.steps[j] ?? '') }),
                // 수학 풀이 틀(기능 명세 1.5: 무엇을 구하나요·어떻게 구할까요·계산·확인해 보기)을 칸 안내로
                i === 0 ? '무엇을 구하나요? 어떻게 구할까요?' : '계산한 식을 쓰고, 답이 맞는지 다시 봐요.',
              )}
            </div>
          ))}
          <label className="cj-field">
            최종 답
            <span className="ux-answer-unit">
              {/* 분수 답('3/4', '1 1/2')을 칠 수 있게 일반 자판(#1134, decimal 자판엔 '/'가 없음) */}
              <input aria-label="최종 답" inputMode="text" value={v.finalAnswer}
                maxLength={120} onChange={(e) => onChange({ ...v, finalAnswer: e.target.value })} {...noPaste} />
              {mission.answerUnit && <span aria-label="답 단위">{mission.answerUnit}</span>}
            </span>
            <small>숫자 혹은 분수로 써 주세요(분수 예: 3/4, 1/2).</small>
          </label>
        </>
      )}
      {v.inputType === 'ESSAY' && (
        <>
          {field(mission.inputTemplate?.[0] || '내 주장', v.essay.claim, (claim) =>
            onChange({ ...v, essay: { ...v.essay, claim } }), undefined, true,
          )}
          {v.essay.reasons.map((reason, i) => (
            <div key={i}>
              {field(mission.inputTemplate?.[i + 1] || `이유 ${i + 1}`, reason, (value) =>
                onChange({
                  ...v,
                  essay: {
                    ...v.essay,
                    reasons: v.essay.reasons.map((s, j) => (i === j ? value : s)) as [
                      string,
                      string,
                    ],
                  },
                }), undefined, true,
              )}
            </div>
          ))}
          {field(mission.inputTemplate?.[3] || '반대 의견에 답하기', v.essay.rebuttal, (rebuttal) =>
            onChange({ ...v, essay: { ...v.essay, rebuttal } }), undefined, true,
          )}
        </>
      )}
      {['CHOICE', 'ORDERING'].includes(v.inputType) && (
        <div className="ux-choices" role="group" aria-label="답 고르기">
          {mission.choices?.map((choice) => (
            <button
              type="button"
              key={choice.id}
              className="cj-secondary"
              aria-pressed={v.choiceIds.includes(choice.id)}
              onClick={() =>
                onChange({
                  ...v,
                  choiceIds:
                    v.inputType === 'CHOICE'
                      ? [choice.id]
                      : v.choiceIds.includes(choice.id)
                        ? v.choiceIds.filter((id) => id !== choice.id)
                        : [...v.choiceIds, choice.id],
                })
              }
            >
              {v.inputType === 'ORDERING' && v.choiceIds.includes(choice.id)
                ? `${v.choiceIds.indexOf(choice.id) + 1}. `
                : ''}
              {choice.label}
            </button>
          ))}
        </div>
      )}
      {v.inputType === 'ORDERING' && (
        <>
          <ol aria-label="선택한 순서">
            {v.choiceIds.map((id) => (
              <li key={id}>{mission.choices?.find((c) => c.id === id)?.label}</li>
            ))}
          </ol>
          <button
            type="button"
            className="cj-secondary"
            onClick={() => onChange({ ...v, choiceIds: [] })}
          >
            순서 다시 고르기
          </button>
        </>
      )}
      {v.inputType === 'CLASSIFICATION' && (
        // 항목마다 무리 이름 단추(시안 InputTypes 분류하기). 같은 단추를 다시 누르면 고른 것을 뺀다
        <div className="ux-classification">
          {mission.choices?.map((c) => {
            const current = v.assignments.find((a) => a.choiceId === c.id)?.categoryId ?? ''
            return (
              <div className="ux-class-row" key={c.id}>
                <span>{c.label}</span>
                <div role="group" aria-label={c.label}>
                  {mission.categories?.map((g) => (
                    <button
                      type="button"
                      key={g.id}
                      className="cj-secondary"
                      aria-pressed={current === g.id}
                      onClick={() =>
                        onChange({
                          ...v,
                          assignments: [
                            ...v.assignments.filter((a) => a.choiceId !== c.id),
                            ...(current === g.id ? [] : [{ choiceId: c.id, categoryId: g.id }]),
                          ],
                        })
                      }
                    >
                      {g.label}
                    </button>
                  ))}
                </div>
              </div>
            )
          })}
        </div>
      )}
      <label className="ux-guardian">
        <input
          type="checkbox"
          checked={v.dictatedByGuardian}
          onChange={(e) => onChange({ ...v, dictatedByGuardian: e.target.checked })}
        />
        보호자가 아이의 말을 그대로 적었어요.
      </label>
    </div>
  )
}
function FeedbackEvidence({
  feedback,
  text,
  inputType,
  lit,
  onLit,
}: {
  feedback: import('../../domain/classroom.ts').Feedback
  text: string
  inputType: AnswerContent['inputType']
  lit: string | null
  onLit: (id: string) => void
}) {
  const judgment = feedback.judgment
  if (!judgment || CLOSED_TYPES.includes(inputType)) return null
  // 결과 이름만(#440 26번): '판정'은 내부 말이라 빼고, 보류일 때는 피드백 상자가 이미 '답을 잘 받았어요.'라고 해서 이름을 안 보인다.
  // 'AI 채점(시범)' 표시는 기능명세 FN-JDG-03이라 그대로 둠(#440 27번 보류)
  // 근거 상자 대신 생각 스티커(사용자 결정 2026-11-20, 구절은 위 답 글의 형광펜). 결과 이름(정답 등)은 오른쪽 피드백 상자와 겹쳐 뺌, 'AI 채점(시범)'은 오른쪽 피드백 상자에 있어 여기선 안 겹치게(FN-JDG-03)
  return <Stickers items={judgment.elements ?? []} texts={[text]} label="피드백 생각" lit={lit} onLit={onLit} />
}

/**
 * 한 화면에 맞춘 마무리의 카드: 칸 높이를 넘으면 '더 보기', 누르면 창 없이 그 칸을 펼치고 '접기'로 되돌림(사용자 결정 2026-11-23).
 * 펼침 상태는 부모가 쥔다(펼친 동안 한 화면 맞춤을 풂). 이어 붙이는 화면은 칸을 자르지 않아 '더 보기'가 생기지 않음
 */
function ClampCard({ className, label, head, foot, after, expanded, onMore, onLess, children }: { className: string; label: string; head: ReactNode; foot?: ReactNode; after?: ReactNode; expanded: boolean; onMore: () => void; onLess: () => void; children: ReactNode }) {
  const body = useRef<HTMLDivElement>(null)
  const [over, setOver] = useState(false)
  useLayoutEffect(() => {
    const el = body.current
    if (!el) return
    const check = () => setOver(el.scrollHeight > el.clientHeight + 2)
    check()
    const ro = new ResizeObserver(check)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const more = expanded
    ? <button type="button" className="sw-more" aria-expanded="true" onClick={onLess}>접기</button>
    : over && <button type="button" className="sw-more" aria-expanded="false" onClick={onMore}>더 보기</button>
  return (
    <section className={className} aria-label={label}>
      {head}
      <div ref={body} className="sw-clamp" data-over={over || undefined}>{children}</div>
      {after}
      <div className="sw-clamp-foot">
        {foot}
        {more}
      </div>
    </section>
  )
}

/** 다시 푼 문제만 내 답 아래 '저번엔' 한 줄(이전 답 비교 창 대신, 사용자 결정 2026-11-23)(날짜·판정·답변 번호 없이 저번 마지막 답 글만, 처음 푼 문제는 없음) */
function PrevAnswer({ attempt }: { attempt: Attempt }) {
  const cmp = useAttemptComparison(attempt).data
  const prev = cmp?.previous
  const last = prev?.answers.at(-1)
  if (!prev || !last) return null
  const text = comparisonAnswerText(last, prev.mission)
  return (
    <p className="sw-prev" title={text}>
      <b>저번엔</b>
      <span>{text}</span>
    </p>
  )
}

const CLOSED_TYPES: AnswerContent['inputType'][] = ['CHOICE', 'ORDERING', 'CLASSIFICATION']
/**
 * 기분 얼굴(#1110 v3, 시안 3_finish): 이모지 글꼴 대신 선 그림(학생 화면 글꼴 규칙 #1098). 고른 칸은 CSS가 얼굴을 노랑으로 칠한다
 */
const MOOD_MOUTH = { 쉬웠어: 'M13 24c3 5 13 5 16 0', 보통: 'M14 26h14', 어려웠어: 'M13 28c3-4 13-4 16 0' } as const
function MoodFace({ level }: { level: keyof typeof MOOD_MOUTH }) {
  return (
    <svg className="sw-face" width="40" height="40" viewBox="0 0 42 42" aria-hidden="true" focusable="false">
      <circle cx="21" cy="21" r="18" fill="#ffffff" stroke="currentColor" strokeWidth="3" />
      <circle cx="15" cy="18" r="2.4" fill="currentColor" />
      <circle cx="27" cy="18" r="2.4" fill="currentColor" />
      <path d={MOOD_MOUTH[level]} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  )
}
type Mark = { quote: string; n: number; id: string }
/** 공백을 \s+로 바꿔 찾음(ai verifier.is_verbatim처럼 공백 차이 허용) */
const loose = (q: string) => new RegExp(q.trim().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+'))
const found = (e: import('../../domain/classroom.ts').FeedbackElement, texts: string[]) =>
  e.satisfied && !!e.quote?.trim() && texts.some((t) => loose(e.quote!).test(t))
/** 찾은 요소만 순서대로 번호(스티커와 형광펜이 같은 번호·색) */
function foundMarks(items: import('../../domain/classroom.ts').FeedbackElement[], texts: string[]): Mark[] {
  return items.filter((e) => found(e, texts)).map((e, k) => ({ quote: e.quote!, n: k + 1, id: e.elementId }))
}
/** 찾은 구절에만 밑줄 형광펜 + 끝에 작은 번호(그 번호 스티커와 짝) */
function highlight(text: string, marks: Mark[]): ReactNode {
  if (!marks.length) return text
  const out: ReactNode[] = []
  let rest = text, key = 0
  while (rest) {
    let best: { at: number; len: number; n: number } | null = null
    for (const m of marks) {
      const hit = loose(m.quote).exec(rest)
      if (hit && (!best || hit.index < best.at)) best = { at: hit.index, len: hit[0].length, n: m.n }
    }
    if (!best) { out.push(rest); break }
    if (best.at) out.push(rest.slice(0, best.at))
    out.push(<mark key={key++} className="sw-hl" data-n={best.n}>{rest.slice(best.at, best.at + best.len)}</mark>)
    rest = rest.slice(best.at + best.len)
  }
  return out
}

/**
 * 들어가면 좋은 생각을 스티커로(사용자 결정 2026-11-20)(FN-LRN-11: 근거 구절이 확인된 요소만 체크, 구절은 위 형광펜).
 * 확인 못 한 것은 점선 — AI가 놓쳤을 수도 있어 "안 썼다"가 아니라 "뭉치가 아직 못 찾은" 것으로 말한다.
 */
function ThoughtStickers({ attempt, lit, onLit }: { attempt: Attempt; lit: string | null; onLit: (id: string) => void }) {
  // 다시 푼 문제: 같은 기준일 때만 이번에 새로 찾은 생각에 '새로!'(FN-LRN-11·#207 확인 항목 변화)
  const cmp = useAttemptComparison(attempt).data
  const fresh = new Set(cmp?.state === 'COMPARABLE' ? cmp.elements.filter((e) => e.change === 'ADDED').map((e) => e.elementId) : [])
  return <Stickers items={attempt.checklist ?? []} texts={attempt.answers.map((v) => v.text)} label="마무리 체크리스트" title="들어가면 좋은 생각" lit={lit} onLit={onLit} fresh={fresh} />
}
function Stickers({ items, texts, label, title, lit, onLit, fresh }: { items: import('../../domain/classroom.ts').FeedbackElement[]; texts: string[]; label: string; title?: string; lit: string | null; onLit: (id: string) => void; fresh?: Set<string> }) {
  if (!items.length) return null
  const yes = items.filter((e) => found(e, texts))
  const no = items.filter((e) => !found(e, texts))
  return (
    <div className="sw-stickers-wrap" aria-label={label} role="group">
      {title && <h3 className="sw-stick-title">{title}</h3>}
      {yes.length > 0 && (
        <div className="sw-stick-row">
          {/* 안내 글 없이 첫 스티커를 눌린 채로 보여 준다(위 lit, #1093) */}
          <b>뭉치가 찾았어</b>
          <ul className="sw-stickers">
            {yes.map((e, k) => (
              <li key={e.elementId} data-checked data-n={k + 1} data-lit={lit === e.elementId || undefined} data-evidence-verified="true">
                <button type="button" aria-pressed={lit === e.elementId} onClick={() => onLit(e.elementId)}
                  aria-label={`${e.label} — 내 답에서 찾은 곳: ${e.quote}`}>
                  <span className="sw-stick-n" aria-hidden="true"><svg width="11" height="11" viewBox="0 0 28 28" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round"><path d="M6 14l5 5 11-11" /></svg></span>{e.label}
                  {fresh?.has(e.elementId) && <span className="sw-new">새로!</span>}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {no.length > 0 && (
        <div className="sw-stick-row sw-stick-row-no">
          {/* 보여 주기만 하는 목록(누르는 것 아님): 알약 모양 없이 흐린 글자(#1093) */}
          <b>아직 못 찾았어</b>
          <ul className="sw-stick-plain">
            {no.map((e) => <li key={e.elementId} data-evidence-verified="false"><span className="sw-stick-todo" aria-hidden="true" />{e.label}</li>)}
          </ul>
        </div>
      )}
    </div>
  )
}

/**
 * 피드백·마무리 맨 위 오늘의 문제 머리(#1110 v3 add1 A): 미션 그림(staticSceneUri·sceneUri) + "과목 · 생각 종류" + 문제 문장.
 * 그림 주소가 없거나 주소가 아니면(키 등) 하늘 바탕 돋보기 칸. 문제 문장은 늘 보인다
 */
function MissionHead({ mission }: { mission: Attempt['mission'] }) {
  const uri = mission.staticSceneUri || mission.sceneUri || ''
  const src = /^(https?:\/\/|\/[^/])/.test(uri) ? uri : null
  const [broken, setBroken] = useState<string | null>(null)
  return (
    <section className="sw-mhead" aria-label="오늘의 문제">
      {src && broken !== src ? (
        <img className="sw-mhead-art" src={src} alt="" onError={() => setBroken(src)} />
      ) : (
        <span className="sw-mhead-art sw-mhead-none" aria-hidden="true">
          <svg width="44" height="44" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" focusable="false">
            <circle cx="13" cy="13" r="8" fill="#ffffff" />
            <path d="M19 19l8 8" />
          </svg>
        </span>
      )}
      <div className="sw-mhead-text">
        <ThinkingTag as="p" type={mission.thinkingType} className="sw-mhead-kicker">{mission.subject} · {studentThinkingLabels[mission.thinkingType]}{isDemo ? ' · 화면 시연' : ''}</ThinkingTag>
        <p className="sw-mhead-q">{sentenceLines(mission.question)}</p>
      </div>
    </section>
  )
}
