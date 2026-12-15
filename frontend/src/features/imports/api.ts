import { queryOptions } from '@tanstack/react-query'
import { api, postMultipart, type Schemas, unwrap } from '@/api/client'

export type ScanImport = Schemas['ScanImport']
export type ScanImportTool = Schemas['ScanImportToolEnum']
export type ScanImportStatus = Schemas['ScanImportStatusEnum']

export const scanImportsQueryKey = (orgId: number, projectId: number) =>
  ['orgs', orgId, 'projects', projectId, 'imports'] as const

export function scanImportsQueryOptions(orgId: number, projectId: number) {
  return queryOptions({
    queryKey: scanImportsQueryKey(orgId, projectId),
    queryFn: async (): Promise<ScanImport[]> =>
      unwrap(
        await api.GET('/api/orgs/{org_id}/projects/{project_id}/imports/', {
          params: { path: { org_id: orgId, project_id: projectId } },
        }),
      ),
    refetchInterval: (query) => {
      const jobs = query.state.data
      const hasActive = jobs?.some((job) => job.status === 'pending' || job.status === 'running')
      return hasActive ? 1000 : false
    },
  })
}

export async function uploadScanImport(
  orgId: number,
  projectId: number,
  input: { tool: ScanImportTool; file: File },
): Promise<ScanImport> {
  const formData = new FormData()
  formData.append('tool', input.tool)
  formData.append('file', input.file)
  return postMultipart<ScanImport>(
    `/api/orgs/${orgId}/projects/${projectId}/imports/`,
    formData,
  )
}

export async function deleteScanImport(
  orgId: number,
  projectId: number,
  importId: number,
): Promise<void> {
  unwrap(
    await api.DELETE('/api/orgs/{org_id}/projects/{project_id}/imports/{id}/', {
      params: { path: { org_id: orgId, project_id: projectId, id: importId } },
    }),
  )
}
