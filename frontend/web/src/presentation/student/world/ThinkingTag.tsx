import type { CSSProperties, ReactNode } from 'react'
import type { ThinkingType } from '../../../domain/classroom.ts'
import { thinkingTag } from '../../../domain/studentLook.ts'

/**
 * 생각 유형 태그(#1110 polish B): 유형 이름이 이미 나오는 줄("수학 · 문제 풀어 보기" 등)을 감싸는 공통 부품.
 * 연한 유형 색 바탕 + 같은 계열 진한 글자(대비 7:1 이상, domain/studentLook.ts thinkingTag). 글은 쓰는 곳이 그대로 넘긴다.
 * 읽기 전용이라 테두리 없음. 새 자리에 붙이지 않고, 예전에 유형 이름을 보여 주던 곳만 바꾼다.
 */
export function ThinkingTag({ type, as: Tag = 'span', className, children }: {
  type: ThinkingType
  as?: 'span' | 'p' | 'small'
  className?: string
  children: ReactNode
}) {
  const c = thinkingTag[type]
  return (
    <Tag className={`st-type-tag${className ? ` ${className}` : ''}`} data-thinking={type}
      style={{ '--st-type-bg': c.bg, '--st-type-ink': c.ink } as CSSProperties}>
      {children}
    </Tag>
  )
}
