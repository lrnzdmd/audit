import { CheckCircle2, ShieldAlert } from 'lucide-react'
import { cn } from '@/lib/utils'

const PREVIEW_FINDINGS = [
  {
    id: 'AUD-014',
    title: 'Cross-tenant project IDOR',
    category: 'A01 · Access Control',
    cvss: '9.1',
    severity: 'critical',
    badgeClass: 'border-critical/35 bg-critical/15 text-critical',
    dotClass: 'bg-critical',
  },
  {
    id: 'AUD-019',
    title: 'Unvalidated webhook redirect',
    category: 'A10 · SSRF',
    cvss: '7.5',
    severity: 'high',
    badgeClass: 'border-high/35 bg-high/15 text-high',
    dotClass: 'bg-high',
  },
  {
    id: 'AUD-023',
    title: 'Markdown XSS in evidence notes',
    category: 'A03 · Injection',
    cvss: '6.1',
    severity: 'medium',
    badgeClass: 'border-medium/35 bg-medium/15 text-medium',
    dotClass: 'bg-medium',
  },
] as const

const SCANNERS = ['pip-audit', 'npm audit', 'bandit', 'semgrep', 'nuclei'] as const

/**
 * Decorative audit telemetry preview shown on the desktop auth showcase.
 * Purely visual — screen readers skip straight to the page heading and form.
 */
export function ScanVisual({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn('glass border-aurora relative overflow-hidden rounded-2xl p-5', className)}
    >
      <div className="bg-dots pointer-events-none absolute inset-0 opacity-45" />

      <div className="relative flex items-center justify-between gap-4 border-b border-white/[0.07] pb-4">
        <div className="flex items-center gap-3">
          {/* Radar sweep medallion */}
          <div className="relative flex size-12 shrink-0 items-center justify-center rounded-full border border-white/10 bg-background/70">
            <div className="absolute inset-1.5 rounded-full border border-white/[0.07]" />
            <div
              className="absolute inset-0 animate-radar-sweep rounded-full"
              style={{
                background:
                  'conic-gradient(from 0deg, transparent 270deg, oklch(from var(--aurora-3) l c h / 0.45) 360deg)',
              }}
            />
            <span className="relative size-2 rounded-full bg-aurora-3 shadow-[0_0_12px_var(--aurora-3)]" />
          </div>

          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-muted-foreground">
              Active Engagement
            </p>
            <p className="text-sm font-medium text-foreground">acme-portal · Q4 Web Audit</p>
          </div>
        </div>

        <span className="inline-flex items-center gap-1.5 rounded-full border border-success/30 bg-success/10 px-2.5 py-1 font-mono text-[11px] text-success">
          <CheckCircle2 className="size-3" />
          12 verified
        </span>
      </div>

      {/* Findings triage preview */}
      <div className="relative mt-4 space-y-2.5">
        {PREVIEW_FINDINGS.map((finding) => (
          <div
            key={finding.id}
            className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-background/55 px-3.5 py-2.5 backdrop-blur-sm"
          >
            <div className="flex min-w-0 items-center gap-3">
              <span className={cn('size-2 shrink-0 rounded-full', finding.dotClass)} />
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-foreground/95">{finding.title}</p>
                <p className="truncate font-mono text-[11px] text-muted-foreground">
                  {finding.id} · {finding.category}
                </p>
              </div>
            </div>
            <span
              className={cn(
                'shrink-0 rounded-md border px-2 py-0.5 font-mono text-[11px] font-medium uppercase',
                finding.badgeClass,
              )}
            >
              {finding.cvss}
            </span>
          </div>
        ))}
      </div>

      {/* Supported scanner pipeline */}
      <div className="relative mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.07] pt-3.5">
        <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
          <ShieldAlert className="size-3.5 text-aurora-1" />
          Fingerprinted imports
        </span>
        <div className="flex flex-wrap gap-1.5">
          {SCANNERS.map((tool) => (
            <span
              key={tool}
              className="rounded-md border border-white/[0.07] bg-white/[0.03] px-2 py-0.5 font-mono text-[10px] text-muted-foreground"
            >
              {tool}
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}
