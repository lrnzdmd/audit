import { useEffect, useState } from 'react'
import { ApiError } from './api/client'
import { getHealth, type Health } from './api/health'

type State =
  | { kind: 'loading' }
  | { kind: 'ready'; health: Health }
  | { kind: 'error'; message: string }

function describeError(error: unknown): string {
  if (error instanceof ApiError && error.status === 503) return 'API is up, database is unreachable'
  return 'API is unreachable'
}

export default function App() {
  const [state, setState] = useState<State>({ kind: 'loading' })

  useEffect(() => {
    let cancelled = false
    getHealth()
      .then((health) => {
        if (!cancelled) setState({ kind: 'ready', health })
      })
      .catch((error: unknown) => {
        if (!cancelled) setState({ kind: 'error', message: describeError(error) })
      })
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col justify-center gap-6 p-8">
      <header>
        <h1 className="text-3xl font-semibold tracking-tight">Audit</h1>
        <p className="mt-2 text-muted-foreground">
          Security findings, from discovery to verified fix.
        </p>
      </header>

      <section
        aria-live="polite"
        className="rounded-lg border bg-card p-4 text-card-foreground"
      >
        <h2 className="text-sm font-medium text-muted-foreground">System status</h2>
        {state.kind === 'loading' && <p className="mt-1">Checking…</p>}
        {state.kind === 'ready' && (
          <p className="mt-1 text-emerald-700 dark:text-emerald-400">API and database are up</p>
        )}
        {state.kind === 'error' && (
          <p role="alert" className="mt-1 text-destructive">
            {state.message}
          </p>
        )}
      </section>
    </main>
  )
}
