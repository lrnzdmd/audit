import { queryOptions } from '@tanstack/react-query'
import { api, type Schemas, unwrap } from '@/api/client'

export type Project = Schemas['Project']
export type ProjectStatus = Schemas['ProjectStatusEnum']
export type CreateProjectInput = Schemas['ProjectRequest']
export type UpdateProjectInput = Schemas['PatchedProjectRequest']

export type ProjectFilters = {
  status?: ProjectStatus
  search?: string
}

export const projectQueryKey = (orgId: number, projectId: number) =>
  ['orgs', orgId, 'projects', projectId] as const

export const projectsQueryKey = (orgId: number, filters?: ProjectFilters) =>
  filters ? (['orgs', orgId, 'projects', filters] as const) : (['orgs', orgId, 'projects'] as const)

export function projectQueryOptions(orgId: number, projectId: number) {
  return queryOptions({
    queryKey: projectQueryKey(orgId, projectId),
    queryFn: async (): Promise<Project> =>
      unwrap(
        await api.GET('/api/orgs/{org_id}/projects/{id}/', {
          params: { path: { org_id: orgId, id: projectId } },
        }),
      ),
    retry: false,
  })
}

export function projectsQueryOptions(orgId: number, filters: ProjectFilters = {}) {
  return queryOptions({
    queryKey: projectsQueryKey(orgId, filters),
    queryFn: async (): Promise<Project[]> =>
      unwrap(
        await api.GET('/api/orgs/{org_id}/projects/', {
          params: {
            path: { org_id: orgId },
            query: {
              ...(filters.status ? { status: filters.status } : {}),
              ...(filters.search ? { search: filters.search } : {}),
            },
          },
        }),
      ),
  })
}

export async function createProject(orgId: number, input: CreateProjectInput): Promise<Project> {
  return unwrap(
    await api.POST('/api/orgs/{org_id}/projects/', {
      params: { path: { org_id: orgId } },
      body: input,
    }),
  )
}

export async function updateProject(
  orgId: number,
  projectId: number,
  input: UpdateProjectInput,
): Promise<Project> {
  return unwrap(
    await api.PATCH('/api/orgs/{org_id}/projects/{id}/', {
      params: { path: { org_id: orgId, id: projectId } },
      body: input,
    }),
  )
}

export async function deleteProject(orgId: number, projectId: number): Promise<void> {
  unwrap(
    await api.DELETE('/api/orgs/{org_id}/projects/{id}/', {
      params: { path: { org_id: orgId, id: projectId } },
    }),
  )
}
