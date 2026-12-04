import { useEffect, useRef, useState } from 'react'
import { PaymentManagement, RenewalChangeDialog } from './PaymentManagement.tsx'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { useSession } from '../auth/sessionContext.ts'
import type { Child } from '../../domain/classroom.ts'
import { checkoutConfirmation, paymentComplete, paymentStateLabel, duplicateSubscription, memoryBookLabel } from '../../domain/payment.ts'
import type { PaymentProduct, PendingCheckout } from '../../domain/payment.ts'
import { paymentApi, paymentClientKey, paymentTestMode, mockPaymentMode } from '../../data/payment/api.ts'
import { readCheckout } from '../../data/payment/checkoutStorage.ts'
import { knownEntitlement, requestCheckoutOrder, useCheckoutState, useChildEntitlement, usePaymentConfirmation, usePaymentResult } from '../../data/payment/queries.ts'
import { loadToss } from '../../data/payment/toss.ts'
import type { TossWidget } from '../../data/payment/toss.ts'
import { useParentQuery } from '../../data/parent/queries.ts'
import { QueryFeedback } from '../common/Workspace.tsx'
import { FreePlanOffer, PremiumOffer } from './PremiumOffer.tsx'
import { CurrentPlanOverview } from './CurrentPlanOverview.tsx'
import { MEMORY_BOOK_SAMPLE_PDF } from '../../domain/memoryBook.ts'
import { ErrorNotice } from '../shared/ClassroomParts.tsx'
import './payment.css'

const won = (n: number) => n.toLocaleString('ko-KR') + '원'
export function ParentPayments({ child }: { child?: Child }) {
  const [params] = useSearchParams(), cache = useQueryClient()
  const { hash } = useLocation()
  const navigate = useNavigate()
  const checkoutMode = params.get('checkout') === '1'
  const consentReady = useSession().session?.nextAction !== 'CONSENT_REQUIRED' && !child?.guardianConsentRequired
  const products = useParentQuery(['products'], signal => paymentApi.products(signal))
  const subscriptions = useParentQuery(['subscriptions'], signal => paymentApi.subscriptions(signal), !paymentTestMode)
  const entitlementQuery = useChildEntitlement(child?.id ?? '', !paymentTestMode && consentReady)
  const entitlement = consentReady ? knownEntitlement(entitlementQuery) : undefined
  const currentSubscription = entitlement?.subscriptionId
    ? subscriptions.data?.items.find(s => s.childId === child?.id && s.subscriptionId === entitlement.subscriptionId)
    : undefined
  const duplicate = !!entitlement?.subscriptionId || (!!child && duplicateSubscription(subscriptions.data?.items ?? [], child.id))
  const purchaseUnavailable = !paymentTestMode && (!entitlement || subscriptions.isPending || !!subscriptions.error)
  const [selection, setSelection] = useState(params.get('productId') ?? '')
  const [cancelChild, setCancelChild] = useState<string | null>(null)
  const catalogOpen = hash === '#plan-compare'
  const cancelRenewal = !!child && cancelChild === child.id
  const catalogHeading = useRef<HTMLHeadingElement>(null)
  const changePlanButton = useRef<HTMLButtonElement>(null)
  const availableProducts = products.data?.items.filter(p => p.active && p.price > 0 && p.billingCycle === 'MONTHLY') ?? []
  const freeProduct = products.data?.items.find(p => p.active && p.price === 0)
  const paid = !!entitlement?.subscriptionId
  const showCatalog = (catalogOpen || paymentTestMode) && (!child || paymentTestMode || !!entitlement)
  const catalogReady = !checkoutMode && showCatalog && !!products.data
  const offeredProduct = availableProducts.find(p => p.code === 'PREMIUM') ?? availableProducts[0]
  const product = checkoutMode ? availableProducts.find(p => p.id === selection) : offeredProduct
  const paymentAvailable = mockPaymentMode || /^test_gck_/.test(paymentClientKey)
  const [pending, setOrder] = useState<PendingCheckout | null>(() => { const p = readCheckout(); return checkoutMode && p && p.childId === child?.id && p.productId === params.get('productId') ? p : null })
  const order = checkoutMode ? pending : null
  const [busy, setBusy] = useState(false), [error, setError] = useState<unknown>(null)
  const checkoutState = useCheckoutState(order?.orderId ?? '')
  const state = checkoutState.isSuccess ? checkoutState.data : null
  // Reconcile a returning checkout before allowing a cached PENDING order to open the widget.
  const canInitializeWidget = checkoutState.isFetchedAfterMount && state?.status === 'PENDING'
  const createKey = useRef(params.get('orderKey') ?? crypto.randomUUID())
  const [tabNotice, setTabNotice] = useState('')
  const checkoutTab = useRef<Window | null>(null)
  const checkoutProductId = useRef('')
  const [opening, setOpening] = useState(false)
  useEffect(() => {
    if (catalogReady) {
      catalogHeading.current?.focus({ preventScroll: true })
      catalogHeading.current?.scrollIntoView({ block: 'start' })
    }
  }, [catalogReady])
  useEffect(() => {
    if (!checkoutMode && !showCatalog && hash === '#current-subscriptions') {
      document.getElementById('current-subscriptions')?.scrollIntoView({ block: 'start' })
    }
  }, [checkoutMode, showCatalog, hash, entitlement?.subscriptionId])
  useEffect(() => {
    const refresh = () => { void cache.invalidateQueries({ queryKey: ['parent'] }) }
    window.addEventListener('focus', refresh)
    window.addEventListener('sagomungchi:payment-fixture-updated', refresh)
    return () => { window.removeEventListener('focus', refresh); window.removeEventListener('sagomungchi:payment-fixture-updated', refresh) }
  }, [cache])
  // 같은 멱등 키의 주문 생성은 data 계층에서 진행 중 요청을 공유한다. effect가 다시 실행돼도(StrictMode·재조회) 409 경합 없이 같은 결과를 받는다.
  useEffect(() => {
    if (!checkoutMode || order || !product || products.error || !child || duplicate || !paymentAvailable || purchaseUnavailable) return
    let active = true
    void requestCheckoutOrder(child.id, product.id, createKey.current).then(pending => {
      if (active) setOrder(pending)
    }).catch(e => { if (active) setError(e) }).finally(() => { if (active) setBusy(false) })
    return () => { active = false }
  }, [checkoutMode, order, product, child, duplicate, paymentAvailable, purchaseUnavailable, products.error])
  function openCatalog() {
    navigate({ search: params.toString(), hash: '#plan-compare' })
    requestAnimationFrame(() => {
      catalogHeading.current?.focus({ preventScroll: true })
      catalogHeading.current?.scrollIntoView({ block: 'start' })
    })
  }
  function closeCatalog() {
    navigate({ search: params.toString(), hash: '' })
    requestAnimationFrame(() => changePlanButton.current?.focus())
  }
  async function prepare(chosen = availableProducts.find(p => p.id === checkoutProductId.current) ?? product) {
    if (!chosen || products.error || !child || duplicate || busy || !paymentAvailable || purchaseUnavailable) return
    setBusy(true); setError(null)
    try {
      if (checkoutMode) {
        setOrder(await requestCheckoutOrder(child.id, chosen.id, createKey.current))
        return
      }
      if (checkoutTab.current && !checkoutTab.current.closed && checkoutProductId.current === chosen.id) { checkoutTab.current.focus(); return }
      if (checkoutProductId.current && checkoutProductId.current !== chosen.id) createKey.current = crypto.randomUUID()
      const url = new URL('/parent/billing', location.origin)
      url.search = new URLSearchParams({ childId: child.id, productId: chosen.id, checkout: '1', orderKey: createKey.current }).toString()
      const tab = window.open(url.href, '_blank')
      if (!tab) throw new Error('결제 탭이 차단되었습니다. 팝업을 허용한 뒤 다시 눌러 주세요.')
      tab.opener = null
      checkoutTab.current = tab
      checkoutProductId.current = chosen.id
      setOpening(true)
      setTabNotice('새 탭에서 결제를 진행해 주세요. 돌아오면 이용권 상태를 다시 확인합니다.')
    } catch (e) { setError(e) } finally { setBusy(false) }
  }
  return <section className={checkoutMode ? "payment-page" : "payment-page premium-billing"}>
    <header data-parent-tour="billing-heading"><div><h1>{checkoutMode ? paymentAvailable ? '결제수단 선택' : '결제 준비 중' : '이용권·결제'}</h1><p>{child ? child.nickname + '의 이용권과 결제 내역을 확인하세요.' : '신규 구매는 연결된 자녀를 선택해 주세요. 기존 구독과 본인 거래는 아래에서 확인할 수 있습니다.'}</p></div>
      {checkoutMode && <Link className="payment-back-link" to={'/parent/billing' + (child ? '?childId=' + encodeURIComponent(child.id) : '')}>이용권으로 돌아가기</Link>}
      {!checkoutMode && <div className="premium-header-actions ws-actions">
        <button ref={changePlanButton} className="premium-change-plan" data-parent-tour="billing-change-plan" aria-controls="plan-compare" aria-expanded={showCatalog} onClick={openCatalog}>이용권 변경</button>
      </div>}
    </header>
    {paymentTestMode && <p className="payment-test-note">결제 연동 테스트 · 실제 청구 없이 토스 인증과 승인을 확인합니다. 테스트 주문은 서버 메모리에만 보관되며 학습 이용권에는 적용되지 않습니다.</p>}
    {duplicate && entitlement && !entitlement.subscriptionId && <p role="status">이전 구독의 종료 처리가 끝나면 새 이용권을 구매할 수 있습니다.</p>}
    <QueryFeedback query={products} />{!paymentTestMode && <QueryFeedback query={subscriptions} />}<ErrorNotice technical={false} error={error} />
    {checkoutMode && !paymentTestMode && child && consentReady && <QueryFeedback query={entitlementQuery} />}
    {tabNotice && <p role="status" className="parent-payment-notice">{tabNotice}</p>}
    {opening && !duplicate && <button disabled={busy || purchaseUnavailable} onClick={() => void prepare()}>결제 탭 다시 열기</button>}
    {!checkoutMode && !showCatalog && entitlement && <CurrentPlanOverview value={entitlement} childName={child?.nickname} />}
    {!checkoutMode && showCatalog && <section id="plan-compare" className="premium-catalog" aria-labelledby="available-plans-title">
      <div className="premium-catalog-heading"><h2 id="available-plans-title" ref={catalogHeading} tabIndex={-1}>이용권 변경</h2><p>무료와 프리미엄의 혜택을 비교하고 이용권을 선택하세요.</p>
        <button type="button" onClick={closeCatalog}>현재 이용권으로 돌아가기</button>
      </div>
      <div className="premium-catalog-list">
        {freeProduct && <FreePlanOffer product={freeProduct} premiumProduct={offeredProduct} current={entitlement?.status === 'FREE'} canSwitch={!!currentSubscription && !!entitlement?.autoRenew && !subscriptions.error}
          periodEnd={entitlement?.periodEnd} scheduledFree={paid && entitlement?.autoRenew === false} onSwitch={() => setCancelChild(child?.id ?? null)} />}
        {availableProducts.map((p: PaymentProduct) => <PremiumOffer key={p.id} product={p} freeProduct={freeProduct} childName={child?.nickname} subscribed={!!duplicate}
        current={!!entitlement?.subscriptionId && (entitlement.product.id === p.id || entitlement.product.code === p.code)}
        manageable={!!currentSubscription && !subscriptions.error}
        disabled={!child || products.isPending || !!products.error || busy || opening || purchaseUnavailable || !paymentAvailable}
        busy={busy} opening={opening} paymentAvailable={paymentAvailable} onCheckout={() => void prepare(p)}
        onManage={() => navigate({ search: params.toString(), hash: '#current-subscriptions' })} />)}</div>
      {freeProduct && availableProducts.length > 0 && <p className="premium-catalog-sample">추억 그림책은 이렇게 생겼어요 <a href={MEMORY_BOOK_SAMPLE_PDF} target="_blank" rel="noopener noreferrer" aria-label="예시 그림책 보기(PDF) (지어낸 예시)">예시 그림책 보기(PDF)</a></p>}
    </section>}
    {!checkoutMode && !showCatalog && entitlement?.status !== 'FREE' && <PaymentManagement key={`current-${child?.id ?? 'all'}`} child={child} section="subscriptions" entitlementQuery={entitlementQuery} />}
    {cancelRenewal && currentSubscription && entitlement && <RenewalChangeDialog subscription={{ ...currentSubscription,
      status: entitlement.status, autoRenew: entitlement.autoRenew ?? currentSubscription.autoRenew,
      periodEnd: entitlement.periodEnd ?? currentSubscription.periodEnd, graceUntil: entitlement.graceUntil,
    }} enabled={false} onClose={() => setCancelChild(null)} />}

    {!duplicate && !order && products.data && !availableProducts.length && <section className="payment-panel"><h2>이용권 안내</h2><p>현재 구매 가능한 이용권이 없습니다. 기존 이용권과 거래 내역은 아래에서 확인할 수 있습니다.</p><Link to="/parent/support">이용권 문의하기</Link></section>}
    {checkoutMode && (!duplicate || !!order) && (!!order || availableProducts.length > 0) && <div className="payment-columns">
      <section className="payment-panel"><h2>{order ? '결제수단' : '이용권 선택'}</h2>
        {!order ? <><div className="payment-products">{availableProducts.map(p => <label key={p.id} className="payment-option"><input type="radio" name="product" value={p.id} checked={selection === p.id} onChange={() => { setSelection(p.id); checkoutTab.current = null; setOpening(false); setTabNotice(''); createKey.current = crypto.randomUUID() }} /><span>{p.name}<small>자녀 {p.childLimit}명 · {p.billingCycle === 'MONTHLY' ? '1개월 이용권 · 자동 갱신은 별도 동의' : p.billingCycle}</small><small>{typeof p.limits.dailyFeedback === 'number' ? `하루 피드백 ${p.limits.dailyFeedback}회 · ` : ''}{typeof p.limits.dailyConversations === 'number' ? `기록에 물어보기 ${p.limits.dailyConversations}회 · ` : ''}{typeof p.limits.reportNarrative === 'boolean' ? p.limits.reportNarrative ? '전체 리포트' : '수치 리포트' : ''}{memoryBookLabel(p)}</small></span><strong>{won(p.price)}</strong></label>)}</div>
          {products.data && !products.data.items.some(p => p.active && p.price > 0 && p.billingCycle === 'MONTHLY') && <p>현재 구매 가능한 이용권이 없습니다.</p>}
          <button className="payment-primary" disabled={!child || !product || duplicate || busy || opening || purchaseUnavailable || !paymentAvailable} onClick={() => void prepare()}>{!paymentAvailable ? '결제 준비 중' : busy ? '주문을 준비하고 있습니다…' : opening ? '새 탭에서 결제 진행 중' : checkoutMode ? '주문 다시 준비' : '결제수단 선택'}</button>
          {!paymentAvailable && <p role="note">지금 결제를 이용할 수 없어요. <Link to="/parent/support">결제 문의하기</Link></p>}
          {!child && <p>결제할 자녀를 먼저 선택해 주세요.</p>}{!product && <p>구매할 이용권을 선택하면 결제를 진행할 수 있습니다.</p>}</>
          : <><QueryFeedback query={checkoutState} />
            {state && state.status !== 'PENDING' ? <><p role="status">{paymentTestMode && state.status === 'APPROVED' ? '테스트 결제 승인이 완료되었습니다. 학습 이용권은 변경되지 않습니다.' : paymentStateLabel(state)}</p><Link to={'/payment/success?orderId=' + encodeURIComponent(order.orderId)}>결제 결과 확인</Link></>
              : canInitializeWidget ? <CheckoutWidget key={order.orderId} order={order} paymentAvailable={paymentAvailable} checking={checkoutState.fetchStatus !== 'idle'} />
              : <button className="payment-primary" disabled>{won(order.amount)} 결제하기</button>}
          </>}
      </section>
      <aside className="payment-panel payment-summary"><h2>주문 확인</h2><dl><div><dt>이용할 자녀</dt><dd>{child?.nickname ?? '자녀 선택 필요'}</dd></div><div><dt>이용권</dt><dd>{order?.orderName ?? product?.name ?? '선택해 주세요'}</dd></div><div><dt>결제 금액</dt><dd className="payment-amount">{order ? won(order.amount) : product ? won(product.price) : '—'}</dd></div></dl><p>이번 결제는 1개월 이용권 구매입니다. 자동결제 등록은 포함하지 않습니다.</p><p>결제창에서 인증을 마친 뒤 서버 승인이 완료되면 결과를 안내해 드립니다.</p>{order && <details><summary>주문 자세히 보기</summary><small className="payment-order-id">주문번호 {order.orderId}</small></details>}</aside>
    </div>}
    {!checkoutMode && !showCatalog && <PaymentManagement key={`history-${child?.id ?? 'all'}`} child={child} section="history" />}
  </section>
}

function CheckoutWidget({ order, paymentAvailable, checking }: { order: PendingCheckout; paymentAvailable: boolean; checking: boolean }) {
  const navigate = useNavigate()
  const widget = useRef<TossWidget | null>(null)
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const canPay = ready && !busy && !checking

  useEffect(() => {
    let active = true
    const resources: { destroy(): void | Promise<void> }[] = []
    void (async () => {
      if (!paymentAvailable) throw new Error('지금 결제를 이용할 수 없어요. 문의를 통해 이용 가능 여부를 확인해 주세요.')
      if (mockPaymentMode) { setReady(true); return }
      await loadToss()
      if (!active) return
      const w = window.TossPayments!(paymentClientKey).widgets({ customerKey: 'checkout-' + order.orderId })
      await w.setAmount({ currency: 'KRW', value: order.amount })
      if (!active) return
      const methods = await w.renderPaymentMethods({ selector: '#toss-payment-methods', variantKey: 'DEFAULT' })
      if (!active) { await methods.destroy(); return }
      resources.push(methods)
      const agreement = await w.renderAgreement({ selector: '#toss-payment-agreement', variantKey: 'AGREEMENT' })
      if (!active) { await agreement.destroy(); return }
      resources.push(agreement)
      widget.current = w
      setReady(true)
    })().catch(e => { if (active) setError(e) })
    return () => {
      active = false
      widget.current = null
      for (const resource of resources) {
        try { void Promise.resolve(resource.destroy()).catch(() => {}) } catch { /* Already removed by the SDK. */ }
      }
    }
  }, [order, paymentAvailable])

  async function pay() {
    if (!canPay || !mockPaymentMode && !widget.current) return
    setBusy(true); setError(null)
    try {
      if (mockPaymentMode) { navigate('/payment/success?' + new URLSearchParams({ orderId: order.orderId, amount: String(order.amount), paymentKey: 'mock-payment-' + order.orderId })); return }
      await widget.current!.requestPayment({ orderId: order.orderId, orderName: order.orderName,
        successUrl: location.origin + '/payment/success', failUrl: location.origin + '/payment/fail' })
    } catch (e) { setError(e) } finally { setBusy(false) }
  }

  return <>
    <ErrorNotice technical={false} error={error} />
    <div id="toss-payment-methods" />
    <div id="toss-payment-agreement" />
    {!ready && !error && <p role="status">토스 결제수단을 불러오고 있습니다.</p>}
    <button className="payment-primary" disabled={!canPay} onClick={() => void pay()}>{busy ? '결제창으로 이동 중…' : won(order.amount) + ' 결제하기'}</button>
  </>
}

export function PaymentResult({ failed = false }: { failed?: boolean }) {
  const { ready: authReady, session } = useSession()
  const [callback] = useState(() => location.search), [pending] = useState(readCheckout)
  const id = new URLSearchParams(callback).get('orderId') ?? pending?.orderId ?? ''
  const returned = new URLSearchParams(callback).has('paymentKey')
  const [request] = useState((): { body?: ReturnType<typeof checkoutConfirmation>; error?: unknown } | null => {
    try {
      if (returned) return { body: checkoutConfirmation(callback, pending) }
      return id ? null : { error: new Error('확인할 주문이 없습니다.') }
    } catch (error) { return { error } }
  })
  const parent = !failed && authReady && session?.role === 'PARENT'
  const confirm = usePaymentConfirmation(), { mutate } = confirm
  // 승인 요청이 실패해도 "다시 확인"은 승인 없이 상태만 조회한다.
  const [manual, setManual] = useState(false), [refreshing, setRefreshing] = useState(false)
  const result = usePaymentResult(id, parent && (!returned || confirm.isSuccess || manual))
  useEffect(() => {
    // Keep paymentKey out of subsequent navigation, copied URLs and referrers.
    history.replaceState(history.state, '', location.pathname + (id ? '?orderId=' + encodeURIComponent(id) : ''))
  }, [id])
  useEffect(() => {
    if (parent && request?.body) mutate({ body: request.body, key: pending!.confirmKey })
  }, [parent, request, pending, mutate])
  const state = result.data ?? null
  const error = parent ? (manual ? null : request?.error ?? confirm.error) ?? result.error : null
  const busy = !failed && (!authReady || parent && !error && !state) || refreshing
  async function refresh() {
    if (!result.isEnabled) { setManual(true); return }
    setRefreshing(true)
    await result.refetch().finally(() => setRefreshing(false))
  }
  const complete = state && (paymentComplete(state) || paymentTestMode && state.status === 'APPROVED')
  return <main className="payment-result payment-page"><Link to="/parent/billing">사고뭉치 · 이용권·결제</Link><h1>{failed ? '결제를 완료하지 못했습니다' : complete ? mockPaymentMode ? '모의 결제가 완료되었습니다' : '결제가 완료되었습니다' : '결제 결과 확인'}</h1>
    {mockPaymentMode && <p className="payment-test-note">모의 승인 결과입니다. 실제 PG 승인·청구가 아닙니다.</p>}
    {authReady && session?.role !== 'PARENT' && <p>결제 정보를 확인하려면 학부모로 로그인해 주세요. <Link to="/login">로그인 화면</Link></p>}
    {failed ? <p>결제 인증이 취소되었거나 완료되지 않았습니다. 이 화면에서는 승인을 요청하지 않았습니다.</p> : busy && (!authReady || session?.role === 'PARENT') ? <p role="status">서버에서 결제 결과를 확인하고 있습니다…</p> : state && <p role="status">{paymentTestMode && state.status === 'APPROVED' ? '토스 테스트 승인이 완료되었습니다. 실제 청구와 학습 이용권 적용은 이루어지지 않습니다.' : paymentStateLabel(state)}</p>}
    <ErrorNotice technical={false} error={error} />{state && <dl><div><dt>결제 금액</dt><dd>{won(state.amount)}</dd></div></dl>}{state && <details><summary>거래 자세히 보기</summary><p className="payment-order-id">주문번호 {state.orderId}</p></details>}
    {!complete && id && <button className="payment-primary" disabled={busy} onClick={() => void refresh()}>결제 상태 다시 확인</button>}
    <p><Link to={'/parent/billing' + (pending ? '?childId=' + encodeURIComponent(pending.childId) : '')}>이용권 화면으로 돌아가기</Link></p>
  </main>
}
