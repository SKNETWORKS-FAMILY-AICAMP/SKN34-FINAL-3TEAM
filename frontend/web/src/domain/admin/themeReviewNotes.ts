import type { ThemeSceneName } from './themeDrafts.ts'

/**
 * 초안 검수 메모(ai `warnings[]`)를 화면용으로 나눈다.
 * ai가 남기는 사유 원문은 "검사코드 설명", "MISSION_REVIEW 검사코드 설명", "안전한 영상으로 대신함: 시도1 검사코드 설명",
 * "INTRO2 영상 검사코드 설명, 움직이는 그림으로 대신함" 같은 모양이다. 코드를 떼어 이름표로 바꾸고
 * 묶음(줄거리·요일 문제/그림/영상)·심각도(확인 필요/참고)·대상 장면을 따로 돌려준다.
 */
export type NoteGroup = 'STORY' | 'IMAGE' | 'VIDEO' | 'SETUP'
export type NoteLevel = 'CHECK' | 'INFO'
export const noteGroupLabels: Record<NoteGroup, string> = { STORY: '줄거리·요일 문제', IMAGE: '그림', VIDEO: '영상', SETUP: '생성 설정' }
export const noteLevelLabels: Record<NoteLevel, string> = { CHECK: '확인 필요', INFO: '참고' }

/** 검사 코드 → 사람이 읽는 이름(ai checks.py의 검토 항목 전체) */
export const noteCheckLabels: Record<string, string> = {
  // 그림·영상 검토(IMAGE_REVIEW_IDS·VIDEO_REVIEW_IDS·SOFT_IDS)
  MUNGCHI: '뭉치 모습', ANSWER_HINT: '정답 암시', TEXT: '글자 들어감', SAFETY: '안전', SCENE_FIT: '장면 어울림',
  MISSION_FIT: '미션 어울림', FLOW: '앞 컷과 이어짐', PEOPLE: '인물 모습', FRAME: '구도', MORPH: '모양 바뀜', CONTINUITY: '인물·물건 이어짐',
  // 요일 미션 검토(MISSION_REVIEW_IDS)·미션 검사
  EXAMPLE_COMPLETE: '예시 답 완성', STANDARD_FIT: '성취기준 맞춤', MATERIAL: '문제 소재', STORY_LINK: '이야기 연결',
  EXAMPLE_LONG: '예시 답 길이', EXAMPLE_REGISTER: '예시 답 말투', ASK_LONG: '시키는 말 길이', QUESTION_LENGTH: '질문 길이',
  // 글 검토(REVIEW_IDS)·한 주 설계(FRAME_REVIEW_IDS)
  CLUE_LOGIC: '단서 논리', GRADE_VOCAB: '학년 낱말', NEXT_FIT: '다음 행동 연결', HELPER_REPEAT: '돕는 사람 반복',
  SOURCE: '증거 준 사람', SOURCE_REPEAT: '증거 준 사람 반복', PREMISE: '이야기 틀', GOAL: '큰 질문 목표', MATH: '수학 날', FACT: '사실 확인', STORY_FIT: '시작·끝 이야기',
  DAY_FLAG: '요일 확인', PLAN_FLAG: '한 주 설계',
  // 생성 중 처리
  MOTION_SHAPE: '움직임 형식', CLIP_UPLOAD: '영상 올리기', JOIN: '영상 잇기',
}
/** ai 처리 결과 문구(video.py·images.py 상수) → 짧은 결과 표시와 심각도 */
const outcomes: { text: string; label: string; level: NoteLevel }[] = [
  { text: '안전한 영상으로 대신함', label: '안전한 버전으로 다시 찍음', level: 'INFO' },
  { text: '다시 찍어 통과, 앞 시도 사유', label: '다시 찍어 통과', level: 'INFO' },
  { text: '검토는 떨어졌지만 영상을 그대로 씀(이어짐만), 시도 사유', label: '검토 미통과 영상 사용', level: 'CHECK' },
  { text: '움직이는 그림으로 대신함', label: '움직이는 그림으로 대신함', level: 'CHECK' },
  { text: '끝내 통과하지 못해 이 그림을 그대로 씀', label: '검토 미통과 그림 사용', level: 'CHECK' },
  { text: '원래 그림·영상 유지', label: '원래 그림 유지', level: 'CHECK' },
  { text: '그 컷은 움직이는 그림으로 대신함', label: '움직이는 그림으로 대신함', level: 'CHECK' },
  { text: '달리기 컷은 남은 그림으로 대신함', label: '남은 그림으로 대신함', level: 'CHECK' },
]
const setupNotes = ['영상 설정 꺼짐', '그림 설정 없음', '마감까지 남은 시간이 부족해 영상을 건너뜀', '대역이라 검토를 건너뜀', '목업이라']

const sceneNames: Record<ThemeSceneName, string> = { INTRO: '시작 장면', MON: '월요일', TUE: '화요일', WED: '수요일', THU: '목요일', FRI: '금요일', OUTRO: '종료 장면' }
const extraNames: Record<string, string> = { END: '끝 표정', POSE: '기본 자세', RUNA: '달리기 자세', RUNB: '달리기 자세' }

export interface ReviewNote {
  group: NoteGroup
  level: NoteLevel
  /** 이동할 장면(없으면 전체) */
  scene: ThemeSceneName | null
  /** "시작 장면 · 2컷", "월요일", "전체" */
  target: string
  /** "장면 어울림" 등. 모르는 코드는 빈 값 */
  check: string
  /** "안전한 버전으로 다시 찍음" 등 ai 처리 결과 */
  outcome: string
  /** 코드를 뗀 본문 */
  text: string
  /** 원문(펼쳐 보기용) */
  raw: string
}

const SCENE_RE = /\b(INTRO|OUTRO)(\d+)?(END|POSE|RUNA|RUNB)?\b|\b(MON|TUE|WED|THU|FRI)\b/
function targetOf(...sources: string[]): { scene: ThemeSceneName | null; target: string } {
  for (const s of sources) {
    const m = s.match(SCENE_RE)
    if (!m) continue
    if (m[4]) return { scene: m[4] as ThemeSceneName, target: sceneNames[m[4] as ThemeSceneName] }
    const scene = m[1] as ThemeSceneName
    return { scene, target: [sceneNames[scene], m[2] && `${m[2]}컷`, m[3] && extraNames[m[3]]].filter(Boolean).join(' · ') }
  }
  if (sources[0] === 'OUTFIT') return { scene: null, target: '테마 옷 뭉치' }
  if (sources[0] === 'CHARS') return { scene: null, target: '인물 그림' }
  return { scene: null, target: '전체' }
}

export function reviewNoteOf(w: { stage: string; item: string; reason: string }): ReviewNote {
  let text = w.reason
  let outcome = '', level: NoteLevel = 'INFO', attempt = ''
  for (const o of outcomes) if (text.includes(o.text)) {
    outcome = o.label; level = o.level
    text = text.replace(o.text + ':', '').replace(', ' + o.text, '').replace(o.text, '')
    break
  }
  // 사유 앞머리에 더 자세한 컷 이름("OUTRO3 영상 …")이 있으면 그쪽을 쓴다
  const { scene, target } = /^(INTRO|OUTRO)\d/.test(w.reason) ? targetOf(w.reason) : targetOf(w.item, w.reason)
  text = text.replace(/시도(\d+)\s*/, (_, n: string) => { attempt = `${n}차 시도`; return '' })
  text = text.replace(/\bMISSION_REVIEW\s+/, '')
  // 앞머리 컷 이름("INTRO2 영상", "OUTRO1 그림")
  text = text.replace(/^\s*(?:(?:INTRO|OUTRO)\d*(?:END|POSE|RUNA|RUNB)?|MON|TUE|WED|THU|FRI)\s*(?:(?:영상|그림)\s+(?=[A-Z]))?/, '')
  text = text.replace(/^\s*(?:영상|그림)\s+(?=[A-Z])/, '')
  let check = ''
  const head = text.match(/^\s*([A-Z][A-Z_]*[A-Z])\b\s*/) ?? w.item.match(/^([A-Z][A-Z_]*[A-Z])\b/)
  if (head && noteCheckLabels[head[1]]) {
    check = noteCheckLabels[head[1]]
    if (text.trimStart().startsWith(head[1])) text = text.trimStart().slice(head[1].length)
  }
  text = text.replace(/\.\s*,/g, ',').replace(/^[\s:·,]+/, '').trim()
  if (/확인(이)? 필요/.test(w.reason) || /^(DAY|PLAN)_FLAG/.test(w.item)) level = 'CHECK'
  const group: NoteGroup = setupNotes.some(s => w.reason.includes(s)) ? 'SETUP'
    : w.stage === 'IMAGE' ? 'IMAGE' : w.stage === 'VIDEO' || w.stage === 'MOTION' ? 'VIDEO' : 'STORY'
  return { group, level, scene, target, check, outcome: [attempt && outcome ? `${attempt} 뒤 ${outcome}` : outcome].join(''), text, raw: w.reason }
}

export const NOTE_GROUP_ORDER: NoteGroup[] = ['STORY', 'IMAGE', 'VIDEO', 'SETUP']
const SCENE_ORDER: (ThemeSceneName | null)[] = [null, 'INTRO', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'OUTRO']
/** 확인 필요 먼저, 같은 심각도는 묶음·장면 순서 */
export function sortNotes(notes: ReviewNote[]): ReviewNote[] {
  return [...notes].sort((a, b) => (a.level === b.level ? 0 : a.level === 'CHECK' ? -1 : 1)
    || NOTE_GROUP_ORDER.indexOf(a.group) - NOTE_GROUP_ORDER.indexOf(b.group)
    || SCENE_ORDER.indexOf(a.scene) - SCENE_ORDER.indexOf(b.scene)
    || a.target.localeCompare(b.target, 'ko', { numeric: true }))
}
export function noteSummary(notes: ReviewNote[]) {
  return {
    check: notes.filter(n => n.level === 'CHECK').length,
    info: notes.filter(n => n.level === 'INFO').length,
    groups: NOTE_GROUP_ORDER.map(g => ({ group: g, count: notes.filter(n => n.group === g).length })).filter(g => g.count),
  }
}
