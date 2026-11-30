import { ApiError, apiFetch } from '../apiClient.ts'
import { json } from '../parent/api.ts'
import * as domain from '../../domain/memoryBook.ts'
import { MemoryBookError } from '../../domain/memoryBook.ts'
import type { MemoryBook, MemoryBookDownload, MemoryBookErrorCode, MemoryBookPage, MemoryBookRound, MemoryBookRoundPage } from '../../domain/memoryBook.ts'

const e = encodeURIComponent

/** 그림책 읽기 오류의 HTTP 표현: 형식 오류는 502, 받기 주소 만료는 410. 둘 다 다시 눌러 볼 수 있다 */
const HTTP_STATUS: Record<MemoryBookErrorCode, number> = { CONTRACT_INVALID: 502, DOWNLOAD_EXPIRED: 410 }

/** Domain의 그림책 읽기 오류(`MemoryBookError`)를 화면이 다른 API 오류와 같게 다루는 `ApiError`로 바꾼다. 다른 오류는 그대로 */
export function toMemoryBookApiError(error: unknown): unknown {
  if (!(error instanceof MemoryBookError)) return error
  return new ApiError({ status: HTTP_STATUS[error.code], code: error.code, title: error.message, retryable: true })
}

const http = <A extends unknown[], R>(read: (...args: A) => R) => (...args: A): R => {
  try {
    return read(...args)
  } catch (error) {
    throw toMemoryBookApiError(error)
  }
}
const readMemoryBook = http(domain.readMemoryBook)
const readMemoryBookPage = http(domain.readMemoryBookPage)
const readMemoryBookRoundPage = http(domain.readMemoryBookRoundPage)
const readMemoryBookDownload = http(domain.readMemoryBookDownload)

/**
 * 추억 그림책 (docs/proposals/memory-book.md 7.1). 학부모만, 연결된 자녀 기준.
 * 서버가 no-store라 캐시하지 않는다.
 */
export const memoryBookApi = {
  /** 발급 화면: 자녀의 보유 액자 회차와 회차마다 가장 최근 그림책 */
  rounds: async (childId: string, signal?: AbortSignal, page = 0): Promise<MemoryBookRoundPage> =>
    readMemoryBookRoundPage(await apiFetch<unknown>(`/children/${e(childId)}/memory-books/rounds?page=${page}&size=50`, { signal, cache: 'no-store' })),
  create: async (childId: string, round: MemoryBookRound): Promise<MemoryBook> =>
    readMemoryBook(await apiFetch<unknown>(`/children/${e(childId)}/memory-books`, { ...json({ rounds: [round] }), cache: 'no-store' })),
  books: async (childId: string, signal?: AbortSignal): Promise<MemoryBookPage> =>
    readMemoryBookPage(await apiFetch<unknown>(`/children/${e(childId)}/memory-books?page=0&size=50`, { signal, cache: 'no-store' })),
  download: async (childId: string, bookId: string): Promise<MemoryBookDownload> =>
    readMemoryBookDownload(await apiFetch<unknown>(`/children/${e(childId)}/memory-books/${e(bookId)}/download`, { cache: 'no-store' })),
  /** "같이 읽었어요"(core #1025): 본문 없음, 멱등(이미 표시했으면 처음 시각 그대로), 취소 없음 */
  readTogether: async (childId: string, bookId: string): Promise<MemoryBook> =>
    readMemoryBook(await apiFetch<unknown>(`/children/${e(childId)}/memory-books/${e(bookId)}/read-together`, { method: 'PUT', cache: 'no-store' })),
}

/** 받은 주소로 이동(파일은 서버가 attachment로 내려 준다) */
export function openDownload(download: MemoryBookDownload) {
  window.location.assign(new URL(download.url, location.href).href)
}
