import { queryOptions } from '@tanstack/react-query'
import { api, type Schemas, unwrap } from '@/api/client'

export type User = Schemas['User']
export type LoginInput = Schemas['LoginRequest']
export type RegisterInput = Schemas['RegisterRequest']

export const meQueryKey = ['auth', 'me'] as const

/** The current user, or `null` when nobody is logged in. */
export const meQueryOptions = queryOptions({
  queryKey: meQueryKey,
  queryFn: async (): Promise<User | null> => {
    const result = await api.GET('/api/auth/me/')
    if (result.response.status === 401 || result.response.status === 403) return null
    return unwrap(result)
  },
  staleTime: Infinity,
  retry: false,
})

export async function login(input: LoginInput): Promise<User> {
  return unwrap(await api.POST('/api/auth/login/', { body: input }))
}

export async function register(input: RegisterInput): Promise<User> {
  return unwrap(await api.POST('/api/auth/register/', { body: input }))
}

export async function logout(): Promise<void> {
  unwrap(await api.POST('/api/auth/logout/'))
}

/**
 * Only same-site, absolute paths are accepted as post-login destinations,
 * so `?redirect=` can't be turned into an open redirect.
 */
export function safeRedirect(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return undefined
  return value
}
