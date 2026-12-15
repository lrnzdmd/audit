import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import {
  ArrowRight,
  Building2,
  Calendar,
  FolderKanban,
  LoaderCircle,
  LogOut,
  Mail,
  Plus,
  Settings,
  ShieldCheck,
  Users,
} from 'lucide-react'
import { motion } from 'motion/react'
import { useState } from 'react'
import { Logo } from '@/components/brand/logo'
import { SpotlightCard } from '@/components/effects/spotlight-card'
import { Button } from '@/components/ui/button'
import { SystemStatusBadge } from '@/components/ui/system-status'
import { logout, meQueryKey, meQueryOptions } from '@/features/auth/api'
import { orgsQueryOptions } from '@/features/organizations/api'
import { CreateOrganizationModal } from '@/features/organizations/create-org-modal'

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
  const orgsQuery = useQuery(orgsQueryOptions)
  const [createOrgOpen, setCreateOrgOpen] = useState(false)

  const signOut = useMutation({
    mutationFn: logout,
    onSuccess: () => {
      queryClient.clear()
      queryClient.setQueryData(meQueryKey, null)
      void navigate({ to: '/login', replace: true })
    },
  })

  if (!user) return null

  const firstName = user.full_name.trim().split(/\s+/)[0] || user.full_name
  const orgs = orgsQuery.data ?? []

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
          className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end"
        >
          <div className="space-y-2.5">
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
              Choose an organization to manage audit engagements, team roles, and findings, or
              create a new isolated workspace.
            </p>
          </div>

          <Button
            type="button"
            onClick={() => setCreateOrgOpen(true)}
            className="h-10 shrink-0 rounded-xl px-4 font-medium"
          >
            <Plus className="size-4" aria-hidden="true" />
            <span>New organization</span>
          </Button>
        </motion.section>

        {/* Organizations section */}
        <section aria-labelledby="orgs-heading" className="space-y-4">
          <div className="flex items-baseline justify-between gap-4">
            <h2 id="orgs-heading" className="text-sm font-medium text-muted-foreground">
              Your organizations
            </h2>
            <span className="font-mono text-xs text-muted-foreground/75">
              Tenant-isolated · 404 on cross-org access
            </span>
          </div>

          {orgsQuery.isPending && (
            <div className="glass flex items-center justify-center gap-2.5 rounded-2xl py-12 text-sm text-muted-foreground">
              <LoaderCircle className="size-4 animate-spin text-aurora-3" aria-hidden="true" />
              Loading organizations…
            </div>
          )}

          {orgsQuery.isError && (
            <div className="glass flex flex-col items-center justify-center gap-3 rounded-2xl px-6 py-12 text-center">
              <p className="text-sm text-destructive">Could not load your organizations.</p>
              <Button
                type="button"
                variant="outline"
                onClick={() => void orgsQuery.refetch()}
                className="rounded-xl"
              >
                Try again
              </Button>
            </div>
          )}

          {!orgsQuery.isPending && !orgsQuery.isError && orgs.length === 0 && (
            <SpotlightCard className="flex flex-col items-center justify-center gap-4 px-6 py-14 text-center">
              <span className="inline-flex size-12 items-center justify-center rounded-2xl border border-white/[0.1] bg-white/[0.04] text-aurora-3">
                <Building2 className="size-5" aria-hidden="true" />
              </span>
              <div className="max-w-md space-y-1.5">
                <h3 className="text-lg font-semibold tracking-tight">
                  Create your first organization
                </h3>
                <p className="text-sm text-muted-foreground">
                  Every project, finding, and report lives inside an organization boundary. Create
                  one now to start tracking client security audits.
                </p>
              </div>
              <Button
                type="button"
                onClick={() => setCreateOrgOpen(true)}
                className="h-10 rounded-xl px-4"
              >
                <Plus className="size-4" aria-hidden="true" />
                <span>Create organization</span>
              </Button>
            </SpotlightCard>
          )}

          {!orgsQuery.isPending && !orgsQuery.isError && orgs.length > 0 && (
            <div className="grid gap-4 sm:grid-cols-2">
              {orgs.map((org) => (
                <SpotlightCard key={org.id} className="flex flex-col justify-between gap-5 p-6">
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h3 className="truncate text-lg font-semibold tracking-tight">
                          {org.name}
                        </h3>
                        <p className="truncate font-mono text-xs text-muted-foreground">
                          /{org.slug}
                        </p>
                      </div>
                      <span className="shrink-0 rounded-full border border-aurora-1/35 bg-aurora-1/12 px-2.5 py-0.5 font-mono text-[11px] capitalize text-aurora-1">
                        {org.role}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-4 font-mono text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1.5">
                        <FolderKanban className="size-3.5 text-aurora-3" aria-hidden="true" />
                        {org.project_count} {org.project_count === 1 ? 'project' : 'projects'}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <Users className="size-3.5 text-aurora-2" aria-hidden="true" />
                        {org.member_count} {org.member_count === 1 ? 'member' : 'members'}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 border-t border-white/[0.07] pt-4">
                    <Link
                      to="/orgs/$orgId/projects"
                      params={{ orgId: String(org.id) }}
                      className="inline-flex items-center gap-1.5 text-sm font-medium text-aurora-3 transition-colors hover:text-foreground"
                    >
                      <span>Open projects</span>
                      <ArrowRight className="size-3.5" aria-hidden="true" />
                    </Link>

                    <Link
                      to="/orgs/$orgId/settings"
                      params={{ orgId: String(org.id) }}
                      aria-label={`Settings for ${org.name}`}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1.5 text-xs text-muted-foreground transition-colors hover:border-white/20 hover:text-foreground"
                    >
                      <Settings className="size-3.5" aria-hidden="true" />
                      <span>Settings</span>
                    </Link>
                  </div>
                </SpotlightCard>
              ))}
            </div>
          )}
        </section>

        {/* Session info card */}
        <section className="glass rounded-2xl p-6">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div className="space-y-1">
              <p className="font-mono text-xs uppercase tracking-[0.16em] text-muted-foreground">
                Active session
              </p>
              <h2 className="text-base font-semibold tracking-tight">{user.full_name}</h2>
            </div>

            <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-success/30 bg-success/10 px-3 py-1 font-mono text-xs text-success">
              <ShieldCheck className="size-3.5" aria-hidden="true" />
              HttpOnly · CSRF enforced
            </span>
          </div>

          <dl className="mt-5 grid gap-4 border-t border-white/[0.07] pt-4 sm:grid-cols-2">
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
        </section>
      </main>

      <CreateOrganizationModal
        open={createOrgOpen}
        onClose={() => setCreateOrgOpen(false)}
        onCreated={(org) => {
          void navigate({
            to: '/orgs/$orgId/projects',
            params: { orgId: String(org.id) },
          })
        }}
      />
    </div>
  )
}
