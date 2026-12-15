import type { QueryClient } from '@tanstack/react-query'
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  notFound,
  redirect,
  type RouterHistory,
} from '@tanstack/react-router'
import { ApiError } from '@/api/client'
import { NotFoundPage, RootLayout, RouteErrorPage } from '@/components/layout/root-layout'
import { meQueryOptions, safeRedirect } from '@/features/auth/api'
import { LoginPage } from '@/features/auth/login-page'
import { RegisterPage } from '@/features/auth/register-page'
import { orgQueryOptions } from '@/features/organizations/api'
import type { ProjectFilters, ProjectStatus } from '@/features/projects/api'
import { PROJECT_STATUSES } from '@/features/projects/schemas'
import { HomePage } from '@/features/workspace/home-page'
import { OrgLayoutView, OrgProjectsView, OrgSettingsView } from '@/features/workspace/org-routes'

export type RouterContext = {
  queryClient: QueryClient
}

type AuthSearch = {
  redirect?: string
}

const VALID_STATUSES = new Set<string>(PROJECT_STATUSES)

const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: RootLayout,
  notFoundComponent: NotFoundPage,
  errorComponent: RouteErrorPage,
})

async function getCurrentUserOrNull(queryClient: QueryClient) {
  try {
    return await queryClient.ensureQueryData(meQueryOptions)
  } catch {
    return null
  }
}

function parseOrgId(raw: string): number {
  if (!/^\d+$/.test(raw)) throw notFound()
  const parsed = Number.parseInt(raw, 10)
  if (!Number.isSafeInteger(parsed) || parsed <= 0) throw notFound()
  return parsed
}

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  beforeLoad: async ({ context }) => {
    const user = await context.queryClient.ensureQueryData(meQueryOptions)
    if (!user) {
      throw redirect({ to: '/login' })
    }
  },
  component: HomePage,
})

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  validateSearch: (search: Record<string, unknown>): AuthSearch => {
    const target = safeRedirect(search.redirect)
    return target ? { redirect: target } : {}
  },
  beforeLoad: async ({ context, search }) => {
    const user = await getCurrentUserOrNull(context.queryClient)
    if (user) {
      if (search.redirect) throw redirect({ href: search.redirect })
      throw redirect({ to: '/' })
    }
  },
  component: LoginPage,
})

const registerRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/register',
  validateSearch: (search: Record<string, unknown>): AuthSearch => {
    const target = safeRedirect(search.redirect)
    return target ? { redirect: target } : {}
  },
  beforeLoad: async ({ context, search }) => {
    const user = await getCurrentUserOrNull(context.queryClient)
    if (user) {
      if (search.redirect) throw redirect({ href: search.redirect })
      throw redirect({ to: '/' })
    }
  },
  component: RegisterPage,
})

const orgLayoutRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/orgs/$orgId',
  beforeLoad: async ({ context, params, location }) => {
    const user = await context.queryClient.ensureQueryData(meQueryOptions)
    if (!user) {
      throw redirect({ to: '/login', search: { redirect: location.href } })
    }
    const orgId = parseOrgId(params.orgId)
    try {
      await context.queryClient.ensureQueryData(orgQueryOptions(orgId))
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        throw notFound()
      }
      throw error
    }
    return { orgId }
  },
  component: OrgLayoutView,
  notFoundComponent: NotFoundPage,
})

const orgIndexRoute = createRoute({
  getParentRoute: () => orgLayoutRoute,
  path: '/',
  beforeLoad: ({ params }) => {
    throw redirect({ to: '/orgs/$orgId/projects', params: { orgId: params.orgId }, replace: true })
  },
})

const orgProjectsRoute = createRoute({
  getParentRoute: () => orgLayoutRoute,
  path: '/projects',
  validateSearch: (search: Record<string, unknown>): ProjectFilters => {
    const status =
      typeof search.status === 'string' && VALID_STATUSES.has(search.status)
        ? (search.status as ProjectStatus)
        : undefined
    const searchText =
      typeof search.search === 'string' && search.search.trim().length > 0
        ? search.search
        : undefined
    return {
      ...(status ? { status } : {}),
      ...(searchText ? { search: searchText } : {}),
    }
  },
  component: OrgProjectsView,
})

const orgSettingsRoute = createRoute({
  getParentRoute: () => orgLayoutRoute,
  path: '/settings',
  component: OrgSettingsView,
})

const routeTree = rootRoute.addChildren([
  indexRoute,
  loginRoute,
  registerRoute,
  orgLayoutRoute.addChildren([orgIndexRoute, orgProjectsRoute, orgSettingsRoute]),
])

export function createAppRouter(queryClient: QueryClient, history?: RouterHistory) {
  return createRouter({
    routeTree,
    context: { queryClient },
    history,
    defaultPreload: 'intent',
  })
}

export type AppRouter = ReturnType<typeof createAppRouter>

declare module '@tanstack/react-router' {
  interface Register {
    router: AppRouter
  }
}
