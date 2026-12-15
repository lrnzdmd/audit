import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, Outlet, useNavigate, useRouterState } from '@tanstack/react-router'
import {
  Building2,
  Check,
  ChevronDown,
  FolderKanban,
  History,
  LayoutDashboard,
  LoaderCircle,
  LogOut,
  Plus,
  Settings,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Logo } from '@/components/brand/logo'
import { Button } from '@/components/ui/button'
import { SystemStatusBadge } from '@/components/ui/system-status'
import { logout, meQueryKey, meQueryOptions } from '@/features/auth/api'
import {
  type Organization,
  orgsQueryOptions,
} from '@/features/organizations/api'
import { CreateOrganizationModal } from '@/features/organizations/create-org-modal'
import { cn } from '@/lib/utils'

function initialsFor(name: string, email: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length >= 2) {
    return `${parts[0]?.[0] ?? ''}${parts[parts.length - 1]?.[0] ?? ''}`.toUpperCase()
  }
  return (parts[0]?.slice(0, 2) || email.slice(0, 2)).toUpperCase()
}

export function WorkspaceShell({ activeOrg }: { activeOrg: Organization }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const pathname = useRouterState({ select: (state) => state.location.pathname })

  const { data: user } = useQuery(meQueryOptions)
  const { data: orgs = [] } = useQuery(orgsQueryOptions)

  const [switcherOpen, setSwitcherOpen] = useState(false)
  const [createOrgOpen, setCreateOrgOpen] = useState(false)
  const switcherRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!switcherOpen) return
    const handlePointerDown = (event: MouseEvent) => {
      if (switcherRef.current && !switcherRef.current.contains(event.target as Node)) {
        setSwitcherOpen(false)
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSwitcherOpen(false)
    }
    window.addEventListener('mousedown', handlePointerDown)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('mousedown', handlePointerDown)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [switcherOpen])

  const signOut = useMutation({
    mutationFn: logout,
    onSuccess: () => {
      queryClient.clear()
      queryClient.setQueryData(meQueryKey, null)
      void navigate({ to: '/login', replace: true })
    },
  })

  if (!user) return null

  const orgIdParam = String(activeOrg.id)
  const isOverviewTab = pathname === `/orgs/${activeOrg.id}/overview`
  const isActivityTab = pathname === `/orgs/${activeOrg.id}/activity`
  const isProjectsTab = pathname.includes('/projects')
  const isSettingsTab = pathname.endsWith('/settings')

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-30 border-b border-white/[0.07] bg-background/75 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-3 px-5 sm:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <Link to="/" className="shrink-0 rounded-lg focus-visible:ring-2 focus-visible:ring-primary/50 focus-visible:outline-none">
              <Logo />
            </Link>

            <span className="text-white/15" aria-hidden="true">
              /
            </span>

            {/* Organization Switcher */}
            <div ref={switcherRef} className="relative min-w-0">
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={switcherOpen}
                aria-label="Switch organization"
                onClick={() => setSwitcherOpen((open) => !open)}
                className="flex h-9 max-w-56 items-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 text-sm font-medium transition-colors hover:border-white/20 hover:bg-white/[0.06] focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:outline-none"
              >
                <Building2 className="size-3.5 shrink-0 text-aurora-3" aria-hidden="true" />
                <span className="truncate">{activeOrg.name}</span>
                <span className="hidden rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] capitalize text-muted-foreground sm:inline">
                  {activeOrg.role}
                </span>
                <ChevronDown
                  className={cn(
                    'size-3.5 shrink-0 text-muted-foreground transition-transform',
                    switcherOpen && 'rotate-180',
                  )}
                  aria-hidden="true"
                />
              </button>

              {switcherOpen && (
                <div
                  role="menu"
                  aria-label="Organizations"
                  className="glass border-aurora absolute top-full left-0 z-40 mt-2 w-64 rounded-2xl p-1.5 shadow-2xl"
                >
                  <p className="px-2.5 py-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                    Organizations
                  </p>
                  <div className="max-h-60 space-y-0.5 overflow-y-auto">
                    {orgs.map((org) => {
                      const selected = org.id === activeOrg.id
                      return (
                        <button
                          key={org.id}
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setSwitcherOpen(false)
                            void navigate({
                              to: '/orgs/$orgId/projects',
                              params: { orgId: String(org.id) },
                            })
                          }}
                          className={cn(
                            'flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-sm transition-colors',
                            selected
                              ? 'bg-white/[0.08] text-foreground'
                              : 'text-muted-foreground hover:bg-white/[0.04] hover:text-foreground',
                          )}
                        >
                          <div className="min-w-0">
                            <p className="truncate font-medium text-foreground">{org.name}</p>
                            <p className="font-mono text-[11px] capitalize text-muted-foreground">
                              {org.role} · {org.project_count}{' '}
                              {org.project_count === 1 ? 'project' : 'projects'}
                            </p>
                          </div>
                          {selected && (
                            <Check className="size-4 shrink-0 text-aurora-3" aria-hidden="true" />
                          )}
                        </button>
                      )
                    })}
                  </div>

                  <div className="mt-1.5 border-t border-white/[0.07] pt-1.5">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setSwitcherOpen(false)
                        setCreateOrgOpen(true)
                      }}
                      className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-sm text-aurora-3 transition-colors hover:bg-white/[0.05]"
                    >
                      <Plus className="size-4" aria-hidden="true" />
                      <span>New organization</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <SystemStatusBadge className="hidden lg:inline-flex" />

            <div className="hidden items-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.03] py-1 pr-3 pl-1 sm:flex">
              <span
                aria-hidden="true"
                className="flex size-7 items-center justify-center rounded-full bg-[linear-gradient(135deg,var(--aurora-1),var(--aurora-3))] font-mono text-xs font-semibold text-white"
              >
                {initialsFor(user.full_name, user.email)}
              </span>
              <span className="max-w-36 truncate text-sm font-medium">{user.full_name}</span>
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
              <span className="hidden sm:inline">Sign out</span>
            </Button>
          </div>
        </div>

        {/* Sub-navigation */}
        <div className="border-t border-white/[0.05]">
          <nav
            aria-label="Organization sections"
            className="mx-auto flex max-w-5xl items-center gap-1 px-5 sm:px-8"
          >
            <Link
              to="/orgs/$orgId/overview"
              params={{ orgId: orgIdParam }}
              className={cn(
                'relative inline-flex items-center gap-2 px-3 py-3 text-sm font-medium transition-colors',
                isOverviewTab ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <LayoutDashboard className="size-4" aria-hidden="true" />
              <span>Overview</span>
              {isOverviewTab && (
                <span className="absolute right-3 bottom-0 left-3 h-0.5 rounded-full bg-[linear-gradient(90deg,var(--aurora-1),var(--aurora-3))]" />
              )}
            </Link>

            <Link
              to="/orgs/$orgId/projects"
              params={{ orgId: orgIdParam }}
              className={cn(
                'relative inline-flex items-center gap-2 px-3 py-3 text-sm font-medium transition-colors',
                isProjectsTab ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <FolderKanban className="size-4" aria-hidden="true" />
              <span>Projects</span>
              {isProjectsTab && (
                <span className="absolute right-3 bottom-0 left-3 h-0.5 rounded-full bg-[linear-gradient(90deg,var(--aurora-1),var(--aurora-3))]" />
              )}
            </Link>

            <Link
              to="/orgs/$orgId/activity"
              params={{ orgId: orgIdParam }}
              className={cn(
                'relative inline-flex items-center gap-2 px-3 py-3 text-sm font-medium transition-colors',
                isActivityTab ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <History className="size-4" aria-hidden="true" />
              <span>Activity</span>
              {isActivityTab && (
                <span className="absolute right-3 bottom-0 left-3 h-0.5 rounded-full bg-[linear-gradient(90deg,var(--aurora-1),var(--aurora-3))]" />
              )}
            </Link>

            <Link
              to="/orgs/$orgId/settings"
              params={{ orgId: orgIdParam }}
              className={cn(
                'relative inline-flex items-center gap-2 px-3 py-3 text-sm font-medium transition-colors',
                isSettingsTab ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <Settings className="size-4" aria-hidden="true" />
              <span>Members &amp; settings</span>
              {isSettingsTab && (
                <span className="absolute right-3 bottom-0 left-3 h-0.5 rounded-full bg-[linear-gradient(90deg,var(--aurora-1),var(--aurora-3))]" />
              )}
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-5 py-8 sm:px-8 sm:py-10">
        <Outlet />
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
