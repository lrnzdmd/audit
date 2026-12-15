import { Link } from '@tanstack/react-router'
import { FileUp, History, ShieldAlert } from 'lucide-react'
import { cn } from '@/lib/utils'

export function ProjectNav({
  orgId,
  projectId,
  active,
  findingCount,
}: {
  orgId: number
  projectId: number
  active: 'findings' | 'imports' | 'activity'
  findingCount: number
}) {
  const params = { orgId: String(orgId), projectId: String(projectId) }

  return (
    <div
      role="navigation"
      aria-label="Project sections"
      className="flex flex-wrap items-center gap-1.5 border-b border-white/[0.07] pb-3"
    >
      <Link
        to="/orgs/$orgId/projects/$projectId/findings"
        params={params}
        className={cn(
          'inline-flex items-center gap-2 rounded-xl border px-3.5 py-1.5 text-xs font-medium transition-colors',
          active === 'findings'
            ? 'border-aurora-1/45 bg-aurora-1/15 text-foreground'
            : 'border-white/[0.07] bg-white/[0.02] text-muted-foreground hover:border-white/20 hover:text-foreground',
        )}
      >
        <ShieldAlert className="size-3.5 text-aurora-3" aria-hidden="true" />
        <span>Findings</span>
        <span className="rounded-full bg-white/[0.08] px-1.5 py-0.5 font-mono text-[10px]">
          {findingCount}
        </span>
      </Link>

      <Link
        to="/orgs/$orgId/projects/$projectId/imports"
        params={params}
        className={cn(
          'inline-flex items-center gap-2 rounded-xl border px-3.5 py-1.5 text-xs font-medium transition-colors',
          active === 'imports'
            ? 'border-aurora-1/45 bg-aurora-1/15 text-foreground'
            : 'border-white/[0.07] bg-white/[0.02] text-muted-foreground hover:border-white/20 hover:text-foreground',
        )}
      >
        <FileUp className="size-3.5 text-aurora-1" aria-hidden="true" />
        <span>Scanner imports</span>
      </Link>

      <Link
        to="/orgs/$orgId/projects/$projectId/activity"
        params={params}
        className={cn(
          'inline-flex items-center gap-2 rounded-xl border px-3.5 py-1.5 text-xs font-medium transition-colors',
          active === 'activity'
            ? 'border-aurora-1/45 bg-aurora-1/15 text-foreground'
            : 'border-white/[0.07] bg-white/[0.02] text-muted-foreground hover:border-white/20 hover:text-foreground',
        )}
      >
        <History className="size-3.5 text-aurora-2" aria-hidden="true" />
        <span>Activity</span>
      </Link>
    </div>
  )
}
