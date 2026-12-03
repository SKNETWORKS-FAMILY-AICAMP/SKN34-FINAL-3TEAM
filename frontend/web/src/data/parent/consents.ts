import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ApiError } from '../apiClient.ts'
import type { ConsentHistory, Page } from '../../domain/parent.ts'

/** Apply the saved consent before exposing another action against its history. */
export function useConsentMutation<V>(
  fn: (value: V) => Promise<ConsentHistory | Page<ConsentHistory>>,
  onSaved?: () => Promise<void>,
) {
  const cache = useQueryClient()
  return useMutation({
    mutationKey: ['parent', 'consent-write'],
    mutationFn: fn,
    onMutate: async () => {
      await Promise.all([
        cache.cancelQueries({ queryKey: ['parent', 'consent-history'] }),
        cache.cancelQueries({ queryKey: ['parent', 'children'] }),
      ])
    },
    onSuccess: async (data) => {
      const saved = 'items' in data ? data.items : [data]
      cache.setQueryData<Page<ConsentHistory>>(['parent', 'consent-history'], previous => previous && {
        ...previous,
        items: [...saved, ...previous.items.filter(row => !saved.some(entry => entry.consentId === row.consentId))],
      })
      // Protected resources must not refetch before the updated account consent is known.
      await cache.invalidateQueries({ queryKey: ['parent'], refetchType: 'none' })
      await cache.invalidateQueries({ queryKey: ['children'], refetchType: 'none' })
      await onSaved?.()
      await cache.invalidateQueries({ queryKey: ['parent', 'consent-history'] })
    },
    onError: async error => {
      if (error instanceof ApiError && ['CONSENT_NOT_CURRENT', 'CONSENT_DOCUMENT_CHANGED'].includes(error.problem.code)) {
        await Promise.all([
          cache.invalidateQueries({ queryKey: ['parent', 'consents'] }),
          cache.invalidateQueries({ queryKey: ['parent', 'consent-history'] }),
        ])
      }
    },
  })
}
