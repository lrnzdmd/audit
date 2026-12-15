import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import {
  ArrowRight,
  Building,
  Calendar,
  ExternalLink,
  FileUp,
  FolderKanban,
  Globe,
  LoaderCircle,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import { motion } from 'motion/react'
import { useState } from 'react'
import { ApiError } from '@/api/client'
import { SpotlightCard } from '@/components/effects/spotlight-card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { FormAlert } from '@/features/auth/form-alert'
import { FINDING_SEVERITIES, SEVERITY_META } from '@/features/findings/constants'
import { type Organization, orgQueryKey, orgsQueryKey } from '@/features/organizations/api'
import { cn } from '@/lib/utils'
import {
  deleteProject,
  type Project,
  type ProjectFilters,
  type ProjectStatus,
  projectsQueryKey,
  projectsQueryOptions,
} from './api'
import { ProjectFormModal } from './project-form-modal'

const STATUS_META: Record<
  ProjectStatus,
  { label: string; dotClass: string; badgeClass: string }
> = {
  active: {
    label: 'Active',
    dotClass: 'bg-success',
    badgeClass: 'border-success/30 bg-success/10 text-success',
  },
  planned: {
    label: 'Planned',
    dotClass: 'bg-aurora-1',
    badgeClass: 'border-aurora-1/35 bg-aurora-1/12 text-aurora-1',
  },
  completed: {
    label: 'Completed',
    dotClass: 'bg-aurora-3',
    badgeClass: 'border-aurora-3/35 bg-aurora-3/12 text-aurora-3',
  },
  archived: {
    label: 'Archived',
    dotClass: 'bg-muted-foreground',
    badgeClass: 'border-white/[0.1] bg-white/[0.04] text-muted-foreground',
  },
}

const FILTER_OPTIONS: Array<{ value: ProjectStatus | 'all'; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'active', label: 'Active' },
  { value: 'planned', label: 'Planned' },
  { value: 'completed', label: 'Completed' },
  { value: 'archived', label: 'Archived' },
]

function formatShortDate(iso: string): string {
  const date = new Date(`${iso}T00:00:00`)
  if (Number.isNaN(date.getTime())) return iso
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(date)
}

function formatDateWindow(start?: string | null, end?: string | null): string | null {
  if (start && end) return `${formatShortDate(start)} – ${formatShortDate(end)}`
  if (start) return `Starts ${formatShortDate(start)}`
  if (end) return `Due ${formatShortDate(end)}`
  return null
}

function displayHost(rawUrl: string): string {
  try {
    return new URL(rawUrl).host
  } catch {
    return rawUrl
  }
}

function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

export function ProjectsPage({
  organization,
  filters,
}: {
  organization: Organization
  filters: ProjectFilters
}) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const isOwner = organization.role === 'owner'

  const [modalOpen, setModalOpen] = useState(false)
  const [editingProject, setEditingProject] = useState<Project | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null)
  const [actionError, setActionError] = useState<string | undefined>()

  const projectsQuery = useQuery(projectsQueryOptions(organization.id, filters))

  const deleteMutation = useMutation({
    mutationFn: (projectId: number) => deleteProject(organization.id, projectId),
    onSuccess: async () => {
      setConfirmDeleteId(null)
      setActionError(undefined)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: projectsQueryKey(organization.id) }),
        queryClient.invalidateQueries({ queryKey: orgQueryKey(organization.id) }),
        queryClient.invalidateQueries({ queryKey: orgsQueryKey }),
      ])
    },
    onError: (error) => {
      setActionError(
        error instanceof ApiError
          ? (error.formError ?? 'Could not delete project.')
          : 'Could not reach the server.',
      )
    },
  })

  const updateFilters = (next: ProjectFilters) => {
    void navigate({
      to: '/orgs/$orgId/projects',
      params: { orgId: String(organization.id) },
      search: {
        ...(next.status ? { status: next.status } : {}),
        ...(next.search?.trim() ? { search: next.search.trim() } : {}),
      },
      replace: true,
    })
  }

  const projects = projectsQuery.data ?? []
  const hasFilters = Boolean(filters.status || filters.search)

  return (
    <div className="space-y-7">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div className="space-y-1.5">
          <p className="font-mono text-xs font-medium uppercase tracking-[0.18em] text-aurora-3">
            Audit engagements
          </p>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Projects</h1>
          <p className="text-sm text-muted-foreground">
            Scoped strictly to <span className="text-foreground">{organization.name}</span>.
            Findings, imports, and client reports attach to each engagement.
          </p>
        </div>

        <Button
          type="button"
          onClick={() => {
            setEditingProject(null)
            setModalOpen(true)
          }}
          className="h-10 shrink-0 rounded-xl px-4 font-medium"
        >
          <Plus className="size-4" aria-hidden="true" />
          <span>New project</span>
        </Button>
      </div>

      {/* Filters */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div
          role="group"
          aria-label="Filter projects by status"
          className="flex flex-wrap items-center gap-1.5"
        >
          {FILTER_OPTIONS.map((option) => {
            const active =
              option.value === 'all' ? !filters.status : filters.status === option.value
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={active}
                onClick={() =>
                  updateFilters({
                    ...filters,
                    status: option.value === 'all' ? undefined : option.value,
                  })
                }
                className={cn(
                  'rounded-full border px-3 py-1.5 font-mono text-xs transition-colors',
                  active
                    ? 'border-aurora-1/50 bg-aurora-1/15 text-foreground'
                    : 'border-white/[0.08] bg-white/[0.02] text-muted-foreground hover:border-white/20 hover:text-foreground',
                )}
              >
                {option.label}
              </button>
            )
          })}
        </div>

        <div className="relative w-full sm:max-w-xs">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            aria-label="Search projects"
            value={filters.search ?? ''}
            onChange={(event) =>
              updateFilters({
                ...filters,
                search: event.target.value || undefined,
              })
            }
            placeholder="Search project or client…"
            className="h-10 pr-9 pl-10 text-sm"
          />
          {filters.search && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => updateFilters({ ...filters, search: undefined })}
              className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <FormAlert message={actionError} />

      {/* Loading */}
      {projectsQuery.isPending && (
        <div className="glass flex items-center justify-center gap-2.5 rounded-2xl py-16 text-sm text-muted-foreground">
          <LoaderCircle className="size-4 animate-spin text-aurora-3" aria-hidden="true" />
          Loading projects…
        </div>
      )}

      {/* Error */}
      {projectsQuery.isError && (
        <div className="glass flex flex-col items-center justify-center gap-4 rounded-2xl px-6 py-14 text-center">
          <p className="text-sm text-destructive">Could not load projects for this organization.</p>
          <Button
            type="button"
            variant="outline"
            onClick={() => void projectsQuery.refetch()}
            className="rounded-xl"
          >
            Try again
          </Button>
        </div>
      )}

      {/* Empty */}
      {!projectsQuery.isPending && !projectsQuery.isError && projects.length === 0 && (
        <SpotlightCard className="flex flex-col items-center justify-center gap-4 px-6 py-16 text-center">
          <span className="inline-flex size-12 items-center justify-center rounded-2xl border border-white/[0.1] bg-white/[0.04] text-aurora-3">
            <FolderKanban className="size-5" aria-hidden="true" />
          </span>
          <div className="max-w-md space-y-1.5">
            <h2 className="text-lg font-semibold tracking-tight">
              {hasFilters ? 'No matching projects' : 'No audit projects yet'}
            </h2>
            <p className="text-sm text-muted-foreground">
              {hasFilters
                ? 'Try adjusting your status filter or search query.'
                : 'Create your first engagement to define client scope, target URLs, and audit schedule.'}
            </p>
          </div>
          {hasFilters ? (
            <Button
              type="button"
              variant="outline"
              onClick={() => updateFilters({})}
              className="rounded-xl"
            >
              Clear filters
            </Button>
          ) : (
            <Button
              type="button"
              onClick={() => {
                setEditingProject(null)
                setModalOpen(true)
              }}
              className="rounded-xl"
            >
              <Plus className="size-4" aria-hidden="true" />
              Create first project
            </Button>
          )}
        </SpotlightCard>
      )}

      {/* Project Grid */}
      {!projectsQuery.isPending && !projectsQuery.isError && projects.length > 0 && (
        <div className="grid gap-4 md:grid-cols-2">
          {projects.map((project, index) => {
            const statusKey: ProjectStatus = project.status ?? 'active'
            const meta = STATUS_META[statusKey]
            const urls = project.target_urls ?? []
            const dateWindow = formatDateWindow(project.start_date, project.end_date)

            return (
              <motion.article
                key={project.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2, delay: Math.min(index * 0.04, 0.2) }}
              >
                <SpotlightCard className="flex h-full flex-col justify-between gap-5 p-5 sm:p-6">
                  <div className="space-y-3.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <h2 className="truncate text-lg font-semibold tracking-tight">
                          <Link
                            to="/orgs/$orgId/projects/$projectId/findings"
                            params={{ orgId: String(organization.id), projectId: String(project.id) }}
                            className="transition-colors hover:text-aurora-3"
                          >
                            {project.name}
                          </Link>
                        </h2>
                        <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                          <Building className="size-3.5 shrink-0 text-aurora-2" aria-hidden="true" />
                          <span className="truncate">{project.client_name}</span>
                        </p>
                      </div>

                      <span
                        className={cn(
                          'inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px]',
                          meta.badgeClass,
                        )}
                      >
                        <span className={cn('size-1.5 rounded-full', meta.dotClass)} />
                        {meta.label}
                      </span>
                    </div>

                    {project.description && (
                      <p className="line-clamp-2 text-sm leading-relaxed text-muted-foreground">
                        {project.description}
                      </p>
                    )}

                    {urls.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {urls.slice(0, 3).map((url) =>
                          isSafeHttpUrl(url) ? (
                            <a
                              key={url}
                              href={url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex max-w-full items-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 font-mono text-[11px] text-foreground/85 transition-colors hover:border-aurora-3/40 hover:text-aurora-3"
                            >
                              <Globe className="size-3 shrink-0" aria-hidden="true" />
                              <span className="truncate">{displayHost(url)}</span>
                              <ExternalLink className="size-2.5 shrink-0 opacity-70" aria-hidden="true" />
                            </a>
                          ) : null,
                        )}
                        {urls.length > 3 && (
                          <span className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-2 py-1 font-mono text-[11px] text-muted-foreground">
                            +{urls.length - 3} more
                          </span>
                        )}
                      </div>
                    )}
                    {/* Severity finding counts */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      {FINDING_SEVERITIES.filter((sev) => project.finding_counts[sev] > 0).map(
                        (sev) => (
                          <span
                            key={sev}
                            className={cn(
                              'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[11px]',
                              SEVERITY_META[sev].badgeClass,
                            )}
                          >
                            <span
                              className={cn('size-1.5 rounded-full', SEVERITY_META[sev].dotClass)}
                            />
                            <span>{project.finding_counts[sev]}</span>
                            <span className="sr-only">{SEVERITY_META[sev].label}</span>
                          </span>
                        ),
                      )}
                      {project.finding_counts.total === 0 && (
                        <span className="font-mono text-[11px] text-muted-foreground/75">
                          0 findings recorded
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.07] pt-4">
                    <div className="flex flex-wrap items-center gap-3 font-mono text-xs text-muted-foreground">
                      <Link
                        to="/orgs/$orgId/projects/$projectId/findings"
                        params={{ orgId: String(organization.id), projectId: String(project.id) }}
                        className="inline-flex items-center gap-1 font-sans text-xs font-medium text-aurora-3 transition-colors hover:text-foreground"
                      >
                        <span>Findings ({project.finding_counts.total})</span>
                        <ArrowRight className="size-3" aria-hidden="true" />
                      </Link>
                      <Link
                        to="/orgs/$orgId/projects/$projectId/imports"
                        params={{ orgId: String(organization.id), projectId: String(project.id) }}
                        className="inline-flex items-center gap-1 font-sans text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                      >
                        <FileUp className="size-3.5 text-aurora-1" aria-hidden="true" />
                        <span>Imports</span>
                      </Link>
                      {dateWindow && (
                        <span className="inline-flex items-center gap-1.5">
                          <Calendar className="size-3.5 text-aurora-1" aria-hidden="true" />
                          {dateWindow}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={`Edit ${project.name}`}
                        onClick={() => {
                          setEditingProject(project)
                          setModalOpen(true)
                        }}
                        className="h-8 rounded-lg px-2.5 text-xs"
                      >
                        <Pencil className="size-3.5" aria-hidden="true" />
                        <span>Edit</span>
                      </Button>

                      {isOwner &&
                        (confirmDeleteId === project.id ? (
                          <div className="flex items-center gap-1.5">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => setConfirmDeleteId(null)}
                              className="h-8 rounded-lg px-2 text-xs"
                            >
                              Cancel
                            </Button>
                            <Button
                              type="button"
                              variant="destructive"
                              size="sm"
                              disabled={deleteMutation.isPending}
                              onClick={() => deleteMutation.mutate(project.id)}
                              className="h-8 rounded-lg px-2.5 text-xs"
                            >
                              Confirm
                            </Button>
                          </div>
                        ) : (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            aria-label={`Delete ${project.name}`}
                            onClick={() => setConfirmDeleteId(project.id)}
                            className="h-8 rounded-lg px-2.5 text-muted-foreground hover:border-destructive/40 hover:text-destructive"
                          >
                            <Trash2 className="size-3.5" aria-hidden="true" />
                          </Button>
                        ))}
                    </div>
                  </div>
                </SpotlightCard>
              </motion.article>
            )
          })}
        </div>
      )}

      <ProjectFormModal
        orgId={organization.id}
        project={editingProject}
        open={modalOpen}
        onClose={() => {
          setModalOpen(false)
          setEditingProject(null)
        }}
      />
    </div>
  )
}
