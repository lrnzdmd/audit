import { queryOptions } from '@tanstack/react-query'
import { api, type Schemas, unwrap } from '@/api/client'

export type Finding = Schemas['Finding']
export type FindingSeverity = Schemas['FindingSeverityEnum']
export type FindingStatus = Schemas['FindingStatusEnum']
export type FindingCategory = Schemas['FindingCategoryEnum']
export type FindingSource = Schemas['FindingSourceEnum']
export type PaginatedFindings = Schemas['PaginatedFindingList']
export type CreateFindingInput = Schemas['FindingRequest']
export type UpdateFindingInput = Schemas['PatchedFindingRequest']

export type FindingOrdering =
  | '-created_at'
  | 'created_at'
  | '-updated_at'
  | 'updated_at'
  | '-severity'
  | 'severity'
  | '-cvss_score'
  | 'cvss_score'
  | 'title'
  | '-title'

export type FindingFilters = {
  severity?: FindingSeverity
  status?: FindingStatus
  category?: FindingCategory
  source?: FindingSource
  assignee?: string
  search?: string
  ordering?: FindingOrdering
  cursor?: string
}

export const findingsQueryKey = (
  orgId: number,
  projectId: number,
  filters?: FindingFilters,
) =>
  filters
    ? (['orgs', orgId, 'projects', projectId, 'findings', filters] as const)
    : (['orgs', orgId, 'projects', projectId, 'findings'] as const)

export function findingsQueryOptions(
  orgId: number,
  projectId: number,
  filters: FindingFilters = {},
) {
  return queryOptions({
    queryKey: findingsQueryKey(orgId, projectId, filters),
    queryFn: async (): Promise<PaginatedFindings> =>
      unwrap(
        await api.GET('/api/orgs/{org_id}/projects/{project_id}/findings/', {
          params: {
            path: { org_id: orgId, project_id: projectId },
            query: {
              ...(filters.severity ? { severity: filters.severity } : {}),
              ...(filters.status ? { status: filters.status } : {}),
              ...(filters.category ? { category: filters.category } : {}),
              ...(filters.source ? { source: filters.source } : {}),
              ...(filters.assignee ? { assignee: filters.assignee } : {}),
              ...(filters.search ? { search: filters.search } : {}),
              ...(filters.ordering ? { ordering: filters.ordering } : {}),
              ...(filters.cursor ? { cursor: filters.cursor } : {}),
            },
          },
        }),
      ),
  })
}

export async function createFinding(
  orgId: number,
  projectId: number,
  input: CreateFindingInput,
): Promise<Finding> {
  return unwrap(
    await api.POST('/api/orgs/{org_id}/projects/{project_id}/findings/', {
      params: { path: { org_id: orgId, project_id: projectId } },
      body: input,
    }),
  )
}

export async function updateFinding(
  orgId: number,
  projectId: number,
  findingId: number,
  input: UpdateFindingInput,
): Promise<Finding> {
  return unwrap(
    await api.PATCH('/api/orgs/{org_id}/projects/{project_id}/findings/{id}/', {
      params: { path: { org_id: orgId, project_id: projectId, id: findingId } },
      body: input,
    }),
  )
}

export async function deleteFinding(
  orgId: number,
  projectId: number,
  findingId: number,
): Promise<void> {
  unwrap(
    await api.DELETE('/api/orgs/{org_id}/projects/{project_id}/findings/{id}/', {
      params: { path: { org_id: orgId, project_id: projectId, id: findingId } },
    }),
  )
}

export function extractCursor(url: string | null | undefined): string | undefined {
  if (!url) return undefined
  try {
    return new URL(url, globalThis.location.origin).searchParams.get('cursor') ?? undefined
  } catch {
    return undefined
  }
}
