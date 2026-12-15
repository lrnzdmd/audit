import { AnimatePresence, motion } from 'motion/react'
import { type ReactNode, useId } from 'react'
import { cn } from '@/lib/utils'

type FieldControlProps = {
  id: string
  'aria-invalid': boolean
  'aria-describedby': string | undefined
}

/**
 * Label + control + hint/error, wired for screen readers: the control gets
 * `aria-invalid` and is described by the error (or the hint) when present.
 */
export function Field({
  label,
  hint,
  error,
  trailing,
  className,
  children,
}: {
  label: string
  hint?: ReactNode
  error?: string
  trailing?: ReactNode
  className?: string
  children: (props: FieldControlProps) => ReactNode
}) {
  const id = useId()
  const hintId = `${id}-hint`
  const errorId = `${id}-error`
  const describedBy = error ? errorId : hint ? hintId : undefined

  return (
    <div className={cn('grid gap-2', className)}>
      <div className="flex items-center justify-between">
        <label htmlFor={id} className="text-sm font-medium text-foreground/90">
          {label}
        </label>
        {trailing}
      </div>
      {children({ id, 'aria-invalid': Boolean(error), 'aria-describedby': describedBy })}
      <AnimatePresence initial={false} mode="wait">
        {error ? (
          <motion.p
            key="error"
            id={errorId}
            role="alert"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.18 }}
            className="text-sm text-destructive"
          >
            {error}
          </motion.p>
        ) : hint ? (
          <motion.div key="hint" id={hintId} className="text-sm text-muted-foreground">
            {hint}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  )
}
