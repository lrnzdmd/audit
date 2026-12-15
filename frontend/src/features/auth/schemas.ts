import { z } from 'zod'

export const PASSWORD_MIN_LENGTH = 12

const emailSchema = z
  .string()
  .trim()
  .min(1, 'Enter your email address.')
  .max(254, 'Email address is too long.')
  .pipe(z.email('Enter a valid email address.'))

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Enter your password.').max(128, 'Password is too long.'),
})

export const registerSchema = z.object({
  full_name: z
    .string()
    .trim()
    .min(1, 'Enter your full name.')
    .max(150, 'Name must be 150 characters or fewer.'),
  email: emailSchema,
  password: z
    .string()
    .min(PASSWORD_MIN_LENGTH, `Use at least ${PASSWORD_MIN_LENGTH} characters.`)
    .max(128, 'Password must be 128 characters or fewer.')
    .refine((value) => !/^\d+$/.test(value), 'Password cannot be entirely numeric.'),
})

export type LoginFormValues = z.infer<typeof loginSchema>
export type RegisterFormValues = z.infer<typeof registerSchema>
