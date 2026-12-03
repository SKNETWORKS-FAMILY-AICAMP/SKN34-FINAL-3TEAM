import type { ChildEntitlement } from '../../domain/payment.ts'
import { subscriptionLabels } from '../../domain/payment.ts'
import { PlanBenefits } from './PremiumOffer.tsx'
import './current-plan-overview.css'

export function CurrentPlanOverview({ value, childName }: { value: ChildEntitlement; childName?: string }) {
  const product = value.product
  const paid = product.price > 0
  const monthly = product.billingCycle === 'MONTHLY'
  const status = paid ? subscriptionLabels[value.status] ?? '상태 확인 필요' : '무료 이용 중'
  const billing = !paid ? '별도 결제 없이 이용'
    : value.autoRenew ? monthly ? '매월 자동 갱신' : '자동 갱신 사용 중'
    : monthly ? '1개월 이용권 · 자동 갱신 꺼짐' : '자동 갱신 꺼짐'

  return <section className={`current-plan-overview${paid ? '' : ' premium-offer-free'}`} aria-label="현재 이용권">
    <h2 data-parent-tour="billing-current-plan">현재 이용권</h2>
    <div className="current-plan-layout">
      <div className="current-plan-summary premium-price-panel">
        <h3>{product.name}</h3>
        <p className="current-plan-status">{status}</p>
        {childName && <p className="current-plan-child">{childName}의 이용권</p>}
        <div className="premium-price current-plan-price">
          <strong>{product.price.toLocaleString('ko-KR')}<span>원</span></strong>
          {paid && monthly && <span>/ 1개월</span>}
        </div>
        <p className="current-plan-billing">{billing}</p>
        <p className="current-plan-limit">자녀 {product.childLimit}명 기준</p>
      </div>
      <div className="current-plan-benefits">
        <PlanBenefits free={product} premium={product} paid={paid} compare={false} />
      </div>
    </div>
  </section>
}
