import { useQuery } from '@tanstack/react-query'
import { healthQueryOptions, type SystemStatus } from '@/api/health'
import { cn } from '@/lib/utils'

const STATUS_META: Record<
  SystemStatus,
  { label: string; dot: string; ring: string; text: string }
> = {
  operational: {
    label: 'All systems operational',
    dot: 'bg-success',
    ring: 'bg-success',
    text: 'text-foreground/85',
  },
  degraded: {
    label: 'Database unreachable',
    dot: 'bg-high',
    ring: 'bg-high',
    text: 'text-high',
  },
  offline: {
    label: 'API unreachable',
    dot: 'bg-destructive',
    ring: 'bg-destructive',
    text: 'text-destructive',
  },
}

/** Live API/database health indicator, polling quietly in the background. */
export function SystemStatusBadge({ className }: { className?: string }) {
  const { data: status } = useQuery(healthQueryOptions)
  const meta = status ? STATUS_META[status] : null

  return (
    <div
      aria-live="polite"
      className={cn(
        'inline-flex items-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.03] px-3 py-1 text-xs font-medium backdrop-blur-md',
        meta ? meta.text : 'text-muted-foreground',
        className,
      )}
    >
      <span className="relative flex size-2" aria-hidden="true">
        {status === 'operational' && (
          <span
            className={cn(
              'absolute inline-flex size-full animate-pulse-ring rounded-full opacity-75',
              meta?.ring,
            )}
          />
        )}
        <span
          className={cn(
            'relative inline-flex size-2 rounded-full',
            meta ? meta.dot : 'bg-muted-foreground/60',
          )}
        />
      </span>
      <span className="font-mono tracking-tight">{meta ? meta.label : 'Checking status…'}</span>
    </div>
  )
}
