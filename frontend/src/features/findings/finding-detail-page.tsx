import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import {
  ArrowLeft,
  Code2,
  Download,
  FileText,
  LoaderCircle,
  MessageSquare,
  Paperclip,
  Pencil,
  Trash2,
  Upload,
} from 'lucide-react'
import { type DragEvent, useRef, useState } from 'react'
import { ApiError } from '@/api/client'
import { SpotlightCard } from '@/components/effects/spotlight-card'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { MarkdownEditor, SafeMarkdown } from '@/components/ui/safe-markdown'
import { Select } from '@/components/ui/select'
import { SubmitButton } from '@/components/ui/submit-button'
import { Textarea } from '@/components/ui/textarea'
import { meQueryOptions } from '@/features/auth/api'
import { FormAlert } from '@/features/auth/form-alert'
import { type Organization, orgMembersQueryOptions } from '@/features/organizations/api'
import { type Project, projectQueryKey, projectsQueryKey } from '@/features/projects/api'
import { cn } from '@/lib/utils'
import {
  createComment,
  createSnippetEvidence,
  deleteComment,
  deleteEvidence,
  deleteFinding,
  type Finding,
  findingCommentsQueryKey,
  findingCommentsQueryOptions,
  findingDetailQueryKey,
  findingEvidenceQueryKey,
  findingEvidenceQueryOptions,
  type FindingSeverity,
  type FindingStatus,
  findingsQueryKey,
  updateComment,
  updateFinding,
  uploadFileEvidence,
} from './api'
import {
  CATEGORY_LABELS,
  SEVERITY_META,
  SOURCE_LABELS,
  STATUS_LABELS,
} from './constants'
import { FindingFormModal } from './finding-form-modal'

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function formatDateTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

function initialsFor(name: string, email: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length >= 2) {
    return `${parts[0]?.[0] ?? ''}${parts[parts.length - 1]?.[0] ?? ''}`.toUpperCase()
  }
  return (parts[0]?.slice(0, 2) || email.slice(0, 2)).toUpperCase()
}

export function FindingDetailPage({
  organization,
  project,
  finding,
}: {
  organization: Organization
  project: Project
  finding: Finding
}) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { data: currentUser } = useQuery(meQueryOptions)
  const membersQuery = useQuery(orgMembersQueryOptions(organization.id))
  const commentsQuery = useQuery(
    findingCommentsQueryOptions(organization.id, project.id, finding.id),
  )
  const evidenceQuery = useQuery(
    findingEvidenceQueryOptions(organization.id, project.id, finding.id),
  )

  const isOwner = organization.role === 'owner'
  const detailKey = findingDetailQueryKey(organization.id, project.id, finding.id)

  const [editModalOpen, setEditModalOpen] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [topError, setTopError] = useState<string | undefined>()

  // Evidence state
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const [showSnippetForm, setShowSnippetForm] = useState(false)
  const [snippetTitle, setSnippetTitle] = useState('')
  const [snippetBody, setSnippetBody] = useState('')
  const [evidenceError, setEvidenceError] = useState<string | undefined>()

  // Comments state
  const [newComment, setNewComment] = useState('')
  const [editingCommentId, setEditingCommentId] = useState<number | null>(null)
  const [editingCommentBody, setEditingCommentBody] = useState('')
  const [commentError, setCommentError] = useState<string | undefined>()

  // Optimistic status update
  const statusMutation = useMutation({
    mutationFn: (status: FindingStatus) =>
      updateFinding(organization.id, project.id, finding.id, { status }),
    onMutate: async (status) => {
      setTopError(undefined)
      await queryClient.cancelQueries({ queryKey: detailKey })
      const previous = queryClient.getQueryData<Finding>(detailKey)
      if (previous) {
        queryClient.setQueryData<Finding>(detailKey, { ...previous, status })
      }
      return { previous }
    },
    onError: (error, _status, context) => {
      if (context?.previous) queryClient.setQueryData(detailKey, context.previous)
      setTopError(
        error instanceof ApiError
          ? (error.fieldErrors.status ?? error.formError ?? 'Could not transition status.')
          : 'Could not reach the server.',
      )
    },
    onSettled: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: detailKey }),
        queryClient.invalidateQueries({ queryKey: findingsQueryKey(organization.id, project.id) }),
      ])
    },
  })

  const assigneeMutation = useMutation({
    mutationFn: (assigneeId: number | null) =>
      updateFinding(organization.id, project.id, finding.id, { assignee_id: assigneeId }),
    onSuccess: async () => {
      setTopError(undefined)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: detailKey }),
        queryClient.invalidateQueries({ queryKey: findingsQueryKey(organization.id, project.id) }),
      ])
    },
    onError: (error) => {
      setTopError(
        error instanceof ApiError
          ? (error.fieldErrors.assignee_id ?? error.formError ?? 'Could not update assignee.')
          : 'Could not reach the server.',
      )
    },
  })

  const deleteFindingMutation = useMutation({
    mutationFn: () => deleteFinding(organization.id, project.id, finding.id),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: findingsQueryKey(organization.id, project.id) }),
        queryClient.invalidateQueries({ queryKey: projectQueryKey(organization.id, project.id) }),
        queryClient.invalidateQueries({ queryKey: projectsQueryKey(organization.id) }),
      ])
      void navigate({
        to: '/orgs/$orgId/projects/$projectId/findings',
        params: { orgId: String(organization.id), projectId: String(project.id) },
        replace: true,
      })
    },
    onError: (error) => {
      setTopError(
        error instanceof ApiError
          ? (error.formError ?? 'Could not delete finding.')
          : 'Could not reach the server.',
      )
    },
  })

  const uploadFileMutation = useMutation({
    mutationFn: (file: File) => uploadFileEvidence(organization.id, project.id, finding.id, { file }),
    onSuccess: async () => {
      setEvidenceError(undefined)
      if (fileInputRef.current) fileInputRef.current.value = ''
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: findingEvidenceQueryKey(organization.id, project.id, finding.id),
        }),
        queryClient.invalidateQueries({ queryKey: detailKey }),
        queryClient.invalidateQueries({ queryKey: findingsQueryKey(organization.id, project.id) }),
      ])
    },
    onError: (error) => {
      if (fileInputRef.current) fileInputRef.current.value = ''
      setEvidenceError(
        error instanceof ApiError
          ? (error.fieldErrors.file ?? error.formError ?? 'Could not upload evidence file.')
          : 'Could not reach the server.',
      )
    },
  })

  const createSnippetMutation = useMutation({
    mutationFn: () =>
      createSnippetEvidence(organization.id, project.id, finding.id, {
        title: snippetTitle.trim(),
        snippet: snippetBody,
      }),
    onSuccess: async () => {
      setSnippetTitle('')
      setSnippetBody('')
      setShowSnippetForm(false)
      setEvidenceError(undefined)
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: findingEvidenceQueryKey(organization.id, project.id, finding.id),
        }),
        queryClient.invalidateQueries({ queryKey: detailKey }),
        queryClient.invalidateQueries({ queryKey: findingsQueryKey(organization.id, project.id) }),
      ])
    },
    onError: (error) => {
      setEvidenceError(
        error instanceof ApiError
          ? (error.fieldErrors.title ??
              error.fieldErrors.snippet ??
              error.formError ??
              'Could not save snippet.')
          : 'Could not reach the server.',
      )
    },
  })

  const deleteEvidenceMutation = useMutation({
    mutationFn: (evidenceId: number) =>
      deleteEvidence(organization.id, project.id, finding.id, evidenceId),
    onSuccess: async () => {
      setEvidenceError(undefined)
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: findingEvidenceQueryKey(organization.id, project.id, finding.id),
        }),
        queryClient.invalidateQueries({ queryKey: detailKey }),
      ])
    },
    onError: (error) => {
      setEvidenceError(
        error instanceof ApiError
          ? (error.formError ?? 'Could not delete evidence.')
          : 'Could not reach the server.',
      )
    },
  })

  const createCommentMutation = useMutation({
    mutationFn: (body: string) => createComment(organization.id, project.id, finding.id, body),
    onSuccess: async () => {
      setNewComment('')
      setCommentError(undefined)
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: findingCommentsQueryKey(organization.id, project.id, finding.id),
        }),
        queryClient.invalidateQueries({ queryKey: detailKey }),
        queryClient.invalidateQueries({ queryKey: findingsQueryKey(organization.id, project.id) }),
      ])
    },
    onError: (error) => {
      setCommentError(
        error instanceof ApiError
          ? (error.fieldErrors.body ?? error.formError ?? 'Could not post comment.')
          : 'Could not reach the server.',
      )
    },
  })

  const updateCommentMutation = useMutation({
    mutationFn: ({ commentId, body }: { commentId: number; body: string }) =>
      updateComment(organization.id, project.id, finding.id, commentId, body),
    onSuccess: async () => {
      setEditingCommentId(null)
      setEditingCommentBody('')
      setCommentError(undefined)
      await queryClient.invalidateQueries({
        queryKey: findingCommentsQueryKey(organization.id, project.id, finding.id),
      })
    },
    onError: (error) => {
      setCommentError(
        error instanceof ApiError
          ? (error.fieldErrors.body ?? error.formError ?? 'Could not update comment.')
          : 'Could not reach the server.',
      )
    },
  })

  const deleteCommentMutation = useMutation({
    mutationFn: (commentId: number) =>
      deleteComment(organization.id, project.id, finding.id, commentId),
    onSuccess: async () => {
      setCommentError(undefined)
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: findingCommentsQueryKey(organization.id, project.id, finding.id),
        }),
        queryClient.invalidateQueries({ queryKey: detailKey }),
      ])
    },
    onError: (error) => {
      setCommentError(
        error instanceof ApiError
          ? (error.formError ?? 'Could not delete comment.')
          : 'Could not reach the server.',
      )
    },
  })

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setDragging(false)
    const dropped = event.dataTransfer.files[0]
    if (dropped) {
      setEvidenceError(undefined)
      uploadFileMutation.mutate(dropped)
    }
  }

  const sev: FindingSeverity = finding.severity ?? 'medium'
  const currentStatus: FindingStatus = finding.status ?? 'open'
  const sevMeta = SEVERITY_META[sev]
  const statusChoices: FindingStatus[] = [currentStatus, ...finding.allowed_transitions]
  const members = membersQuery.data ?? []
  const comments = commentsQuery.data ?? []
  const evidenceItems = evidenceQuery.data ?? []

  return (
    <div className="space-y-7">
      {/* Breadcrumb & Header */}
      <div className="space-y-3">
        <Link
          to="/orgs/$orgId/projects/$projectId/findings"
          params={{ orgId: String(organization.id), projectId: String(project.id) }}
          className="inline-flex items-center gap-1.5 font-mono text-xs text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          <span>Back to {project.name} findings</span>
        </Link>

        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full border px-3 py-0.5 font-mono text-xs font-medium',
                  sevMeta.badgeClass,
                )}
              >
                <span className={cn('size-1.5 rounded-full', sevMeta.dotClass)} />
                {sevMeta.label}
              </span>

              {finding.cvss_score !== null && (
                <span className="rounded-full border border-white/[0.1] bg-white/[0.05] px-2.5 py-0.5 font-mono text-xs font-semibold text-foreground">
                  CVSS {finding.cvss_score.toFixed(1)}
                </span>
              )}

              <span className="rounded-full border border-white/[0.08] bg-white/[0.03] px-2.5 py-0.5 font-mono text-xs text-muted-foreground">
                {CATEGORY_LABELS[finding.category ?? 'other']}
              </span>

              <span className="rounded-full border border-white/[0.08] bg-white/[0.03] px-2.5 py-0.5 font-mono text-xs text-muted-foreground">
                {SOURCE_LABELS[finding.source]}
              </span>
            </div>

            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{finding.title}</h1>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs text-muted-foreground">
              {finding.affected_component && (
                <span className="rounded bg-white/[0.05] px-2 py-0.5 text-foreground/90">
                  {finding.affected_component}
                </span>
              )}
              {finding.cvss_vector && <span>{finding.cvss_vector}</span>}
              <span>Recorded {formatDateTime(finding.created_at)}</span>
            </div>
          </div>

          {/* Triage & Action controls */}
          <div className="flex flex-wrap items-center gap-2">
            <Select
              aria-label="Finding status"
              value={currentStatus}
              disabled={statusMutation.isPending}
              onChange={(event) => statusMutation.mutate(event.target.value as FindingStatus)}
              className="h-9 w-36 rounded-xl text-xs"
            >
              {statusChoices.map((st) => (
                <option key={st} value={st}>
                  {STATUS_LABELS[st]}
                </option>
              ))}
            </Select>

            <Select
              aria-label="Finding assignee"
              value={finding.assignee_id ? String(finding.assignee_id) : ''}
              disabled={assigneeMutation.isPending}
              onChange={(event) =>
                assigneeMutation.mutate(
                  event.target.value ? Number.parseInt(event.target.value, 10) : null,
                )
              }
              className="h-9 w-40 rounded-xl text-xs"
            >
              <option value="">Unassigned</option>
              {members.map((member) => (
                <option key={member.user_id} value={String(member.user_id)}>
                  {member.full_name}
                </option>
              ))}
            </Select>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setEditModalOpen(true)}
              className="h-9 rounded-xl px-3"
            >
              <Pencil className="size-3.5" aria-hidden="true" />
              <span>Edit</span>
            </Button>

            {isOwner &&
              (!confirmDelete ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label="Delete finding"
                  onClick={() => setConfirmDelete(true)}
                  className="h-9 rounded-xl px-2.5 text-muted-foreground hover:border-destructive/40 hover:text-destructive"
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                </Button>
              ) : (
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setConfirmDelete(false)}
                    className="h-9 rounded-xl text-xs"
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    disabled={deleteFindingMutation.isPending}
                    onClick={() => deleteFindingMutation.mutate()}
                    className="h-9 rounded-xl px-3 text-xs"
                  >
                    Confirm delete
                  </Button>
                </div>
              ))}
          </div>
        </div>
      </div>

      <FormAlert message={topError} />

      {/* Description & Recommendation (Sanitized Markdown) */}
      <div className="grid gap-6 lg:grid-cols-2">
        <SpotlightCard className="space-y-3 p-6">
          <h2 className="font-mono text-xs font-medium uppercase tracking-[0.16em] text-aurora-3">
            Technical description &amp; impact
          </h2>
          <SafeMarkdown
            content={finding.description}
            emptyText="No technical description added yet."
          />
        </SpotlightCard>

        <SpotlightCard className="space-y-3 p-6">
          <h2 className="font-mono text-xs font-medium uppercase tracking-[0.16em] text-success">
            Remediation guidance
          </h2>
          <SafeMarkdown
            content={finding.recommendation}
            emptyText="No remediation guidance added yet."
          />
        </SpotlightCard>
      </div>

      {/* Evidence Attachments & Snippets */}
      <section aria-labelledby="evidence-heading" className="glass space-y-5 rounded-2xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex size-9 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.04] text-aurora-3">
              <Paperclip className="size-4" aria-hidden="true" />
            </span>
            <div>
              <h2 id="evidence-heading" className="text-base font-semibold tracking-tight">
                Evidence ({evidenceItems.length})
              </h2>
              <p className="text-xs text-muted-foreground">
                Verified attachments (magic-byte checked, served as download-only) and HTTP/code
                snippets.
              </p>
            </div>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShowSnippetForm((open) => !open)}
            className="h-9 rounded-xl text-xs"
          >
            <Code2 className="size-3.5" aria-hidden="true" />
            <span>{showSnippetForm ? 'Close snippet form' : 'Add text snippet'}</span>
          </Button>
        </div>

        <FormAlert message={evidenceError} />

        {/* Drag & drop file upload */}
        <div
          onDragOver={(event) => {
            event.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          className={cn(
            'flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-4 py-6 text-center transition-colors',
            dragging
              ? 'border-aurora-3 bg-aurora-3/10'
              : 'border-white/[0.14] bg-white/[0.015] hover:border-white/25',
          )}
        >
          <input
            ref={fileInputRef}
            type="file"
            aria-label="Upload evidence file"
            className="sr-only"
            onChange={(event) => {
              const selected = event.target.files?.[0]
              if (selected) {
                setEvidenceError(undefined)
                uploadFileMutation.mutate(selected)
              }
            }}
          />
          <Upload className="size-5 text-aurora-3" aria-hidden="true" />
          <div className="text-xs text-muted-foreground">
            Drag &amp; drop a file here, or{' '}
            <button
              type="button"
              disabled={uploadFileMutation.isPending}
              onClick={() => fileInputRef.current?.click()}
              className="font-medium text-aurora-3 underline underline-offset-4 hover:text-foreground"
            >
              browse from computer
            </button>
          </div>
          <p className="font-mono text-[11px] text-muted-foreground/75">
            PNG, JPEG, GIF, WebP, PDF, JSON, UTF-8 TXT · max 10 MB · HTML &amp; SVG blocked
          </p>

          {uploadFileMutation.isPending && (
            <div
              role="progressbar"
              aria-label="Uploading evidence"
              className="mt-2 h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-white/10"
            >
              <div className="h-full w-2/3 animate-pulse rounded-full bg-[linear-gradient(90deg,var(--aurora-1),var(--aurora-3))]" />
            </div>
          )}
        </div>

        {/* Snippet evidence form */}
        {showSnippetForm && (
          <form
            noValidate
            className="grid gap-3 rounded-xl border border-white/[0.08] bg-white/[0.02] p-4"
            onSubmit={(event) => {
              event.preventDefault()
              if (!snippetTitle.trim() || !snippetBody.trim()) {
                setEvidenceError('Provide both a title and snippet content.')
                return
              }
              setEvidenceError(undefined)
              createSnippetMutation.mutate()
            }}
          >
            <Field label="Snippet title">
              {(props) => (
                <Input
                  {...props}
                  value={snippetTitle}
                  onChange={(event) => setSnippetTitle(event.target.value)}
                  placeholder="HTTP request / response proof"
                />
              )}
            </Field>
            <Field label="Snippet content">
              {(props) => (
                <Textarea
                  {...props}
                  value={snippetBody}
                  onChange={(event) => setSnippetBody(event.target.value)}
                  placeholder={'GET /api/v2/settlements HTTP/1.1\nHost: api.example.com'}
                  className="min-h-28 font-mono text-xs"
                />
              )}
            </Field>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowSnippetForm(false)}
                className="rounded-xl"
              >
                Cancel
              </Button>
              <SubmitButton
                pending={createSnippetMutation.isPending}
                pendingLabel="Saving…"
                className="h-9 w-auto px-4 text-xs"
              >
                Save snippet
              </SubmitButton>
            </div>
          </form>
        )}

        {/* Evidence list */}
        <div className="space-y-3">
          {evidenceQuery.isPending && (
            <div className="flex items-center gap-2 py-4 text-xs text-muted-foreground">
              <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
              Loading evidence…
            </div>
          )}

          {evidenceItems.map((item) => {
            const canDelete = isOwner || item.uploaded_by_id === currentUser?.id

            return (
              <div
                key={item.id}
                className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2.5">
                    {item.kind === 'file' ? (
                      <FileText className="size-4 shrink-0 text-aurora-3" aria-hidden="true" />
                    ) : (
                      <Code2 className="size-4 shrink-0 text-aurora-1" aria-hidden="true" />
                    )}
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{item.title}</p>
                      <p className="truncate font-mono text-[11px] text-muted-foreground">
                        {item.kind === 'file'
                          ? `${item.original_filename} · ${item.content_type} · ${formatBytes(item.file_size)}`
                          : 'Snippet'}{' '}
                        · {item.uploaded_by_name ?? 'Unknown'} · {formatDateTime(item.created_at)}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {item.kind === 'file' && item.download_url && (
                      <a
                        href={item.download_url}
                        download={item.original_filename || true}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 text-xs font-medium text-foreground transition-colors hover:border-aurora-3/40 hover:text-aurora-3"
                      >
                        <Download className="size-3.5" aria-hidden="true" />
                        <span>Download</span>
                      </a>
                    )}
                    {canDelete && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={`Delete evidence ${item.title}`}
                        disabled={deleteEvidenceMutation.isPending}
                        onClick={() => deleteEvidenceMutation.mutate(item.id)}
                        className="h-8 rounded-lg px-2 text-muted-foreground hover:border-destructive/40 hover:text-destructive"
                      >
                        <Trash2 className="size-3.5" aria-hidden="true" />
                      </Button>
                    )}
                  </div>
                </div>

                {item.kind === 'snippet' && item.snippet && (
                  <pre className="mt-3 overflow-x-auto rounded-xl border border-white/[0.07] bg-black/40 p-3.5 font-mono text-xs leading-relaxed text-foreground/90">
                    <code>{item.snippet}</code>
                  </pre>
                )}
              </div>
            )
          })}
        </div>
      </section>

      {/* Discussion Comments */}
      <section aria-labelledby="comments-heading" className="glass space-y-5 rounded-2xl p-6">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex size-9 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.04] text-aurora-1">
            <MessageSquare className="size-4" aria-hidden="true" />
          </span>
          <div>
            <h2 id="comments-heading" className="text-base font-semibold tracking-tight">
              Discussion ({comments.length})
            </h2>
            <p className="text-xs text-muted-foreground">
              Sanitized Markdown notes for triage, retesting, and client handoff.
            </p>
          </div>
        </div>

        <FormAlert message={commentError} />

        <div className="space-y-4">
          {commentsQuery.isPending && (
            <div className="flex items-center gap-2 py-4 text-xs text-muted-foreground">
              <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
              Loading comments…
            </div>
          )}

          {comments.map((comment) => {
            const isAuthor = currentUser?.id === comment.author_id
            const canDelete = isAuthor || isOwner
            const isEditingThis = editingCommentId === comment.id

            return (
              <article
                key={comment.id}
                className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-4"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span
                      aria-hidden="true"
                      className="flex size-7 items-center justify-center rounded-full border border-white/[0.1] bg-white/[0.05] font-mono text-[11px] font-semibold"
                    >
                      {initialsFor(comment.author_name, comment.author_email)}
                    </span>
                    <div>
                      <span className="text-xs font-medium text-foreground">
                        {comment.author_name}
                      </span>
                      <span className="ml-2 font-mono text-[11px] text-muted-foreground">
                        {formatDateTime(comment.created_at)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {isAuthor && !isEditingThis && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={`Edit comment by ${comment.author_name}`}
                        onClick={() => {
                          setEditingCommentId(comment.id)
                          setEditingCommentBody(comment.body)
                        }}
                        className="h-7 rounded-lg px-2 text-xs"
                      >
                        Edit
                      </Button>
                    )}
                    {canDelete && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={`Delete comment by ${comment.author_name}`}
                        disabled={deleteCommentMutation.isPending}
                        onClick={() => deleteCommentMutation.mutate(comment.id)}
                        className="h-7 rounded-lg px-2 text-muted-foreground hover:border-destructive/40 hover:text-destructive"
                      >
                        <Trash2 className="size-3" aria-hidden="true" />
                      </Button>
                    )}
                  </div>
                </div>

                {isEditingThis ? (
                  <div className="mt-3 space-y-2.5">
                    <MarkdownEditor
                      id={`edit-comment-${comment.id}`}
                      value={editingCommentBody}
                      onChange={setEditingCommentBody}
                      minHeightClass="min-h-20"
                    />
                    <div className="flex justify-end gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setEditingCommentId(null)}
                        className="rounded-lg text-xs"
                      >
                        Cancel
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        disabled={updateCommentMutation.isPending || !editingCommentBody.trim()}
                        onClick={() =>
                          updateCommentMutation.mutate({
                            commentId: comment.id,
                            body: editingCommentBody,
                          })
                        }
                        className="rounded-lg text-xs"
                      >
                        Save comment
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="mt-3">
                    <SafeMarkdown content={comment.body} />
                  </div>
                )}
              </article>
            )
          })}
        </div>

        {/* New comment composer */}
        <form
          noValidate
          className="space-y-3 border-t border-white/[0.07] pt-4"
          onSubmit={(event) => {
            event.preventDefault()
            if (!newComment.trim()) return
            setCommentError(undefined)
            createCommentMutation.mutate(newComment)
          }}
        >
          <Field label="Add comment (Markdown)">
            {(props) => (
              <MarkdownEditor
                id={props.id}
                value={newComment}
                onChange={setNewComment}
                placeholder="Share reproduction details, PR links, or verification results…"
                minHeightClass="min-h-24"
              />
            )}
          </Field>

          <div className="flex justify-end">
            <SubmitButton
              pending={createCommentMutation.isPending}
              pendingLabel="Posting…"
              className="h-10 w-auto px-5 text-sm"
            >
              Post comment
            </SubmitButton>
          </div>
        </form>
      </section>

      <FindingFormModal
        orgId={organization.id}
        projectId={project.id}
        members={members}
        finding={finding}
        open={editModalOpen}
        onClose={() => setEditModalOpen(false)}
      />
    </div>
  )
}
