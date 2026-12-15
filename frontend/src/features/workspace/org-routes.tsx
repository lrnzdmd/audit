import { useQuery } from '@tanstack/react-query'
import { useParams, useSearch } from '@tanstack/react-router'
import { ActivityPage } from '@/features/activity/activity-page'
import { DashboardPage } from '@/features/analytics/dashboard-page'
import { findingQueryOptions } from '@/features/findings/api'
import { FindingDetailPage } from '@/features/findings/finding-detail-page'
import { FindingsPage } from '@/features/findings/findings-page'
import { ImportsPage } from '@/features/imports/imports-page'
import { orgQueryOptions } from '@/features/organizations/api'
import { OrgSettingsPage } from '@/features/organizations/org-settings-page'
import { projectQueryOptions } from '@/features/projects/api'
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

export function OrgDashboardView() {
  const orgId = useOrgId()
  const { data: organization } = useQuery(orgQueryOptions(orgId))
  if (!organization) return null
  return <DashboardPage key={organization.id} organization={organization} />
}

export function OrgActivityView() {
  const orgId = useOrgId()
  const { data: organization } = useQuery(orgQueryOptions(orgId))
  if (!organization) return null
  return <ActivityPage key={organization.id} organization={organization} />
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

export function ProjectFindingsView() {
  const { orgId: rawOrgId, projectId: rawProjectId } = useParams({
    from: '/orgs/$orgId/projects/$projectId/findings',
  })
  const search = useSearch({ from: '/orgs/$orgId/projects/$projectId/findings' })
  const orgId = Number.parseInt(rawOrgId, 10)
  const projectId = Number.parseInt(rawProjectId, 10)
  const { data: organization } = useQuery(orgQueryOptions(orgId))
  const { data: project } = useQuery(projectQueryOptions(orgId, projectId))
  if (!organization || !project) return null
  return (
    <FindingsPage
      key={`${organization.id}-${project.id}`}
      organization={organization}
      project={project}
      filters={search}
    />
  )
}

export function FindingDetailView() {
  const {
    orgId: rawOrgId,
    projectId: rawProjectId,
    findingId: rawFindingId,
  } = useParams({
    from: '/orgs/$orgId/projects/$projectId/findings/$findingId',
  })
  const orgId = Number.parseInt(rawOrgId, 10)
  const projectId = Number.parseInt(rawProjectId, 10)
  const findingId = Number.parseInt(rawFindingId, 10)
  const { data: organization } = useQuery(orgQueryOptions(orgId))
  const { data: project } = useQuery(projectQueryOptions(orgId, projectId))
  const { data: finding } = useQuery(findingQueryOptions(orgId, projectId, findingId))
  if (!organization || !project || !finding) return null
  return (
    <FindingDetailPage
      key={`${organization.id}-${project.id}-${finding.id}`}
      organization={organization}
      project={project}
      finding={finding}
    />
  )
}

export function ProjectImportsView() {
  const { orgId: rawOrgId, projectId: rawProjectId } = useParams({
    from: '/orgs/$orgId/projects/$projectId/imports',
  })
  const orgId = Number.parseInt(rawOrgId, 10)
  const projectId = Number.parseInt(rawProjectId, 10)
  const { data: organization } = useQuery(orgQueryOptions(orgId))
  const { data: project } = useQuery(projectQueryOptions(orgId, projectId))
  if (!organization || !project) return null
  return (
    <ImportsPage
      key={`${organization.id}-${project.id}`}
      organization={organization}
      project={project}
    />
  )
}

export function ProjectActivityView() {
  const { orgId: rawOrgId, projectId: rawProjectId } = useParams({
    from: '/orgs/$orgId/projects/$projectId/activity',
  })
  const orgId = Number.parseInt(rawOrgId, 10)
  const projectId = Number.parseInt(rawProjectId, 10)
  const { data: organization } = useQuery(orgQueryOptions(orgId))
  const { data: project } = useQuery(projectQueryOptions(orgId, projectId))
  if (!organization || !project) return null
  return (
    <ActivityPage
      key={`${organization.id}-${project.id}`}
      organization={organization}
      project={project}
    />
  )
}
