import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { ShieldCheck } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { useForm } from 'react-hook-form'
import { ApiError } from '@/api/client'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { PasswordInput } from '@/components/ui/password-input'
import { SubmitButton } from '@/components/ui/submit-button'
import {
  login,
  type LoginResponse,
  meQueryKey,
  safeRedirect,
  type User,
  verifyTotpLogin,
} from './api'
import { AuthShell } from './auth-shell'
import { FormAlert } from './form-alert'
import { type LoginFormValues, loginSchema } from './schemas'

export function LoginPage() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const search = useSearch({ strict: false })
  const redirectTo = safeRedirect(search.redirect)
  const [formError, setFormError] = useState<string | undefined>()
  const [challenge, setChallenge] = useState<string | undefined>()
  const [code, setCode] = useState('')
  const [useRecoveryCode, setUseRecoveryCode] = useState(false)

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  })

  const finishLogin = (user: User) => {
    queryClient.setQueryData(meQueryKey, user)
    if (redirectTo) {
      void navigate({ href: redirectTo, replace: true })
    } else {
      void navigate({ to: '/', replace: true })
    }
  }

  const mutation = useMutation({
    mutationFn: login,
    onSuccess: (result: LoginResponse) => {
      if (result.totp_required && result.challenge) {
        setChallenge(result.challenge)
        setFormError(undefined)
        return
      }
      if (result.user) {
        finishLogin(result.user)
        return
      }
      setFormError('Unable to sign in. Please try again.')
    },
    onError: (error: unknown) => {
      if (error instanceof ApiError) {
        let mappedField = false
        for (const [field, message] of Object.entries(error.fieldErrors)) {
          if (field === 'email' || field === 'password') {
            setError(field, { message })
            mappedField = true
          }
        }
        setFormError(
          error.formError ??
            (mappedField ? undefined : 'Unable to sign in. Please check your details.'),
        )
        return
      }
      setFormError('Unable to reach the server. Please try again.')
    },
  })

  const verifyMutation = useMutation({
    mutationFn: verifyTotpLogin,
    onSuccess: (result: LoginResponse) => {
      if (result.user) {
        finishLogin(result.user)
        return
      }
      setFormError('Unable to complete sign in. Please try again.')
    },
    onError: (error: unknown) => {
      if (error instanceof ApiError) {
        setFormError(
          error.fieldErrors.code ??
            error.fieldErrors.recovery_code ??
            error.fieldErrors.challenge ??
            error.formError ??
            'That code was not accepted. Try again.',
        )
        return
      }
      setFormError('Unable to reach the server. Please try again.')
    },
  })

  const onSubmit = handleSubmit((values) => {
    setFormError(undefined)
    mutation.mutate(values)
  })

  const onVerify = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!challenge) return
    const trimmed = code.trim()
    if (!trimmed) {
      setFormError(
        useRecoveryCode ? 'Enter one of your recovery codes.' : 'Enter the 6-digit code.',
      )
      return
    }
    setFormError(undefined)
    verifyMutation.mutate(
      useRecoveryCode
        ? { challenge, recovery_code: trimmed }
        : { challenge, code: trimmed },
    )
  }

  const resetChallenge = () => {
    setChallenge(undefined)
    setCode('')
    setUseRecoveryCode(false)
    setFormError(undefined)
  }

  if (challenge) {
    return (
      <AuthShell
        eyebrow="Two-factor authentication"
        title="Verify it's you"
        subtitle={
          useRecoveryCode
            ? 'Enter one of the recovery codes you saved when you enabled two-factor authentication.'
            : 'Enter the 6-digit code from your authenticator app to finish signing in.'
        }
        footer={
          <button
            type="button"
            onClick={resetChallenge}
            className="font-medium text-foreground underline-offset-4 transition-colors hover:text-aurora-3 hover:underline"
          >
            Back to sign in
          </button>
        }
      >
        <form onSubmit={onVerify} noValidate className="space-y-5">
          <FormAlert message={formError} />

          <div className="flex items-start gap-3 rounded-xl border border-aurora-3/25 bg-aurora-3/[0.06] p-3.5 text-sm text-muted-foreground">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-aurora-3" aria-hidden="true" />
            <p>Your password was accepted. A second factor is required to open a session.</p>
          </div>

          <Field
            label={useRecoveryCode ? 'Recovery code' : 'Authentication code'}
            hint={useRecoveryCode ? 'Format: XXXXX-XXXXX' : '6 digits, refreshed every 30 seconds'}
          >
            {(controlProps) => (
              <Input
                {...controlProps}
                value={code}
                onChange={(event) => setCode(event.target.value)}
                autoComplete="one-time-code"
                autoCapitalize="characters"
                spellCheck={false}
                inputMode={useRecoveryCode ? 'text' : 'numeric'}
                autoFocus
                placeholder={useRecoveryCode ? 'ABCDE-FGHIJ' : '123456'}
                className={useRecoveryCode ? 'font-mono uppercase' : 'font-mono tracking-[0.3em]'}
              />
            )}
          </Field>

          <SubmitButton
            pending={verifyMutation.isPending}
            pendingLabel="Verifying…"
            className="mt-1"
          >
            Verify code
          </SubmitButton>

          <button
            type="button"
            onClick={() => {
              setUseRecoveryCode((current) => !current)
              setCode('')
              setFormError(undefined)
            }}
            className="block w-full text-center text-xs font-medium text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline"
          >
            {useRecoveryCode
              ? 'Use an authenticator code instead'
              : 'Use a recovery code instead'}
          </button>
        </form>
      </AuthShell>
    )
  }

  return (
    <AuthShell
      eyebrow="Sign in"
      title="Welcome back"
      subtitle="Authenticate with your workspace email and password."
      footer={
        <>
          New to Audit?{' '}
          <Link
            to="/register"
            search={redirectTo ? { redirect: redirectTo } : {}}
            className="font-medium text-foreground underline-offset-4 transition-colors hover:text-aurora-3 hover:underline"
          >
            Create an account
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} noValidate className="space-y-5">
        <FormAlert message={formError} />

        <Field label="Email" error={errors.email?.message}>
          {(controlProps) => (
            <Input
              {...controlProps}
              {...register('email')}
              type="email"
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="you@company.com"
            />
          )}
        </Field>

        <Field label="Password" error={errors.password?.message}>
          {(controlProps) => (
            <PasswordInput
              {...controlProps}
              {...register('password')}
              autoComplete="current-password"
              placeholder="Enter your password"
            />
          )}
        </Field>

        <SubmitButton pending={mutation.isPending} pendingLabel="Signing in…" className="mt-1">
          Sign in
        </SubmitButton>
      </form>
    </AuthShell>
  )
}
