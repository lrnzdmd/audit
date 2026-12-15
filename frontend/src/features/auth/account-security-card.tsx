import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Copy, KeyRound, LoaderCircle, ShieldCheck, ShieldOff } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { useState } from 'react'
import { ApiError } from '@/api/client'
import { SpotlightCard } from '@/components/effects/spotlight-card'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { PasswordInput } from '@/components/ui/password-input'
import { SubmitButton } from '@/components/ui/submit-button'
import {
  confirmTotpSetup,
  disableTotp,
  meQueryKey,
  meQueryOptions,
  startTotpSetup,
  type TotpSetup,
} from './api'
import { FormAlert } from './form-alert'

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    return (
      error.fieldErrors.code ??
      error.fieldErrors.password ??
      error.formError ??
      fallback
    )
  }
  return 'Could not reach the server. Please try again.'
}

export function AccountSecurityCard() {
  const queryClient = useQueryClient()
  const { data: user } = useQuery(meQueryOptions)
  const [setup, setSetup] = useState<TotpSetup>()
  const [confirmCode, setConfirmCode] = useState('')
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>()
  const [password, setPassword] = useState('')
  const [disableCode, setDisableCode] = useState('')
  const [confirmDisable, setConfirmDisable] = useState(false)
  const [error, setError] = useState<string>()
  const [copied, setCopied] = useState(false)

  const refreshUser = () => queryClient.invalidateQueries({ queryKey: meQueryKey })

  const setupMutation = useMutation({
    mutationFn: startTotpSetup,
    onSuccess: (data) => {
      setSetup(data)
      setError(undefined)
    },
    onError: (mutationError) => {
      setError(errorMessage(mutationError, 'Could not start two-factor setup.'))
    },
  })

  const confirmMutation = useMutation({
    mutationFn: confirmTotpSetup,
    onSuccess: async (data) => {
      setRecoveryCodes(data.recovery_codes)
      setSetup(undefined)
      setConfirmCode('')
      setError(undefined)
      await refreshUser()
    },
    onError: (mutationError) => {
      setError(errorMessage(mutationError, 'Could not confirm the authentication code.'))
    },
  })

  const disableMutation = useMutation({
    mutationFn: () => disableTotp(password, disableCode),
    onSuccess: async () => {
      setPassword('')
      setDisableCode('')
      setConfirmDisable(false)
      setError(undefined)
      await refreshUser()
    },
    onError: (mutationError) => {
      setError(errorMessage(mutationError, 'Could not disable two-factor authentication.'))
    },
  })

  const copyRecoveryCodes = () => {
    if (!recoveryCodes) return
    const clipboard = navigator.clipboard
    if (!clipboard) return
    void clipboard.writeText(recoveryCodes.join('\n')).then(() => {
      setCopied(true)
      globalThis.setTimeout(() => setCopied(false), 2000)
    })
  }

  if (!user) return null

  return (
    <SpotlightCard className="p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex size-9 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.04] text-aurora-3">
            <ShieldCheck className="size-4" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-base font-semibold tracking-tight">Your account security</h2>
            <p className="text-xs text-muted-foreground">
              Protect this account with an authenticator app, independently of organization roles.
            </p>
          </div>
        </div>

        <span
          className={
            user.totp_enabled
              ? 'rounded-full border border-success/35 bg-success/10 px-3 py-1 font-mono text-xs text-success'
              : 'rounded-full border border-white/[0.08] bg-white/[0.03] px-3 py-1 font-mono text-xs text-muted-foreground'
          }
        >
          {user.totp_enabled ? '2FA enabled' : '2FA not enabled'}
        </span>
      </div>

      <div className="mt-4">
        <FormAlert message={error} />
      </div>

      {recoveryCodes && (
        <div className="mt-4 space-y-4 rounded-xl border border-success/25 bg-success/[0.06] p-4">
          <div className="flex items-start gap-2.5">
            <KeyRound className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
            <div>
              <p className="text-sm font-medium text-foreground">Save your recovery codes</p>
              <p className="text-xs text-muted-foreground">
                Each code signs you in once if you lose your authenticator. They are shown only now.
              </p>
            </div>
          </div>
          <ul className="grid gap-1.5 font-mono text-xs sm:grid-cols-2">
            {recoveryCodes.map((recoveryCode) => (
              <li
                key={recoveryCode}
                className="rounded-lg border border-white/[0.08] bg-black/20 px-2.5 py-1.5 text-foreground"
              >
                {recoveryCode}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={copyRecoveryCodes}
              className="rounded-xl"
            >
              {copied ? (
                <Check className="size-3.5 text-success" aria-hidden="true" />
              ) : (
                <Copy className="size-3.5" aria-hidden="true" />
              )}
              <span>{copied ? 'Copied' : 'Copy codes'}</span>
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => setRecoveryCodes(undefined)}
              className="rounded-xl"
            >
              I have saved them
            </Button>
          </div>
        </div>
      )}

      {setup && (
        <div className="mt-4 space-y-4 rounded-xl border border-white/[0.08] bg-white/[0.02] p-4">
          <div className="grid gap-5 sm:grid-cols-[auto_1fr] sm:items-start">
            <div className="w-fit rounded-xl bg-white p-3">
              <QRCodeSVG
                value={setup.otpauth_uri}
                size={164}
                marginSize={1}
                title="Two-factor setup QR code"
              />
            </div>
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">
                Scan the QR code with your authenticator app, or enter this secret manually:
              </p>
              <code className="block break-all rounded-lg border border-white/[0.08] bg-black/25 px-3 py-2 font-mono text-xs text-foreground">
                {setup.secret}
              </code>
              <p className="font-mono text-[11px] text-muted-foreground">
                {setup.issuer} · {setup.account}
              </p>
            </div>
          </div>

          <form
            noValidate
            className="flex flex-col gap-3 sm:flex-row sm:items-end"
            onSubmit={(event) => {
              event.preventDefault()
              setError(undefined)
              confirmMutation.mutate(confirmCode.trim())
            }}
          >
            <Field label="Authentication code" hint="Enter the 6-digit code shown in the app.">
              {(props) => (
                <Input
                  {...props}
                  value={confirmCode}
                  onChange={(event) => setConfirmCode(event.target.value)}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  placeholder="123456"
                  className="font-mono tracking-[0.3em]"
                />
              )}
            </Field>
            <div className="flex items-center gap-2">
              <SubmitButton
                pending={confirmMutation.isPending}
                pendingLabel="Enabling…"
                className="h-11 sm:w-auto sm:px-5"
              >
                Enable 2FA
              </SubmitButton>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setSetup(undefined)
                  setConfirmCode('')
                  setError(undefined)
                }}
                className="h-11 rounded-xl"
              >
                Cancel
              </Button>
            </div>
          </form>
        </div>
      )}

      {!setup && !recoveryCodes && (
        <div className="mt-4">
          {user.totp_enabled ? (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">
                Sign-in requires a code from your authenticator app after your password. Recovery
                codes work once each.
              </p>
              {!confirmDisable ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setConfirmDisable(true)
                    setError(undefined)
                  }}
                  className="rounded-xl border-destructive/35 text-destructive hover:bg-destructive/10"
                >
                  <ShieldOff className="size-4" aria-hidden="true" />
                  <span>Disable two-factor authentication</span>
                </Button>
              ) : (
                <form
                  noValidate
                  className="grid gap-3 rounded-xl border border-destructive/25 bg-destructive/[0.04] p-4 sm:grid-cols-2"
                  onSubmit={(event) => {
                    event.preventDefault()
                    setError(undefined)
                    disableMutation.mutate()
                  }}
                >
                  <Field label="Password">
                    {(props) => (
                      <PasswordInput
                        {...props}
                        value={password}
                        onChange={(event) => setPassword(event.target.value)}
                        autoComplete="current-password"
                        placeholder="Confirm your password"
                      />
                    )}
                  </Field>
                  <Field
                    label="Authenticator or recovery code"
                    hint="A 6-digit code or one unused recovery code."
                  >
                    {(props) => (
                      <Input
                        {...props}
                        value={disableCode}
                        onChange={(event) => setDisableCode(event.target.value)}
                        autoComplete="one-time-code"
                        placeholder="123456 or ABCDE-FGHIJ"
                        className="font-mono"
                      />
                    )}
                  </Field>
                  <div className="flex items-center gap-2 sm:col-span-2">
                    <SubmitButton
                      pending={disableMutation.isPending}
                      pendingLabel="Disabling…"
                      className="h-11 sm:w-auto sm:px-5"
                    >
                      Confirm disable
                    </SubmitButton>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setConfirmDisable(false)
                        setPassword('')
                        setDisableCode('')
                        setError(undefined)
                      }}
                      className="h-11 rounded-xl"
                    >
                      Cancel
                    </Button>
                  </div>
                </form>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="max-w-xl text-sm text-muted-foreground">
                Add a second step to sign-in with any TOTP authenticator app. You will receive
                one-time recovery codes when you enable it.
              </p>
              <Button
                type="button"
                disabled={setupMutation.isPending}
                onClick={() => setupMutation.mutate()}
                className="rounded-xl"
              >
                {setupMutation.isPending ? (
                  <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <ShieldCheck className="size-4" aria-hidden="true" />
                )}
                <span>Enable two-factor authentication</span>
              </Button>
            </div>
          )}
        </div>
      )}
    </SpotlightCard>
  )
}
