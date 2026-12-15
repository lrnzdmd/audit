import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { Building2, Calendar, FolderKanban, LoaderCircle, LogOut, Mail, ShieldCheck, ShieldHalf } from 'lucide-react'
import { motion } from 'motion/react'
import { Logo } from '@/components/brand/logo'
import { SpotlightCard } from '@/components/effects/spotlight-card'
import { Button } from '@/components/ui/button'
import { SystemStatusBadge } from '@/components/ui/system-status'
import { logout, meQueryKey, meQueryOptions } from '@/features/auth/api'

const UPCOMING_MODULES = [
  {
    icon: Building2,
    title: 'Organizations & roles',
    description: 'Tenant-isolated workspaces with Owner and Auditor access controls.',
    milestone: 'Next milestone',
  },
  {
    icon: FolderKanban,
    title: 'Audit projects',
    description: 'Organize client engagements, target scopes, and remediation progress.',
    milestone: 'Phase 1',
  },
  {
    icon: ShieldHalf,
    title: 'Findings & evidence',
    description: 'Server-computed CVSS scores, OWASP tagging, sanitized Markdown, and attachments.',
    milestone: 'Phase 1',
  },
] as const

function initialsFor(name: string, email: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length >= 2) {
    return `${parts[0]?.[0] ?? ''}${parts[parts.length - 1]?.[0] ?? ''}`.toUpperCase()
  }
  return (parts[0]?.slice(0, 2) || email.slice(0, 2)).toUpperCase()
}

function formatDate(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(date)
}

export function HomePage() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { data: user } = useQuery(meQueryOptions)

  const signOut = useMutation({
    mutationFn: logout,
    onSuccess: () => {
      queryClient.setQueryData(meQueryKey, null)
      void navigate({ to: '/login', replace: true })
    },
  })

  if (!user) return null

  const firstName = user.full_name.trim().split(/\s+/)[0] || user.full_name

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-20 border-b border-white/[0.07] bg-background/70 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-4 px-5 sm:px-8">
          <div className="flex items-center gap-4">
            <Logo />
            <SystemStatusBadge className="hidden sm:inline-flex" />
          </div>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2.5 rounded-full border border-white/[0.08] bg-white/[0.03] py-1 pr-3 pl-1">
              <span
                aria-hidden="true"
                className="flex size-7 items-center justify-center rounded-full bg-[linear-gradient(135deg,var(--aurora-1),var(--aurora-3))] font-mono text-xs font-semibold text-white"
              >
                {initialsFor(user.full_name, user.email)}
              </span>
              <span className="hidden max-w-44 truncate text-sm font-medium sm:inline">
                {user.full_name}
              </span>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={signOut.isPending}
              onClick={() => signOut.mutate()}
              className="h-9 rounded-xl px-3"
            >
              {signOut.isPending ? (
                <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <LogOut className="size-3.5" aria-hidden="true" />
              )}
              <span>Sign out</span>
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-8 px-5 py-10 sm:px-8 sm:py-14">
        <motion.section
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
          className="space-y-3"
        >
          <div className="flex flex-wrap items-center gap-3">
            <p className="font-mono text-xs font-medium uppercase tracking-[0.18em] text-aurora-3">
              Workspace
            </p>
            <SystemStatusBadge className="sm:hidden" />
          </div>
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
            Welcome back, <span className="text-aurora">{firstName}</span>
          </h1>
          <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-base">
            You are signed in with a server-managed session cookie. Organizations, projects, and
            finding triage will plug into this workspace next.
          </p>
        </motion.section>

        <SpotlightCard className="p-6 sm:p-7">
          <div className="flex flex-col justify-between gap-6 sm:flex-row sm:items-center">
            <div className="space-y-1">
              <p className="font-mono text-xs uppercase tracking-[0.16em] text-muted-foreground">
                Active session
              </p>
              <h2 className="text-lg font-semibold tracking-tight">{user.full_name}</h2>
            </div>

            <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-success/30 bg-success/10 px-3 py-1 font-mono text-xs text-success">
              <ShieldCheck className="size-3.5" aria-hidden="true" />
              HttpOnly · CSRF enforced
            </span>
          </div>

          <dl className="mt-6 grid gap-4 border-t border-white/[0.07] pt-5 sm:grid-cols-2">
            <div className="flex items-center gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] px-4 py-3">
              <Mail className="size-4 shrink-0 text-aurora-3" aria-hidden="true" />
              <div className="min-w-0">
                <dt className="text-xs text-muted-foreground">Email</dt>
                <dd className="truncate font-mono text-sm text-foreground">{user.email}</dd>
              </div>
            </div>

            <div className="flex items-center gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] px-4 py-3">
              <Calendar className="size-4 shrink-0 text-aurora-1" aria-hidden="true" />
              <div className="min-w-0">
                <dt className="text-xs text-muted-foreground">Member since</dt>
                <dd className="font-mono text-sm text-foreground">
                  {formatDate(user.date_joined)}
                </dd>
              </div>
            </div>
          </dl>
        </SpotlightCard>

        <section aria-labelledby="roadmap-heading" className="space-y-4">
          <div className="flex items-baseline justify-between gap-4">
            <h2 id="roadmap-heading" className="text-sm font-medium text-muted-foreground">
              Audit workspace modules
            </h2>
            <span className="font-mono text-xs text-muted-foreground/75">Phase 1 · MVP</span>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            {UPCOMING_MODULES.map(({ icon: Icon, title, description, milestone }) => (
              <div
                key={title}
                className="glass flex flex-col justify-between gap-4 rounded-2xl p-5"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex size-9 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.04] text-aurora-3">
                      <Icon className="size-4" aria-hidden="true" />
                    </span>
                    <span className="rounded-full border border-white/[0.08] bg-white/[0.03] px-2.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                      {milestone}
                    </span>
                  </div>
                  <h3 className="text-base font-medium tracking-tight">{title}</h3>
                  <p className="text-sm leading-relaxed text-muted-foreground">{description}</p>
                </div>
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  )
}
