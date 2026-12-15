import { queryOptions } from '@tanstack/react-query'
import { api, postMultipart, type Schemas, unwrap } from '@/api/client'

export type Finding = Schemas['Finding']
export type FindingSeverity = Schemas['FindingSeverityEnum']
export type FindingStatus = Schemas['FindingStatusEnum']
export type FindingCategory = Schemas['FindingCategoryEnum']
export type FindingSource = Schemas['FindingSourceEnum']
export type PaginatedFindings = Schemas['PaginatedFindingList']
export type CreateFindingInput = Schemas['FindingRequest']
export type UpdateFindingInput = Schemas['PatchedFindingRequest']
export type FindingComment = Schemas['Comment']
export type FindingEvidence = Schemas['Evidence']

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

export const findingDetailQueryKey = (orgId: number, projectId: number, findingId: number) =>
  ['orgs', orgId, 'projects', projectId, 'findings', 'detail', findingId] as const

export const findingCommentsQueryKey = (orgId: number, projectId: number, findingId: number) =>
  ['orgs', orgId, 'projects', projectId, 'findings', 'detail', findingId, 'comments'] as const

export const findingEvidenceQueryKey = (orgId: number, projectId: number, findingId: number) =>
  ['orgs', orgId, 'projects', projectId, 'findings', 'detail', findingId, 'evidence'] as const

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

export function findingQueryOptions(orgId: number, projectId: number, findingId: number) {
  return queryOptions({
    queryKey: findingDetailQueryKey(orgId, projectId, findingId),
    queryFn: async (): Promise<Finding> =>
      unwrap(
        await api.GET('/api/orgs/{org_id}/projects/{project_id}/findings/{id}/', {
          params: { path: { org_id: orgId, project_id: projectId, id: findingId } },
        }),
      ),
    retry: false,
  })
}

export function findingCommentsQueryOptions(orgId: number, projectId: number, findingId: number) {
  return queryOptions({
    queryKey: findingCommentsQueryKey(orgId, projectId, findingId),
    queryFn: async (): Promise<FindingComment[]> =>
      unwrap(
        await api.GET('/api/orgs/{org_id}/projects/{project_id}/findings/{finding_id}/comments/', {
          params: { path: { org_id: orgId, project_id: projectId, finding_id: findingId } },
        }),
      ),
  })
}

export function findingEvidenceQueryOptions(orgId: number, projectId: number, findingId: number) {
  return queryOptions({
    queryKey: findingEvidenceQueryKey(orgId, projectId, findingId),
    queryFn: async (): Promise<FindingEvidence[]> =>
      unwrap(
        await api.GET('/api/orgs/{org_id}/projects/{project_id}/findings/{finding_id}/evidence/', {
          params: { path: { org_id: orgId, project_id: projectId, finding_id: findingId } },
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

export async function createComment(
  orgId: number,
  projectId: number,
  findingId: number,
  body: string,
): Promise<FindingComment> {
  return unwrap(
    await api.POST('/api/orgs/{org_id}/projects/{project_id}/findings/{finding_id}/comments/', {
      params: { path: { org_id: orgId, project_id: projectId, finding_id: findingId } },
      body: { body },
    }),
  )
}

export async function updateComment(
  orgId: number,
  projectId: number,
  findingId: number,
  commentId: number,
  body: string,
): Promise<FindingComment> {
  return unwrap(
    await api.PATCH(
      '/api/orgs/{org_id}/projects/{project_id}/findings/{finding_id}/comments/{id}/',
      {
        params: {
          path: { org_id: orgId, project_id: projectId, finding_id: findingId, id: commentId },
        },
        body: { body },
      },
    ),
  )
}

export async function deleteComment(
  orgId: number,
  projectId: number,
  findingId: number,
  commentId: number,
): Promise<void> {
  unwrap(
    await api.DELETE(
      '/api/orgs/{org_id}/projects/{project_id}/findings/{finding_id}/comments/{id}/',
      {
        params: {
          path: { org_id: orgId, project_id: projectId, finding_id: findingId, id: commentId },
        },
      },
    ),
  )
}

export async function createSnippetEvidence(
  orgId: number,
  projectId: number,
  findingId: number,
  input: { title: string; snippet: string },
): Promise<FindingEvidence> {
  return unwrap(
    await api.POST('/api/orgs/{org_id}/projects/{project_id}/findings/{finding_id}/evidence/', {
      params: { path: { org_id: orgId, project_id: projectId, finding_id: findingId } },
      body: { title: input.title, snippet: input.snippet },
    }),
  )
}

export async function uploadFileEvidence(
  orgId: number,
  projectId: number,
  findingId: number,
  input: { file: File; title?: string },
): Promise<FindingEvidence> {
  const formData = new FormData()
  formData.append('file', input.file)
  if (input.title?.trim()) {
    formData.append('title', input.title.trim())
  }
  return postMultipart<FindingEvidence>(
    `/api/orgs/${orgId}/projects/${projectId}/findings/${findingId}/evidence/`,
    formData,
  )
}

export async function deleteEvidence(
  orgId: number,
  projectId: number,
  findingId: number,
  evidenceId: number,
): Promise<void> {
  unwrap(
    await api.DELETE(
      '/api/orgs/{org_id}/projects/{project_id}/findings/{finding_id}/evidence/{id}/',
      {
        params: {
          path: { org_id: orgId, project_id: projectId, finding_id: findingId, id: evidenceId },
        },
      },
    ),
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
