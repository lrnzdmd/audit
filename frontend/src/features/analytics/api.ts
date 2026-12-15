import { queryOptions } from '@tanstack/react-query'
import { api, type Schemas, unwrap } from '@/api/client'

export type AnalyticsOverview = Schemas['AnalyticsOverview']
export type AnalyticsProject = Schemas['AnalyticsProject']
export type BreakdownItem = Schemas['BreakdownItem']

export const analyticsQueryKey = (orgId: number) => ['orgs', orgId, 'analytics'] as const

export function analyticsQueryOptions(orgId: number) {
  return queryOptions({
    queryKey: analyticsQueryKey(orgId),
    queryFn: async (): Promise<AnalyticsOverview> =>
      unwrap(
        await api.GET('/api/orgs/{org_id}/analytics/', {
          params: { path: { org_id: orgId } },
        }),
      ),
  })
}
