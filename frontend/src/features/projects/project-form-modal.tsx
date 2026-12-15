import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { ApiError } from '@/api/client'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Modal } from '@/components/ui/modal'
import { Select } from '@/components/ui/select'
import { SubmitButton } from '@/components/ui/submit-button'
import { Textarea } from '@/components/ui/textarea'
import { FormAlert } from '@/features/auth/form-alert'
import { orgQueryKey, orgsQueryKey } from '@/features/organizations/api'
import { createProject, type Project, projectsQueryKey, updateProject } from './api'
import { parseTargetUrls, projectFormSchema, type ProjectFormValues } from './schemas'

function defaultValuesFor(project?: Project | null): ProjectFormValues {
  if (!project) {
    return {
      name: '',
      client_name: '',
      description: '',
      target_urls_text: '',
      start_date: '',
      end_date: '',
      status: 'active',
    }
  }
  return {
    name: project.name,
    client_name: project.client_name,
    description: project.description ?? '',
    target_urls_text: (project.target_urls ?? []).join('\n'),
    start_date: project.start_date ?? '',
    end_date: project.end_date ?? '',
    status: project.status ?? 'active',
  }
}

function ProjectFormBody({
  orgId,
  project,
  onClose,
}: {
  orgId: number
  project?: Project | null
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const [formError, setFormError] = useState<string | undefined>()
  const isEditing = Boolean(project)

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<ProjectFormValues>({
    resolver: zodResolver(projectFormSchema),
    defaultValues: defaultValuesFor(project),
  })

  const mutation = useMutation({
    mutationFn: (values: ProjectFormValues) => {
      const payload = {
        name: values.name,
        client_name: values.client_name,
        description: values.description.trim(),
        target_urls: parseTargetUrls(values.target_urls_text),
        start_date: values.start_date || null,
        end_date: values.end_date || null,
        status: values.status,
      }
      if (project) {
        return updateProject(orgId, project.id, payload)
      }
      return createProject(orgId, payload)
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: projectsQueryKey(orgId) }),
        queryClient.invalidateQueries({ queryKey: orgQueryKey(orgId) }),
        queryClient.invalidateQueries({ queryKey: orgsQueryKey }),
      ])
      onClose()
    },
    onError: (error) => {
      if (error instanceof ApiError) {
        const fieldErrors = error.fieldErrors
        const mappedFields: Array<[string, keyof ProjectFormValues]> = [
          ['name', 'name'],
          ['client_name', 'client_name'],
          ['description', 'description'],
          ['target_urls', 'target_urls_text'],
          ['start_date', 'start_date'],
          ['end_date', 'end_date'],
          ['status', 'status'],
        ]
        for (const [serverKey, formKey] of mappedFields) {
          if (fieldErrors[serverKey]) {
            setError(formKey, { message: fieldErrors[serverKey] })
          }
        }
        setFormError(
          error.formError ??
            (Object.keys(fieldErrors).length === 0 ? 'Could not save project.' : undefined),
        )
        return
      }
      setFormError('Could not reach the server. Please try again.')
    },
  })

  return (
    <form
      noValidate
      className="grid gap-4"
      onSubmit={handleSubmit((values) => {
        setFormError(undefined)
        mutation.mutate(values)
      })}
    >
      <FormAlert message={formError} />

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Project name" error={errors.name?.message}>
          {(props) => (
            <Input
              {...props}
              {...register('name')}
              placeholder="Checkout API Pentest"
              autoFocus
            />
          )}
        </Field>

        <Field label="Client name" error={errors.client_name?.message}>
          {(props) => (
            <Input {...props} {...register('client_name')} placeholder="Acme Payments" />
          )}
        </Field>
      </div>

      <Field label="Status" error={errors.status?.message}>
        {(props) => (
          <Select {...props} {...register('status')}>
            <option value="planned">Planned</option>
            <option value="active">Active</option>
            <option value="completed">Completed</option>
            <option value="archived">Archived</option>
          </Select>
        )}
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Start date" error={errors.start_date?.message}>
          {(props) => <Input {...props} {...register('start_date')} type="date" />}
        </Field>

        <Field label="End date" error={errors.end_date?.message}>
          {(props) => <Input {...props} {...register('end_date')} type="date" />}
        </Field>
      </div>

      <Field
        label="Target URLs"
        hint="One http:// or https:// URL per line (up to 20)."
        error={errors.target_urls_text?.message}
      >
        {(props) => (
          <Textarea
            {...props}
            {...register('target_urls_text')}
            placeholder={'https://app.example.com\nhttps://api.example.com'}
            className="min-h-20 font-mono text-xs"
          />
        )}
      </Field>

      <Field label="Scope notes (optional)" error={errors.description?.message}>
        {(props) => (
          <Textarea
            {...props}
            {...register('description')}
            placeholder="Authenticated web app and REST API engagement focusing on access controls and payment webhooks."
          />
        )}
      </Field>

      <div className="flex items-center justify-end gap-3 pt-2">
        <Button type="button" variant="outline" onClick={onClose} className="h-11 rounded-xl">
          Cancel
        </Button>
        <SubmitButton
          pending={mutation.isPending}
          pendingLabel={isEditing ? 'Saving…' : 'Creating…'}
          className="w-auto px-5"
        >
          {isEditing ? 'Save changes' : 'Create project'}
        </SubmitButton>
      </div>
    </form>
  )
}

export function ProjectFormModal({
  orgId,
  project,
  open,
  onClose,
}: {
  orgId: number
  project?: Project | null
  open: boolean
  onClose: () => void
}) {
  const isEditing = Boolean(project)

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEditing ? 'Edit project' : 'New audit project'}
      description={
        isEditing
          ? 'Update engagement scope, dates, or lifecycle status.'
          : 'Define the client engagement, target scope URLs, and schedule.'
      }
      className="max-w-xl"
    >
      {open ? (
        <ProjectFormBody
          key={project?.id ?? 'new'}
          orgId={orgId}
          project={project}
          onClose={onClose}
        />
      ) : null}
    </Modal>
  )
}
