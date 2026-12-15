import { queryOptions } from '@tanstack/react-query'
import { api, type Schemas, unwrap } from '@/api/client'
import { extractCursor } from '@/features/findings/api'

export type ActivityLog = Schemas['ActivityLog']
export type ActivityPage = Schemas['PaginatedActivityLogList']

export type ActivityFilters = {
  projectId?: number
  verb?: string
}

export const activityQueryKey = (orgId: number, filters: ActivityFilters = {}) =>
  [
    'orgs',
    orgId,
    'activity',
    ...(filters.projectId ? [filters.projectId] : []),
    ...(filters.verb ? [filters.verb] : []),
  ] as const

export async function fetchActivity(
  orgId: number,
  filters: ActivityFilters = {},
  options: { cursor?: string; pageSize?: number } = {},
): Promise<ActivityPage> {
  return unwrap(
    await api.GET('/api/orgs/{org_id}/activity/', {
      params: {
        path: { org_id: orgId },
        query: {
          ...(filters.projectId ? { project_id: filters.projectId } : {}),
          ...(filters.verb ? { verb: filters.verb } : {}),
          ...(options.cursor ? { cursor: options.cursor } : {}),
          ...(options.pageSize ? { page_size: options.pageSize } : {}),
        },
      },
    }),
  )
}

export function activityQueryOptions(
  orgId: number,
  filters: ActivityFilters = {},
  pageSize = 30,
) {
  return queryOptions({
    queryKey: [...activityQueryKey(orgId, filters), pageSize] as const,
    queryFn: () => fetchActivity(orgId, filters, { pageSize }),
  })
}

export { extractCursor }
