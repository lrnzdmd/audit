import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  FileJson,
  LoaderCircle,
  Trash2,
  Upload,
} from 'lucide-react'
import { type DragEvent, useEffect, useRef, useState } from 'react'
import { ApiError } from '@/api/client'
import { SpotlightCard } from '@/components/effects/spotlight-card'
import { Button } from '@/components/ui/button'
import { FormAlert } from '@/features/auth/form-alert'
import { findingsQueryKey } from '@/features/findings/api'
import type { Organization } from '@/features/organizations/api'
import { type Project, projectQueryKey, projectsQueryKey } from '@/features/projects/api'
import { ProjectNav } from '@/features/projects/project-nav'
import { cn } from '@/lib/utils'
import {
  deleteScanImport,
  type ScanImport,
  type ScanImportStatus,
  type ScanImportTool,
  scanImportsQueryKey,
  scanImportsQueryOptions,
  uploadScanImport,
} from './api'

const TOOLS: Array<{
  id: ScanImportTool
  name: string
  ecosystem: string
  commandHint: string
}> = [
  {
    id: 'pip_audit',
    name: 'pip-audit',
    ecosystem: 'Python / PyPI dependencies',
    commandHint: 'pip-audit -f json -o pip-audit.json',
  },
  {
    id: 'npm_audit',
    name: 'npm audit',
    ecosystem: 'Node.js / npm dependencies (v6 & v7+)',
    commandHint: 'npm audit --json > npm-audit.json',
  },
  {
    id: 'bandit',
    name: 'Bandit',
    ecosystem: 'Python static analysis (SAST)',
    commandHint: 'bandit -r . -f json -o bandit.json',
  },
  {
    id: 'semgrep',
    name: 'Semgrep',
    ecosystem: 'Multi-language SAST rules',
    commandHint: 'semgrep --json --output semgrep.json',
  },
  {
    id: 'nuclei',
    name: 'nuclei',
    ecosystem: 'DAST templates (JSON or JSONL)',
    commandHint: 'nuclei -jsonl -o nuclei.jsonl',
  },
]

const STATUS_STYLE: Record<
  ScanImportStatus,
  { label: string; badgeClass: string }
> = {
  pending: {
    label: 'Queued',
    badgeClass: 'border-white/[0.14] bg-white/[0.05] text-muted-foreground',
  },
  running: {
    label: 'Running',
    badgeClass: 'border-aurora-3/40 bg-aurora-3/12 text-aurora-3',
  },
  done: {
    label: 'Completed',
    badgeClass: 'border-success/35 bg-success/12 text-success',
  },
  failed: {
    label: 'Failed',
    badgeClass: 'border-destructive/40 bg-destructive/12 text-destructive',
  },
}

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
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(date)
}

export function ImportsPage({
  organization,
  project,
}: {
  organization: Organization
  project: Project
}) {
  const queryClient = useQueryClient()
  const isOwner = organization.role === 'owner'

  const [selectedTool, setSelectedTool] = useState<ScanImportTool>('pip_audit')
  const [dragging, setDragging] = useState(false)
  const [uploadError, setUploadError] = useState<string | undefined>()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const seenDoneIdsRef = useRef<Set<number> | null>(null)

  const importsQuery = useQuery(scanImportsQueryOptions(organization.id, project.id))
  const imports = importsQuery.data ?? []

  // Whenever a background job transitions into `done`, refresh project counts & findings.
  useEffect(() => {
    if (!importsQuery.data) return
    const currentDoneIds = new Set(
      importsQuery.data.filter((job) => job.status === 'done').map((job) => job.id),
    )
    if (seenDoneIdsRef.current === null) {
      seenDoneIdsRef.current = currentDoneIds
      return
    }
    let newlyCompleted = false
    for (const id of currentDoneIds) {
      if (!seenDoneIdsRef.current.has(id)) {
        newlyCompleted = true
        break
      }
    }
    seenDoneIdsRef.current = currentDoneIds
    if (newlyCompleted) {
      void Promise.all([
        queryClient.invalidateQueries({
          queryKey: findingsQueryKey(organization.id, project.id),
        }),
        queryClient.invalidateQueries({
          queryKey: projectQueryKey(organization.id, project.id),
        }),
        queryClient.invalidateQueries({ queryKey: projectsQueryKey(organization.id) }),
      ])
    }
  }, [importsQuery.data, organization.id, project.id, queryClient])

  const uploadMutation = useMutation({
    mutationFn: (file: File) =>
      uploadScanImport(organization.id, project.id, { tool: selectedTool, file }),
    onSuccess: async (createdJob) => {
      setUploadError(undefined)
      if (fileInputRef.current) fileInputRef.current.value = ''
      await queryClient.invalidateQueries({
        queryKey: scanImportsQueryKey(organization.id, project.id),
      })
      if (createdJob.status === 'done') {
        await Promise.all([
          queryClient.invalidateQueries({
            queryKey: findingsQueryKey(organization.id, project.id),
          }),
          queryClient.invalidateQueries({
            queryKey: projectQueryKey(organization.id, project.id),
          }),
          queryClient.invalidateQueries({ queryKey: projectsQueryKey(organization.id) }),
        ])
      }
    },
    onError: (error) => {
      if (fileInputRef.current) fileInputRef.current.value = ''
      setUploadError(
        error instanceof ApiError
          ? (error.fieldErrors.file ??
              error.fieldErrors.tool ??
              error.formError ??
              'Could not upload scan report.')
          : 'Could not reach the server.',
      )
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (importId: number) => deleteScanImport(organization.id, project.id, importId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: scanImportsQueryKey(organization.id, project.id),
      })
    },
    onError: (error) => {
      setUploadError(
        error instanceof ApiError
          ? (error.formError ?? 'Could not delete import record.')
          : 'Could not reach the server.',
      )
    },
  })

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setDragging(false)
    const file = event.dataTransfer.files[0]
    if (file) {
      setUploadError(undefined)
      uploadMutation.mutate(file)
    }
  }

  const activeToolMeta = TOOLS.find((t) => t.id === selectedTool) ?? TOOLS[0]!

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <Link
          to="/orgs/$orgId/projects"
          params={{ orgId: String(organization.id) }}
          className="inline-flex items-center gap-1.5 font-mono text-xs text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          <span>Back to projects</span>
        </Link>

        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{project.name}</h1>
            <span className="rounded-full border border-white/[0.1] bg-white/[0.04] px-2.5 py-0.5 font-mono text-xs text-muted-foreground">
              {project.client_name}
            </span>
          </div>
          <p className="text-sm text-muted-foreground">
            Background Celery scanner ingestion with SHA-256 fingerprinting, deduplication, and
            disappeared-finding tracking.
          </p>
        </div>

        <ProjectNav
          orgId={organization.id}
          projectId={project.id}
          active="imports"
          findingCount={project.finding_counts.total}
        />
      </div>

      {/* Tool Selector + Dropzone */}
      <SpotlightCard className="space-y-5 p-6">
        <div className="space-y-1">
          <h2 className="text-base font-semibold tracking-tight">Import scanner output</h2>
          <p className="text-xs text-muted-foreground">
            Re-importing an updated scan bumps <code className="font-mono">last_seen</code> on
            known fingerprints instead of duplicating findings, and flags disappeared issues as
            potential fixes.
          </p>
        </div>

        <div
          role="radiogroup"
          aria-label="Scanner tool"
          className="grid gap-3 sm:grid-cols-2"
        >
          {TOOLS.map((tool) => {
            const selected = tool.id === selectedTool
            return (
              <button
                key={tool.id}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => setSelectedTool(tool.id)}
                className={cn(
                  'flex flex-col items-start gap-1.5 rounded-xl border p-4 text-left transition-colors',
                  selected
                    ? 'border-aurora-1/60 bg-aurora-1/12'
                    : 'border-white/[0.08] bg-white/[0.02] hover:border-white/20',
                )}
              >
                <div className="flex w-full items-center justify-between">
                  <span className="font-mono text-sm font-semibold text-foreground">
                    {tool.name}
                  </span>
                  <span className="text-[11px] text-muted-foreground">{tool.ecosystem}</span>
                </div>
                <code className="rounded bg-black/35 px-2 py-0.5 font-mono text-[11px] text-aurora-3">
                  {tool.commandHint}
                </code>
              </button>
            )
          })}
        </div>

        <FormAlert message={uploadError} />

        <div
          onDragOver={(event) => {
            event.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          className={cn(
            'flex flex-col items-center justify-center gap-2.5 rounded-xl border border-dashed px-5 py-8 text-center transition-colors',
            dragging
              ? 'border-aurora-3 bg-aurora-3/10'
              : 'border-white/[0.14] bg-white/[0.015] hover:border-white/25',
          )}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,.jsonl,application/json,application/x-ndjson"
            aria-label="Upload scanner JSON or JSONL report"
            className="sr-only"
            onChange={(event) => {
              const selected = event.target.files?.[0]
              if (selected) {
                setUploadError(undefined)
                uploadMutation.mutate(selected)
              }
            }}
          />
          <Upload className="size-5 text-aurora-3" aria-hidden="true" />
          <div className="text-sm text-muted-foreground">
            Drop a <span className="font-mono text-foreground">{activeToolMeta.name}</span> JSON
            or JSONL report here, or{' '}
            <button
              type="button"
              disabled={uploadMutation.isPending}
              onClick={() => fileInputRef.current?.click()}
              className="font-medium text-aurora-3 underline underline-offset-4 hover:text-foreground"
            >
              choose file
            </button>
          </div>
          <p className="font-mono text-[11px] text-muted-foreground/75">
            UTF-8 JSON / JSONL · max 5 MB · max nesting depth 32 · processed asynchronously via
            Celery
          </p>
        </div>
      </SpotlightCard>

      {/* Import Jobs History & Live Progress */}
      <section aria-labelledby="import-history-heading" className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 id="import-history-heading" className="text-sm font-medium text-muted-foreground">
            Import jobs ({imports.length})
          </h2>
          {imports.some((job) => job.status === 'pending' || job.status === 'running') && (
            <span className="inline-flex items-center gap-1.5 font-mono text-xs text-aurora-3">
              <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" />
              Polling live progress…
            </span>
          )}
        </div>

        {importsQuery.isPending && (
          <div className="glass flex items-center justify-center gap-2 rounded-2xl py-12 text-sm text-muted-foreground">
            <LoaderCircle className="size-4 animate-spin text-aurora-3" aria-hidden="true" />
            Loading import jobs…
          </div>
        )}

        {!importsQuery.isPending && imports.length === 0 && (
          <div className="glass flex flex-col items-center justify-center gap-2 rounded-2xl px-6 py-12 text-center">
            <FileJson className="size-6 text-muted-foreground" aria-hidden="true" />
            <p className="text-sm font-medium">No scanner reports imported yet</p>
            <p className="max-w-md text-xs text-muted-foreground">
              Upload a <code className="font-mono">pip-audit</code>,{' '}
              <code className="font-mono">npm audit</code>, <code className="font-mono">Bandit</code>,{' '}
              <code className="font-mono">Semgrep</code>, or <code className="font-mono">nuclei</code>{' '}
              report above to populate findings automatically.
            </p>
          </div>
        )}

        <div className="space-y-3">
          {imports.map((job) => (
            <ImportJobCard
              key={job.id}
              orgId={organization.id}
              projectId={project.id}
              job={job}
              canDelete={isOwner}
              onDelete={() => deleteMutation.mutate(job.id)}
              deleting={deleteMutation.isPending}
            />
          ))}
        </div>
      </section>
    </div>
  )
}

function ImportJobCard({
  orgId,
  projectId,
  job,
  canDelete,
  onDelete,
  deleting,
}: {
  orgId: number
  projectId: number
  job: ScanImport
  canDelete: boolean
  onDelete: () => void
  deleting: boolean
}) {
  const statusInfo = STATUS_STYLE[job.status]
  const isActive = job.status === 'pending' || job.status === 'running'
  const toolLabel =
    TOOLS.find((tool) => tool.id === job.tool)?.name ?? job.tool

  return (
    <article className="glass space-y-3.5 rounded-2xl p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-md border border-white/[0.1] bg-white/[0.05] px-2 py-0.5 font-mono text-xs font-semibold">
              {toolLabel}
            </span>
            <span className="truncate text-sm font-medium text-foreground">
              {job.original_filename}
            </span>
            <span className="font-mono text-xs text-muted-foreground">
              ({formatBytes(job.file_size)})
            </span>
          </div>
          <p className="font-mono text-[11px] text-muted-foreground">
            Job #{job.id} · {job.uploaded_by_name ?? 'Unknown'} · {formatDateTime(job.created_at)}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-xs',
              statusInfo.badgeClass,
            )}
          >
            {job.status === 'running' && (
              <LoaderCircle className="size-3 animate-spin" aria-hidden="true" />
            )}
            {job.status === 'pending' && <Clock className="size-3" aria-hidden="true" />}
            {job.status === 'done' && <CheckCircle2 className="size-3" aria-hidden="true" />}
            {job.status === 'failed' && <AlertCircle className="size-3" aria-hidden="true" />}
            {statusInfo.label}
          </span>

          {canDelete && !isActive && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label={`Delete import #${job.id}`}
              disabled={deleting}
              onClick={onDelete}
              className="h-8 rounded-lg px-2 text-muted-foreground hover:border-destructive/40 hover:text-destructive"
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
            </Button>
          )}
        </div>
      </div>

      {/* Progress bar */}
      {(isActive || job.status === 'done') && (
        <div className="space-y-1">
          <div className="flex justify-between font-mono text-[11px] text-muted-foreground">
            <span>{isActive ? 'Processing findings…' : 'Reconciliation complete'}</span>
            <span>{job.progress}%</span>
          </div>
          <div
            role="progressbar"
            aria-valuenow={job.progress}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={`Import #${job.id} progress`}
            className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]"
          >
            <div
              style={{ width: `${Math.max(isActive ? 8 : 0, job.progress)}%` }}
              className={cn(
                'h-full rounded-full transition-all duration-300',
                job.status === 'done'
                  ? 'bg-success'
                  : 'bg-[linear-gradient(90deg,var(--aurora-1),var(--aurora-3))]',
              )}
            />
          </div>
        </div>
      )}

      {/* Completed reconciliation summary */}
      {job.status === 'done' && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.07] pt-3">
          <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
            <span className="rounded-lg border border-success/30 bg-success/10 px-2.5 py-1 text-success">
              +{job.created_count} new
            </span>
            <span className="rounded-lg border border-aurora-3/30 bg-aurora-3/10 px-2.5 py-1 text-aurora-3">
              ~{job.updated_count} updated
            </span>
            <span className="rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 text-muted-foreground">
              ={job.unchanged_count} unchanged
            </span>
            <span className="rounded-lg border border-aurora-1/35 bg-aurora-1/12 px-2.5 py-1 text-aurora-1">
              ?{job.missing_count} disappeared
            </span>
          </div>

          <Link
            to="/orgs/$orgId/projects/$projectId/findings"
            params={{ orgId: String(orgId), projectId: String(projectId) }}
            search={{ source: job.tool }}
            className="inline-flex items-center gap-1 text-xs font-medium text-aurora-3 transition-colors hover:text-foreground"
          >
            <span>View {toolLabel} findings</span>
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </Link>
        </div>
      )}

      {/* Failure message */}
      {job.status === 'failed' && job.error_message && (
        <FormAlert message={job.error_message} />
      )}
    </article>
  )
}
