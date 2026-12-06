import { useCallback, useRef } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import type { MutateOptions } from '@tanstack/react-query'
import { adminApi } from './api.ts'
import type { AdminMission } from '../../domain/admin/operations.ts'
export function useAdminQuery<T>(
  key: unknown[],
  fn: (signal: AbortSignal) => Promise<T>,
  enabled = true,
  /** 데이터에 따라 다시 조회할 간격(ms). false면 멈춤 (미션 초안 생성 중 확인) */
  poll?: (data: T | undefined) => number | false,
) {
  return useQuery({
    queryKey: ['admin', ...key],
    queryFn: ({ signal }) => fn(signal),
    enabled,
    retry: false,
    ...(poll ? { refetchInterval: (q: { state: { data: T | undefined } }) => poll(q.state.data) } : {}),
  })
}
/**
 * 관리자 변경 요청. 처리 중 단추는 초점을 지키려고 끄지 않으므로(#917) 처리 중에 다시 부르면
 * 두 번째 요청을 보내지 않는다. 무시된 `mutateAsync`는 끝나지 않는 Promise라 성공·실패 처리가 두 번 돌지 않는다.
 */
export function useAdminMutation<T, V>(fn: (v: V) => Promise<T>) {
  const cache = useQueryClient()
  const running = useRef(false)
  const mutation = useMutation({
    mutationFn: fn,
    onSuccess: () => {
      void cache.invalidateQueries({ queryKey: ['admin'] })
    },
  })
  const { mutateAsync: send } = mutation
  const mutateAsync = useCallback((v: V, options?: MutateOptions<T, Error, V>) => {
    if (running.current) return new Promise<T>(() => {})
    running.current = true
    return send(v, options).finally(() => { running.current = false })
  }, [send])
  const mutate = useCallback((v: V, options?: MutateOptions<T, Error, V>) => {
    mutateAsync(v, options).catch(() => {})
  }, [mutateAsync])
  return { ...mutation, mutate, mutateAsync }
}

/** 미션에 저장된 성취기준 코드의 표 행 (표에 없는 코드는 빠짐). 미션 편집·검토·초안 요청이 같은 키로 공유 */
export function useStandardsByCodes(codes: string[]) {
  const key = [...new Set(codes.filter((c) => c.trim()))].sort()
  return useAdminQuery(['standards-by-code', key], (signal) => adminApi.standardsByCodes(key, signal), key.length > 0)
}

/** scoring Pod 모델 로딩 보고 (#370). 15초마다 다시 조회 */
export function useModelLoading() {
  return useAdminQuery(['model-loading'], (signal) => adminApi.modelLoading(signal), true, () => 15000)
}

/** 주간 테마 요일 문제 후보 한 번에 받는 쪽 크기(목록 API 상한)와 최대 쪽 수 */
export const MISSION_CANDIDATE_PAGE_SIZE = 100
export const MISSION_CANDIDATE_MAX_PAGES = 20
export interface MissionCandidates {
  items: AdminMission[]
  /** 서버가 센 그 학년 게시 미션 수(마지막으로 받은 쪽 기준) */
  totalElements: number
  /** false면 상한(20쪽)에 걸렸거나 중간 쪽이 비어 일부만 받았다. 화면은 이 값으로 "일부만 불러옴"을 안내한다 */
  complete: boolean
}
type MissionPage = { items: AdminMission[]; totalElements: number }

/**
 * 테마 학년에 맞는 게시 미션을 쪽 단위로 모은다. 게시 검사가 다른 학년(GRADE_MISMATCH)을 막으므로 학년으로 거른다.
 * 쪽 사이에 게시가 바뀌어 같은 미션이 다시 오면 한 번만 넣는다. 다 받기 전에 멈추면 complete=false로 돌려준다(잘린 목록을 정상처럼 쓰지 않게)
 */
export async function publishedMissionCandidates(
  grade: number,
  signal: AbortSignal,
  fetchPage: (filters: Record<string, string>, signal?: AbortSignal) => Promise<MissionPage> = adminApi.missions,
): Promise<MissionCandidates> {
  const items: AdminMission[] = []
  const seen = new Set<string>()
  let totalElements = 0
  for (let page = 0; page < MISSION_CANDIDATE_MAX_PAGES; page++) {
    const res = await fetchPage({ status: 'PUBLISHED', grade: String(grade), page: String(page), size: String(MISSION_CANDIDATE_PAGE_SIZE) }, signal)
    totalElements = res.totalElements
    for (const m of res.items) if (!seen.has(m.missionId)) { seen.add(m.missionId); items.push(m) }
    if (items.length >= totalElements || !res.items.length) break
  }
  return { items, totalElements, complete: items.length >= totalElements }
}

/** 주간 테마 편집의 요일 문제 후보(#1188: 쪽 수집·완전성 검사는 Data 계층에서) */
export function usePublishedMissionCandidates(grade: number) {
  return useAdminQuery(['missions', 'theme-picker', grade], (signal) => publishedMissionCandidates(grade, signal))
}
