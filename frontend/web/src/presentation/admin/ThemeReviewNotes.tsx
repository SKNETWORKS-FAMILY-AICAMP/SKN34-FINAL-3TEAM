import { useState } from 'react'
import { ChevronDown, ChevronRight, CircleAlert, Info } from 'lucide-react'
import type { ThemeSceneName } from '../../domain/admin/themeDrafts.ts'
import { NOTE_GROUP_ORDER, noteGroupLabels, noteLevelLabels, noteSummary, reviewNoteOf, sortNotes } from '../../domain/admin/themeReviewNotes.ts'
import type { ReviewNote } from '../../domain/admin/themeReviewNotes.ts'
import './theme-review-notes.css'

type Warning = { stage: string; item: string; reason: string }
interface Props { warnings: Warning[]; onOpenScene: (scene: ThemeSceneName, group: ReviewNote['group']) => void }

const LevelBadge = ({ level }: { level: ReviewNote['level'] }) =>
  <span className="rn-level" data-level={level}>{level === 'CHECK' ? <CircleAlert size={13} aria-hidden="true" /> : <Info size={13} aria-hidden="true" />}{noteLevelLabels[level]}</span>

function NoteRow({ note, onOpenScene, showGroup }: { note: ReviewNote; onOpenScene: Props['onOpenScene']; showGroup?: boolean }) {
  return <li className="rn-row" data-level={note.level}>
    <LevelBadge level={note.level} />
    <div className="rn-body">
      <div className="rn-tags">
        {showGroup && <span className="rn-group">{noteGroupLabels[note.group]}</span>}
        <span className="rn-target">{note.target}</span>
        {note.check && <span className="rn-check">{note.check}</span>}
        {note.outcome && <span className="rn-outcome">{note.outcome}</span>}
      </div>
      <p>{note.text}</p>
    </div>
    {note.scene && <button type="button" className="rn-go" onClick={() => onOpenScene(note.scene!, note.group)}>
      {note.group === 'STORY' && note.scene !== 'INTRO' && note.scene !== 'OUTRO' ? '미션 보기' : '장면 보기'}<ChevronRight size={14} aria-hidden="true" /></button>}
  </li>
}

/** 초안 검수 메모: 개수 요약, 확인 필요는 늘 펼쳐 두고 참고는 종류별로 묶어 접어 둔다(참고만 3건 이하면 펼침) */
export function ThemeReviewNotes({ warnings, onOpenScene }: Props) {
  const notes = sortNotes(warnings.map(reviewNoteOf)), sum = noteSummary(notes)
  const [open, setOpen] = useState(sum.check === 0 && sum.info <= 3)
  if (!notes.length) return null
  const checks = notes.filter(n => n.level === 'CHECK'), infos = notes.filter(n => n.level === 'INFO')
  return <section className="rn-panel" aria-label="검수 메모">
    <header className="rn-head">
      <h2>검수 메모 <span>{notes.length}</span></h2>
      <div className="rn-counts">
        {sum.check > 0 && <span className="rn-count" data-level="CHECK">확인 필요 {sum.check}</span>}
        {sum.info > 0 && <span className="rn-count" data-level="INFO">참고 {sum.info}</span>}
        <span className="rn-split">{sum.groups.map(g => `${noteGroupLabels[g.group]} ${g.count}`).join(' · ')}</span>
      </div>
    </header>
    {checks.length > 0 && <ul className="rn-list">{checks.map((n, i) => <NoteRow key={'c' + i} note={n} onOpenScene={onOpenScene} showGroup />)}</ul>}
    {infos.length > 0 && <>
      <button type="button" className="rn-toggle" aria-expanded={open} onClick={() => setOpen(v => !v)}>
        {open ? <ChevronDown size={15} aria-hidden="true" /> : <ChevronRight size={15} aria-hidden="true" />}
        참고 메모 {infos.length}건 {open ? '접기' : '펼치기'}
        <small>검토는 통과했지만 사람이 한 번 볼 만한 내용</small>
      </button>
      {open && NOTE_GROUP_ORDER.map(g => {
        const rows = infos.filter(n => n.group === g)
        return rows.length ? <div key={g} className="rn-group-block">
          <h3>{noteGroupLabels[g]} <span>{rows.length}</span></h3>
          <ul className="rn-list">{rows.map((n, i) => <NoteRow key={g + i} note={n} onOpenScene={onOpenScene} />)}</ul>
        </div> : null
      })}
    </>}
  </section>
}
