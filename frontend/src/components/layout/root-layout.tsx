import { Link, Outlet } from '@tanstack/react-router'
import { MotionConfig } from 'motion/react'
import { AuroraBackground } from '@/components/effects/aurora-background'
import { SpotlightCard } from '@/components/effects/spotlight-card'

export function RootLayout() {
  return (
    <MotionConfig reducedMotion="user">
      <AuroraBackground />
      <Outlet />
    </MotionConfig>
  )
}

export function NotFoundPage() {
  return (
    <main className="flex min-h-dvh items-center justify-center px-5 py-12">
      <SpotlightCard className="w-full max-w-md p-8 text-center">
        <p className="font-mono text-xs uppercase tracking-[0.18em] text-aurora-3">404</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">Page not found</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          The route you requested does not exist in this workspace.
        </p>
        <Link
          to="/"
          className="mt-6 inline-flex h-10 items-center justify-center rounded-xl border border-white/15 bg-white/[0.05] px-4 text-sm font-medium text-foreground transition-colors hover:bg-white/[0.1]"
        >
          Back to workspace
        </Link>
      </SpotlightCard>
    </main>
  )
}

export function RouteErrorPage({ reset }: { error: unknown; reset: () => void }) {
  return (
    <main className="flex min-h-dvh items-center justify-center px-5 py-12">
      <SpotlightCard className="w-full max-w-md p-8 text-center">
        <p className="font-mono text-xs uppercase tracking-[0.18em] text-destructive">Error</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">Something went wrong</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          The workspace could not load. Check your connection and try again.
        </p>
        <button
          type="button"
          onClick={reset}
          className="mt-6 inline-flex h-10 items-center justify-center rounded-xl border border-white/15 bg-white/[0.05] px-4 text-sm font-medium text-foreground transition-colors hover:bg-white/[0.1]"
        >
          Try again
        </button>
      </SpotlightCard>
    </main>
  )
}
