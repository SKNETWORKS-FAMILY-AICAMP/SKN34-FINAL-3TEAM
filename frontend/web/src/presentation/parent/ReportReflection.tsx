import { difficultyText, type DailyProblem } from '../../domain/parent.ts'

/** A difficulty response and a written reflection are separate recorded facts. */
export function ReportReflection({ reflection, difficultyClassName = '' }: {
  reflection: DailyProblem['reflection']
  difficultyClassName?: string
}) {
  if (!reflection?.written) return <p>돌아보기 미작성</p>
  const difficulty = difficultyText(reflection.difficulty)
  return <>
    <span className={`report-difficulty ${difficultyClassName}`.trim()} data-difficulty={difficulty || undefined}>
      {difficulty || '난이도 미응답'}
    </span>
    <p>{reflection.text?.trim() ? reflection.text : '달라진 점 미작성'}</p>
  </>
}
