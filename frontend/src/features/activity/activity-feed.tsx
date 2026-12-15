import { Link } from '@tanstack/react-router'
import {
  AlertTriangle,
  CheckCircle2,
  FileUp,
  History,
  MessageSquare,
  Paperclip,
  Pencil,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  UserMinus,
  UserPlus,
  Users,
} from 'lucide-react'
import type { ComponentType } from 'react'
import { cn } from '@/lib/utils'
import type { ActivityLog } from './api'

type VerbMeta = {
  label: string
  icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' | 'false' }>
  tone: string
}

const DEFAULT_META: VerbMeta = {
  label: 'Activity',
  icon: History,
  tone: 'border-white/[0.1] bg-white/[0.05] text-muted-foreground',
}

const VERB_META: Record<string, VerbMeta> = {
  'project.created': {
    label: 'Project created',
    icon: Plus,
    tone: 'border-aurora-3/35 bg-aurora-3/10 text-aurora-3',
  },
  'project.updated': {
    label: 'Project updated',
    icon: Pencil,
    tone: 'border-aurora-2/35 bg-aurora-2/10 text-aurora-2',
  },
  'project.deleted': {
    label: 'Project deleted',
    icon: Trash2,
    tone: 'border-destructive/35 bg-destructive/10 text-destructive',
  },
  'finding.created': {
    label: 'Finding created',
    icon: ShieldAlert,
    tone: 'border-severity-high/35 bg-severity-high/10 text-severity-high',
  },
  'finding.updated': {
    label: 'Finding updated',
    icon: Pencil,
    tone: 'border-aurora-2/35 bg-aurora-2/10 text-aurora-2',
  },
  'finding.status_changed': {
    label: 'Finding status changed',
    icon: RefreshCw,
    tone: 'border-aurora-1/35 bg-aurora-1/10 text-aurora-1',
  },
  'finding.deleted': {
    label: 'Finding deleted',
    icon: Trash2,
    tone: 'border-destructive/35 bg-destructive/10 text-destructive',
  },
  'comment.created': {
    label: 'Comment added',
    icon: MessageSquare,
    tone: 'border-aurora-3/35 bg-aurora-3/10 text-aurora-3',
  },
  'evidence.added': {
    label: 'Evidence added',
    icon: Paperclip,
    tone: 'border-aurora-2/35 bg-aurora-2/10 text-aurora-2',
  },
  'evidence.deleted': {
    label: 'Evidence deleted',
    icon: Trash2,
    tone: 'border-destructive/35 bg-destructive/10 text-destructive',
  },
  'member.added': {
    label: 'Member added',
    icon: UserPlus,
    tone: 'border-success/35 bg-success/10 text-success',
  },
  'member.role_changed': {
    label: 'Member role changed',
    icon: Users,
    tone: 'border-aurora-2/35 bg-aurora-2/10 text-aurora-2',
  },
  'member.removed': {
    label: 'Member removed',
    icon: UserMinus,
    tone: 'border-destructive/35 bg-destructive/10 text-destructive',
  },
  'import.completed': {
    label: 'Scanner import completed',
    icon: CheckCircle2,
    tone: 'border-success/35 bg-success/10 text-success',
  },
  'import.failed': {
    label: 'Scanner import failed',
    icon: AlertTriangle,
    tone: 'border-destructive/35 bg-destructive/10 text-destructive',
  },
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

function formatValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value).replaceAll('_', ' ')
  }
  return JSON.stringify(value)
}

function changeEntries(changes: unknown): Array<{ field: string; from: string; to: string }> {
  if (!changes || typeof changes !== 'object' || Array.isArray(changes)) return []
  const entries: Array<{ field: string; from: string; to: string }> = []
  for (const [field, value] of Object.entries(changes)) {
    if (value && typeof value === 'object' && !Array.isArray(value) && 'to' in value) {
      const diff = value as { from?: unknown; to?: unknown }
      entries.push({
        field,
        from: formatValue(diff.from),
        to: formatValue(diff.to),
      })
    }
  }
  return entries
}

export function ActivityItem({
  entry,
  orgId,
  showProject = true,
}: {
  entry: ActivityLog
  orgId: number
  showProject?: boolean
}) {
  const meta = VERB_META[entry.verb] ?? DEFAULT_META
  const Icon = meta.icon
  const changes = changeEntries(entry.changes)
  const actor = entry.actor_name ?? entry.actor_email ?? 'System'

  const target =
    entry.target_type === 'finding' && entry.project_id && entry.target_id ? (
      <Link
        to="/orgs/$orgId/projects/$projectId/findings/$findingId"
        params={{
          orgId: String(orgId),
          projectId: String(entry.project_id),
          findingId: String(entry.target_id),
        }}
        className="font-medium text-foreground underline-offset-4 hover:text-aurora-3 hover:underline"
      >
        {entry.target_label}
      </Link>
    ) : (
      <span className="font-medium text-foreground">{entry.target_label}</span>
    )

  return (
    <article className="flex gap-3.5 py-4">
      <span
        className={cn(
          'mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-xl border',
          meta.tone,
        )}
        title={meta.label}
      >
        <Icon className="size-3.5" aria-hidden="true" />
      </span>

      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm">
          <span className="font-medium">{actor}</span>
          <span className="text-muted-foreground">{meta.label.toLowerCase()}</span>
          {target}
        </div>

        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[11px] text-muted-foreground">
          <span>{formatDateTime(entry.created_at)}</span>
          {showProject && entry.project_id && (
            <>
              <span aria-hidden="true">·</span>
              <Link
                to="/orgs/$orgId/projects/$projectId/activity"
                params={{ orgId: String(orgId), projectId: String(entry.project_id) }}
                className="transition-colors hover:text-foreground"
              >
                {entry.project_name ?? `Project #${entry.project_id}`}
              </Link>
            </>
          )}
        </div>

        {changes.length > 0 && (
          <ul className="flex flex-wrap gap-1.5 pt-0.5">
            {changes.slice(0, 4).map((change) => (
              <li
                key={change.field}
                className="rounded-lg border border-white/[0.07] bg-white/[0.025] px-2 py-1 font-mono text-[11px] text-muted-foreground"
              >
                <span className="text-foreground">{change.field}</span>: {change.from} →{' '}
                <span className="text-aurora-3">{change.to}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </article>
  )
}

export function ActivityFeed({
  entries,
  orgId,
  showProject = true,
  emptyMessage = 'No activity recorded yet.',
}: {
  entries: ActivityLog[]
  orgId: number
  showProject?: boolean
  emptyMessage?: string
}) {
  if (entries.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 py-10 text-center">
        <FileUp className="size-5 text-muted-foreground" aria-hidden="true" />
        <p className="text-sm text-muted-foreground">{emptyMessage}</p>
      </div>
    )
  }
  return (
    <div className="divide-y divide-white/[0.06]">
      {entries.map((entry) => (
        <ActivityItem key={entry.id} entry={entry} orgId={orgId} showProject={showProject} />
      ))}
    </div>
  )
}
