import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { LoaderCircle, RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { SpotlightCard } from '@/components/effects/spotlight-card'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/select'
import { type Organization } from '@/features/organizations/api'
import { type Project, projectsQueryOptions } from '@/features/projects/api'
import { ProjectNav } from '@/features/projects/project-nav'
import {
  activityQueryKey,
  extractCursor,
  fetchActivity,
} from './api'
import { ACTIVITY_VERBS } from './constants'
import { ActivityFeed } from './activity-feed'

export function ActivityPage({
  organization,
  project,
}: {
  organization: Organization
  project?: Project
}) {
  const [verb, setVerb] = useState('')
  const [projectFilter, setProjectFilter] = useState('')

  const projectId = project?.id ?? (projectFilter ? Number.parseInt(projectFilter, 10) : undefined)
  const projectsQuery = useQuery({
    ...projectsQueryOptions(organization.id),
    enabled: !project,
  })

  const activity = useInfiniteQuery({
    queryKey: activityQueryKey(organization.id, { projectId, verb: verb || undefined }),
    queryFn: ({ pageParam }) =>
      fetchActivity(
        organization.id,
        { projectId, verb: verb || undefined },
        { cursor: pageParam, pageSize: 30 },
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => extractCursor(lastPage.next),
  })

  const entries = activity.data?.pages.flatMap((page) => page.results) ?? []
  const projects = projectsQuery.data ?? []

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
            {project ? project.name : organization.name}
          </h1>
          <span className="rounded-full border border-white/[0.1] bg-white/[0.04] px-2.5 py-0.5 font-mono text-xs text-muted-foreground">
            Activity log
          </span>
        </div>
        <p className="text-sm text-muted-foreground">
          Append-only audit trail of projects, findings, comments, evidence, scanner imports, and
          membership changes.
        </p>
      </div>

      {project && (
        <ProjectNav
          orgId={organization.id}
          projectId={project.id}
          active="activity"
          findingCount={project.finding_counts.total}
        />
      )}

      <SpotlightCard className="space-y-4 p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            {!project && (
              <Select
                aria-label="Filter activity by project"
                value={projectFilter}
                onChange={(event) => setProjectFilter(event.target.value)}
                className="h-9 w-52 text-sm"
              >
                <option value="">All projects</option>
                {projects.map((item) => (
                  <option key={item.id} value={String(item.id)}>
                    {item.name}
                  </option>
                ))}
              </Select>
            )}
            <Select
              aria-label="Filter activity by event type"
              value={verb}
              onChange={(event) => setVerb(event.target.value)}
              className="h-9 w-56 text-sm"
            >
              <option value="">All events</option>
              {ACTIVITY_VERBS.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </Select>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={activity.isFetching}
            onClick={() => void activity.refetch()}
            className="h-9 rounded-xl px-3"
          >
            <RefreshCw
              className={activity.isFetching ? 'size-3.5 animate-spin' : 'size-3.5'}
              aria-hidden="true"
            />
            <span>Refresh</span>
          </Button>
        </div>

        {activity.isPending ? (
          <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
            <LoaderCircle className="size-4 animate-spin text-aurora-3" aria-hidden="true" />
            Loading activity…
          </div>
        ) : activity.isError ? (
          <div className="flex flex-col items-center justify-center gap-3 py-10 text-center">
            <p className="text-sm text-destructive">Could not load the activity log.</p>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                void activity.refetch()
              }}
              className="rounded-xl"
            >
              Try again
            </Button>
          </div>
        ) : (
          <>
            <ActivityFeed
              entries={entries}
              orgId={organization.id}
              showProject={!project}
              emptyMessage="No activity matches these filters."
            />
            {activity.hasNextPage && (
              <div className="flex justify-center border-t border-white/[0.06] pt-4">
                <Button
                  type="button"
                  variant="outline"
                  disabled={activity.isFetchingNextPage}
                  onClick={() => void activity.fetchNextPage()}
                  className="rounded-xl"
                >
                  {activity.isFetchingNextPage && (
                    <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" />
                  )}
                  <span>Load older events</span>
                </Button>
              </div>
            )}
          </>
        )}
      </SpotlightCard>
    </div>
  )
}
