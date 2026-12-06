import type { AnswerTiming } from '../../domain/answerTiming.ts'
import type {
  AnswerContent,
  AnalysisResult,
  Attempt,
  Child,
  DemoScenario,
  Draft,
  Feedback,
  HintOpened,
  Mission,
  Period,
  PublicAttempt,
  Reflection,
  Session,
  StudentHome,
} from '../../domain/classroom.ts'
export interface ClassroomGateway {
  readonly demo: boolean
  setScenario: (s: DemoScenario) => void
  /** 개발 시연 전용 이메일 로그인. 실제 학부모·관리자는 Google 인증, 학생은 기기·PIN (#97) */
  login?: (email: string, password: string) => Promise<Session>
  logout: () => Promise<void>
  children: () => Promise<Child[]>
  enterStudent: (child: Child) => Promise<Session>
  missions: (child: Child) => Promise<Mission[]>
  home: (child: Child) => Promise<StudentHome>
  restore: () => Promise<Session>
  mission: (id: string, child: Child, context?: import('../../domain/retention.ts').AttemptContext) => Promise<Mission>
  records: (child: Child, role: 'STUDENT' | 'PARENT', period: Period) => Promise<PublicAttempt[]>
  record: (child: Child, id: string, period?: Period) => Promise<PublicAttempt>
  /** context(2.11): 주간 테마 당일 문제·되돌아보기 다시 풀기·추가 문제. 생략하면 보내지 않는다. */
  start: (mission: Mission, child: Child, context?: import('../../domain/retention.ts').AttemptContext) => Promise<Attempt>
  attempt: (id: string) => Promise<Attempt>
  saveDraft: (id: string, draft: Draft) => Promise<Draft>
  /** 생각 열기(#1243): 연 질문과 그 순서(seq, 1부터)·미션 질문 수(total). 다 열었으면 서버가 마지막 질문을 다시 준다 */
  hint: (id: string) => Promise<HintOpened>
  /** timing: 생각·작성 시간(P28). 생략하면 두 칸을 보내지 않는다 */
  submit: (id: string, answer: AnswerContent, key: string, followupId?: string, timing?: AnswerTiming) => Promise<Attempt>
  feedback: (
    id: string,
    answerId: string,
    onStatus: (s: Feedback) => void,
    signal?: AbortSignal,
  ) => Promise<Feedback>
  finish: (id: string) => Promise<Attempt>
  reflect: (id: string, reflection: Reflection) => Promise<Attempt>
  analyze: (child: Child, period: Period, question: string) => Promise<AnalysisResult>
}
