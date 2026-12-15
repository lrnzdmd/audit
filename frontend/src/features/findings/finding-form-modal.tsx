import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { ApiError } from '@/api/client'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Modal } from '@/components/ui/modal'
import { Select } from '@/components/ui/select'
import { SubmitButton } from '@/components/ui/submit-button'
import { Textarea } from '@/components/ui/textarea'
import { FormAlert } from '@/features/auth/form-alert'
import type { Membership } from '@/features/organizations/api'
import { projectQueryKey, projectsQueryKey } from '@/features/projects/api'
import {
  createFinding,
  type Finding,
  findingDetailQueryKey,
  type FindingStatus,
  findingsQueryKey,
  updateFinding,
} from './api'
import {
  CATEGORY_LABELS,
  FINDING_CATEGORIES,
  FINDING_SEVERITIES,
  SEVERITY_META,
  STATUS_LABELS,
} from './constants'
import { CvssBuilder } from './cvss-builder'
import { findingFormSchema, type FindingFormValues } from './schemas'

function defaultValuesFor(finding?: Finding | null): FindingFormValues {
  if (!finding) {
    return {
      title: '',
      severity: 'medium',
      status: 'open',
      category: 'other',
      affected_component: '',
      cvss_vector: '',
      assignee_id: '',
      description: '',
      recommendation: '',
    }
  }
  return {
    title: finding.title,
    severity: finding.severity ?? 'medium',
    status: finding.status ?? 'open',
    category: finding.category ?? 'other',
    affected_component: finding.affected_component ?? '',
    cvss_vector: finding.cvss_vector ?? '',
    assignee_id: finding.assignee_id ? String(finding.assignee_id) : '',
    description: finding.description ?? '',
    recommendation: finding.recommendation ?? '',
  }
}

function FindingFormBody({
  orgId,
  projectId,
  members,
  finding,
  onClose,
}: {
  orgId: number
  projectId: number
  members: Membership[]
  finding?: Finding | null
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const [formError, setFormError] = useState<string | undefined>()
  const isEditing = Boolean(finding)

  const {
    control,
    register,
    handleSubmit,
    setError,
    setValue,
    formState: { errors },
  } = useForm<FindingFormValues>({
    resolver: zodResolver(findingFormSchema),
    defaultValues: defaultValuesFor(finding),
  })

  const cvssVector = useWatch({ control, name: 'cvss_vector' })

  const statusOptions: FindingStatus[] = finding
    ? [finding.status ?? 'open', ...finding.allowed_transitions]
    : ['open']

  const mutation = useMutation({
    mutationFn: (values: FindingFormValues) => {
      const payload = {
        title: values.title,
        severity: values.severity,
        category: values.category,
        affected_component: values.affected_component.trim(),
        cvss_vector: values.cvss_vector.trim(),
        assignee_id: values.assignee_id ? Number.parseInt(values.assignee_id, 10) : null,
        description: values.description,
        recommendation: values.recommendation,
        ...(isEditing ? { status: values.status } : {}),
      }
      if (finding) {
        return updateFinding(orgId, projectId, finding.id, payload)
      }
      return createFinding(orgId, projectId, payload)
    },
    onSuccess: async (saved) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: findingsQueryKey(orgId, projectId) }),
        queryClient.invalidateQueries({
          queryKey: findingDetailQueryKey(orgId, projectId, saved.id),
        }),
        queryClient.invalidateQueries({ queryKey: projectQueryKey(orgId, projectId) }),
        queryClient.invalidateQueries({ queryKey: projectsQueryKey(orgId) }),
      ])
      onClose()
    },
    onError: (error) => {
      if (error instanceof ApiError) {
        const fieldErrors = error.fieldErrors
        const fields: Array<keyof FindingFormValues> = [
          'title',
          'severity',
          'status',
          'category',
          'affected_component',
          'cvss_vector',
          'assignee_id',
          'description',
          'recommendation',
        ]
        for (const field of fields) {
          if (fieldErrors[field]) setError(field, { message: fieldErrors[field] })
        }
        setFormError(
          error.formError ??
            (Object.keys(fieldErrors).length === 0 ? 'Could not save finding.' : undefined),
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

      <Field label="Title" error={errors.title?.message}>
        {(props) => (
          <Input
            {...props}
            {...register('title')}
            placeholder="Broken object-level authorization on /api/invoices/{id}"
            autoFocus
          />
        )}
      </Field>

      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Severity" error={errors.severity?.message}>
          {(props) => (
            <Select {...props} {...register('severity')}>
              {FINDING_SEVERITIES.map((sev) => (
                <option key={sev} value={sev}>
                  {SEVERITY_META[sev].label}
                </option>
              ))}
            </Select>
          )}
        </Field>

        <Field label="Category (OWASP)" error={errors.category?.message}>
          {(props) => (
            <Select {...props} {...register('category')}>
              {FINDING_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {CATEGORY_LABELS[cat]}
                </option>
              ))}
            </Select>
          )}
        </Field>

        <Field label="Assignee" error={errors.assignee_id?.message}>
          {(props) => (
            <Select {...props} {...register('assignee_id')}>
              <option value="">Unassigned</option>
              {members.map((member) => (
                <option key={member.user_id} value={String(member.user_id)}>
                  {member.full_name}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Affected component" error={errors.affected_component?.message}>
          {(props) => (
            <Input
              {...props}
              {...register('affected_component')}
              placeholder="GET /api/invoices/{id}"
              className="font-mono text-sm"
            />
          )}
        </Field>

        {isEditing ? (
          <Field label="Status" error={errors.status?.message}>
            {(props) => (
              <Select {...props} {...register('status')}>
                {statusOptions.map((st) => (
                  <option key={st} value={st}>
                    {STATUS_LABELS[st]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        ) : (
          <Field
            label="CVSS v3.1 vector"
            hint="Optional. Use the builder below or paste a vector."
            error={errors.cvss_vector?.message}
          >
            {(props) => (
              <Input
                {...props}
                {...register('cvss_vector')}
                placeholder="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H"
                className="font-mono text-xs"
              />
            )}
          </Field>
        )}
      </div>

      {isEditing && (
        <Field
          label="CVSS v3.1 vector"
          hint="Optional. Use the builder below or paste a vector."
          error={errors.cvss_vector?.message}
        >
          {(props) => (
            <Input
              {...props}
              {...register('cvss_vector')}
              placeholder="CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H"
              className="font-mono text-xs"
            />
          )}
        </Field>
      )}

      <CvssBuilder
        value={cvssVector}
        onChange={(next) => setValue('cvss_vector', next, { shouldValidate: true })}
        onSuggestSeverity={(sev) => setValue('severity', sev)}
      />

      <Field label="Description (Markdown)" error={errors.description?.message}>
        {(props) => (
          <Textarea
            {...props}
            {...register('description')}
            placeholder="Describe reproduction steps, impact, and request/response evidence…"
            className="min-h-24 font-mono text-xs"
          />
        )}
      </Field>

      <Field label="Recommendation (Markdown)" error={errors.recommendation?.message}>
        {(props) => (
          <Textarea
            {...props}
            {...register('recommendation')}
            placeholder="Outline remediation steps and verification criteria…"
            className="min-h-20 font-mono text-xs"
          />
        )}
      </Field>

      <div className="flex items-center justify-end gap-3 pt-2">
        <Button type="button" variant="outline" onClick={onClose} className="h-11 rounded-xl">
          Cancel
        </Button>
        <SubmitButton
          pending={mutation.isPending}
          pendingLabel={isEditing ? 'Saving…' : 'Recording…'}
          className="w-auto px-5"
        >
          {isEditing ? 'Save changes' : 'Create finding'}
        </SubmitButton>
      </div>
    </form>
  )
}

export function FindingFormModal({
  orgId,
  projectId,
  members,
  finding,
  open,
  onClose,
}: {
  orgId: number
  projectId: number
  members: Membership[]
  finding?: Finding | null
  open: boolean
  onClose: () => void
}) {
  const isEditing = Boolean(finding)

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEditing ? 'Edit finding' : 'Record security finding'}
      description={
        isEditing
          ? 'Update triage metadata, CVSS vector, or transition finding status.'
          : 'Log a vulnerability with server-computed CVSS v3.1 scoring and OWASP tagging.'
      }
      className="max-w-2xl"
    >
      {open ? (
        <FindingFormBody
          key={finding?.id ?? 'new'}
          orgId={orgId}
          projectId={projectId}
          members={members}
          finding={finding}
          onClose={onClose}
        />
      ) : null}
    </Modal>
  )
}
