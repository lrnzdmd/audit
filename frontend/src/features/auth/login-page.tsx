import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { ApiError } from '@/api/client'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { PasswordInput } from '@/components/ui/password-input'
import { SubmitButton } from '@/components/ui/submit-button'
import { login, meQueryKey, safeRedirect } from './api'
import { AuthShell } from './auth-shell'
import { FormAlert } from './form-alert'
import { type LoginFormValues, loginSchema } from './schemas'

export function LoginPage() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const search = useSearch({ strict: false })
  const redirectTo = safeRedirect(search.redirect)
  const [formError, setFormError] = useState<string | undefined>()

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  })

  const mutation = useMutation({
    mutationFn: login,
    onSuccess: (user) => {
      queryClient.setQueryData(meQueryKey, user)
      if (redirectTo) {
        void navigate({ href: redirectTo, replace: true })
      } else {
        void navigate({ to: '/', replace: true })
      }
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

  const onSubmit = handleSubmit((values) => {
    setFormError(undefined)
    mutation.mutate(values)
  })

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
