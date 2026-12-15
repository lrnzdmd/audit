import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { ApiError } from '@/api/client'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Modal } from '@/components/ui/modal'
import { SubmitButton } from '@/components/ui/submit-button'
import { meQueryKey } from '@/features/auth/api'
import { FormAlert } from '@/features/auth/form-alert'
import { createOrganization, type Organization, orgsQueryKey } from './api'
import { type OrganizationFormValues, organizationSchema } from './schemas'

export function CreateOrganizationModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean
  onClose: () => void
  onCreated?: (org: Organization) => void
}) {
  const queryClient = useQueryClient()
  const [formError, setFormError] = useState<string | undefined>()

  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors },
  } = useForm<OrganizationFormValues>({
    resolver: zodResolver(organizationSchema),
    defaultValues: { name: '', slug: '' },
  })

  const mutation = useMutation({
    mutationFn: createOrganization,
    onSuccess: async (org) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: orgsQueryKey }),
        queryClient.invalidateQueries({ queryKey: meQueryKey }),
      ])
      reset()
      setFormError(undefined)
      onClose()
      onCreated?.(org)
    },
    onError: (error) => {
      if (error instanceof ApiError) {
        const fieldErrors = error.fieldErrors
        for (const field of ['name', 'slug'] as const) {
          if (fieldErrors[field]) setError(field, { message: fieldErrors[field] })
        }
        setFormError(
          error.formError ??
            (Object.keys(fieldErrors).length === 0 ? 'Could not create organization.' : undefined),
        )
        return
      }
      setFormError('Could not reach the server. Please try again.')
    },
  })

  const handleClose = () => {
    reset()
    setFormError(undefined)
    onClose()
  }

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title="New organization"
      description="Create an isolated tenant workspace. You will be assigned as Owner."
    >
      <form
        noValidate
        className="grid gap-5"
        onSubmit={handleSubmit((values) => {
          setFormError(undefined)
          mutation.mutate({
            name: values.name,
            ...(values.slug ? { slug: values.slug } : {}),
          })
        })}
      >
        <FormAlert message={formError} />

        <Field label="Organization name" error={errors.name?.message}>
          {(props) => (
            <Input
              {...props}
              {...register('name')}
              placeholder="Acme Security"
              autoComplete="organization"
              autoFocus
            />
          )}
        </Field>

        <Field
          label="Slug (optional)"
          hint="Leave blank to generate automatically from the name."
          error={errors.slug?.message}
        >
          {(props) => (
            <Input
              {...props}
              {...register('slug')}
              placeholder="acme-security"
              className="font-mono text-sm"
            />
          )}
        </Field>

        <div className="flex items-center justify-end gap-3 pt-1">
          <Button type="button" variant="outline" onClick={handleClose} className="h-11 rounded-xl">
            Cancel
          </Button>
          <SubmitButton
            pending={mutation.isPending}
            pendingLabel="Creating…"
            className="w-auto px-5"
          >
            Create organization
          </SubmitButton>
        </div>
      </form>
    </Modal>
  )
}
