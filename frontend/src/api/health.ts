import { queryOptions } from '@tanstack/react-query'
import { api } from './client'

export type SystemStatus = 'operational' | 'degraded' | 'offline'

export const healthQueryOptions = queryOptions({
  queryKey: ['health'],
  queryFn: async (): Promise<SystemStatus> => {
    try {
      const { response } = await api.GET('/api/health/')
      return response.ok ? 'operational' : 'degraded'
    } catch {
      return 'offline'
    }
  },
  refetchInterval: 60_000,
  retry: false,
})
