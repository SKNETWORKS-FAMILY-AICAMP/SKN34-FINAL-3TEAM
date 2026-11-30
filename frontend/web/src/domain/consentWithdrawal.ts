import type { ConsentDocument, ConsentHistory } from './parent.ts'

/**
 * 동의 이력 한 줄을 지금 철회할 수 있는지(#1115).
 * - WITHDRAWN: 이미 철회했거나 거부(agreed=false)한 기록. 서버는 다시 요청해도 200으로 같은 행을 돌려주지만 화면에서 더 할 일이 없다.
 * - OLD_VERSION: 현재 시행 문서(GET /consent-documents)가 아닌 문서(개정 전 버전)의 기록.
 * - SUPERSEDED: 같은 문서·같은 대상(계정 또는 같은 자녀)에 더 최근 기록이 있는 옛 기록.
 * OLD_VERSION·SUPERSEDED는 서버가 409 CONSENT_NOT_CURRENT로 거절한다(core ConsentService.withdraw, #1114).
 */
export type ConsentWithdrawability =
  | { withdrawable: true }
  | { withdrawable: false; reason: 'WITHDRAWN' | 'OLD_VERSION' | 'SUPERSEDED' }

type HistoryRow = Pick<ConsentHistory, 'consentId' | 'studentId' | 'agreed' | 'status' | 'agreedAt'> & {
  document: Pick<ConsentDocument, 'documentId'>
}

/**
 * 이력 목록과 현재 시행 문서 목록으로 줄마다(consentId) 철회 가능 여부를 정한다. 화면과 분리한 순수 함수.
 * 문서 ID는 버전마다 다르다(core consent_document.id). "가장 최근"은 동의 일시(agreedAt)로 정하고,
 * 일시가 같거나 읽을 수 없으면 목록에서 앞선 줄을 최근으로 본다(서버 목록 순서: agreed_at DESC, id DESC).
 * 현재 문서 목록을 받기 전에 부르면 모든 동의가 OLD_VERSION이 되므로, 부르는 쪽이 두 목록을 다 받은 뒤 쓴다.
 */
export function consentWithdrawability(
  history: readonly HistoryRow[],
  currentDocuments: readonly Pick<ConsentDocument, 'documentId'>[],
): Map<string, ConsentWithdrawability> {
  const current = new Set(currentDocuments.map((d) => d.documentId))
  const target = (row: HistoryRow) => JSON.stringify([row.document.documentId, row.studentId])
  const latest = new Map<string, { consentId: string; at: number }>()
  for (const row of history) {
    const at = Date.parse(row.agreedAt), seen = latest.get(target(row))
    if (!seen || at > seen.at) latest.set(target(row), { consentId: row.consentId, at })
  }
  return new Map(history.map((row): [string, ConsentWithdrawability] => [row.consentId,
    row.status !== 'AGREED' || !row.agreed ? { withdrawable: false, reason: 'WITHDRAWN' }
      : !current.has(row.document.documentId) ? { withdrawable: false, reason: 'OLD_VERSION' }
        : latest.get(target(row))?.consentId !== row.consentId ? { withdrawable: false, reason: 'SUPERSEDED' }
          : { withdrawable: true }]))
}
