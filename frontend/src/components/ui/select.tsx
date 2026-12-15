import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

export function Select({ className, ...props }: ComponentProps<'select'>) {
  return (
    <select
      data-slot="select"
      className={cn(
        'h-11 w-full min-w-0 rounded-xl border border-input bg-background/90 px-3.5 text-[0.95rem] text-foreground',
        'shadow-[inset_0_1px_0_0_oklch(1_0_0/0.04)] transition-[border-color,box-shadow,background-color] outline-none',
        'hover:border-white/20',
        'focus-visible:border-primary/70 focus-visible:ring-4 focus-visible:ring-primary/20',
        'aria-invalid:border-destructive/70 aria-invalid:focus-visible:ring-destructive/20',
        'disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    />
  )
}
