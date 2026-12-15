import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import {
  AlertTriangle,
  Crown,
  LoaderCircle,
  Shield,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { ApiError } from '@/api/client'
import { SpotlightCard } from '@/components/effects/spotlight-card'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { SubmitButton } from '@/components/ui/submit-button'
import { meQueryKey, meQueryOptions } from '@/features/auth/api'
import { AccountSecurityCard } from '@/features/auth/account-security-card'
import { FormAlert } from '@/features/auth/form-alert'
import {
  addMember,
  deleteOrganization,
  type MemberRole,
  type Organization,
  orgMembersQueryKey,
  orgMembersQueryOptions,
  orgQueryKey,
  orgsQueryKey,
  removeMember,
  updateMemberRole,
  updateOrganization,
} from './api'
import {
  type AddMemberFormValues,
  addMemberSchema,
  type OrganizationFormValues,
  organizationSchema,
} from './schemas'

function formatDate(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(date)
}

function initialsFor(name: string, email: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length >= 2) {
    return `${parts[0]?.[0] ?? ''}${parts[parts.length - 1]?.[0] ?? ''}`.toUpperCase()
  }
  return (parts[0]?.slice(0, 2) || email.slice(0, 2)).toUpperCase()
}

export function OrgSettingsPage({ organization }: { organization: Organization }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { data: user } = useQuery(meQueryOptions)
  const membersQuery = useQuery(orgMembersQueryOptions(organization.id))

  const isOwner = organization.role === 'owner'
  const [orgFormError, setOrgFormError] = useState<string | undefined>()
  const [orgSaved, setOrgSaved] = useState(false)
  const [memberFormError, setMemberFormError] = useState<string | undefined>()
  const [memberActionError, setMemberActionError] = useState<string | undefined>()
  const [confirmDeleteOrg, setConfirmDeleteOrg] = useState(false)

  const orgForm = useForm<OrganizationFormValues>({
    resolver: zodResolver(organizationSchema),
    values: { name: organization.name, slug: organization.slug ?? '' },
  })

  const memberForm = useForm<AddMemberFormValues>({
    resolver: zodResolver(addMemberSchema),
    defaultValues: { email: '', role: 'auditor' },
  })

  const updateOrgMutation = useMutation({
    mutationFn: (values: OrganizationFormValues) =>
      updateOrganization(organization.id, {
        name: values.name,
        ...(values.slug ? { slug: values.slug } : {}),
      }),
    onSuccess: async () => {
      setOrgSaved(true)
      setOrgFormError(undefined)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: orgQueryKey(organization.id) }),
        queryClient.invalidateQueries({ queryKey: orgsQueryKey }),
        queryClient.invalidateQueries({ queryKey: meQueryKey }),
      ])
    },
    onError: (error) => {
      setOrgSaved(false)
      if (error instanceof ApiError) {
        const fieldErrors = error.fieldErrors
        for (const field of ['name', 'slug'] as const) {
          if (fieldErrors[field]) orgForm.setError(field, { message: fieldErrors[field] })
        }
        setOrgFormError(
          error.formError ??
            (Object.keys(fieldErrors).length === 0 ? 'Could not update organization.' : undefined),
        )
        return
      }
      setOrgFormError('Could not reach the server. Please try again.')
    },
  })

  const deleteOrgMutation = useMutation({
    mutationFn: () => deleteOrganization(organization.id),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: orgsQueryKey }),
        queryClient.invalidateQueries({ queryKey: meQueryKey }),
      ])
      void navigate({ to: '/', replace: true })
    },
    onError: (error) => {
      setOrgFormError(
        error instanceof ApiError
          ? (error.formError ?? 'Could not delete organization.')
          : 'Could not reach the server.',
      )
    },
  })

  const addMemberMutation = useMutation({
    mutationFn: (values: AddMemberFormValues) => addMember(organization.id, values),
    onSuccess: async () => {
      memberForm.reset({ email: '', role: 'auditor' })
      setMemberFormError(undefined)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: orgMembersQueryKey(organization.id) }),
        queryClient.invalidateQueries({ queryKey: orgQueryKey(organization.id) }),
        queryClient.invalidateQueries({ queryKey: orgsQueryKey }),
      ])
    },
    onError: (error) => {
      if (error instanceof ApiError) {
        const fieldErrors = error.fieldErrors
        for (const field of ['email', 'role'] as const) {
          if (fieldErrors[field]) memberForm.setError(field, { message: fieldErrors[field] })
        }
        setMemberFormError(
          error.formError ??
            (Object.keys(fieldErrors).length === 0 ? 'Could not add member.' : undefined),
        )
        return
      }
      setMemberFormError('Could not reach the server. Please try again.')
    },
  })

  const updateRoleMutation = useMutation({
    mutationFn: ({ memberId, role }: { memberId: number; role: MemberRole }) =>
      updateMemberRole(organization.id, memberId, role),
    onSuccess: async () => {
      setMemberActionError(undefined)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: orgMembersQueryKey(organization.id) }),
        queryClient.invalidateQueries({ queryKey: orgQueryKey(organization.id) }),
        queryClient.invalidateQueries({ queryKey: orgsQueryKey }),
        queryClient.invalidateQueries({ queryKey: meQueryKey }),
      ])
    },
    onError: (error) => {
      if (error instanceof ApiError) {
        setMemberActionError(
          error.fieldErrors.role ?? error.formError ?? 'Could not update member role.',
        )
        return
      }
      setMemberActionError('Could not reach the server. Please try again.')
    },
  })

  const removeMemberMutation = useMutation({
    mutationFn: (memberId: number) => removeMember(organization.id, memberId),
    onSuccess: async () => {
      setMemberActionError(undefined)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: orgMembersQueryKey(organization.id) }),
        queryClient.invalidateQueries({ queryKey: orgQueryKey(organization.id) }),
        queryClient.invalidateQueries({ queryKey: orgsQueryKey }),
        queryClient.invalidateQueries({ queryKey: meQueryKey }),
      ])
    },
    onError: (error) => {
      if (error instanceof ApiError) {
        setMemberActionError(error.formError ?? 'Could not remove member.')
        return
      }
      setMemberActionError('Could not reach the server. Please try again.')
    },
  })

  const members = membersQuery.data ?? []

  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <p className="font-mono text-xs font-medium uppercase tracking-[0.18em] text-aurora-3">
          Organization settings
        </p>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{organization.name}</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          Manage tenant identity, team memberships, and Owner vs. Auditor access boundaries.
        </p>
      </div>

      {/* Team Members */}
      <SpotlightCard className="p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex size-9 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.04] text-aurora-3">
              <Users className="size-4" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-base font-semibold tracking-tight">Members & roles</h2>
              <p className="text-xs text-muted-foreground">
                {members.length} {members.length === 1 ? 'member' : 'members'} in this organization
              </p>
            </div>
          </div>

          {!isOwner && (
            <span className="rounded-full border border-white/[0.08] bg-white/[0.03] px-3 py-1 font-mono text-xs text-muted-foreground">
              Read-only · Auditor role
            </span>
          )}
        </div>

        {isOwner && (
          <form
            noValidate
            className="mt-6 grid gap-4 rounded-xl border border-white/[0.07] bg-white/[0.02] p-4 sm:grid-cols-[1fr_10rem_auto] sm:items-end"
            onSubmit={memberForm.handleSubmit((values) => {
              setMemberFormError(undefined)
              addMemberMutation.mutate(values)
            })}
          >
            <div className="sm:col-span-3">
              <FormAlert message={memberFormError} />
            </div>

            <Field label="Member email" error={memberForm.formState.errors.email?.message}>
              {(props) => (
                <Input
                  {...props}
                  {...memberForm.register('email')}
                  type="email"
                  placeholder="auditor@company.com"
                />
              )}
            </Field>

            <Field label="Role" error={memberForm.formState.errors.role?.message}>
              {(props) => (
                <Select {...props} {...memberForm.register('role')}>
                  <option value="auditor">Auditor</option>
                  <option value="owner">Owner</option>
                </Select>
              )}
            </Field>

            <SubmitButton
              pending={addMemberMutation.isPending}
              pendingLabel="Adding…"
              className="sm:w-auto sm:px-4"
            >
              <UserPlus className="size-4" aria-hidden="true" />
              <span>Add member</span>
            </SubmitButton>
          </form>
        )}

        <div className="mt-5">
          <FormAlert message={memberActionError} />
        </div>

        <div className="mt-4 divide-y divide-white/[0.06]">
          {membersQuery.isPending && (
            <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
              <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
              Loading members…
            </div>
          )}

          {membersQuery.isError && (
            <div className="py-6">
              <FormAlert message="Could not load organization members." />
            </div>
          )}

          {members.map((member) => {
            const role: MemberRole = member.role ?? 'auditor'
            const isCurrentUser = user?.id === member.user_id

            return (
              <div
                key={member.id}
                className="flex flex-col justify-between gap-3 py-4 sm:flex-row sm:items-center"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    aria-hidden="true"
                    className="flex size-9 shrink-0 items-center justify-center rounded-full border border-white/[0.08] bg-white/[0.05] font-mono text-xs font-semibold text-foreground"
                  >
                    {initialsFor(member.full_name, member.email)}
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-sm font-medium">{member.full_name}</p>
                      {isCurrentUser && (
                        <span className="rounded-full border border-aurora-3/30 bg-aurora-3/10 px-2 py-0.5 font-mono text-[10px] text-aurora-3">
                          You
                        </span>
                      )}
                    </div>
                    <p className="truncate font-mono text-xs text-muted-foreground">
                      {member.email} · Joined {formatDate(member.created_at)}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 self-end sm:self-center">
                  {isOwner ? (
                    <>
                      <Select
                        aria-label={`Role for ${member.email}`}
                        value={role}
                        disabled={updateRoleMutation.isPending}
                        onChange={(event) =>
                          updateRoleMutation.mutate({
                            memberId: member.id,
                            role: event.target.value as MemberRole,
                          })
                        }
                        className="h-9 w-32 rounded-lg text-xs"
                      >
                        <option value="owner">Owner</option>
                        <option value="auditor">Auditor</option>
                      </Select>

                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={removeMemberMutation.isPending}
                        aria-label={`Remove ${member.email}`}
                        onClick={() => removeMemberMutation.mutate(member.id)}
                        className="h-9 rounded-lg px-2.5 text-muted-foreground hover:border-destructive/40 hover:text-destructive"
                      >
                        <Trash2 className="size-3.5" aria-hidden="true" />
                      </Button>
                    </>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 font-mono text-xs capitalize text-foreground/90">
                      {role === 'owner' ? (
                        <Crown className="size-3 text-aurora-1" aria-hidden="true" />
                      ) : (
                        <Shield className="size-3 text-aurora-3" aria-hidden="true" />
                      )}
                      {role}
                    </span>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </SpotlightCard>

      {/* Organization Identity */}
      <section className="glass rounded-2xl p-6">
        <h2 className="text-base font-semibold tracking-tight">General</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          {isOwner
            ? 'Update the display name or URL slug for this organization.'
            : 'Only organization owners can modify organization details.'}
        </p>

        <form
          noValidate
          className="mt-5 grid max-w-xl gap-4"
          onSubmit={orgForm.handleSubmit((values) => {
            setOrgSaved(false)
            setOrgFormError(undefined)
            updateOrgMutation.mutate(values)
          })}
        >
          <FormAlert message={orgFormError} />

          <Field label="Organization name" error={orgForm.formState.errors.name?.message}>
            {(props) => (
              <Input {...props} {...orgForm.register('name')} disabled={!isOwner} />
            )}
          </Field>

          <Field label="Slug" error={orgForm.formState.errors.slug?.message}>
            {(props) => (
              <Input
                {...props}
                {...orgForm.register('slug')}
                disabled={!isOwner}
                className="font-mono text-sm"
              />
            )}
          </Field>

          {isOwner && (
            <div className="flex items-center gap-3 pt-1">
              <SubmitButton
                pending={updateOrgMutation.isPending}
                pendingLabel="Saving…"
                className="w-auto px-5"
              >
                Save changes
              </SubmitButton>
              {orgSaved && (
                <span className="font-mono text-xs text-success" role="status">
                  Saved
                </span>
              )}
            </div>
          )}
        </form>
      </section>

      <AccountSecurityCard />

      {/* Danger Zone */}
      {isOwner && (
        <section className="rounded-2xl border border-destructive/25 bg-destructive/[0.04] p-6">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div className="space-y-1">
              <h2 className="flex items-center gap-2 text-base font-semibold text-destructive">
                <AlertTriangle className="size-4" aria-hidden="true" />
                Delete organization
              </h2>
              <p className="text-sm text-muted-foreground">
                Permanently deletes this organization, all memberships, and all associated projects.
              </p>
            </div>

            {!confirmDeleteOrg ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => setConfirmDeleteOrg(true)}
                className="h-10 shrink-0 rounded-xl border-destructive/40 text-destructive hover:bg-destructive/15"
              >
                Delete organization
              </Button>
            ) : (
              <div className="flex shrink-0 items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setConfirmDeleteOrg(false)}
                  className="h-10 rounded-xl"
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  disabled={deleteOrgMutation.isPending}
                  onClick={() => deleteOrgMutation.mutate()}
                  className="h-10 rounded-xl px-4"
                >
                  {deleteOrgMutation.isPending ? 'Deleting…' : 'Confirm delete'}
                </Button>
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  )
}
