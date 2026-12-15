import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Copy, ExternalLink, Link2, LoaderCircle, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { ApiError } from '@/api/client'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Modal } from '@/components/ui/modal'
import { Select } from '@/components/ui/select'
import { SubmitButton } from '@/components/ui/submit-button'
import { FormAlert } from '@/features/auth/form-alert'
import {
  type ClientShare,
  type ClientShareCreated,
  clientSharesQueryKey,
  clientSharesQueryOptions,
  createClientShare,
  revokeClientShare,
} from './api'

function formatDate(value: string | null): string {
  if (!value) return 'Never expires'
  return new Date(value).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    return error.formError ?? fallback
  }
  return 'Could not reach the server. Please try again.'
}

export function ClientShareDialog({
  orgId,
  projectId,
  projectName,
  open,
  onClose,
}: {
  orgId: number
  projectId: number
  projectName: string
  open: boolean
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const sharesQuery = useQuery({
    ...clientSharesQueryOptions(orgId, projectId),
    enabled: open,
  })
  const [label, setLabel] = useState('')
  const [expiry, setExpiry] = useState('30')
  const [created, setCreated] = useState<ClientShareCreated | null>(null)
  const [error, setError] = useState<string>()
  const [copied, setCopied] = useState(false)

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: clientSharesQueryKey(orgId, projectId) })

  const createMutation = useMutation({
    mutationFn: () =>
      createClientShare(orgId, projectId, {
        label: label.trim(),
        expires_in_days: expiry === 'never' ? null : Number.parseInt(expiry, 10),
      }),
    onSuccess: async (share) => {
      setCreated(share)
      setError(undefined)
      setCopied(false)
      setLabel('')
      await invalidate()
    },
    onError: (mutationError) => {
      setError(errorMessage(mutationError, 'Could not create the client link.'))
    },
  })

  const revokeMutation = useMutation({
    mutationFn: (shareId: number) => revokeClientShare(orgId, projectId, shareId),
    onSuccess: async () => {
      setError(undefined)
      await invalidate()
    },
    onError: (mutationError) => {
      setError(errorMessage(mutationError, 'Could not revoke the client link.'))
    },
  })

  const link = created ? `${globalThis.location.origin}/portal/${created.token}` : ''

  const copyLink = () => {
    const clipboard = navigator.clipboard
    if (!clipboard || !link) return
    void clipboard.writeText(link).then(() => {
      setCopied(true)
      globalThis.setTimeout(() => setCopied(false), 2000)
    })
  }

  const close = () => {
    setCreated(null)
    setError(undefined)
    setLabel('')
    setExpiry('30')
    onClose()
  }

  return (
    <Modal
      open={open}
      onClose={close}
      title="Client share links"
      description={`Read-only access to ${projectName} for the client, without an account.`}
      className="max-w-xl"
    >
      <div className="space-y-5">
        <FormAlert message={error} />

        {created ? (
          <div className="space-y-3 rounded-xl border border-success/25 bg-success/[0.06] p-4">
            <div className="flex items-start gap-2.5">
              <Link2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
              <div>
                <p className="text-sm font-medium text-foreground">Link created</p>
                <p className="text-xs text-muted-foreground">
                  Copy it now: the token is shown only once and cannot be recovered.
                </p>
              </div>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <code className="min-w-0 flex-1 break-all rounded-lg border border-white/[0.08] bg-black/25 px-3 py-2 font-mono text-xs text-foreground">
                {link}
              </code>
              <Button type="button" variant="outline" onClick={copyLink} className="rounded-xl">
                {copied ? (
                  <Check className="size-4 text-success" aria-hidden="true" />
                ) : (
                  <Copy className="size-4" aria-hidden="true" />
                )}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <a
                href={link}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
              >
                <ExternalLink className="size-3.5" aria-hidden="true" />
                Open client view
              </a>
              <Button
                type="button"
                size="sm"
                onClick={() => setCreated(null)}
                className="ml-auto rounded-xl"
              >
                Create another
              </Button>
            </div>
          </div>
        ) : (
          <form
            noValidate
            className="grid gap-3 rounded-xl border border-white/[0.07] bg-white/[0.02] p-4 sm:grid-cols-[1fr_auto]"
            onSubmit={(event) => {
              event.preventDefault()
              setError(undefined)
              createMutation.mutate()
            }}
          >
            <Field label="Label" hint="Optional, shown only inside your workspace.">
              {(props) => (
                <Input
                  {...props}
                  value={label}
                  onChange={(event) => setLabel(event.target.value)}
                  maxLength={120}
                  placeholder="e.g. Acme contact"
                />
              )}
            </Field>
            <Field label="Expires">
              {(props) => (
                <Select
                  {...props}
                  value={expiry}
                  onChange={(event) => setExpiry(event.target.value)}
                >
                  <option value="7">In 7 days</option>
                  <option value="30">In 30 days</option>
                  <option value="90">In 90 days</option>
                  <option value="never">Never</option>
                </Select>
              )}
            </Field>
            <div className="sm:col-span-2">
              <SubmitButton
                pending={createMutation.isPending}
                pendingLabel="Creating…"
                className="h-10 w-full sm:w-auto sm:px-5"
              >
                Create client link
              </SubmitButton>
            </div>
          </form>
        )}

        <div className="space-y-2">
          <h3 className="font-mono text-[10px] uppercase tracking-wide text-muted-foreground">
            Active links
          </h3>
          {sharesQuery.isLoading ? (
            <p className="flex items-center gap-2 text-xs text-muted-foreground">
              <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" />
              Loading links…
            </p>
          ) : sharesQuery.data && sharesQuery.data.length > 0 ? (
            <ul className="space-y-1.5">
              {sharesQuery.data.map((share) => (
                <ShareRow
                  key={share.id}
                  share={share}
                  onRevoke={() => revokeMutation.mutate(share.id)}
                  revoking={revokeMutation.isPending && revokeMutation.variables === share.id}
                />
              ))}
            </ul>
          ) : (
            <p className="text-xs text-muted-foreground">No active links for this project.</p>
          )}
        </div>
      </div>
    </Modal>
  )
}

function ShareRow({
  share,
  onRevoke,
  revoking,
}: {
  share: ClientShare
  onRevoke: () => void
  revoking: boolean
}) {
  return (
    <li className="flex flex-wrap items-center gap-2 rounded-lg border border-white/[0.07] bg-white/[0.02] px-3 py-2">
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs font-medium text-foreground">
          {share.label || 'Untitled link'}
        </p>
        <p className="font-mono text-[10px] text-muted-foreground">
          {formatDate(share.expires_at)} · {share.access_count}{' '}
          {share.access_count === 1 ? 'visit' : 'visits'}
        </p>
      </div>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={onRevoke}
        disabled={revoking}
        className="rounded-lg text-destructive hover:bg-destructive/10"
      >
        {revoking ? (
          <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" />
        ) : (
          <Trash2 className="size-3.5" aria-hidden="true" />
        )}
        <span>Revoke</span>
      </Button>
    </li>
  )
}
