import { z } from 'zod'

export const PROJECT_STATUSES = ['active', 'planned', 'completed', 'archived'] as const

export function parseTargetUrls(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
}

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

export const projectFormSchema = z
  .object({
    name: z.string().trim().min(1, 'Project name is required.').max(150, 'Name is too long.'),
    client_name: z
      .string()
      .trim()
      .min(1, 'Client name is required.')
      .max(150, 'Client name is too long.'),
    description: z.string().max(4000, 'Description is too long.'),
    target_urls_text: z.string(),
    start_date: z.string(),
    end_date: z.string(),
    status: z.enum(PROJECT_STATUSES),
  })
  .superRefine((values, ctx) => {
    const urls = parseTargetUrls(values.target_urls_text)
    if (urls.length > 20) {
      ctx.addIssue({
        code: 'custom',
        path: ['target_urls_text'],
        message: 'Provide at most 20 target URLs.',
      })
    }
    const invalid = urls.find((url) => !isValidHttpUrl(url))
    if (invalid) {
      ctx.addIssue({
        code: 'custom',
        path: ['target_urls_text'],
        message: `Invalid URL "${invalid}". Only http:// and https:// URLs are allowed.`,
      })
    }
    if (values.start_date && values.end_date && values.end_date < values.start_date) {
      ctx.addIssue({
        code: 'custom',
        path: ['end_date'],
        message: 'End date must be on or after the start date.',
      })
    }
  })

export type ProjectFormValues = z.infer<typeof projectFormSchema>
