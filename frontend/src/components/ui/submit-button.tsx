import { ArrowRight, LoaderCircle } from 'lucide-react'
import type { ComponentProps, ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** Primary call to action: aurora gradient, a light sweep, and a loading state. */
export function SubmitButton({
  pending,
  pendingLabel,
  children,
  className,
  ...props
}: ComponentProps<'button'> & { pending?: boolean; pendingLabel?: string; children: ReactNode }) {
  return (
    <button
      type="submit"
      disabled={pending || props.disabled}
      aria-busy={pending}
      className={cn(
        'group/cta relative inline-flex h-11 w-full items-center justify-center gap-2 overflow-hidden rounded-xl px-5',
        'bg-[linear-gradient(110deg,var(--aurora-1),var(--aurora-2)_55%,var(--aurora-3))] font-medium text-white',
        'shadow-[0_10px_40px_-10px_oklch(from_var(--aurora-1)_l_c_h/0.7),inset_0_1px_0_0_oklch(1_0_0/0.25)]',
        'transition-[transform,box-shadow,filter] duration-200 outline-none',
        'hover:-translate-y-px hover:shadow-[0_16px_50px_-12px_oklch(from_var(--aurora-1)_l_c_h/0.85),inset_0_1px_0_0_oklch(1_0_0/0.3)] hover:brightness-110',
        'focus-visible:ring-4 focus-visible:ring-primary/40 active:translate-y-0',
        'disabled:cursor-wait disabled:opacity-80 disabled:hover:translate-y-0',
        className,
      )}
      {...props}
    >
      <span
        aria-hidden="true"
        className="absolute inset-y-0 -left-1/2 w-1/2 animate-shimmer bg-gradient-to-r from-transparent via-white/25 to-transparent"
      />
      {pending ? (
        <>
          <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
          <span>{pendingLabel ?? children}</span>
        </>
      ) : (
        <>
          <span>{children}</span>
          <ArrowRight
            className="size-4 transition-transform duration-200 group-hover/cta:translate-x-0.5"
            aria-hidden="true"
          />
        </>
      )}
    </button>
  )
}
