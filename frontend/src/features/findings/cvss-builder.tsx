import { Calculator, Eraser } from 'lucide-react'
import { cn } from '@/lib/utils'
import { SEVERITY_META } from './constants'
import {
  type CvssMetrics,
  DEFAULT_CVSS_METRICS,
  formatCvssVector,
  parseCvssVector,
  previewCvssScore,
  severityFromScore,
} from './cvss'

type MetricKey = keyof CvssMetrics

const METRIC_GROUPS: Array<{
  key: MetricKey
  label: string
  options: Array<{ value: string; label: string }>
}> = [
  {
    key: 'AV',
    label: 'Attack Vector',
    options: [
      { value: 'N', label: 'Network' },
      { value: 'A', label: 'Adjacent' },
      { value: 'L', label: 'Local' },
      { value: 'P', label: 'Physical' },
    ],
  },
  {
    key: 'AC',
    label: 'Attack Complexity',
    options: [
      { value: 'L', label: 'Low' },
      { value: 'H', label: 'High' },
    ],
  },
  {
    key: 'PR',
    label: 'Privileges Required',
    options: [
      { value: 'N', label: 'None' },
      { value: 'L', label: 'Low' },
      { value: 'H', label: 'High' },
    ],
  },
  {
    key: 'UI',
    label: 'User Interaction',
    options: [
      { value: 'N', label: 'None' },
      { value: 'R', label: 'Required' },
    ],
  },
  {
    key: 'S',
    label: 'Scope',
    options: [
      { value: 'U', label: 'Unchanged' },
      { value: 'C', label: 'Changed' },
    ],
  },
  {
    key: 'C',
    label: 'Confidentiality',
    options: [
      { value: 'N', label: 'None' },
      { value: 'L', label: 'Low' },
      { value: 'H', label: 'High' },
    ],
  },
  {
    key: 'I',
    label: 'Integrity',
    options: [
      { value: 'N', label: 'None' },
      { value: 'L', label: 'Low' },
      { value: 'H', label: 'High' },
    ],
  },
  {
    key: 'A',
    label: 'Availability',
    options: [
      { value: 'N', label: 'None' },
      { value: 'L', label: 'Low' },
      { value: 'H', label: 'High' },
    ],
  },
]

export function CvssBuilder({
  value,
  onChange,
  onSuggestSeverity,
}: {
  value: string
  onChange: (vector: string) => void
  onSuggestSeverity?: (severity: ReturnType<typeof severityFromScore>) => void
}) {
  const parsed = parseCvssVector(value)
  const score = previewCvssScore(value)
  const scoreSeverity = score !== null ? severityFromScore(score) : null

  const updateMetric = (key: MetricKey, metricValue: string) => {
    const base = parsed ?? DEFAULT_CVSS_METRICS
    const nextMetrics = { ...base, [key]: metricValue } as CvssMetrics
    const nextVector = formatCvssVector(nextMetrics)
    onChange(nextVector)
    const nextScore = previewCvssScore(nextVector)
    if (nextScore !== null) {
      onSuggestSeverity?.(severityFromScore(nextScore))
    }
  }

  return (
    <div className="space-y-3 rounded-xl border border-white/[0.08] bg-white/[0.02] p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Calculator className="size-3.5 text-aurora-3" aria-hidden="true" />
          <span className="font-mono text-xs font-medium text-foreground/90">
            CVSS v3.1 Builder
          </span>
          <span className="text-[11px] text-muted-foreground">
            (authoritative score computed server-side)
          </span>
        </div>

        <div className="flex items-center gap-2">
          {score !== null && scoreSeverity && (
            <span
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-xs font-semibold',
                SEVERITY_META[scoreSeverity].badgeClass,
              )}
            >
              <span>{score.toFixed(1)}</span>
              <span className="font-normal">{SEVERITY_META[scoreSeverity].label}</span>
            </span>
          )}
          {value && (
            <button
              type="button"
              onClick={() => onChange('')}
              className="inline-flex items-center gap-1 rounded-lg border border-white/[0.08] px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:border-white/20 hover:text-foreground"
            >
              <Eraser className="size-3" aria-hidden="true" />
              Clear
            </button>
          )}
        </div>
      </div>

      <div className="grid gap-2.5 sm:grid-cols-2">
        {METRIC_GROUPS.map((group) => (
          <div key={group.key} className="space-y-1">
            <p className="text-[11px] font-medium text-muted-foreground">
              {group.label} ({group.key})
            </p>
            <div className="flex flex-wrap gap-1">
              {group.options.map((opt) => {
                const selected = parsed?.[group.key] === opt.value
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => updateMetric(group.key, opt.value)}
                    className={cn(
                      'rounded-lg border px-2 py-1 font-mono text-[11px] transition-colors',
                      selected
                        ? 'border-aurora-1/60 bg-aurora-1/20 text-foreground'
                        : 'border-white/[0.07] bg-white/[0.02] text-muted-foreground hover:border-white/20 hover:text-foreground',
                    )}
                  >
                    {opt.label}
                  </button>
                )
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
