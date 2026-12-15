import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  FileDown,
  LoaderCircle,
  MessageSquare,
  Paperclip,
  Pencil,
  Plus,
  Search,
  Share2,
  ShieldAlert,
  Trash2,
  UserRound,
  X,
} from 'lucide-react'
import { useState } from 'react'
import { ApiError } from '@/api/client'
import { SpotlightCard } from '@/components/effects/spotlight-card'
import { Button, buttonVariants } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { FormAlert } from '@/features/auth/form-alert'
import { type Organization, orgMembersQueryOptions } from '@/features/organizations/api'
import { type Project, projectQueryKey, projectsQueryKey } from '@/features/projects/api'
import { ClientShareDialog } from '@/features/portal/share-dialog'
import { ProjectNav } from '@/features/projects/project-nav'
import { cn } from '@/lib/utils'
import {
  deleteFinding,
  extractCursor,
  type Finding,
  type FindingCategory,
  type FindingFilters,
  type FindingOrdering,
  type FindingSeverity,
  type FindingSource,
  type FindingStatus,
  findingsQueryKey,
  findingsQueryOptions,
  type PaginatedFindings,
  updateFinding,
} from './api'
import {
  CATEGORY_LABELS,
  FINDING_CATEGORIES,
  FINDING_ORDERINGS,
  FINDING_SEVERITIES,
  FINDING_SOURCES,
  FINDING_STATUSES,
  SEVERITY_META,
  SOURCE_LABELS,
  STATUS_LABELS,
} from './constants'
import { FindingFormModal } from './finding-form-modal'

export function FindingsPage({
  organization,
  project,
  filters,
}: {
  organization: Organization
  project: Project
  filters: FindingFilters
}) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const isOwner = organization.role === 'owner'

  const [modalOpen, setModalOpen] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const [editingFinding, setEditingFinding] = useState<Finding | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null)
  const [actionError, setActionError] = useState<string | undefined>()

  const findingsQuery = useQuery(findingsQueryOptions(organization.id, project.id, filters))
  const membersQuery = useQuery(orgMembersQueryOptions(organization.id))

  const updateFilters = (next: FindingFilters, resetCursor = true) => {
    const cleaned: FindingFilters = {
      ...(next.severity ? { severity: next.severity } : {}),
      ...(next.status ? { status: next.status } : {}),
      ...(next.category ? { category: next.category } : {}),
      ...(next.source ? { source: next.source } : {}),
      ...(next.assignee ? { assignee: next.assignee } : {}),
      ...(next.search?.trim() ? { search: next.search.trim() } : {}),
      ...(next.ordering && next.ordering !== '-created_at' ? { ordering: next.ordering } : {}),
      ...(!resetCursor && next.cursor ? { cursor: next.cursor } : {}),
    }
    void navigate({
      to: '/orgs/$orgId/projects/$projectId/findings',
      params: { orgId: String(organization.id), projectId: String(project.id) },
      search: cleaned,
      replace: true,
    })
  }

  // Optimistic status transition with automatic rollback if server rejects
  const statusMutation = useMutation({
    mutationFn: ({ findingId, status }: { findingId: number; status: FindingStatus }) =>
      updateFinding(organization.id, project.id, findingId, { status }),
    onMutate: async ({ findingId, status }) => {
      setActionError(undefined)
      const queryKey = findingsQueryKey(organization.id, project.id, filters)
      await queryClient.cancelQueries({ queryKey })
      const previous = queryClient.getQueryData<PaginatedFindings>(queryKey)
      if (previous) {
        queryClient.setQueryData<PaginatedFindings>(queryKey, {
          ...previous,
          results: previous.results.map((item) =>
            item.id === findingId ? { ...item, status } : item,
          ),
        })
      }
      return { previous, queryKey }
    },
    onError: (error, _vars, context) => {
      if (context?.previous) {
        queryClient.setQueryData(context.queryKey, context.previous)
      }
      if (error instanceof ApiError) {
        setActionError(
          error.fieldErrors.status ?? error.formError ?? 'Could not transition finding status.',
        )
        return
      }
      setActionError('Could not reach the server. Status change reverted.')
    },
    onSettled: async () => {
      await queryClient.invalidateQueries({
        queryKey: findingsQueryKey(organization.id, project.id),
      })
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (findingId: number) => deleteFinding(organization.id, project.id, findingId),
    onSuccess: async () => {
      setConfirmDeleteId(null)
      setActionError(undefined)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: findingsQueryKey(organization.id, project.id) }),
        queryClient.invalidateQueries({ queryKey: projectQueryKey(organization.id, project.id) }),
        queryClient.invalidateQueries({ queryKey: projectsQueryKey(organization.id) }),
      ])
    },
    onError: (error) => {
      setActionError(
        error instanceof ApiError
          ? (error.formError ?? 'Could not delete finding.')
          : 'Could not reach the server.',
      )
    },
  })

  const page = findingsQuery.data
  const findings = page?.results ?? []
  const members = membersQuery.data ?? []
  const nextCursor = extractCursor(page?.next)
  const previousCursor = extractCursor(page?.previous)
  const hasFilters = Boolean(
    filters.severity ||
      filters.status ||
      filters.category ||
      filters.source ||
      filters.assignee ||
      filters.search,
  )

  return (
    <div className="space-y-6">
      {/* Breadcrumb & Header */}
      <div className="space-y-3">
        <Link
          to="/orgs/$orgId/projects"
          params={{ orgId: String(organization.id) }}
          className="inline-flex items-center gap-1.5 font-mono text-xs text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          <span>Back to projects</span>
        </Link>

        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{project.name}</h1>
              <span className="rounded-full border border-white/[0.1] bg-white/[0.04] px-2.5 py-0.5 font-mono text-xs text-muted-foreground">
                {project.client_name}
              </span>
            </div>
            <p className="text-sm text-muted-foreground">
              Findings triage table · URL-synced filters, server-computed CVSS v3.1, validated
              workflow transitions.
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {isOwner && (
              <Button
                type="button"
                variant="outline"
                onClick={() => setShareOpen(true)}
                className="h-10 rounded-xl px-4 font-medium"
              >
                <Share2 className="size-4" aria-hidden="true" />
                <span>Client link</span>
              </Button>
            )}

            <a
              href={`/api/orgs/${organization.id}/projects/${project.id}/report/`}
              download
              className={cn(
                buttonVariants({ variant: 'outline' }),
                'h-10 rounded-xl px-4 font-medium',
              )}
            >
              <FileDown className="size-4" aria-hidden="true" />
              <span>Export PDF</span>
            </a>

            <Button
              type="button"
              onClick={() => {
                setEditingFinding(null)
                setModalOpen(true)
              }}
              className="h-10 rounded-xl px-4 font-medium"
            >
              <Plus className="size-4" aria-hidden="true" />
              <span>New finding</span>
            </Button>
          </div>
        </div>

        <ProjectNav
          orgId={organization.id}
          projectId={project.id}
          active="findings"
          findingCount={project.finding_counts.total}
        />

        {/* Severity summary strip */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {FINDING_SEVERITIES.map((sev) => {
            const count = project.finding_counts[sev]
            const active = filters.severity === sev
            return (
              <button
                key={sev}
                type="button"
                aria-pressed={active}
                onClick={() =>
                  updateFilters({ ...filters, severity: active ? undefined : sev })
                }
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-xs transition-colors',
                  active
                    ? SEVERITY_META[sev].badgeClass
                    : 'border-white/[0.08] bg-white/[0.02] text-muted-foreground hover:border-white/20 hover:text-foreground',
                )}
              >
                <span className={cn('size-1.5 rounded-full', SEVERITY_META[sev].dotClass)} />
                <span>{SEVERITY_META[sev].label}</span>
                <span className="font-semibold text-foreground">{count}</span>
              </button>
            )
          })}
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="glass grid gap-3 rounded-2xl p-4 sm:grid-cols-2 lg:grid-cols-6">
        <div className="relative sm:col-span-2">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            aria-label="Search findings"
            value={filters.search ?? ''}
            onChange={(event) =>
              updateFilters({ ...filters, search: event.target.value || undefined })
            }
            placeholder="Search title, component, notes…"
            className="h-10 pr-8 pl-9 text-sm"
          />
          {filters.search && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => updateFilters({ ...filters, search: undefined })}
              className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        <Select
          aria-label="Filter by status"
          value={filters.status ?? ''}
          onChange={(event) =>
            updateFilters({
              ...filters,
              status: (event.target.value || undefined) as FindingStatus | undefined,
            })
          }
          className="h-10 text-xs"
        >
          <option value="">All statuses</option>
          {FINDING_STATUSES.map((st) => (
            <option key={st} value={st}>
              {STATUS_LABELS[st]}
            </option>
          ))}
        </Select>

        <Select
          aria-label="Filter by category"
          value={filters.category ?? ''}
          onChange={(event) =>
            updateFilters({
              ...filters,
              category: (event.target.value || undefined) as FindingCategory | undefined,
            })
          }
          className="h-10 text-xs"
        >
          <option value="">All OWASP categories</option>
          {FINDING_CATEGORIES.map((cat) => (
            <option key={cat} value={cat}>
              {CATEGORY_LABELS[cat]}
            </option>
          ))}
        </Select>

        <Select
          aria-label="Filter by assignee"
          value={filters.assignee ?? ''}
          onChange={(event) =>
            updateFilters({
              ...filters,
              assignee: event.target.value || undefined,
            })
          }
          className="h-10 text-xs"
        >
          <option value="">All assignees</option>
          <option value="unassigned">Unassigned</option>
          {members.map((member) => (
            <option key={member.user_id} value={String(member.user_id)}>
              {member.full_name}
            </option>
          ))}
        </Select>

        <Select
          aria-label="Sort findings"
          value={filters.ordering ?? '-created_at'}
          onChange={(event) =>
            updateFilters({
              ...filters,
              ordering: event.target.value as FindingOrdering,
            })
          }
          className="h-10 text-xs"
        >
          {FINDING_ORDERINGS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </Select>

        <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-2 lg:col-span-6">
          <div className="flex items-center gap-2">
            <Select
              aria-label="Filter by source"
              value={filters.source ?? ''}
              onChange={(event) =>
                updateFilters({
                  ...filters,
                  source: (event.target.value || undefined) as FindingSource | undefined,
                })
              }
              className="h-9 w-40 rounded-lg text-xs"
            >
              <option value="">All sources</option>
              {FINDING_SOURCES.map((src) => (
                <option key={src} value={src}>
                  {SOURCE_LABELS[src]}
                </option>
              ))}
            </Select>

            {hasFilters && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => updateFilters({ ordering: filters.ordering })}
                className="h-9 rounded-lg text-xs"
              >
                Clear filters
              </Button>
            )}
          </div>

          <p className="font-mono text-xs text-muted-foreground">
            {project.finding_counts.total} total in project
          </p>
        </div>
      </div>

      <FormAlert message={actionError} />

      {/* Loading */}
      {findingsQuery.isPending && (
        <div className="glass flex items-center justify-center gap-2.5 rounded-2xl py-16 text-sm text-muted-foreground">
          <LoaderCircle className="size-4 animate-spin text-aurora-3" aria-hidden="true" />
          Loading findings…
        </div>
      )}

      {/* Error */}
      {findingsQuery.isError && (
        <div className="glass flex flex-col items-center justify-center gap-4 rounded-2xl px-6 py-14 text-center">
          <p className="text-sm text-destructive">Could not load findings for this project.</p>
          <Button
            type="button"
            variant="outline"
            onClick={() => void findingsQuery.refetch()}
            className="rounded-xl"
          >
            Try again
          </Button>
        </div>
      )}

      {/* Empty */}
      {!findingsQuery.isPending && !findingsQuery.isError && findings.length === 0 && (
        <SpotlightCard className="flex flex-col items-center justify-center gap-4 px-6 py-16 text-center">
          <span className="inline-flex size-12 items-center justify-center rounded-2xl border border-white/[0.1] bg-white/[0.04] text-aurora-3">
            <ShieldAlert className="size-5" aria-hidden="true" />
          </span>
          <div className="max-w-md space-y-1.5">
            <h2 className="text-lg font-semibold tracking-tight">
              {hasFilters ? 'No findings match these filters' : 'No findings recorded yet'}
            </h2>
            <p className="text-sm text-muted-foreground">
              {hasFilters
                ? 'Adjust or clear your active filters to see all findings in this engagement.'
                : 'Record your first vulnerability with a CVSS v3.1 vector, OWASP category, and remediation guidance.'}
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
                setEditingFinding(null)
                setModalOpen(true)
              }}
              className="rounded-xl"
            >
              <Plus className="size-4" aria-hidden="true" />
              Record first finding
            </Button>
          )}
        </SpotlightCard>
      )}

      {/* Findings Table */}
      {!findingsQuery.isPending && !findingsQuery.isError && findings.length > 0 && (
        <div className="glass overflow-hidden rounded-2xl">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-white/[0.07] bg-white/[0.02] font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
                  <th className="px-4 py-3 font-medium">Severity / CVSS</th>
                  <th className="px-4 py-3 font-medium">Finding</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Assignee</th>
                  <th className="px-4 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {findings.map((finding) => {
                  const sev: FindingSeverity = finding.severity ?? 'medium'
                  const currentStatus: FindingStatus = finding.status ?? 'open'
                  const meta = SEVERITY_META[sev]
                  const statusChoices: FindingStatus[] = [
                    currentStatus,
                    ...finding.allowed_transitions,
                  ]

                  return (
                    <tr
                      key={finding.id}
                      className="transition-colors hover:bg-white/[0.025]"
                    >
                      <td className="px-4 py-3.5 align-top whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <span
                            className={cn(
                              'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px]',
                              meta.badgeClass,
                            )}
                          >
                            <span className={cn('size-1.5 rounded-full', meta.dotClass)} />
                            {meta.label}
                          </span>
                          {finding.cvss_score !== null && (
                            <span className="rounded-md border border-white/[0.08] bg-white/[0.04] px-1.5 py-0.5 font-mono text-xs font-semibold text-foreground">
                              {finding.cvss_score.toFixed(1)}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="px-4 py-3.5 align-top">
                        <div className="space-y-1">
                          <Link
                            to="/orgs/$orgId/projects/$projectId/findings/$findingId"
                            params={{
                              orgId: String(organization.id),
                              projectId: String(project.id),
                              findingId: String(finding.id),
                            }}
                            className="font-medium text-foreground transition-colors hover:text-aurora-3"
                          >
                            {finding.title}
                          </Link>
                          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-muted-foreground">
                            {finding.affected_component && (
                              <span className="rounded bg-white/[0.04] px-1.5 py-0.5 text-foreground/80">
                                {finding.affected_component}
                              </span>
                            )}
                            <span>{CATEGORY_LABELS[finding.category ?? 'other']}</span>
                            <span>·</span>
                            <span>{SOURCE_LABELS[finding.source]}</span>
                            {finding.comment_count > 0 && (
                              <span className="inline-flex items-center gap-1 text-foreground/80">
                                <MessageSquare className="size-3" aria-hidden="true" />
                                {finding.comment_count}
                              </span>
                            )}
                            {finding.evidence_count > 0 && (
                              <span className="inline-flex items-center gap-1 text-foreground/80">
                                <Paperclip className="size-3" aria-hidden="true" />
                                {finding.evidence_count}
                              </span>
                            )}
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-3.5 align-top whitespace-nowrap">
                        <Select
                          aria-label={`Status for ${finding.title}`}
                          value={currentStatus}
                          disabled={statusMutation.isPending}
                          onChange={(event) =>
                            statusMutation.mutate({
                              findingId: finding.id,
                              status: event.target.value as FindingStatus,
                            })
                          }
                          className="h-8 w-36 rounded-lg text-xs"
                        >
                          {statusChoices.map((st) => (
                            <option key={st} value={st}>
                              {STATUS_LABELS[st]}
                            </option>
                          ))}
                        </Select>
                      </td>

                      <td className="px-4 py-3.5 align-top whitespace-nowrap">
                        {finding.assignee_name ? (
                          <span className="inline-flex items-center gap-1.5 text-xs text-foreground/90">
                            <UserRound className="size-3.5 text-aurora-3" aria-hidden="true" />
                            {finding.assignee_name}
                          </span>
                        ) : (
                          <span className="text-xs text-muted-foreground">Unassigned</span>
                        )}
                      </td>

                      <td className="px-4 py-3.5 text-right align-top whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            aria-label={`Edit ${finding.title}`}
                            onClick={() => {
                              setEditingFinding(finding)
                              setModalOpen(true)
                            }}
                            className="h-8 rounded-lg px-2.5 text-xs"
                          >
                            <Pencil className="size-3.5" aria-hidden="true" />
                            <span>Edit</span>
                          </Button>

                          {isOwner &&
                            (confirmDeleteId === finding.id ? (
                              <>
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
                                  onClick={() => deleteMutation.mutate(finding.id)}
                                  className="h-8 rounded-lg px-2.5 text-xs"
                                >
                                  Confirm
                                </Button>
                              </>
                            ) : (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                aria-label={`Delete ${finding.title}`}
                                onClick={() => setConfirmDeleteId(finding.id)}
                                className="h-8 rounded-lg px-2 text-muted-foreground hover:border-destructive/40 hover:text-destructive"
                              >
                                <Trash2 className="size-3.5" aria-hidden="true" />
                              </Button>
                            ))}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          {/* Cursor Pagination */}
          {(previousCursor || nextCursor) && (
            <div className="flex items-center justify-between border-t border-white/[0.07] px-4 py-3">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!previousCursor}
                onClick={() => updateFilters({ ...filters, cursor: previousCursor }, false)}
                className="h-8 rounded-lg text-xs"
              >
                <ChevronLeft className="size-3.5" aria-hidden="true" />
                Previous
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!nextCursor}
                onClick={() => updateFilters({ ...filters, cursor: nextCursor }, false)}
                className="h-8 rounded-lg text-xs"
              >
                Next
                <ChevronRight className="size-3.5" aria-hidden="true" />
              </Button>
            </div>
          )}
        </div>
      )}

      <ClientShareDialog
        orgId={organization.id}
        projectId={project.id}
        projectName={project.name}
        open={shareOpen}
        onClose={() => setShareOpen(false)}
      />

      <FindingFormModal
        orgId={organization.id}
        projectId={project.id}
        members={members}
        finding={editingFinding}
        open={modalOpen}
        onClose={() => {
          setModalOpen(false)
          setEditingFinding(null)
        }}
      />
    </div>
  )
}
