import { useQuery } from '@tanstack/react-query'
import { useParams } from '@tanstack/react-router'
import {
  CalendarDays,
  Download,
  FileSearch,
  LoaderCircle,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react'
import { ApiError } from '@/api/client'
import { Logo } from '@/components/brand/logo'
import { SpotlightCard } from '@/components/effects/spotlight-card'
import { buttonVariants } from '@/components/ui/button'
import { SafeMarkdown } from '@/components/ui/safe-markdown'
import {
  CATEGORY_LABELS,
  FINDING_SEVERITIES,
  SEVERITY_META,
  STATUS_LABELS,
} from '@/features/findings/constants'
import { cn } from '@/lib/utils'
import { type PortalFinding, portalQueryOptions, portalReportUrl } from './api'

function formatDate(value: string | null): string {
  if (!value) return '—'
  const date = new Date(value.includes('T') ? value : `${value}T00:00:00`)
  return date.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}

export function PortalPage() {
  const { token } = useParams({ from: '/portal/$token' })
  const { data, error, isLoading } = useQuery(portalQueryOptions(token))

  if (isLoading) {
    return (
      <main className="flex min-h-dvh items-center justify-center px-5 py-16">
        <LoaderCircle className="size-6 animate-spin text-muted-foreground" aria-hidden="true" />
        <span className="sr-only">Loading shared project</span>
      </main>
    )
  }

  if (error || !data) {
    const missing = error instanceof ApiError && error.status === 404
    return (
      <main className="flex min-h-dvh items-center justify-center px-5 py-16">
        <SpotlightCard className="w-full max-w-md p-8 text-center">
          <span className="mx-auto inline-flex size-11 items-center justify-center rounded-2xl border border-white/[0.08] bg-white/[0.04] text-muted-foreground">
            <ShieldAlert className="size-5" aria-hidden="true" />
          </span>
          <h1 className="mt-4 text-xl font-semibold tracking-tight">
            {missing ? 'This link is no longer active' : 'Could not load this project'}
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {missing
              ? 'It may have expired, been revoked, or the address was mistyped. Ask your audit team for a new link.'
              : 'Check your connection and refresh the page. If it keeps happening, contact your audit team.'}
          </p>
        </SpotlightCard>
      </main>
    )
  }

  const findings = data.findings
  const counts = Object.fromEntries(
    FINDING_SEVERITIES.map((severity) => [
      severity,
      findings.filter((finding) => finding.severity === severity).length,
    ]),
  ) as Record<(typeof FINDING_SEVERITIES)[number], number>

  return (
    <div className="min-h-dvh">
      <header className="border-b border-white/[0.07] bg-background/60 backdrop-blur-xl">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-4 px-5 py-4 sm:px-8">
          <Logo />
          <span className="rounded-full border border-white/[0.08] bg-white/[0.03] px-3 py-1 font-mono text-[11px] tracking-wide text-muted-foreground">
            Client portal
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-6 px-5 py-8 sm:px-8">
        <section className="space-y-3">
          <p className="font-mono text-xs uppercase tracking-[0.18em] text-aurora-3">
            {data.organization_name}
          </p>
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div className="space-y-1">
              <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{data.name}</h1>
              <p className="text-sm text-muted-foreground">Prepared for {data.client_name}</p>
            </div>
            <a
              href={portalReportUrl(token)}
              download
              className={cn(
                buttonVariants({ variant: 'outline' }),
                'h-10 w-fit rounded-xl px-4 font-medium',
              )}
            >
              <Download className="size-4" aria-hidden="true" />
              <span>Download PDF report</span>
            </a>
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <CalendarDays className="size-3.5" aria-hidden="true" />
              {formatDate(data.start_date)} – {formatDate(data.end_date)}
            </span>
            <span>
              Engagement status:{' '}
              <span className="font-medium capitalize text-foreground/90">{data.status}</span>
            </span>
            <span>Updated {formatDate(data.generated_at)}</span>
          </div>

          {data.description && (
            <p className="max-w-3xl text-sm leading-relaxed text-muted-foreground">
              {data.description}
            </p>
          )}
        </section>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {FINDING_SEVERITIES.map((severity) => (
            <div
              key={severity}
              className="rounded-xl border border-white/[0.07] bg-white/[0.02] px-3 py-2.5"
            >
              <div className="flex items-center gap-1.5">
                <span
                  className={cn('size-1.5 rounded-full', SEVERITY_META[severity].dotClass)}
                  aria-hidden="true"
                />
                <span className="font-mono text-[10px] uppercase tracking-wide text-muted-foreground">
                  {SEVERITY_META[severity].label}
                </span>
              </div>
              <p className="mt-1 text-xl font-semibold tabular-nums">{counts[severity]}</p>
            </div>
          ))}
        </div>

        <section className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold tracking-tight">Findings</h2>
            <span className="font-mono text-xs text-muted-foreground">
              {findings.length} {findings.length === 1 ? 'issue' : 'issues'}
            </span>
          </div>

          {findings.length === 0 ? (
            <SpotlightCard className="p-8 text-center">
              <ShieldCheck
                className="mx-auto size-6 text-success"
                aria-hidden="true"
              />
              <p className="mt-3 text-sm text-muted-foreground">
                No findings have been published for this engagement yet.
              </p>
            </SpotlightCard>
          ) : (
            <ul className="space-y-2">
              {findings.map((finding) => (
                <PortalFindingCard key={finding.id} finding={finding} />
              ))}
            </ul>
          )}
        </section>

        <footer className="border-t border-white/[0.07] pt-5 text-xs text-muted-foreground">
          <p className="inline-flex items-center gap-1.5">
            <FileSearch className="size-3.5" aria-hidden="true" />
            This is a private, read-only link. Do not forward it publicly.
          </p>
        </footer>
      </main>
    </div>
  )
}

function PortalFindingCard({ finding }: { finding: PortalFinding }) {
  const severity = SEVERITY_META[finding.severity]

  return (
    <li>
      <details className="group rounded-2xl border border-white/[0.07] bg-white/[0.02] transition-colors open:border-white/[0.12]">
        <summary className="flex cursor-pointer list-none flex-wrap items-center gap-3 px-4 py-3.5 [&::-webkit-details-marker]:hidden">
          <span
            className={cn(
              'rounded-full border px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-wide',
              severity.badgeClass,
            )}
          >
            {severity.label}
          </span>
          <span className="min-w-0 flex-1 text-sm font-medium text-foreground">
            {finding.title}
          </span>
          <span className="font-mono text-[11px] text-muted-foreground">
            {STATUS_LABELS[finding.status]}
          </span>
          {finding.cvss_score !== null && (
            <span className="rounded-md border border-white/[0.08] bg-black/20 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
              CVSS {finding.cvss_score.toFixed(1)}
            </span>
          )}
        </summary>

        <div className="space-y-4 border-t border-white/[0.07] px-4 py-4">
          <dl className="grid gap-2 text-xs sm:grid-cols-2">
            <div>
              <dt className="font-mono text-[10px] uppercase tracking-wide text-muted-foreground">
                Category
              </dt>
              <dd className="mt-0.5 text-foreground/90">
                {CATEGORY_LABELS[finding.category]}
              </dd>
            </div>
            <div>
              <dt className="font-mono text-[10px] uppercase tracking-wide text-muted-foreground">
                Affected component
              </dt>
              <dd className="mt-0.5 break-all font-mono text-foreground/90">
                {finding.affected_component || '—'}
              </dd>
            </div>
            <div>
              <dt className="font-mono text-[10px] uppercase tracking-wide text-muted-foreground">
                First seen
              </dt>
              <dd className="mt-0.5 text-foreground/90">{formatDate(finding.first_seen)}</dd>
            </div>
            <div>
              <dt className="font-mono text-[10px] uppercase tracking-wide text-muted-foreground">
                Last seen
              </dt>
              <dd className="mt-0.5 text-foreground/90">{formatDate(finding.last_seen)}</dd>
            </div>
          </dl>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Description
            </h3>
            <div className="mt-1.5">
              <SafeMarkdown content={finding.description} />
            </div>
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Recommendation
            </h3>
            <div className="mt-1.5">
              <SafeMarkdown content={finding.recommendation} emptyText="No recommendation yet." />
            </div>
          </div>
        </div>
      </details>
    </li>
  )
}
