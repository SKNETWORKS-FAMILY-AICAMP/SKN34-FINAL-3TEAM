import { useId, useState } from 'react'
import { BookOpen, ChartNoAxesColumn, ChartNoAxesColumnIncreasing, ChevronRight, GitCompareArrows, ListChecks, MessageCircle, MessageSquare, NotebookPen, RotateCcw, Smile, Sparkles, TextSearch } from 'lucide-react'
import { thinkingLabels } from '../../domain/classroom.ts'
import { weekOf, type ReportPeriodType } from '../../domain/parent.ts'
import './empty-parent-report.css'

/** A successful empty report list says nothing about the child's activity counts. */
export function EmptyParentReport({ today }: { today: string }) {
  const [kind, setKind] = useState<ReportPeriodType>('WEEKLY')
  const noticeId = useId()
  const week = weekOf(today)!
  const daily = kind === 'DAILY'
  return <div className="report-explorer parent-report-inline" aria-label="리포트 내용" role="region">
    <section className="ws-card report-detail report-empty" data-period-type={kind}>
      <header className="report-toolbar">
        <div className="report-period-heading" data-parent-tour="reports-period">
          <h2>{daily ? '일일 리포트' : '주간 리포트'}</h2>
          <p>{daily ? today : `${week.from} ~ ${week.to}`}</p>
          <div className="report-period-types" role="group" aria-label="리포트 종류">
            {(['WEEKLY', 'DAILY'] as const).map(type => <button key={type} type="button" aria-pressed={kind === type} onClick={() => setKind(type)}>{type === 'WEEKLY' ? '주간' : '일일'}</button>)}
          </div>
        </div>
        <div className="report-toolbar-actions" data-parent-tour="reports-actions" aria-describedby={noticeId}>
          <button className="cj-secondary" disabled>리포트 전체 보기</button>
          <button className="cj-secondary" disabled>이 리포트로 질문하기</button>
          <div className="report-download-controls">
            <select aria-label="리포트 다운로드 형식" disabled><option>PDF</option><option>Markdown (MD)</option></select>
            <button className="cj-primary" disabled>리포트 다운로드</button>
          </div>
        </div>
      </header>
      <div className="report-empty-notice" id={noticeId} role="status">
        <strong>완료된 {daily ? '일일' : '주간'} 리포트 0건</strong>
        <p>아직 볼 수 있는 리포트가 없어요.</p>
      </div>
      <div className="report-body">{daily ? <EmptyDailySummary /> : <EmptyWeeklySummary />}</div>
    </section>
  </div>
}

function EmptyWeeklySummary() {
  return <div className="weekly-report-overview">
    <section className="report-data-group report-narrative-panel">
      <h3>한 주의 기록</h3>
      <div className="report-narrative-text"><p>아직 이번 주를 정리한 리포트가 없어요.</p></div>
    </section>
    <div className="weekly-insights">
      <section aria-label="이번 주 주요 수치">
        <dl className="weekly-key-metrics">{['답을 남긴 활동', '생각을 덧붙인 활동', '도움 없이 시작한 활동'].map(label => <div key={label}>
          <dt>{label}</dt><dd><strong>—</strong></dd><div className="weekly-key-context"><span>리포트 생성 후 표시</span></div>
        </div>)}</dl>
      </section>
      <div className="weekly-insight-panels">
        <section className="weekly-thinking-chart" aria-labelledby="empty-weekly-thinking-title">
          <header><h3 id="empty-weekly-thinking-title"><ChartNoAxesColumnIncreasing size={20} aria-hidden="true" />생각 유형별 활동</h3><span>활동 수</span></header>
          <ul>{Object.entries(thinkingLabels).map(([type, label]) => <li key={type}>
            <div className="weekly-type-button"><span>{label}</span><span className="weekly-type-track" aria-hidden="true" /><strong>—</strong></div>
          </li>)}</ul>
        </section>
        <section className="weekly-theme-panel"><h3>이번 주 테마</h3><p>테마 참여 기록은 주간 리포트가 준비되면 표시돼요.</p></section>
      </div>
    </div>
    <nav className="weekly-record-links" aria-label="주간 기록 바로가기">
      {[
        { label: '대표 답변 설명', Icon: TextSearch }, { label: '돌아보기 기록', Icon: NotebookPen },
        { label: '답변 전후 변화', Icon: GitCompareArrows }, { label: '학습 수치 전체 보기', Icon: ChartNoAxesColumnIncreasing },
      ].map(({ label, Icon }) => <button key={label} disabled><Icon className="weekly-record-icon" size={21} aria-hidden="true" /><span className="weekly-record-name">{label}</span><span className="weekly-record-count">—</span><ChevronRight size={18} aria-hidden="true" /></button>)}
    </nav>
  </div>
}

function EmptyDailySummary() {
  return <section className="daily-report-overview" aria-label="일일 학습 요약">
    <div className="daily-summary" aria-label="일일 리포트 요약">
      <div className="daily-summary-top">
        <section className="daily-summary-card daily-total" aria-label="오늘 완료한 활동">
          <h4><BookOpen size={17} aria-hidden="true" />오늘 완료한 활동</h4><div className="daily-number"><strong>—</strong></div><p>리포트 생성 후 표시</p>
        </section>
        <section className="daily-summary-card daily-judgments" aria-label="오늘의 판정 결과">
          <h4><ChartNoAxesColumn size={17} aria-hidden="true" />오늘의 판정 결과</h4>
          <dl>{['맞게 썼어요', '일부 확인', '다시 생각해 보기'].map(label => <div key={label}><dd>—</dd><dt>{label}</dt></div>)}</dl>
        </section>
      </div>
      <div className="daily-summary-stats">
        {[
          { label: '되묻기가 있었던 활동', Icon: MessageCircle }, { label: '되묻기에 대한 답변 기록', Icon: MessageSquare }, { label: '돌아보기를 작성한 활동', Icon: NotebookPen },
        ].map(({ label, Icon }) => <section className="daily-summary-card daily-stat" key={label} aria-label={label}><h4><Icon size={16} aria-hidden="true" />{label}</h4><div className="daily-number"><strong>—</strong></div></section>)}
      </div>
      <div className="daily-summary-panels">
        {[
          { label: '다시 살펴볼 활동', style: 'daily-review', Icon: RotateCcw, copy: '리포트가 준비되면 함께 살펴볼 활동을 확인할 수 있어요.' },
          { label: '오늘 확인된 생각 요소', style: 'daily-elements', Icon: Sparkles, copy: '답변에서 확인된 생각 요소는 리포트가 준비되면 표시돼요.' },
          { label: '오늘 푼 활동', style: 'daily-activities', Icon: ListChecks, copy: '문제와 답변 기록은 리포트가 준비되면 확인할 수 있어요.' },
          { label: '아이가 느낀 난이도', style: 'daily-difficulty', Icon: Smile, copy: '아이가 남긴 난이도 기록은 리포트가 준비되면 표시돼요.' },
        ].map(({ label, style, Icon, copy }) => <section className={`daily-summary-card ${style}`} key={label} aria-label={label}>
          <header><h4><Icon size={17} aria-hidden="true" />{label}</h4></header><p className="daily-empty-copy">{copy}</p>
        </section>)}
      </div>
    </div>
  </section>
}
