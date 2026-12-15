import { useQuery } from '@tanstack/react-query'
import { useParams, useSearch } from '@tanstack/react-router'
import { orgQueryOptions } from '@/features/organizations/api'
import { OrgSettingsPage } from '@/features/organizations/org-settings-page'
import { ProjectsPage } from '@/features/projects/projects-page'
import { WorkspaceShell } from './workspace-shell'

function useOrgId(): number {
  const { orgId } = useParams({ from: '/orgs/$orgId' })
  return Number.parseInt(orgId, 10)
}

export function OrgLayoutView() {
  const orgId = useOrgId()
  const { data: organization } = useQuery(orgQueryOptions(orgId))
  if (!organization) return null
  return <WorkspaceShell activeOrg={organization} />
}

export function OrgProjectsView() {
  const orgId = useOrgId()
  const search = useSearch({ from: '/orgs/$orgId/projects' })
  const { data: organization } = useQuery(orgQueryOptions(orgId))
  if (!organization) return null
  return <ProjectsPage key={organization.id} organization={organization} filters={search} />
}

export function OrgSettingsView() {
  const orgId = useOrgId()
  const { data: organization } = useQuery(orgQueryOptions(orgId))
  if (!organization) return null
  return <OrgSettingsPage key={organization.id} organization={organization} />
}
