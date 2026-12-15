import { cn } from '@/lib/utils'

/**
 * Full-bleed backdrop: slowly drifting aurora blobs, a fading engineering
 * grid and film grain. Purely decorative and GPU-friendly (transforms only).
 */
export function AuroraBackground({ className }: { className?: string }) {
  return (
    <div aria-hidden="true" className={cn('pointer-events-none fixed inset-0 -z-10 overflow-hidden', className)}>
      <div className="absolute -top-1/3 -left-1/4 size-[70vmax] animate-aurora-drift rounded-full bg-[radial-gradient(closest-side,oklch(from_var(--aurora-1)_l_c_h/0.34),transparent)] blur-3xl" />
      <div className="absolute -right-1/4 -bottom-1/3 size-[65vmax] animate-aurora-drift rounded-full bg-[radial-gradient(closest-side,oklch(from_var(--aurora-3)_l_c_h/0.22),transparent)] blur-3xl [animation-delay:-8s]" />
      <div className="absolute top-1/4 left-1/3 size-[40vmax] animate-aurora-drift rounded-full bg-[radial-gradient(closest-side,oklch(from_var(--aurora-2)_l_c_h/0.18),transparent)] blur-3xl [animation-delay:-14s]" />
      <div className="absolute inset-0 bg-grid" />
      <div className="absolute inset-0 bg-noise" />
      <div className="absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-background to-transparent" />
    </div>
  )
}
