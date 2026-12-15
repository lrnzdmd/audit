import { z } from 'zod'
import { parseCvssVector } from './cvss'

export const findingFormSchema = z.object({
  title: z.string().trim().min(1, 'Title is required.').max(200, 'Title is too long.'),
  severity: z.enum(['critical', 'high', 'medium', 'low', 'info']),
  status: z.enum([
    'open',
    'in_progress',
    'fixed',
    'verified',
    'closed',
    'accepted_risk',
    'false_positive',
  ]),
  category: z.enum([
    'a01_broken_access_control',
    'a02_cryptographic_failures',
    'a03_injection',
    'a04_insecure_design',
    'a05_security_misconfiguration',
    'a06_vulnerable_components',
    'a07_auth_failures',
    'a08_integrity_failures',
    'a09_logging_failures',
    'a10_ssrf',
    'other',
  ]),
  affected_component: z.string().max(255, 'Component name is too long.'),
  cvss_vector: z
    .string()
    .trim()
    .refine((value) => value === '' || parseCvssVector(value) !== null, {
      message: 'Enter a valid CVSS:3.1 base vector or leave blank.',
    }),
  assignee_id: z.string(),
  description: z.string().max(20000, 'Description is too long.'),
  recommendation: z.string().max(20000, 'Recommendation is too long.'),
})

export type FindingFormValues = z.infer<typeof findingFormSchema>
