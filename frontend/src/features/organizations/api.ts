import { queryOptions } from '@tanstack/react-query'
import { api, type Schemas, unwrap } from '@/api/client'

export type Organization = Schemas['Organization']
export type CreateOrganizationInput = Schemas['OrganizationRequest']
export type UpdateOrganizationInput = Schemas['PatchedOrganizationRequest']
export type Membership = Schemas['Membership']
export type AddMemberInput = Schemas['AddMemberRequest']
export type MemberRole = Schemas['MembershipRoleEnum']

export const orgsQueryKey = ['orgs'] as const
export const orgQueryKey = (orgId: number) => ['orgs', orgId] as const
export const orgMembersQueryKey = (orgId: number) => ['orgs', orgId, 'members'] as const

export const orgsQueryOptions = queryOptions({
  queryKey: orgsQueryKey,
  queryFn: async (): Promise<Organization[]> => unwrap(await api.GET('/api/orgs/')),
})

export function orgQueryOptions(orgId: number) {
  return queryOptions({
    queryKey: orgQueryKey(orgId),
    queryFn: async (): Promise<Organization> =>
      unwrap(await api.GET('/api/orgs/{org_id}/', { params: { path: { org_id: orgId } } })),
    retry: false,
  })
}

export function orgMembersQueryOptions(orgId: number) {
  return queryOptions({
    queryKey: orgMembersQueryKey(orgId),
    queryFn: async (): Promise<Membership[]> =>
      unwrap(await api.GET('/api/orgs/{org_id}/members/', { params: { path: { org_id: orgId } } })),
  })
}

export async function createOrganization(input: CreateOrganizationInput): Promise<Organization> {
  return unwrap(await api.POST('/api/orgs/', { body: input }))
}

export async function updateOrganization(
  orgId: number,
  input: UpdateOrganizationInput,
): Promise<Organization> {
  return unwrap(
    await api.PATCH('/api/orgs/{org_id}/', {
      params: { path: { org_id: orgId } },
      body: input,
    }),
  )
}

export async function deleteOrganization(orgId: number): Promise<void> {
  unwrap(await api.DELETE('/api/orgs/{org_id}/', { params: { path: { org_id: orgId } } }))
}

export async function addMember(orgId: number, input: AddMemberInput): Promise<Membership> {
  return unwrap(
    await api.POST('/api/orgs/{org_id}/members/', {
      params: { path: { org_id: orgId } },
      body: input,
    }),
  )
}

export async function updateMemberRole(
  orgId: number,
  memberId: number,
  role: MemberRole,
): Promise<Membership> {
  return unwrap(
    await api.PATCH('/api/orgs/{org_id}/members/{id}/', {
      params: { path: { org_id: orgId, id: memberId } },
      body: { role },
    }),
  )
}

export async function removeMember(orgId: number, memberId: number): Promise<void> {
  unwrap(
    await api.DELETE('/api/orgs/{org_id}/members/{id}/', {
      params: { path: { org_id: orgId, id: memberId } },
    }),
  )
}
