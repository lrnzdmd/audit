import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import {
  Activity,
  ArrowRight,
  FolderKanban,
  Gauge,
  LoaderCircle,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react'
import { SpotlightCard } from '@/components/effects/spotlight-card'
import { Button } from '@/components/ui/button'
import {
  type ActivityLog,
  activityQueryOptions,
} from '@/features/activity/api'
import { ActivityFeed } from '@/features/activity/activity-feed'
import {
  SEVERITY_META,
  STATUS_LABELS,
} from '@/features/findings/constants'
import type { Organization } from '@/features/organizations/api'
import { cn } from '@/lib/utils'
import { analyticsQueryOptions, type BreakdownItem } from './api'

function percent(part: number, total: number): number {
  if (total <= 0) return 0
  return Math.round((part / total) * 100)
}

function countOf(items: BreakdownItem[], key: string): number {
  return items.find((item) => item.key === key)?.count ?? 0
}

function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  tone,
}: {
  label: string
  value: string | number
  hint: string
  icon: typeof ShieldAlert
  tone: string
}) {
  return (
    <SpotlightCard className="p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <p className="text-xs font-medium text-muted-foreground">{label}</p>
          <p className="text-3xl font-semibold tracking-tight">{value}</p>
        </div>
        <span
          className={cn(
            'inline-flex size-9 items-center justify-center rounded-xl border',
            tone,
          )}
        >
          <Icon className="size-4" aria-hidden="true" />
        </span>
      </div>
      <p className="mt-2 font-mono text-[11px] text-muted-foreground">{hint}</p>
    </SpotlightCard>
  )
}

function BreakdownList({
  items,
  total,
  toneClass,
}: {
  items: BreakdownItem[]
  total: number
  toneClass?: (key: string) => string
}) {
  return (
    <ul className="space-y-2.5">
      {items.map((item) => {
        const width = percent(item.count, total)
        return (
          <li key={item.key} className="space-y-1">
            <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
              <span className="truncate text-muted-foreground">{item.title}</span>
              <span className="shrink-0 text-foreground">
                {item.count} <span className="text-muted-foreground">({width}%)</span>
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
              <div
                style={{ width: `${Math.max(item.count > 0 ? 3 : 0, width)}%` }}
                className={cn(
                  'h-full rounded-full transition-all',
                  toneClass?.(item.key) ??
                    'bg-[linear-gradient(90deg,var(--aurora-1),var(--aurora-3))]',
                )}
              />
            </div>
          </li>
        )
      })}
    </ul>
  )
}

export function DashboardPage({ organization }: { organization: Organization }) {
  const analyticsQuery = useQuery(analyticsQueryOptions(organization.id))
  const activityQuery = useQuery(activityQueryOptions(organization.id, {}, 6))
  const overview = analyticsQuery.data
  const recentActivity: ActivityLog[] = activityQuery.data?.results ?? []

  if (analyticsQuery.isPending) {
    return (
      <div className="flex items-center justify-center gap-2 py-20 text-sm text-muted-foreground">
        <LoaderCircle className="size-4 animate-spin text-aurora-3" aria-hidden="true" />
        Building security overview…
      </div>
    )
  }

  if (analyticsQuery.isError || !overview) {
    return (
      <div className="glass flex flex-col items-center justify-center gap-3 rounded-2xl px-6 py-16 text-center">
        <p className="text-sm text-destructive">Could not load the analytics overview.</p>
        <Button
          type="button"
          variant="outline"
          onClick={() => void analyticsQuery.refetch()}
          className="rounded-xl"
        >
          Try again
        </Button>
      </div>
    )
  }

  const totalFindings = overview.finding_count
  const severityItems = overview.severity_counts
  const openRatio = percent(overview.open_finding_count, totalFindings)
  const resolvedRatio = percent(overview.resolved_finding_count, totalFindings)

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
              {organization.name}
            </h1>
            <span className="rounded-full border border-aurora-1/35 bg-aurora-1/12 px-2.5 py-0.5 font-mono text-xs capitalize text-aurora-1">
              {organization.role}
            </span>
          </div>
          <p className="text-sm text-muted-foreground">
            Live security posture across every project, computed server-side from the findings
            register.
          </p>
        </div>
        <Link
          to="/orgs/$orgId/activity"
          params={{ orgId: String(organization.id) }}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-aurora-3 transition-colors hover:text-foreground"
        >
          <span>Full activity log</span>
          <ArrowRight className="size-3.5" aria-hidden="true" />
        </Link>
      </div>

      <section aria-label="Key metrics" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Projects"
          value={overview.project_count}
          hint={`${overview.active_project_count} currently active`}
          icon={FolderKanban}
          tone="border-aurora-3/35 bg-aurora-3/10 text-aurora-3"
        />
        <StatCard
          label="Findings"
          value={totalFindings}
          hint={`${overview.open_finding_count} open · ${overview.resolved_finding_count} resolved`}
          icon={ShieldAlert}
          tone="border-aurora-2/35 bg-aurora-2/10 text-aurora-2"
        />
        <StatCard
          label="Critical + high"
          value={overview.critical_finding_count + overview.high_finding_count}
          hint={`${overview.critical_finding_count} critical · ${overview.high_finding_count} high`}
          icon={ShieldCheck}
          tone="border-severity-critical/35 bg-severity-critical/10 text-severity-critical"
        />
        <StatCard
          label="Average CVSS"
          value={overview.average_cvss === null ? '—' : overview.average_cvss.toFixed(1)}
          hint="Base score across scored findings"
          icon={Gauge}
          tone="border-aurora-1/35 bg-aurora-1/10 text-aurora-1"
        />
      </section>

      <section className="grid gap-4 lg:grid-cols-5">
        <SpotlightCard className="space-y-4 p-5 lg:col-span-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Severity distribution</h2>
            <span className="font-mono text-[11px] text-muted-foreground">
              {totalFindings} findings
            </span>
          </div>
          <div className="flex h-2.5 overflow-hidden rounded-full bg-white/[0.06]">
            {severityItems.map((item) => {
              const meta = SEVERITY_META[item.key as keyof typeof SEVERITY_META]
              if (!meta || item.count === 0) return null
              return (
                <div
                  key={item.key}
                  title={`${item.title}: ${item.count}`}
                  style={{ width: `${percent(item.count, totalFindings)}%` }}
                  className={cn('h-full', meta.dotClass)}
                />
              )
            })}
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {severityItems.map((item) => {
              const meta = SEVERITY_META[item.key as keyof typeof SEVERITY_META]
              return (
                <Link
                  key={item.key}
                  to="/orgs/$orgId/projects"
                  params={{ orgId: String(organization.id) }}
                  className={cn(
                    'flex items-center justify-between rounded-xl border px-3 py-2 font-mono text-xs transition-colors hover:border-white/25',
                    meta?.badgeClass ?? 'border-white/[0.08] bg-white/[0.02]',
                  )}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <span className={cn('size-1.5 rounded-full', meta?.dotClass)} />
                    {item.title}
                  </span>
                  <span className="font-semibold">{item.count}</span>
                </Link>
              )
            })}
          </div>
        </SpotlightCard>

        <SpotlightCard className="space-y-4 p-5 lg:col-span-2">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Workflow health</h2>
            <Activity className="size-4 text-aurora-3" aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <div className="flex justify-between font-mono text-[11px] text-muted-foreground">
              <span>Open</span>
              <span>{openRatio}%</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
              <div style={{ width: `${openRatio}%` }} className="h-full bg-severity-high" />
            </div>
            <div className="flex justify-between font-mono text-[11px] text-muted-foreground">
              <span>Resolved</span>
              <span>{resolvedRatio}%</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
              <div style={{ width: `${resolvedRatio}%` }} className="h-full bg-success" />
            </div>
          </div>
          <div className="space-y-1.5 border-t border-white/[0.06] pt-3">
            {overview.status_counts
              .filter((item) => item.count > 0)
              .map((item) => (
                <div
                  key={item.key}
                  className="flex items-center justify-between font-mono text-[11px]"
                >
                  <span className="text-muted-foreground">
                    {STATUS_LABELS[item.key as keyof typeof STATUS_LABELS] ?? item.title}
                  </span>
                  <span className="text-foreground">{item.count}</span>
                </div>
              ))}
          </div>
        </SpotlightCard>
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <SpotlightCard className="space-y-4 p-5">
          <h2 className="text-sm font-semibold">OWASP Top 10 coverage</h2>
          <BreakdownList
            items={overview.category_counts.filter((item) => item.count > 0)}
            total={totalFindings}
          />
        </SpotlightCard>
        <SpotlightCard className="space-y-4 p-5">
          <h2 className="text-sm font-semibold">Findings by source</h2>
          <BreakdownList
            items={overview.source_counts.filter((item) => item.count > 0)}
            total={totalFindings}
            toneClass={(key) =>
              key === 'manual'
                ? 'bg-[linear-gradient(90deg,var(--aurora-1),var(--aurora-2))]'
                : 'bg-[linear-gradient(90deg,var(--aurora-2),var(--aurora-3))]'
            }
          />
        </SpotlightCard>
      </section>

      <section className="grid gap-4 lg:grid-cols-5">
        <SpotlightCard className="p-5 lg:col-span-3">
          <div className="flex items-center justify-between pb-3">
            <h2 className="text-sm font-semibold">Projects</h2>
            <Link
              to="/orgs/$orgId/projects"
              params={{ orgId: String(organization.id) }}
              className="inline-flex items-center gap-1 text-xs font-medium text-aurora-3 hover:text-foreground"
            >
              All projects <ArrowRight className="size-3" aria-hidden="true" />
            </Link>
          </div>
          <div className="divide-y divide-white/[0.06]">
            {overview.projects.length === 0 && (
              <p className="py-8 text-center text-sm text-muted-foreground">
                No projects yet.
              </p>
            )}
            {overview.projects.map((project) => (
              <div
                key={project.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
              >
                <div className="min-w-0">
                  <Link
                    to="/orgs/$orgId/projects/$projectId/findings"
                    params={{
                      orgId: String(organization.id),
                      projectId: String(project.id),
                    }}
                    className="truncate text-sm font-medium hover:text-aurora-3"
                  >
                    {project.name}
                  </Link>
                  <p className="font-mono text-[11px] text-muted-foreground">
                    {project.client_name} · {project.status}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 font-mono text-[11px]">
                  {project.critical_findings > 0 && (
                    <span className="rounded-md border border-severity-critical/35 bg-severity-critical/10 px-1.5 py-0.5 text-severity-critical">
                      {project.critical_findings} crit
                    </span>
                  )}
                  {project.high_findings > 0 && (
                    <span className="rounded-md border border-severity-high/35 bg-severity-high/10 px-1.5 py-0.5 text-severity-high">
                      {project.high_findings} high
                    </span>
                  )}
                  <span className="rounded-md border border-white/[0.08] bg-white/[0.03] px-1.5 py-0.5 text-muted-foreground">
                    {project.open_findings}/{project.total_findings} open
                  </span>
                </div>
              </div>
            ))}
          </div>
        </SpotlightCard>

        <SpotlightCard className="p-5 lg:col-span-2">
          <div className="flex items-center justify-between pb-1">
            <h2 className="text-sm font-semibold">Recent activity</h2>
            <Link
              to="/orgs/$orgId/activity"
              params={{ orgId: String(organization.id) }}
              className="text-xs font-medium text-aurora-3 hover:text-foreground"
            >
              View all
            </Link>
          </div>
          {activityQuery.isPending ? (
            <div className="flex items-center justify-center py-8">
              <LoaderCircle className="size-4 animate-spin text-aurora-3" aria-hidden="true" />
            </div>
          ) : (
            <ActivityFeed
              entries={recentActivity}
              orgId={organization.id}
              showProject={false}
              emptyMessage="No activity yet."
            />
          )}
        </SpotlightCard>
      </section>

      <p className="text-center font-mono text-[11px] text-muted-foreground/70">
        Severity and workflow totals are consistent as of the last page load ·{' '}
        {countOf(overview.status_counts, 'false_positive')} false positives excluded from open
        counts
      </p>
    </div>
  )
}
