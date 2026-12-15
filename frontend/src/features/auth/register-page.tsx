import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { ApiError } from '@/api/client'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { PasswordInput } from '@/components/ui/password-input'
import { SubmitButton } from '@/components/ui/submit-button'
import { meQueryKey, register as registerAccount, safeRedirect } from './api'
import { AuthShell } from './auth-shell'
import { FormAlert } from './form-alert'
import { PasswordRequirements } from './password-requirements'
import { type RegisterFormValues, registerSchema } from './schemas'

export function RegisterPage() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const search = useSearch({ strict: false })
  const redirectTo = safeRedirect(search.redirect)
  const [formError, setFormError] = useState<string | undefined>()

  const {
    control,
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: { full_name: '', email: '', password: '' },
  })

  const [fullName, email, password] = useWatch({
    control,
    name: ['full_name', 'email', 'password'],
  })

  const mutation = useMutation({
    mutationFn: registerAccount,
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
          if (field === 'email' || field === 'full_name' || field === 'password') {
            setError(field, { message })
            mappedField = true
          }
        }
        setFormError(
          error.formError ??
            (mappedField ? undefined : 'Unable to create your account. Please review the form.'),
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
      eyebrow="Get started"
      title="Create your account"
      subtitle="Start tracking web security audits with an isolated, session-secured workspace."
      footer={
        <>
          Already have an account?{' '}
          <Link
            to="/login"
            search={redirectTo ? { redirect: redirectTo } : {}}
            className="font-medium text-foreground underline-offset-4 transition-colors hover:text-aurora-3 hover:underline"
          >
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} noValidate className="space-y-5">
        <FormAlert message={formError} />

        <Field label="Full name" error={errors.full_name?.message}>
          {(controlProps) => (
            <Input
              {...controlProps}
              {...register('full_name')}
              type="text"
              autoComplete="name"
              placeholder="Ada Lovelace"
            />
          )}
        </Field>

        <Field label="Email" error={errors.email?.message}>
          {(controlProps) => (
            <Input
              {...controlProps}
              {...register('email')}
              type="email"
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="ada@example.com"
            />
          )}
        </Field>

        <Field
          label="Password"
          error={errors.password?.message}
          hint={<PasswordRequirements password={password} email={email} fullName={fullName} />}
        >
          {(controlProps) => (
            <PasswordInput
              {...controlProps}
              {...register('password')}
              autoComplete="new-password"
              placeholder="At least 12 characters"
            />
          )}
        </Field>

        <SubmitButton
          pending={mutation.isPending}
          pendingLabel="Creating account…"
          className="mt-1"
        >
          Create account
        </SubmitButton>
      </form>
    </AuthShell>
  )
}
