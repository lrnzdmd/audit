import { useId } from 'react'
import { cn } from '@/lib/utils'

/** Brand mark: a hexagonal shield with a scan line, in the aurora gradient. */
export function LogoMark({ className }: { className?: string }) {
  const id = useId()
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={cn('size-8', className)}>
      <defs>
        <linearGradient id={`${id}-g`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--aurora-1)" />
          <stop offset="0.5" stopColor="var(--aurora-2)" />
          <stop offset="1" stopColor="var(--aurora-3)" />
        </linearGradient>
      </defs>
      <path
        d="M16 2.5 28 9.25v13.5L16 29.5 4 22.75V9.25z"
        fill="none"
        stroke={`url(#${id}-g)`}
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M16 8.5 22.5 12.25v7.5L16 23.5l-6.5-3.75v-7.5z"
        fill={`url(#${id}-g)`}
        opacity="0.22"
      />
      <path d="M8.5 16h15" stroke={`url(#${id}-g)`} strokeWidth="2" strokeLinecap="round" />
      <circle cx="16" cy="16" r="2.25" fill="var(--aurora-3)" />
    </svg>
  )
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <LogoMark />
      <span className="text-lg font-semibold tracking-tight">Audit</span>
    </span>
  )
}
