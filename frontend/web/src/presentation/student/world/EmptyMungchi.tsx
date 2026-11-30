import { Companion } from './Companion.tsx'
import { useLook } from './lookContext.ts'

/**
 * 빈 화면 안내(#1110 fix_comm·fix_journal): 가운데 연하늘 묶음 — 찾는 중 얼굴의 뭉치 + 제목 한 줄 + 설명 한 줄 + 주 단추.
 * 화면마다 같은 모양으로 쓴다(친구 생각, 내 공책).
 */
export function EmptyMungchi({ title, line, action, onAction }: {
  title: string
  line: string
  action: string
  onAction: () => void
}) {
  const { companion, worn } = useLook()
  return (
    <div className="st-empty-box" role="status">
      <span className="st-empty-face" aria-hidden="true">
        <Companion kind={companion} size={150} worn={worn} decorative mood="search" />
      </span>
      <strong className="st-empty-title">{title}</strong>
      <p className="st-empty-line">{line}</p>
      <button type="button" className="st-button st-primary st-empty-go" onClick={onAction}>
        {action}<span aria-hidden="true"> →</span>
      </button>
    </div>
  )
}
