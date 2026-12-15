import { apiFetch } from './client'

export type Health = {
  status: 'ok' | 'error'
  database: 'ok' | 'unreachable'
}

export function getHealth(): Promise<Health> {
  return apiFetch<Health>('/health/')
}
