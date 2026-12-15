import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

export function Textarea({ className, ...props }: ComponentProps<'textarea'>) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        'min-h-24 w-full min-w-0 rounded-xl border border-input bg-white/[0.03] px-3.5 py-2.5 text-[0.95rem] text-foreground',
        'shadow-[inset_0_1px_0_0_oklch(1_0_0/0.04)] transition-[border-color,box-shadow,background-color] outline-none',
        'placeholder:text-muted-foreground/60 hover:border-white/20',
        'focus-visible:border-primary/70 focus-visible:bg-white/[0.05] focus-visible:ring-4 focus-visible:ring-primary/20',
        'aria-invalid:border-destructive/70 aria-invalid:focus-visible:ring-destructive/20',
        'disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    />
  )
}
