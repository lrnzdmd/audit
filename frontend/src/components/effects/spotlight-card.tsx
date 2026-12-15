import { type ComponentProps, type PointerEvent, useRef } from 'react'
import { cn } from '@/lib/utils'

/**
 * Glass card with a soft glow that follows the pointer. The position is
 * written to CSS variables directly, so moving the pointer never re-renders.
 */
export function SpotlightCard({ className, children, onPointerMove, ...props }: ComponentProps<'div'>) {
  const ref = useRef<HTMLDivElement>(null)

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    const element = ref.current
    if (element) {
      const rect = element.getBoundingClientRect()
      element.style.setProperty('--spot-x', `${event.clientX - rect.left}px`)
      element.style.setProperty('--spot-y', `${event.clientY - rect.top}px`)
    }
    onPointerMove?.(event)
  }

  return (
    <div
      ref={ref}
      onPointerMove={handlePointerMove}
      className={cn(
        'group/spot glass border-aurora relative overflow-hidden rounded-2xl',
        'before:opacity-60 before:transition-opacity hover:before:opacity-100',
        className,
      )}
      {...props}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300 group-hover/spot:opacity-100"
        style={{
          background:
            'radial-gradient(420px circle at var(--spot-x, 50%) var(--spot-y, 0%), oklch(from var(--aurora-1) l c h / 0.14), transparent 60%)',
        }}
      />
      <div className="relative">{children}</div>
    </div>
  )
}
