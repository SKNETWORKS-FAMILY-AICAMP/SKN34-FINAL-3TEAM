import { BookOpen, ChevronDown } from 'lucide-react'
import type { LearningMission } from '../../domain/learning.ts'
import type { WeeklyReport } from '../../domain/parent.ts'
import { readThemeScene } from '../../domain/themeScene.ts'
import { ThemeMotionPlayer } from '../common/ThemeMotionPlayer.tsx'
import { useReportAttempt, type ReportAttemptSource } from './useReportAttempt.ts'

const mediaUrl = (value: unknown) => typeof value === 'string' && /^(https?:\/\/|\/[^/])/.test(value) ? value : null

/** Read only the attempt's saved mission and theme scene. Never replace missing content with generated artwork or copy. */
export function ReportMissionOriginal({ source }: { source: ReportAttemptSource }) {
  const record = source.record
  const mission: LearningMission | undefined = record?.mission
  const present = typeof mission?.question === 'string' && !!mission.question.trim()
  const state = source.state === 'ready' && !present ? 'unavailable' : source.state
  const scene = readThemeScene(record?.themeScene)
  const image = mediaUrl(mission?.staticSceneUri) ?? mediaUrl(mission?.sceneUri)
  const video = mediaUrl(scene?.videoUrl)
  const choices = Array.isArray(mission?.choices) ? mission.choices.filter(choice => typeof choice?.label === 'string' && choice.label.trim()) : []
  const categories = Array.isArray(mission?.categories) ? mission.categories.filter(category => typeof category?.label === 'string' && category.label.trim()) : []
  const inputTemplate = Array.isArray(mission?.inputTemplate) ? mission.inputTemplate.filter(item => typeof item === 'string' && item.trim()) : []
  const answerUnit = typeof mission?.answerUnit === 'string' && mission.answerUnit.trim() ? mission.answerUnit : null
  // The API exposes this after finish, including records awaiting the student's reflection.
  const reveal = typeof record?.reveal === 'string' && record.reveal.trim() ? record.reveal : null
  return <details className="report-mission-original" data-report-mission-state={state} open>
    <summary>
      <h4 className="report-mission-title"><BookOpen size={19} aria-hidden="true" />아이가 푼 문제</h4>
      <span className="report-mission-toggle" aria-hidden="true"><span /> <ChevronDown size={16} /></span>
    </summary>
    <div className="report-mission-body" aria-busy={state === 'loading'}>
      {state === 'loading' ? <p className="report-mission-notice" role="status">문제 원문을 불러오고 있어요.</p>
        : state === 'error' ? <div className="report-mission-notice" role="status">
          <p>문제 원문을 불러오지 못했어요. 다시 불러와 주세요.</p>
          <button type="button" className="report-mission-retry" onClick={source.retry}>문제 원문 다시 불러오기</button>
        </div>
        : state !== 'ready' || !mission ? <p className="report-mission-notice" role="status">{!source.linked
          ? '이 리포트에는 문제 원문을 조회할 수 있는 활동 정보가 없어요.'
          : record ? '이 학습 기록에는 문제 원문이 포함되지 않았어요.' : '이 기록과 연결된 문제 원문을 확인할 수 없어요.'}</p>
        : <>
          {image && <div className="report-mission-media"><ThemeMotionPlayer key={image} imageUrl={image} videoUrl={null} motion={null} label="문제 그림" still autoPlay={false} /></div>}
          {(!!scene?.dialogue.length || !!video) && <section className="report-mission-context" aria-label="문제 배경">
            <h5>문제 배경</h5>
            {video && <div className="report-mission-media"><ThemeMotionPlayer key={video} imageUrl={null} videoUrl={video} motion={null} label="문제 배경 영상" still autoPlay={false} /></div>}
            {!!scene?.dialogue.length && <ol className="report-mission-dialogue">{scene.dialogue.map((line, index) => <li key={index}>
              <strong>{line.speaker}</strong><p>{line.text}</p>
            </li>)}</ol>}
          </section>}
          <p className="report-mission-question">{mission.question}</p>
          {choices.length > 0 && <section className="report-mission-options" aria-label="문제 보기">
            <h5>{mission.inputType === 'CLASSIFICATION' ? '분류할 항목' : mission.inputType === 'ORDERING' ? '순서를 정할 항목' : '보기'}</h5>
            <ol>{choices.map((choice, index) => <li key={`${choice.id}-${index}`}>{choice.label}</li>)}</ol>
          </section>}
          {categories.length > 0 && <section className="report-mission-categories" aria-label="분류 기준">
            <h5>분류 기준</h5><ul>{categories.map((category, index) => <li key={`${category.id}-${index}`}>{category.label}</li>)}</ul>
          </section>}
          {inputTemplate.length > 0 && <section className="report-mission-template" aria-label="답변 작성 항목">
            <h5>답변 작성 항목</h5><ol>{inputTemplate.map((item, index) => <li key={index}>{item}</li>)}</ol>
          </section>}
          {answerUnit && <p className="report-mission-unit"><strong>답 단위</strong> {answerUnit}</p>}
          <p className="report-mission-source">문제 원문 · 아이가 풀 당시 내용</p>
          {reveal && <details className="report-mission-reveal">
            <summary>{record?.revealKind === 'ANSWER' ? '정답 보기' : record?.revealKind === 'EXAMPLE' ? '풀이 예시 보기' : '참고 답안 보기'}</summary>
            <p>{reveal}</p>
          </details>}
        </>}
    </div>
  </details>
}

/** Weekly activities without a representative explanation still have one original question above their quotes. */
export function ReportAttemptOriginal({ report, attemptId }: { report: WeeklyReport; attemptId: string }) {
  const source = useReportAttempt(report, attemptId)
  return <ReportMissionOriginal key={`${report.reportId}-${report.revision}-${attemptId}`} source={source} />
}
