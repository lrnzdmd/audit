import { KeyRound, Lock, ShieldCheck } from 'lucide-react'
import { motion } from 'motion/react'
import type { ReactNode } from 'react'
import { Logo } from '@/components/brand/logo'
import { SpotlightCard } from '@/components/effects/spotlight-card'
import { SystemStatusBadge } from '@/components/ui/system-status'
import { ScanVisual } from './scan-visual'

const SECURITY_PILLARS = [
  { icon: Lock, label: 'HttpOnly session cookies' },
  { icon: ShieldCheck, label: 'CSRF enforced on auth' },
  { icon: KeyRound, label: 'Zero tokens in storage' },
] as const

export function AuthShell({
  eyebrow,
  title,
  subtitle,
  footer,
  children,
}: {
  eyebrow: string
  title: string
  subtitle: string
  footer: ReactNode
  children: ReactNode
}) {
  return (
    <div className="relative grid min-h-dvh lg:grid-cols-[1.12fr_1fr]">
      {/* Left showcase column (desktop) */}
      <aside className="hidden flex-col justify-between border-r border-white/[0.06] px-10 py-10 lg:flex xl:px-16 xl:py-12">
        <div className="flex items-center justify-between gap-4">
          <Logo />
          <SystemStatusBadge />
        </div>

        <div className="my-auto max-w-xl space-y-8 py-10">
          <div className="space-y-4">
            <h1 className="text-4xl font-semibold tracking-tight text-balance xl:text-[2.75rem] xl:leading-[1.1]">
              Security findings, from discovery to{' '}
              <span className="text-aurora">verified fix.</span>
            </h1>
            <p className="text-base leading-relaxed text-muted-foreground">
              Record vulnerabilities, deduplicate scanner imports, track remediation across client
              engagements, and ship clean audit reports from one workspace.
            </p>
          </div>

          <ScanVisual />
        </div>

        <ul className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-muted-foreground">
          {SECURITY_PILLARS.map(({ icon: Icon, label }) => (
            <li key={label} className="inline-flex items-center gap-2">
              <Icon className="size-3.5 text-aurora-3" aria-hidden="true" />
              <span>{label}</span>
            </li>
          ))}
        </ul>
      </aside>

      {/* Right form column */}
      <main className="flex flex-col justify-between px-5 py-8 sm:px-10 lg:justify-center lg:py-12">
        <div className="flex items-center justify-between gap-3 lg:hidden">
          <Logo />
          <SystemStatusBadge />
        </div>

        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
          className="mx-auto my-auto w-full max-w-[27rem] py-8 lg:py-0"
        >
          <SpotlightCard className="p-7 sm:p-9">
            <header className="mb-7 space-y-2">
              <p className="font-mono text-xs font-medium uppercase tracking-[0.18em] text-aurora-3">
                {eyebrow}
              </p>
              <h2 className="text-2xl font-semibold tracking-tight">{title}</h2>
              <p className="text-sm leading-relaxed text-muted-foreground">{subtitle}</p>
            </header>

            {children}

            <div className="mt-6 border-t border-white/[0.07] pt-5 text-center text-sm text-muted-foreground">
              {footer}
            </div>
          </SpotlightCard>
        </motion.div>

        <p className="text-center font-mono text-[11px] text-muted-foreground/70 lg:hidden">
          HttpOnly session · CSRF protected
        </p>
      </main>
    </div>
  )
}
