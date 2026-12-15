import { Check } from 'lucide-react'
import { cn } from '@/lib/utils'
import { PASSWORD_MIN_LENGTH } from './schemas'

function looksSimilar(password: string, identity: string): boolean {
  const lowerPassword = password.toLowerCase()
  const tokens = identity
    .toLowerCase()
    .split(/[\s@._+-]+/)
    .filter((token) => token.length >= 3)
  return tokens.some((token) => lowerPassword.includes(token))
}

/**
 * Live hint matching Django's password validators (min length, non-numeric,
 * and distinct from the user's email and full name). The server stays
 * authoritative for common-password and full similarity checks.
 */
export function PasswordRequirements({
  password,
  email,
  fullName,
}: {
  password: string
  email: string
  fullName: string
}) {
  const started = password.length > 0
  const checks = [
    { label: `${PASSWORD_MIN_LENGTH}+ characters`, met: password.length >= PASSWORD_MIN_LENGTH },
    { label: 'Not all numbers', met: started && !/^\d+$/.test(password) },
    {
      label: 'Distinct from email & name',
      met: started && !looksSimilar(password, `${email} ${fullName}`),
    },
  ]

  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1.5 pt-0.5 text-xs" aria-label="Password guidance">
      {checks.map((check) => (
        <li
          key={check.label}
          className={cn(
            'inline-flex items-center gap-1.5 transition-colors',
            check.met ? 'text-success' : 'text-muted-foreground',
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              'inline-flex size-3.5 items-center justify-center rounded-full border transition-colors',
              check.met
                ? 'border-success/50 bg-success/15 text-success'
                : 'border-white/15 bg-white/[0.03]',
            )}
          >
            {check.met && <Check className="size-2.5 stroke-[3]" />}
          </span>
          <span>{check.label}</span>
        </li>
      ))}
    </ul>
  )
}
