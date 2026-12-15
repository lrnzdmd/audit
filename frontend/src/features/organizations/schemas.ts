import { z } from 'zod'

const slugRegex = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

export const organizationSchema = z.object({
  name: z.string().trim().min(1, 'Organization name is required.').max(120, 'Name is too long.'),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .max(80, 'Slug is too long.')
    .refine((value) => value === '' || slugRegex.test(value), {
      message: 'Use lowercase letters, numbers, and hyphens only.',
    }),
})

export type OrganizationFormValues = z.infer<typeof organizationSchema>

export const addMemberSchema = z.object({
  email: z.string().trim().min(1, 'Email is required.').email('Enter a valid email address.'),
  role: z.enum(['owner', 'auditor']),
})

export type AddMemberFormValues = z.infer<typeof addMemberSchema>
