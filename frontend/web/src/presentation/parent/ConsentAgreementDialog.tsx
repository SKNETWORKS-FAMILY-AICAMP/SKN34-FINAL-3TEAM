import { useRef, useState } from 'react'
import type { Consent, ConsentDocument } from '../../domain/parent.ts'
import { ErrorNotice, Modal } from '../shared/ClassroomParts.tsx'
import { ConsentFields } from './AccountForms.tsx'

/** Reuse registration's current document and checkbox fields without leaving settings. */
export function ConsentAgreementDialog({ documents, subject, busy, error, onSave, onClose }: {
  documents: ConsentDocument[]
  subject: string
  busy: boolean
  error: unknown
  onSave: (choices: Consent[]) => Promise<void>
  onClose: () => void
}) {
  const [choices, setChoices] = useState<Consent[]>([])
  const submitting = useRef(false)
  const readable = documents.length > 0 && documents.every(doc => doc.content?.trim())
  const complete = readable && documents.every(doc => choices.some(choice => choice.documentId === doc.documentId && choice.version === doc.version && choice.agreed))
  const close = () => { if (!busy && !submitting.current) onClose() }
  return <Modal title="동의 내용 확인" onClose={close}>
    <form className="ws-form consent-agreement-dialog" aria-label="동의 내용 확인" onSubmit={async event => {
      event.preventDefault()
      if (!complete || busy || submitting.current) return
      submitting.current = true
      try { await onSave(choices) }
      catch { /* Keep the document and checked choices available for retry. */ }
      finally { submitting.current = false }
    }}>
      <p>적용 대상 · <strong>{subject}</strong></p>
      <p>동의 내용을 확인한 뒤 체크해 주세요.{documents.length > 1 && ' 계정 이용에 필요한 필수 동의를 함께 확인해 주세요.'}</p>
      <ConsentFields documents={documents} value={choices} onChange={setChoices} expanded disabled={busy} />
      {!readable && <p role="alert">동의 문서 본문을 불러오지 못했습니다. 창을 닫고 페이지를 새로고침한 뒤 다시 시도해 주세요.</p>}
      <ErrorNotice technical={false} error={error} />
      <div className="cj-modal-actions">
        <button type="button" className="cj-secondary" disabled={busy} onClick={close}>취소</button>
        <button type="submit" className="cj-primary" disabled={busy || !complete}>{busy ? '동의 저장 중…' : '동의하고 저장'}</button>
      </div>
    </form>
  </Modal>
}
