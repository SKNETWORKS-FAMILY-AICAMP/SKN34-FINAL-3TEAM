import {
  counts,
  eligibleRecords,
  thinkingLabels,
  previousWeek,
  thisWeek,
} from '../../domain/classroom.ts'
import { changeCounts } from '../../domain/parent.ts'
import type { Child, Period, PublicAttempt } from '../../domain/classroom.ts'
import type { Conversation, Evidence, WeeklyReport } from '../../domain/parent.ts'
import { fixtureStore } from './student.ts'
import { mockPremium } from './payments.ts'
import { workspaceScenario } from './accounts.ts'
export const inclusionRule =
  '기간 내 답변 제출이 있는 시도(미완료 포함), 처리 실패만 있는 시도·삭제 기록 제외'
export const conversationOwners = new Map<string, string>()
export const conversations = new Map<string, Conversation>()
export const reports = new Map<string, WeeklyReport[]>()
export const regenerateCounts = new Map<string, number>()
export const pendingReports = new Map<string, number>()
/** Actual cached Gemma outputs for opted-in synthetic attempts; null means no valid output. */
export const generatedReportDetails = new Map<string, { sourceText: string; answerVersion: number; text: string; model: string; prompt: string } | null>()
export function scopedRows(c: Child, p: Period): PublicAttempt[] {
  if (workspaceScenario === 'empty') return []
  const rows = eligibleRecords(
    fixtureStore
      .snapshot()
      .attempts.filter((a) => a.studentId === c.id)
      .map((a) => {
        const { draft: _private, ...visible } = a
        return visible
      }),
    p,
  )
  return workspaceScenario === 'small' ? rows.slice(0, 1) : rows
}
export function evidence(rows: PublicAttempt[]): Evidence[] {
  return rows.flatMap((a) =>
    a.answers.map((v) => ({
      attemptId: a.attemptId,
      missionTitle: a.mission.title,
      answerId: v.answerId,
      answerVersion: v.version,
      submittedAt: v.submittedAt,
      quote: workspaceScenario === 'deleted-evidence' ? undefined : v.text,
      available: workspaceScenario !== 'deleted-evidence',
    })),
  )
}
export function thinking(c: Child, p: Period) {
  const rows = scopedRows(c, p)
  return Object.keys(thinkingLabels).map((type) => ({
    type: type as keyof typeof thinkingLabels,
    state: rows.some((a) => a.mission.thinkingType === type)
      ? ('OK' as const)
      : ('NO_RECORD' as const),
    missions: rows
      .filter((a) => a.mission.thinkingType === type)
      .map((a) => ({ attemptId: a.attemptId, title: a.mission.title })),
    summary: mockPremium(c.id) ? '실제 작성된 기록만 관찰합니다.' : undefined,
  }))
}
export function makeWeekly(c: Child, p: Period, revision = 1): WeeklyReport {
  const rows = scopedRows(c, p),
    metrics = counts(rows, p)
  const report: WeeklyReport = {
    reportId: `${c.id}-${p.from}`,
    childId: c.id,
    periodType: 'WEEKLY',
    period: p,
    revision,
    revisions: [{ revision, generatedAt: '2026-10-26T00:00:00+09:00' }],
    status: 'COMPLETED',
    state: metrics[0].state,
    inclusionRule,
    metrics: metrics.map((m, i) => ({ ...m, itemId: `metric-${i}` })),
    thinkingTypes: thinking(c, p),
    changes: rows
      .filter((a) => a.answers.length > 1)
      .map((a) => {
        const first = a.answers[0],
          last = a.answers.at(-1)!
        const f = changeCounts(first.text),
          l = changeCounts(last.text)
        return {
          itemId: `change-${a.attemptId}`,
          attemptId: a.attemptId,
          followup: first.feedback.followup?.question ?? '추가 생각을 적어 보세요.',
          first: { answerId: first.answerId, text: first.text },
          revised: { answerId: last.answerId, text: last.text },
          counts: {
            chars: [f.chars, l.chars],
            sentences: [f.sentences, l.sentences],
            reasonConnectives: [f.reasonConnectives, l.reasonConnectives],
          },
        }
      }),
    reflections: rows.map((a) => ({
      attemptId: a.attemptId,
      difficulty: a.reflection?.difficulty ?? '',
      text: a.reflection?.text ?? '',
      written: !!a.reflection,
    })),
    quotes: rows
      .filter((a) => a.answers.length)
      .map((a) => ({
        itemId: `quote-${a.attemptId}`,
        attemptId: a.attemptId,
        answerId: a.answers.at(-1)!.answerId,
        text: a.answers.at(-1)!.text,
        verified: true,
      })),
    narrative:
      mockPremium(c.id)
        ? {
            text: rows.length
              ? '답변 전후를 나란히 읽고, 덧붙인 생각을 확인해 보세요. 능력이나 향상을 진단하는 결과는 아닙니다.'
              : '이번 주 집계할 기록이 없습니다.',
            source: 'TEMPLATE',
            modelExplanation: null,
          }
        : null,
    eveningQuestion:
      mockPremium(c.id) && rows.length ? '어떤 생각을 더 적고 싶었나요?' : undefined,
    verification: { numbersMatched: true, quotesMatched: true },
    versions: { prompt: 'mock-report@1', model: null },
    generatedAt: '2026-10-26T00:00:00+09:00',
    themeSummary: themeSummary(rows),
    // 직접 작성한 화면 검증용 합성 설명이다. M2·설명 모델 실행 결과로 사용하지 않는다.
    explanations: !mockPremium(c.id) ? null : { state: 'NO_TARGET', items: [] },
  }
  if (mockPremium(c.id)) {
    const used = new Set<string>()
    const candidates = rows.filter(a => a.answers.length &&
      (c.grade >= 5 && a.mission.inputType === 'NARRATIVE' || c.grade >= 4 && a.mission.inputType === 'ESSAY'))
      .sort((a, b) => b.answers.at(-1)!.submittedAt.localeCompare(a.answers.at(-1)!.submittedAt))
      .filter(a => { if (used.has(a.mission.thinkingType)) return false; used.add(a.mission.thinkingType); return true }).slice(0, 3)
    if (candidates.length) {
      const items = candidates.flatMap(a => {
        const answer = a.answers.at(-1)!, cached = generatedReportDetails.get(a.attemptId)
        if (generatedReportDetails.has(a.attemptId) && (!cached || cached.sourceText !== answer.text || cached.answerVersion !== answer.version)) return []
        return [{
      itemId: `explanation-${a.attemptId}`, attemptId: a.attemptId, answerId: a.answers.at(-1)!.answerId, answerVersion: a.answers.at(-1)!.version,
      missionTitle: a.mission.title, thinkingType: a.mission.thinkingType, quote: a.answers.at(-1)!.text,
      text: cached?.text ?? '답변에 적힌 생각과 그 까닭을 함께 읽어 보세요. 아이에게 어떤 부분을 더 설명하고 싶은지 물어볼 수 있습니다.',
        }]
      })
      report.explanations = { state: items.length ? 'INCLUDED' : 'NOT_INCLUDED', items }
      const actual = items.map(item => generatedReportDetails.get(item.attemptId)).find(item => !!item)
      if (actual) {
        report.versions = { prompt: actual.prompt, model: actual.model }
        report.inclusionRule = '기간 내 학습 기록을 바탕으로 정리한 리포트입니다.'
        report.generatedAt = report.revisions[0].generatedAt = new Date().toISOString()
      }
    }
  }
  return !mockPremium(c.id)
    ? { ...report, thinkingTypes: [], changes: [], reflections: [], quotes: [] }
    : report
}
/** 주간 테마 요약(FN-RPT-17): 목업은 그 주 기록의 유형별 첫 시도를 요일 문제로 본다. 테마 미참여 주는 NO_RECORD. */
function themeSummary(rows: PublicAttempt[]): WeeklyReport['themeSummary'] {
  // Shared writing samples are not assigned to a story theme, including on regeneration.
  if (rows.some(row => row.attemptId.startsWith('structured-report-demo-'))) return null
  const days = ['MON', 'TUE', 'WED', 'THU', 'FRI'] as const
  const picked = Object.keys(thinkingLabels).map((type) => rows.find((a) => a.mission.thinkingType === type)).filter((a): a is PublicAttempt => !!a)
  if (!picked.length) return { state: 'NO_RECORD', themeId: null, title: null, days: [], completed: false, reviewRetries: [] }
  return {
    state: 'OK',
    themeId: 'mock-theme',
    title: '이야기 마을의 수수께끼',
    days: picked.slice(0, 5).map((a, i) => ({ day: days[i], missionId: a.mission.id, title: a.mission.title, completed: a.status === 'COMPLETED' })),
    completed: picked.length === 5 && picked.every((a) => a.status === 'COMPLETED'),
    reviewRetries: [],
  }
}
/** 일일 리포트(P24): 그날 문제 중심, 서술·저녁 질문 없이 기록만. 무료도 전체 제공. */
export function makeDaily(c: Child, date: string, revision = 1): WeeklyReport {
  const p = { from: date, to: date }
  const rows = scopedRows(c, p),
    metrics = counts(rows, p)
  return {
    reportId: `${c.id}-daily-${date}`,
    childId: c.id,
    periodType: 'DAILY',
    period: p,
    revision,
    revisions: [{ revision, generatedAt: `${date}T15:00:00Z` }],
    status: 'COMPLETED',
    state: rows.length ? 'OK' : 'NO_RECORD',
    inclusionRule: `${inclusionRule} · 그날(KST) 문제 기준`,
    metrics: metrics.map((m, i) => ({ ...m, ratio: null, itemId: `metric-${i}` })),
    thinkingTypes: [],
    changes: [],
    reflections: [],
    quotes: [],
    problems: rows.map((a) => {
      const last = a.answers.at(-1)
      const judged = [...a.answers].reverse().find((v) => v.feedback.judgment)?.feedback.judgment
      return {
        itemId: `daily-${a.attemptId}`,
        missionId: a.mission.id,
        attemptId: a.attemptId,
        title: a.mission.title,
        context: 'THEME_DAY' as const,
        // 목업 테마는 분석·평가·창의·해결·성찰 순서로 월~금 배치.
        scheduledDay: ({ ANALYZE: 'MON', EVALUATE: 'TUE', CREATE: 'WED', SOLVE: 'THU', REFLECT: 'FRI' } as const)[a.mission.thinkingType],
        judgment: judged?.result ?? null,
        followups: a.answers.slice(1).map((v, i) => ({
          question: a.answers[i].feedback.followup?.question ?? '추가 생각을 적어 보세요.',
          answer: v.text,
        })),
        finalAnswer: last?.text ?? null,
        finalAnswerId: last?.answerId ?? null,
        finalAnswerVersion: last?.version ?? null,
        elements: (judged?.elements ?? []).map((e) => ({ label: e.label, satisfied: e.satisfied })),
        reflection: a.reflection ? { difficulty: a.reflection.difficulty, text: a.reflection.text || null, written: true } : { difficulty: null, text: null, written: false },
        quotes: last ? [{ answerId: last.answerId, text: last.text, verified: true }] : [],
        // P28: report처럼 두 시간이 있는 답만 버전 순(시연 저장소가 받은 값)
        answerTimes: a.answers.flatMap((v) =>
          v.thinkingSeconds != null && v.writingSeconds != null
            ? [{ version: v.version, thinkingSeconds: v.thinkingSeconds, writingSeconds: v.writingSeconds }]
            : []),
      }
    }),
    narrative: null,
    explanations: null,
    verification: { numbersMatched: true, quotesMatched: true },
    versions: { prompt: null, model: null },
    generatedAt: `${date}T15:00:00Z`,
  }
}
const kstDate = (offsetDays: number) => new Date(Date.now() + 9 * 3600_000 - offsetDays * 86400_000).toISOString().slice(0, 10)
export function ensureReports(c: Child) {
  for (const p of [previousWeek, thisWeek, { from: '2026-10-12', to: '2026-10-18' }]) {
    const r = makeWeekly(c, p)
    if (!reports.has(r.reportId)) reports.set(r.reportId, [r])
  }
  // 일일 리포트: 매일 자정(다음 날 00:00 KST)에 그날 대상으로 만든다(목업은 최근 사흘).
  for (const offset of [1, 2, 3]) {
    // 가장 최근 일일 리포트로 정정 안내를 확인한다 (#244).
    const r = { ...makeDaily(c, kstDate(offset)), correctionNotice: offset === 1 }
    if (!reports.has(r.reportId)) reports.set(r.reportId, [r])
  }
  return [...reports.values()].filter((v) => v[0].childId === c.id).map((v) => v.at(-1)!)
}
