import { queryOptions } from '@tanstack/react-query'
import { api, unwrap, type Schemas } from '@/api/client'

export type PortalProject = Schemas['PortalProject']
export type PortalFinding = Schemas['PortalFinding']
export type ClientShare = Schemas['ClientShare']
export type ClientShareCreated = Schemas['ClientShareCreated']

export function portalQueryOptions(token: string) {
  return queryOptions({
    queryKey: ['portal', token] as const,
    queryFn: async (): Promise<PortalProject> =>
      unwrap(await api.GET('/api/portal/{token}/', { params: { path: { token } } })),
    retry: false,
    staleTime: 30_000,
  })
}

export function portalReportUrl(token: string): string {
  return `/api/portal/${encodeURIComponent(token)}/report/`
}

export const clientSharesQueryKey = (orgId: number, projectId: number) =>
  ['orgs', orgId, 'projects', projectId, 'shares'] as const

export function clientSharesQueryOptions(orgId: number, projectId: number) {
  return queryOptions({
    queryKey: clientSharesQueryKey(orgId, projectId),
    queryFn: async (): Promise<ClientShare[]> =>
      unwrap(
        await api.GET('/api/orgs/{org_id}/projects/{project_id}/shares/', {
          params: { path: { org_id: orgId, project_id: projectId } },
        }),
      ),
  })
}

export async function createClientShare(
  orgId: number,
  projectId: number,
  input: { label: string; expires_in_days: number | null },
): Promise<ClientShareCreated> {
  return unwrap(
    await api.POST('/api/orgs/{org_id}/projects/{project_id}/shares/', {
      params: { path: { org_id: orgId, project_id: projectId } },
      body: input,
    }),
  )
}

export async function revokeClientShare(
  orgId: number,
  projectId: number,
  shareId: number,
): Promise<void> {
  unwrap(
    await api.DELETE('/api/orgs/{org_id}/projects/{project_id}/shares/{share_id}/', {
      params: { path: { org_id: orgId, project_id: projectId, share_id: shareId } },
    }),
  )
}
