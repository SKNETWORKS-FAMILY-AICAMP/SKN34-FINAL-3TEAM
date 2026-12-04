import { useState } from 'react'
import { useSession } from '../auth/sessionContext.ts'
import { Link, useNavigate } from 'react-router'
import type { Child } from '../../domain/classroom.ts'
import type { ChildEntitlement, PaymentRecord, PaymentSubscription } from '../../domain/payment.ts'
import { paymentStateLabel, refundLabels, subscriptionLabels } from '../../domain/payment.ts'
import { billingClientKey, mockPaymentMode, paymentApi, paymentTestMode } from '../../data/payment/api.ts'
import { knownEntitlement, useChildEntitlement } from '../../data/payment/queries.ts'
import { saveBilling } from '../../data/payment/checkoutStorage.ts'
import { loadToss } from '../../data/payment/toss.ts'
import { useParentMutation, useParentQuery } from '../../data/parent/queries.ts'
import { ErrorNotice, Modal } from '../shared/ClassroomParts.tsx'
import { QueryFeedback } from '../common/Workspace.tsx'
import './subscription-management.css'

const won = (n: number) => n.toLocaleString('ko-KR') + '원'
const koreanDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' })
function date(value: string | null) {
  if (!value) return '예정 없음'
  return value.includes('T') ? koreanDate.format(new Date(value)) : value
}

export function RenewalChangeDialog({ subscription: s, enabled, onClose }: {
  subscription: PaymentSubscription; enabled: boolean; onClose: () => void
}) {
  const consentReady = useSession().session?.nextAction !== 'CONSENT_REQUIRED'
  const entitlement = useChildEntitlement(s.childId, enabled && consentReady)
  const current = consentReady ? knownEntitlement(entitlement) : undefined
  const renewal = useParentMutation(() => paymentApi.autoRenew(s.subscriptionId, enabled))
  const canResume = !entitlement.isFetching && s.status === 'ACTIVE' && s.billingRegistered &&
    current?.subscriptionId === s.subscriptionId && current.status === 'ACTIVE' && current.refundPending === false
  const canApply = ['ACTIVE', 'RENEWAL_FAILED'].includes(s.status) && (!enabled || canResume) && !renewal.isPending
  const close = () => { if (!renewal.isPending) onClose() }
  return <Modal title={enabled ? '자동 갱신 해지 철회' : '자동 갱신 해지'} onClose={close}>
    <div className="billing-action-dialog">
      <p className="billing-action-intro">{enabled ? '다음 이용 기간부터 자동 갱신을 다시 시작할까요?' : '다음 결제부터 자동 갱신을 중단할까요?'}</p>
      <dl className="billing-action-facts">
        <div><dt>이용권</dt><dd>{s.product?.name ?? '현재 이용권'}</dd></div>
        <div><dt>{enabled ? '다음 결제 예정일' : '남은 이용 기간'}</dt><dd>{date(s.periodEnd)} 09:00 KST{!enabled && '까지'}</dd></div>
        {enabled && <div><dt>매월 결제 금액</dt><dd>{s.product ? won(s.product.price) : '확인 필요'}</dd></div>}
      </dl>
      {enabled ? <p>등록한 결제수단으로 표시된 금액이 매월 자동 결제됩니다.</p>
        : <><p>이미 결제한 기간에는 현재 이용권을 계속 사용할 수 있어요. 이용 기간이 끝나면 자동 갱신과 다음 청구가 중단됩니다.</p>
          <p className="billing-action-note">이번 해지는 환불 요청이 아니에요. 결제 금액의 환불이 필요하면 결제·취소·환불 내역에서 별도로 요청해 주세요.</p></>}
      {enabled && <QueryFeedback query={entitlement} />}
      {enabled && !consentReady && <p>자동 갱신을 다시 시작하려면 먼저 필수 동의를 확인해 주세요. <Link to="/parent/settings?section=sharing">동의 확인하기</Link></p>}
      {enabled && current?.refundPending && <p role="status">환불 검토 중에는 자동 갱신을 다시 시작할 수 없어요.</p>}
      {enabled && current && !current.refundPending && !canResume && <p role="status">현재 구독에서 자동 갱신을 다시 시작할 수 없어요. 창을 닫고 이용권과 결제수단 상태를 확인해 주세요.</p>}
      <ErrorNotice technical={false} error={renewal.error} />
      <div className="billing-dialog-actions">
        <button type="button" className="billing-secondary-action" data-dialog-initial-focus disabled={renewal.isPending} onClick={close}>{enabled ? '돌아가기' : '이용권 유지'}</button>
        <button type="button" className="billing-primary-action" disabled={!canApply} onClick={() => void renewal.mutateAsync(undefined).then(onClose).catch(() => {})}>{renewal.isPending ? '처리 중…' : '내용 확인 후 적용'}</button>
      </div>
    </div>
  </Modal>
}

function SubscriptionCard({ value: s, consentReady, planName }: { value: PaymentSubscription; consentReady: boolean; planName?: string }) {
  const active = ['ACTIVE', 'RENEWAL_FAILED'].includes(s.status)
  const entitlement = useChildEntitlement(s.childId, active && consentReady)
  const refundPending = consentReady ? knownEntitlement(entitlement)?.refundPending : undefined
  const navigate = useNavigate()
  const [agree, setAgree] = useState(false), [change, setChange] = useState<boolean | null>(null)
  const billingAvailable = mockPaymentMode || /^test_ck_/.test(billingClientKey)
  const register = useParentMutation(async () => {
    if (!billingAvailable) throw new Error('지금 자동결제를 이용할 수 없어요. 문의를 통해 이용 가능 여부를 확인해 주세요.')
    const setup = await paymentApi.billingSetup(s.subscriptionId)
    const pending = { ...setup, idempotencyKey: crypto.randomUUID(), createdAt: Date.now() }
    saveBilling(pending)
    if (mockPaymentMode) { navigate('/payment/billing/success?' + new URLSearchParams({ customerKey: setup.customerKey, authKey: 'mock-billing-' + setup.subscriptionId })); return }
    await loadToss()
    await window.TossPayments!(billingClientKey).payment({ customerKey: setup.customerKey }).requestBillingAuth({ method: 'CARD', successUrl: location.origin + '/payment/billing/success', failUrl: location.origin + '/payment/billing/fail' })
  })
  return <article className="payment-panel subscription-current"><h3>{planName ?? s.product?.name ?? '이용권'} · {subscriptionLabels[s.status] ?? '상태 확인 필요'}</h3>
    <p className="subscription-renewal-summary">{s.autoRenew ? '등록한 결제수단으로 매월 자동 갱신됩니다.' : active ? '자동 갱신이 꺼져 있어요. 결제한 기간까지 이용할 수 있습니다.' : '이 이용권의 이용 기간이 종료되었습니다.'}</p>
    <dl className="subscription-facts"><div><dt>이용 기간</dt><dd>{date(s.periodStart)} ~ {date(s.periodEnd)} 09:00 KST</dd></div><div><dt>자동 갱신</dt><dd>{s.autoRenew ? '사용 중' : '사용 안 함'}</dd></div><div><dt>다음 결제</dt><dd>{s.autoRenew ? date(s.nextBillingDate) : '예정 없음'}{s.autoRenew && s.nextBillingDate ? ' 09:00 KST' : ''}</dd></div><div><dt>갱신 금액</dt><dd>{s.product ? won(s.product.price) : '확인 필요'}</dd></div><div><dt>결제수단</dt><dd>{s.billingRegistered ? '등록됨' : '미등록'}</dd></div></dl>
    {s.status === 'RENEWAL_FAILED' && <p role="status">갱신 결제에 실패했습니다. 재청구 {s.renewalRetryCount}회 / 최대 3회. 유예 종료 {date(s.graceUntil)}. 다음 재시도 {date(s.nextBillingDate)}{s.autoRenew ? ' 09:00 KST' : ' · 자동 갱신 중단'}. 유예 중 이용은 유지되며, 모두 실패하면 해지됩니다.</p>}
    {active && consentReady && <QueryFeedback query={entitlement} />}
    {active && !consentReady && <p>필수 동의 후 이용권 상세 확인과 결제수단 변경을 할 수 있어요. <Link to="/parent/settings?section=sharing">동의 확인하기</Link></p>}
    {active && <details className="subscription-controls"><summary>결제수단·자동 갱신 관리</summary>
      <p>결제수단을 등록하거나 변경하면 자동 갱신이 켜져요. 다음 결제일부터 표시된 금액이 매월 청구됩니다.</p>
      <label className="payment-agreement"><input type="checkbox" checked={agree} onChange={e => setAgree(e.target.checked)} /><span>결제수단을 등록하면 표시된 금액으로 매월 자동 갱신되는 데 동의합니다.</span></label>
      <button type="button" className="billing-secondary-action" disabled={refundPending !== false || !agree || register.isPending || !billingAvailable} onClick={() => void register.mutateAsync(undefined).catch(() => {})}>{register.isPending ? '등록 준비 중…' : s.billingRegistered ? '결제수단 변경' : '자동결제 수단 등록'}</button>
      {!billingAvailable && <p role="note">지금 자동결제를 이용할 수 없어요. <Link to="/parent/support">결제 문의하기</Link></p>}
    </details>}
    {active && <div className="subscription-renewal-actions">
      <div><h4>자동 갱신</h4><p>{s.autoRenew ? '다음 청구를 중단해도 남은 이용 기간은 유지돼요.' : '새로운 자동 청구는 하지 않습니다. 이미 결제한 이용 기간은 유지됩니다.'}</p></div>
      {s.autoRenew ? <button type="button" className="billing-text-action" onClick={() => setChange(false)}>자동 갱신 해지</button>
        : s.status === 'ACTIVE' && s.billingRegistered && refundPending === false && <button type="button" className="billing-secondary-action" onClick={() => setChange(true)}>자동 갱신 해지 철회</button>}
    </div>}
    {refundPending && <p>환불 검토 중에는 결제수단 등록·변경과 자동 갱신 해지 철회가 제한됩니다.</p>}
    <ErrorNotice technical={false} error={register.error} />
    {change !== null && <RenewalChangeDialog subscription={s} enabled={change} onClose={() => setChange(null)} />}
  </article>
}
function CurrentEntitlement({ value }: { value: ChildEntitlement }) {
  return <article className="payment-panel subscription-current subscription-entitlement">
    <h3>{value.status === 'FREE' ? '무료 이용권' : `${value.product.name} · ${subscriptionLabels[value.status] ?? '상태 확인 필요'}`}</h3>
    {value.status === 'FREE' && <p>별도 결제 없이 이용 중이에요.</p>}
    {value.periodEnd && <p>이용 기간 종료 {date(value.periodEnd)} 09:00 KST</p>}
    {value.graceUntil && <p>유예 종료 {date(value.graceUntil)}</p>}
    {value.refundPending && <p>환불 검토 중에는 일부 프리미엄 기능의 이용이 제한됩니다.</p>}
  </article>
}
function RefundForm({ payment, onClose }: { payment: PaymentRecord; onClose: () => void }) {
  const [reason, setReason] = useState(''), [agree, setAgree] = useState(false), [key, setKey] = useState(() => crypto.randomUUID())
  const request = useParentMutation(() => paymentApi.refund(payment.paymentId!, reason.trim(), key))
  const close = () => { if (!request.isPending) onClose() }
  return <Modal title="전액 환불 요청" onClose={close}><div className="billing-action-dialog">
    <p className="billing-action-intro">결제 금액 {won(payment.amount)}의 환불을 요청합니다.</p>
    <p>결제 후 7일 이내이며 프리미엄 기능을 사용하지 않은 경우 전액 환불을 요청할 수 있어요. 사용 내역과 환불 조건을 확인한 뒤 처리됩니다.</p>
    <p className="billing-action-note">환불이 완료되면 구독이 즉시 종료됩니다. 검토 중에는 새로운 프리미엄 사용이 제한됩니다. 다음 청구만 중단하려면 자동 갱신 해지를 이용해 주세요.</p>
    <label className="billing-refund-reason">환불 사유<textarea maxLength={200} value={reason} onChange={e => { setReason(e.target.value); setKey(crypto.randomUUID()) }} /></label>
    <label className="payment-agreement"><input type="checkbox" checked={agree} onChange={e => setAgree(e.target.checked)} /><span>전액 환불 조건과 처리 중 이용 제한을 확인했습니다.</span></label>
    <ErrorNotice technical={false} error={request.error} />
    <div className="billing-dialog-actions"><button type="button" className="billing-secondary-action" data-dialog-initial-focus disabled={request.isPending} onClick={close}>돌아가기</button><button type="button" className="billing-primary-action" disabled={!reason.trim() || !agree || request.isPending} onClick={() => void request.mutateAsync(undefined).then(onClose).catch(() => {})}>{request.isPending ? '요청 중…' : '전액 환불 요청'}</button></div>
  </div></Modal>
}
export function PaymentManagement({ child, section = 'all', entitlementQuery }: {
  child?: Child; section?: 'all' | 'subscriptions' | 'history'; entitlementQuery?: ReturnType<typeof useChildEntitlement>
}) {
  const [page, setPage] = useState(0), [refund, setRefund] = useState<PaymentRecord | null>(null)
  const subscriptions = useParentQuery(['subscriptions'], signal => paymentApi.subscriptions(signal), !paymentTestMode)
  const history = useParentQuery(['payment-history', child?.id, page], signal => paymentApi.history(page, signal, child?.id), !paymentTestMode && section !== 'subscriptions')
  const [checking, setChecking] = useState(''), [checkError, setCheckError] = useState<unknown>(null)
  const refresh = useParentMutation((orderId: string) => paymentApi.state(orderId))
  const consentReady = useSession().session?.nextAction !== 'CONSENT_REQUIRED' && !child?.guardianConsentRequired
  if (paymentTestMode) return <p>이 모드는 토스 단건 결제 검증용입니다. 구독·환불 시연은 일반 MSW 모드에서 확인할 수 있습니다.</p>
  const own = subscriptions.data?.items.filter(s => !child || s.childId === child.id) ?? []
  const entitlement = consentReady && entitlementQuery ? knownEntitlement(entitlementQuery) : undefined
  // 실제 적용된 이용권은 자녀 기준으로, 결제 관리 기능은 본인 소유 구독에서 가져온다.
  const current = !subscriptions.error && entitlement?.subscriptionId
    ? own.find(s => s.subscriptionId === entitlement.subscriptionId)
    : undefined
  const rows = history.data?.items.filter(p => !child || p.childId === child.id) ?? []
  const currentTitle = entitlement?.status === 'FREE' ? '현재 이용권' : '현재 구독'
  return <div className="payment-management subscription-management">
    {section !== 'history' && <section id="current-subscriptions" aria-label={currentTitle}>
      <h2 data-parent-tour="billing-subscriptions">{currentTitle}</h2>
      {child && consentReady && entitlementQuery ? <>
        <QueryFeedback query={entitlementQuery} />
        {entitlement && (current ? <SubscriptionCard key={current.subscriptionId} consentReady={consentReady} planName={entitlement.product.name} value={{
          ...current, status: entitlement.status, autoRenew: entitlement.autoRenew ?? current.autoRenew,
          periodEnd: entitlement.periodEnd ?? current.periodEnd, graceUntil: entitlement.graceUntil,
        }} /> : <CurrentEntitlement value={entitlement} />)}
      </> : <>
        {subscriptions.data && !subscriptions.error && !own.length && <p>이 계정에서 관리할 구독이 없습니다.</p>}
        {own.map(s => <SubscriptionCard key={s.subscriptionId} value={s} consentReady={consentReady} />)}
      </>}
    </section>}
    {section !== 'subscriptions' && <section aria-label="결제 및 환불 내역"><h2 data-parent-tour="billing-history">결제·취소·환불 내역</h2><QueryFeedback query={history} /><ErrorNotice technical={false} error={checkError} />
      {history.data && !rows.length && <p>이 페이지에 해당 자녀의 결제 내역이 없습니다.</p>}
      <div className="payment-history">{rows.map(p => <article key={p.orderId} className="payment-panel"><div className="payment-history-heading"><h3>{p.subscription?.product?.name ?? '이용권 결제'}</h3><strong>{won(p.amount)}</strong></div><p>{paymentStateLabel(p)}</p><small>승인일 {p.approvedAt ? `${date(p.approvedAt)} (한국 시간)` : '승인 전'}</small><details><summary>거래 자세히 보기</summary><p>주문번호 {p.orderId}</p></details>
        {p.refundRequests.map(r => <div key={r.id} className="payment-refund-status"><strong>{refundLabels[r.status] ?? '처리 상태 확인 필요'}</strong><p>{r.rejectReason ?? (r.status === 'APPROVED' ? 'PG 취소 결과를 확인하고 있습니다. 환불 완료 상태와 다릅니다.' : r.status === 'FAILED' ? '환불 처리가 실패했습니다. 문의를 통해 처리 상태를 확인해 주세요.' : r.status === 'REQUESTED' ? '사용 내역과 환불 조건을 검토하고 있습니다.' : r.status === 'COMPLETED' ? '전액 환불이 완료되었습니다.' : '환불 처리 내역입니다.')}</p></div>)}
        <div className="payment-actions"><button disabled={refresh.isPending && checking === p.orderId} onClick={() => { setChecking(p.orderId); setCheckError(null); void refresh.mutateAsync(p.orderId).catch(setCheckError) }}>최신 거래 상태 확인</button>{p.status === 'APPROVED' && p.paymentId && !p.refundRequests.some(r => ['REQUESTED', 'APPROVED', 'COMPLETED'].includes(r.status)) && <button onClick={() => setRefund(p)}>환불 요청</button>}</div>
        {p.refundRequests.some(r => r.status === 'FAILED') && <Link to="/parent/support">결제 문의하기</Link>}
      </article>)}</div>
      <nav className="payment-actions" aria-label="거래 내역 페이지"><button disabled={page === 0 || history.isFetching} onClick={() => setPage(p => p - 1)}>이전 거래</button><span>{page + 1}페이지</span><button disabled={history.isFetching || !history.data || !history.data.hasNext} onClick={() => setPage(p => p + 1)}>다음 거래</button></nav>
    </section>}
    {refund && <RefundForm key={refund.orderId} payment={refund} onClose={() => setRefund(null)} />}
  </div>
}
