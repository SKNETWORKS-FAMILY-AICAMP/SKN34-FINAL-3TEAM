import { useLayoutEffect, type RefObject } from 'react'

/**
 * 큰 화면 배율(#1195, 사용자 의견 2026-12-03 "27인치 PC 모니터에서도 반응형으로 잘 맞게"): 학생 화면은 1440×900 디자인이라 그보다 큰 창에서는
 * 칸만 넓어지고 글자·단추·그림은 그대로라 작아 보였다. 창이 1440×900보다 크면 학생 틀 전체를 min(폭/1440, 높이/900)배로 키운다(1 미만이면 1).
 * 2560×1440 → 1.6, 1920×1080 → 1.2, 1440×900 이하 → 1(지금과 같음). 배율을 건 화면은 1600×900 같은 창을 그만큼 확대한 것과 같다.
 */
export function bigScreenZoom(width: number, height: number): number {
  return Math.max(1, Math.round(Math.min(width / 1440, height / 900) * 100) / 100)
}

/**
 * 학생 틀(.cj-app-student)에 CSS zoom과 --st-z를 건다. zoom은 창 단위(dvh·vw)까지 키우므로 학생 CSS의 창 단위는
 * `calc(N * 1dvh / var(--st-z, 1))`처럼 배율로 나눠 쓴다. 화면 좌표(getBoundingClientRect·이벤트 offsetX)도 배율이 곱해져 나오므로
 * 틀 안 길이와 섞을 때는 studentZoom()으로 나눈다(둘러보기·내 방·오늘 장면)
 */
export function useBigScreenZoom(ref: RefObject<HTMLElement | null>, on: boolean) {
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || !on) return
    const set = () => {
      const z = bigScreenZoom(innerWidth, innerHeight)
      el.style.zoom = z === 1 ? '' : String(z)
      el.style.setProperty('--st-z', String(z))
    }
    set()
    addEventListener('resize', set)
    return () => {
      removeEventListener('resize', set)
      el.style.zoom = ''
      el.style.removeProperty('--st-z')
    }
  }, [ref, on])
}

/** 학생 틀에 걸린 배율. 화면 좌표(getBoundingClientRect)를 틀 안 길이(style px)로 바꿀 때 나눈다 */
export function studentZoom(): number {
  const el = document.querySelector<HTMLElement>('.cj-app-student')
  return (el && parseFloat(el.style.zoom)) || 1
}
