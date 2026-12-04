import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router'
import { useIsMutating, useQueryClient } from '@tanstack/react-query'
import { parentApi } from '../../data/parent/api.ts'
import { ApiError } from '../../data/apiClient.ts'
import { useParentQuery } from '../../data/parent/queries.ts'
import { useConsentMutation } from '../../data/parent/consents.ts'
import { restoreSession } from '../../data/classroom/useClassroom.ts'
import { useSession } from '../auth/sessionContext.ts'
import { ConsentAgreementDialog } from './ConsentAgreementDialog.tsx'
import { COMMUNITY_CONSENT_ANCHOR, GUARDIAN_CONSENT_ANCHOR } from './consentLinks.ts'
import { QueryFeedback } from '../common/Workspace.tsx'
import { formatKoreanDateTime } from '../common/dateTime.ts'
import { FileText, ChevronRight } from 'lucide-react'
import { ErrorNotice, Modal } from '../shared/ClassroomParts.tsx'
import type { Child } from '../../domain/classroom.ts'
import type { Consent, ConsentDocument, ConsentHistory } from '../../domain/parent.ts'
import { isAccountDocument } from '../../domain/parent.ts'

export function ConsentSettings({ child }: { child?: Child }) {
  const history = useParentQuery(['consent-history'], (signal) => parentApi.consentHistory(signal))
  const documents = useParentQuery(['consents'], (signal) => parentApi.documents(signal))
  const cache = useQueryClient()
  const save = useConsentMutation(parentApi.saveConsents, refreshState), withdraw = useConsentMutation(parentApi.withdrawConsent, refreshState)
  const [notice, setNotice] = useState('')
  const [agreement, setAgreement] = useState<{ documents: ConsentDocument[]; childId?: string; subject: string } | null>(null)
  const [reading, setReading] = useState<{ title: string; version: string; content?: string; agreedAt?: string; withdrawnAt?: string } | null>(null)
  const [refreshError, setRefreshError] = useState<unknown>(null)
  const [confirmWithdrawal, setConfirmWithdrawal] = useState<ConsentHistory | null>(null)
  const withdrawing = useRef(false)
  const guardianCard = useRef<HTMLElement>(null), { hash } = useLocation()
  useEffect(() => {
    if (hash === `#${GUARDIAN_CONSENT_ANCHOR}` && child?.guardianConsentRequired && !history.isPending && !documents.isPending) {
      guardianCard.current?.scrollIntoView?.({ block: 'start' })
      guardianCard.current?.focus({ preventScroll: true })
    }
  }, [hash, child?.guardianConsentRequired, history.isPending, documents.isPending])
  const { setSession } = useSession()
  const entries = history.data?.items.filter(entry => !entry.studentId || entry.studentId === child?.id) ?? []
  const busy = useIsMutating({ mutationKey: ['parent', 'consent-write'] }) > 0
  const accountDocuments = documents.data?.items.filter(isAccountDocument) ?? []
  const currentEntry = (documentId: string, studentId: string | null) => entries.find(entry => entry.document.documentId === documentId && entry.studentId === studentId)
  const agreedTo = (documentId: string, studentId: string | null) => {
    const entry = currentEntry(documentId, studentId)
    return !!entry?.agreed && entry.status === 'AGREED'
  }
  const known = !!documents.data && !!history.data && !documents.error && !history.error
  function openAgreement(doc: ConsentDocument) {
    if (!known || busy) return
    save.reset()
    setAgreement(doc.kind === 'GUARDIAN'
      ? { documents: [doc], childId: child!.id, subject: child!.nickname }
      : { documents: accountDocuments.filter(d => d.documentId === doc.documentId || d.required && !agreedTo(d.documentId, null)), subject: '보호자 계정' })
  }
  async function saveAgreement(choices: Consent[]) {
    if (!agreement) return
    try {
      // The account API requires all current documents; retain existing agreements explicitly.
      const consents = agreement.childId ? choices : [...choices, ...accountDocuments.filter(doc => !choices.some(choice => choice.documentId === doc.documentId))
        .map(doc => ({ documentId: doc.documentId, version: doc.version, agreed: agreedTo(doc.documentId, null) }))]
      await save.mutateAsync({ childId: agreement.childId, consents })
      setAgreement(null)
    } catch (error) {
      if (error instanceof ApiError && error.problem.code === 'CONSENT_DOCUMENT_CHANGED') {
        setAgreement(null)
        save.reset()
        setNotice('동의 문서가 변경되었습니다. 재동의 버튼을 눌러 최신 문서를 확인해 주세요.')
      }
      throw error
    }
  }
  async function confirmWithdraw() {
    if (!confirmWithdrawal || withdrawing.current) return
    withdrawing.current = true
    try {
      await withdraw.mutateAsync(confirmWithdrawal.consentId)
      setConfirmWithdrawal(null)
    } catch (error) {
      if (error instanceof ApiError && ['CONSENT_NOT_CURRENT', 'CONSENT_DOCUMENT_CHANGED'].includes(error.problem.code)) {
        // A retry must start from the refreshed record, not the ID captured by this dialog.
        setConfirmWithdrawal(null)
        withdraw.reset()
        setNotice('동의 상태가 변경되어 최신 정보를 불러왔습니다. 현재 상태를 다시 확인해 주세요.')
      }
      // Other failures keep the confirmation open for retry or cancellation.
    }
    finally { withdrawing.current = false }
  }
  async function refreshState() {
    setRefreshError(null)
    try {
      const next = await restoreSession(true)
      setSession(next)
      if (next.nextAction !== 'CONSENT_REQUIRED') await cache.fetchQuery({ queryKey: ['parent', 'children'], queryFn: ({ signal }) => parentApi.children(signal) })
      setNotice('동의 상태를 저장했습니다. 삭제·탈퇴는 별도 요청이 필요합니다.')
    } catch (error) { setRefreshError(error) }
  }
  return <section className="ws-card parent-consent-settings">
    <h2>동의 이력·철회</h2>
    <p>필수 동의 철회 시 계정 또는 해당 자녀의 이용이 제한됩니다. 삭제·탈퇴는 별도 요청이며 이 화면에서 실행하지 않습니다.</p>
    <QueryFeedback query={history} />
    <QueryFeedback query={documents} />
    {(history.error || documents.error) && <button disabled={history.isFetching || documents.isFetching} onClick={() => {
      void Promise.all([history.refetch(), documents.refetch()])
    }}>동의 상태 다시 확인</button>}
    <h3>현재 동의 상태</h3>
    <p>현재 제공 중인 문서의 버전과 동의 여부입니다. 이전 버전의 동의는 아래 이력에서 확인할 수 있어요.</p>
    {documents.data && !documents.error && documents.data.items.filter(doc => doc.kind !== 'COMMUNITY' && (doc.kind !== 'GUARDIAN' || child)).map(doc => {
      const latest = entries.find(entry => entry.document.kind === doc.kind && (doc.kind === 'GUARDIAN' ? entry.studentId === child?.id : !entry.studentId))
      const current = currentEntry(doc.documentId, doc.kind === 'GUARDIAN' ? child!.id : null)
      const agreed = current?.agreed && current.status === 'AGREED'
      const state = history.isPending ? '확인 중' : history.error ? '확인할 수 없음' : agreed ? '동의함' : current?.status === 'WITHDRAWN' ? '철회함 · 다시 동의 필요' : latest ? '새 버전 동의 필요' : '동의 필요'
      return <article className="parent-consent-entry" key={doc.documentId} id={doc.kind === 'GUARDIAN' ? GUARDIAN_CONSENT_ANCHOR : undefined} ref={doc.kind === 'GUARDIAN' ? guardianCard : undefined} tabIndex={doc.kind === 'GUARDIAN' ? -1 : undefined}>
        <header><h4>{doc.title} <small>v{doc.version}</small></h4><span className="consent-state">{state}</span></header>
        <p>현재 문서 · 적용 대상 {doc.kind === 'GUARDIAN' ? child?.nickname : '보호자 계정'}</p>
        <button type="button" className="consent-document-trigger" aria-haspopup="dialog" onClick={() => setReading({title: doc.title, version: doc.version, content: doc.content, agreedAt: current?.agreedAt, withdrawnAt: current?.withdrawnAt ?? undefined})}><FileText size={18} aria-hidden="true"/><span>동의 문서·이력 보기</span><ChevronRight size={18} aria-hidden="true"/></button>
        <footer className="consent-entry-actions"><button className="cj-secondary" aria-haspopup="dialog" disabled={busy || !known} onClick={() => {
          if (agreed) { withdraw.reset(); setConfirmWithdrawal(current) }
          else openAgreement(doc)
        }}>{doc.title} {agreed ? '철회' : latest ? '재동의' : '동의'}</button></footer>
      </article>
    })}
    <details className="consent-history-list"><summary>전체 동의·철회 이력 ({entries.length}건)</summary>
      <p>기록 당시의 상태를 그대로 표시합니다. 이전 버전의 ‘동의함’은 현재 문서의 동의 완료를 뜻하지 않습니다.</p>
      {entries.map(entry => <article className="parent-consent-entry" key={entry.consentId}>
        <header><h4>{entry.document.title} v{entry.document.version}</h4><span className="consent-state">{entry.status === 'WITHDRAWN' ? '철회함' : entry.agreed ? '동의함' : '상태 확인 필요'}</span></header>
        <p>{!documents.data || documents.error ? '문서 버전 확인 필요' : documents.data.items.some(doc => doc.documentId === entry.document.documentId && doc.version === entry.document.version) ? '현재 문서' : '이전 문서'} · {entry.studentId ? child?.nickname : '보호자 계정'}</p>
        <p>동의 일시 {formatKoreanDateTime(entry.agreedAt)}{entry.withdrawnAt && <> · 철회 일시 {formatKoreanDateTime(entry.withdrawnAt)}</>}</p>
        <button type="button" className="consent-document-trigger" aria-haspopup="dialog" onClick={() => setReading({title: entry.document.title, version: entry.document.version, content: entry.document.content, agreedAt: entry.agreedAt, withdrawnAt: entry.withdrawnAt ?? undefined})}>이 버전의 문서 보기</button>
      </article>)}
    </details>
    <ErrorNotice technical={false} error={withdraw.error ?? (agreement ? null : save.error) ?? refreshError} />
    {refreshError != null && <button onClick={() => { void refreshState() }}>저장 후 상태 다시 확인</button>}
    {notice && <p role="status">{notice}</p>}
    {child && <CommunityConsent child={child} />}
    {agreement && <ConsentAgreementDialog documents={agreement.documents} subject={agreement.subject} busy={busy} error={save.error} onSave={saveAgreement} onClose={() => setAgreement(null)} />}
    {confirmWithdrawal && <Modal title="동의를 철회할까요?" onClose={() => { if (!withdrawing.current) setConfirmWithdrawal(null) }}>
      <div className="consent-withdraw-confirm">
        <p><strong>{confirmWithdrawal.document.title} v{confirmWithdrawal.document.version}</strong></p>
        <p>적용 대상 · {confirmWithdrawal.studentId ? child?.nickname ?? '선택한 자녀' : '보호자 계정'}</p>
        <p role="note">{confirmWithdrawal.document.required
          ? confirmWithdrawal.studentId
            ? '철회하면 이 자녀의 학습과 보호자의 기록 조회가 제한됩니다. 다시 이용하려면 현재 동의서에 동의해야 합니다.'
            : '철회하면 보호자 계정의 서비스 이용이 제한됩니다. 다시 이용하려면 현재 동의서에 동의해야 합니다.'
          : '이 동의를 철회하면 해당 선택 기능의 이용이 중단됩니다.'}</p>
        <p>계정 탈퇴나 자녀 기록 삭제는 진행되지 않습니다.</p>
        <ErrorNotice technical={false} error={withdraw.error} />
        <div className="cj-modal-actions">
          <button type="button" className="cj-secondary" data-dialog-initial-focus disabled={withdraw.isPending} onClick={() => setConfirmWithdrawal(null)}>취소하고 유지</button>
          <button type="button" className="cj-primary" disabled={withdraw.isPending} onClick={() => { void confirmWithdraw() }}>{withdraw.isPending ? '철회 처리 중…' : '동의 철회하기'}</button>
        </div>
      </div>
    </Modal>}
    {reading && <Modal title={reading.title} onClose={() => setReading(null)}><div className="consent-document-reader"><dl><div><dt>문서 버전</dt><dd>{reading.version}</dd></div>{reading.agreedAt && <div><dt>동의 일시</dt><dd>{formatKoreanDateTime(reading.agreedAt)}</dd></div>}{reading.withdrawnAt && <div><dt>철회 일시</dt><dd>{formatKoreanDateTime(reading.withdrawnAt)}</dd></div>}</dl><h3>동의 문서</h3>{reading.content?.trim() ? <div className="consent-document-text">{reading.content}</div> : <p role="note">이 버전의 동의 문서 본문을 불러오지 못했습니다. 문의를 통해 확인해 주세요.</p>}</div></Modal>}
  </section>
}

/**
 * 풀이 공유 커뮤니티 선택 동의 (P20, API 명세 2.9). 자녀 단위이고 기본은 미동의.
 * 동의해도 공개는 자녀가 직접 켜야 하고, 철회하면 자녀의 공유물이 바로 비공개가 된다.
 */
function CommunityConsent({ child }: { child: Child }) {
  const history = useParentQuery(['consent-history'], (signal) => parentApi.consentHistory(signal))
  const documents = useParentQuery(['consents'], (signal) => parentApi.documents(signal))
  const save = useConsentMutation(parentApi.saveConsents), withdraw = useConsentMutation(parentApi.withdrawConsent)
  const busy = useIsMutating({ mutationKey: ['parent', 'consent-write'] }) > 0
  const [agreement, setAgreement] = useState<ConsentDocument | null>(null)
  const [notice, setNotice] = useState('')
  const doc = documents.data?.items.find((d) => d.kind === 'COMMUNITY')
  const current = history.data?.items.find((e) => e.document.kind === 'COMMUNITY' && e.studentId === child.id && e.document.documentId === doc?.documentId && e.document.version === doc?.version)
  const agreed = !!current && current.agreed && current.status === 'AGREED'
  const blocked = !!child.guardianConsentRequired
  const ref = useRef<HTMLElement>(null), { hash } = useLocation()
  // 대시보드의 "커뮤니티 동의하기"(#433)로 들어오면 이 영역을 바로 보여 준다.
  useEffect(() => { if (hash === `#${COMMUNITY_CONSENT_ANCHOR}` && !history.isPending && !documents.isPending) ref.current?.scrollIntoView?.({ block: 'start' }) }, [hash, history.isPending, documents.isPending])
  return <section id={COMMUNITY_CONSENT_ANCHOR} ref={ref} className="community-consent-panel" aria-labelledby="community-consent-h">
    <QueryFeedback query={history} />
    <header className="community-consent-heading"><div><h3 id="community-consent-h">풀이 공유 커뮤니티</h3><p>{child.nickname}의 커뮤니티 이용 설정</p></div><span className="consent-optional">선택 동의</span></header>
    {blocked && <p role="note">법정대리인 동의를 먼저 마쳐 주세요. 위 동의 항목의 재동의 버튼으로 동의하면 커뮤니티 동의를 할 수 있습니다.</p>}
    {!blocked && <QueryFeedback query={documents} />}
    {!blocked && documents.data && !documents.error && !doc && <p role="note">커뮤니티 동의 문서를 아직 받지 못했습니다. 잠시 뒤 다시 확인해 주세요.</p>}
    {!blocked && doc && <>
      <div className="community-consent-status" role="status"><span>현재 상태</span><strong>{history.isPending ? '확인 중' : history.error ? '확인할 수 없음' : agreed ? '동의함' : '동의하지 않음'}</strong></div>
      <dl className="community-consent-guide"><div><dt>공유 시작</dt><dd>보호자가 동의한 뒤, 자녀가 직접 공개 설정을 켜야 합니다.</dd></div><div><dt>동의 철회</dt><dd>자녀가 공유한 풀이가 바로 비공개로 바뀝니다.</dd></div></dl>
      <details className="community-consent-document"><summary>동의 문서 전문 보기 <span>v{doc.version}</span></summary><div className="parent-document-body"><div className="parent-document-text">{doc.content}</div></div></details>
      <div className="community-consent-actions">
      {agreed ? (
        <button className="cj-secondary" disabled={busy || !!history.error || history.isPending} onClick={() => { void withdraw.mutateAsync(current!.consentId).catch(() => {}) }}>
          커뮤니티 동의 철회
        </button>
      ) : (
        <button className="cj-secondary" aria-haspopup="dialog" disabled={busy || history.isPending || !!history.error} onClick={() => {
          save.reset(); setNotice(''); setAgreement(doc)
        }}>
          {current ? '커뮤니티 이용 재동의' : '커뮤니티 이용에 동의'}
        </button>
      )}
      </div>
    </>}
    <ErrorNotice technical={false} error={(agreement ? null : save.error) ?? withdraw.error} />
    {notice && <p role="status">{notice}</p>}
    {agreement && <ConsentAgreementDialog documents={[agreement]} subject={child.nickname} busy={busy} error={save.error} onClose={() => setAgreement(null)} onSave={async consents => {
      try {
        await save.mutateAsync({ childId: child.id, consents })
        setAgreement(null)
        setNotice('')
      } catch (error) {
        if (error instanceof ApiError && error.problem.code === 'CONSENT_DOCUMENT_CHANGED') {
          setAgreement(null)
          save.reset()
          setNotice('동의 문서가 변경되었습니다. 동의 버튼을 눌러 최신 문서를 확인해 주세요.')
        }
        throw error
      }
    }} />}
  </section>
}
