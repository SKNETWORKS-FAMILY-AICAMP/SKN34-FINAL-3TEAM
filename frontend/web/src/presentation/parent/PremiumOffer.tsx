import { BookOpen, Check, LockKeyhole, UsersRound } from 'lucide-react'
import { Link } from 'react-router'
import type { PaymentProduct } from '../../domain/payment.ts'
import { PLAN_INCLUDED, PLAN_NONE, planComparison } from '../../domain/planComparison.ts'
import './premium-offer.css'

export function PremiumOffer({ product, freeProduct, childName, subscribed, current, manageable, disabled, busy, opening, paymentAvailable, onCheckout, onManage }: {
  product: PaymentProduct; freeProduct?: PaymentProduct; childName?: string; subscribed: boolean; current: boolean; manageable: boolean; disabled: boolean; busy: boolean; opening: boolean; paymentAvailable: boolean; onCheckout: () => void; onManage?: () => void
}) {
  return <section className="premium-offer" data-current={current || undefined} aria-label={product.name.endsWith('이용권') ? product.name : `${product.name} 이용권`}>
    <div className="premium-purchase">
      <div className="premium-price-panel">
        <h2>{product.name}</h2>
        <p className="premium-description">더 다양한 문제와 깊이 있는 리포트로 아이의 생각을 함께 살펴보세요.</p>
        <div className="premium-price"><strong>{product.price.toLocaleString('ko-KR')}<span>원</span></strong><span>/ 1개월</span></div>
        <p className="premium-duration">자녀 {product.childLimit}명 기준</p>
      </div>
      {subscribed ? <><button className="premium-checkout" disabled>{current ? '현재 이용권' : '이용 기간 종료 후 선택 가능'}</button><a className="premium-manage-link" href="#current-subscriptions" onClick={event => { if (onManage) { event.preventDefault(); onManage() } }}>{manageable ? '현재 구독 관리' : '현재 이용권 확인'}</a></>
        : <button className="premium-checkout" disabled={disabled || !paymentAvailable} onClick={onCheckout}>{!paymentAvailable ? '결제 준비 중' : busy ? '주문 준비 중…' : opening ? '새 탭에서 결제 진행 중' : '결제수단 선택'}</button>}
      <p className="premium-child">{childName ? `${childName}의 이용권` : '화면 위에서 이용할 자녀를 선택해 주세요.'}{current && <span>이용 중</span>}</p>
      {subscribed && !current && <p className="premium-payment-note">이용 중인 구독이 끝난 뒤 구매할 수 있어요.</p>}
      <p className="premium-payment-note">1개월 이용권 구매 · 자동 갱신은 별도 동의 후 설정</p>
      {!subscribed && !paymentAvailable && <p className="premium-payment-note" role="note">지금 결제를 이용할 수 없어요. <Link to="/parent/support">결제 문의하기</Link></p>}
    </div>
    <PlanBenefits free={freeProduct ?? product} premium={product} paid />
  </section>
}

export function FreePlanOffer({ product, premiumProduct, current, canSwitch, periodEnd, scheduledFree, onSwitch }: {
  product: PaymentProduct; premiumProduct?: PaymentProduct; current: boolean; canSwitch: boolean; periodEnd?: string | null; scheduledFree: boolean; onSwitch: () => void
}) {
  return <section className="premium-offer premium-offer-free" data-current={current || undefined} aria-label="무료 이용권">
    <div className="premium-purchase">
      <div className="premium-price-panel">
        <h2>{product.name}</h2>
        <p className="premium-description">매주 새로운 테마와 일일 기록으로 생각하는 습관을 시작하세요.</p>
        <div className="premium-price"><strong>{product.price.toLocaleString('ko-KR')}<span>원</span></strong></div>
        <p className="premium-duration">별도 결제 없이 이용</p>
      </div>
      <button className="premium-checkout" disabled={current || !canSwitch} onClick={onSwitch}>{current ? '현재 이용권' : canSwitch ? '무료로 전환' : scheduledFree ? '이용 기간 종료 후 무료로 전환' : periodEnd ? '현재 구독에서 관리' : '이용권 확인 필요'}</button>
      {current ? <p className="premium-payment-note">기본 학습과 일일 리포트를 이용할 수 있어요.</p> : periodEnd && <p className="premium-payment-note">{periodEnd}까지 현재 이용권을 유지해요.</p>}
    </div>
    <PlanBenefits free={product} premium={premiumProduct ?? product} paid={false} />
  </section>
}

export function PlanBenefits({ free, premium, paid, compare = true }: { free: PaymentProduct; premium: PaymentProduct; paid: boolean; compare?: boolean }) {
  const groups = planComparison(free, premium).groups
  return <div className="premium-benefits">
    {groups.map((group, index) => <section key={group.title} className="premium-benefit-group">
      <h3>{index === 0 ? <BookOpen size={20} aria-hidden="true" /> : <UsersRound size={20} aria-hidden="true" />}{group.title === '아이' ? '아이의 학습' : '학부모의 기록'}</h3>
      <ul>{group.rows.map(row => {
        const value = paid ? row.premium : row.free
        const unavailable = value === PLAN_NONE
        if (unavailable && !compare) return null
        const enhanced = compare && paid && !unavailable && row.free !== row.premium
        return <li key={row.label} aria-label={unavailable ? `${row.label}: 미포함` : undefined} data-availability={unavailable ? 'unavailable' : 'included'} data-enhanced={enhanced || undefined}>
          {unavailable ? <LockKeyhole size={17} aria-hidden="true" /> : <Check size={17} aria-hidden="true" />}
          <span>{row.label}{!unavailable && value !== PLAN_INCLUDED && <small>{value}</small>}</span>
        </li>
      })}</ul>
    </section>)}
  </div>
}
