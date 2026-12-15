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
import { PortalPage } from '@/features/portal/portal-page'
import { RegisterPage } from '@/features/auth/register-page'
import {
  type FindingCategory,
  type FindingFilters,
  type FindingOrdering,
  findingQueryOptions,
  type FindingSeverity,
  type FindingSource,
  type FindingStatus,
} from '@/features/findings/api'
import {
  FINDING_CATEGORIES,
  FINDING_ORDERINGS,
  FINDING_SEVERITIES,
  FINDING_SOURCES,
  FINDING_STATUSES,
} from '@/features/findings/constants'
import { orgQueryOptions } from '@/features/organizations/api'
import { type ProjectFilters, projectQueryOptions, type ProjectStatus } from '@/features/projects/api'
import { PROJECT_STATUSES } from '@/features/projects/schemas'
import { HomePage } from '@/features/workspace/home-page'
import {
  FindingDetailView,
  OrgActivityView,
  OrgDashboardView,
  OrgLayoutView,
  OrgProjectsView,
  OrgSettingsView,
  ProjectActivityView,
  ProjectFindingsView,
  ProjectImportsView,
} from '@/features/workspace/org-routes'

export type RouterContext = {
  queryClient: QueryClient
}

type AuthSearch = {
  redirect?: string
}

const VALID_PROJECT_STATUSES = new Set<string>(PROJECT_STATUSES)
const VALID_FINDING_SEVERITIES = new Set<string>(FINDING_SEVERITIES)
const VALID_FINDING_STATUSES = new Set<string>(FINDING_STATUSES)
const VALID_FINDING_CATEGORIES = new Set<string>(FINDING_CATEGORIES)
const VALID_FINDING_SOURCES = new Set<string>(FINDING_SOURCES)
const VALID_FINDING_ORDERINGS = new Set<string>(FINDING_ORDERINGS.map((o) => o.value))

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

function parsePositiveInt(raw: string): number {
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

const portalRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/portal/$token',
  component: PortalPage,
})

const orgLayoutRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/orgs/$orgId',
  beforeLoad: async ({ context, params, location }) => {
    const user = await context.queryClient.ensureQueryData(meQueryOptions)
    if (!user) {
      throw redirect({ to: '/login', search: { redirect: location.href } })
    }
    const orgId = parsePositiveInt(params.orgId)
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

const orgDashboardRoute = createRoute({
  getParentRoute: () => orgLayoutRoute,
  path: '/overview',
  component: OrgDashboardView,
})

const orgActivityRoute = createRoute({
  getParentRoute: () => orgLayoutRoute,
  path: '/activity',
  component: OrgActivityView,
})

const orgProjectsRoute = createRoute({
  getParentRoute: () => orgLayoutRoute,
  path: '/projects',
  validateSearch: (search: Record<string, unknown>): ProjectFilters => {
    const status =
      typeof search.status === 'string' && VALID_PROJECT_STATUSES.has(search.status)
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

const projectFindingsRoute = createRoute({
  getParentRoute: () => orgLayoutRoute,
  path: '/projects/$projectId/findings',
  validateSearch: (search: Record<string, unknown>): FindingFilters => {
    const severity =
      typeof search.severity === 'string' && VALID_FINDING_SEVERITIES.has(search.severity)
        ? (search.severity as FindingSeverity)
        : undefined
    const status =
      typeof search.status === 'string' && VALID_FINDING_STATUSES.has(search.status)
        ? (search.status as FindingStatus)
        : undefined
    const category =
      typeof search.category === 'string' && VALID_FINDING_CATEGORIES.has(search.category)
        ? (search.category as FindingCategory)
        : undefined
    const source =
      typeof search.source === 'string' && VALID_FINDING_SOURCES.has(search.source)
        ? (search.source as FindingSource)
        : undefined
    const assignee =
      typeof search.assignee === 'string' &&
      (search.assignee === 'unassigned' || /^\d+$/.test(search.assignee))
        ? search.assignee
        : undefined
    const searchText =
      typeof search.search === 'string' && search.search.trim().length > 0
        ? search.search
        : undefined
    const ordering =
      typeof search.ordering === 'string' && VALID_FINDING_ORDERINGS.has(search.ordering)
        ? (search.ordering as FindingOrdering)
        : undefined
    const cursor =
      typeof search.cursor === 'string' && search.cursor.trim().length > 0
        ? search.cursor
        : undefined

    return {
      ...(severity ? { severity } : {}),
      ...(status ? { status } : {}),
      ...(category ? { category } : {}),
      ...(source ? { source } : {}),
      ...(assignee ? { assignee } : {}),
      ...(searchText ? { search: searchText } : {}),
      ...(ordering ? { ordering } : {}),
      ...(cursor ? { cursor } : {}),
    }
  },
  beforeLoad: async ({ context, params }) => {
    const projectId = parsePositiveInt(params.projectId)
    try {
      await context.queryClient.ensureQueryData(projectQueryOptions(context.orgId, projectId))
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        throw notFound()
      }
      throw error
    }
    return { projectId }
  },
  component: ProjectFindingsView,
  notFoundComponent: NotFoundPage,
})

const findingDetailRoute = createRoute({
  getParentRoute: () => orgLayoutRoute,
  path: '/projects/$projectId/findings/$findingId',
  beforeLoad: async ({ context, params }) => {
    const projectId = parsePositiveInt(params.projectId)
    const findingId = parsePositiveInt(params.findingId)
    try {
      await Promise.all([
        context.queryClient.ensureQueryData(projectQueryOptions(context.orgId, projectId)),
        context.queryClient.ensureQueryData(
          findingQueryOptions(context.orgId, projectId, findingId),
        ),
      ])
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        throw notFound()
      }
      throw error
    }
    return { projectId, findingId }
  },
  component: FindingDetailView,
  notFoundComponent: NotFoundPage,
})

const projectImportsRoute = createRoute({
  getParentRoute: () => orgLayoutRoute,
  path: '/projects/$projectId/imports',
  beforeLoad: async ({ context, params }) => {
    const projectId = parsePositiveInt(params.projectId)
    try {
      await context.queryClient.ensureQueryData(projectQueryOptions(context.orgId, projectId))
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        throw notFound()
      }
      throw error
    }
    return { projectId }
  },
  component: ProjectImportsView,
  notFoundComponent: NotFoundPage,
})

const projectActivityRoute = createRoute({
  getParentRoute: () => orgLayoutRoute,
  path: '/projects/$projectId/activity',
  beforeLoad: async ({ context, params }) => {
    const projectId = parsePositiveInt(params.projectId)
    try {
      await context.queryClient.ensureQueryData(projectQueryOptions(context.orgId, projectId))
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        throw notFound()
      }
      throw error
    }
    return { projectId }
  },
  component: ProjectActivityView,
  notFoundComponent: NotFoundPage,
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
  portalRoute,
  orgLayoutRoute.addChildren([
    orgIndexRoute,
    orgDashboardRoute,
    orgActivityRoute,
    orgProjectsRoute,
    projectFindingsRoute,
    findingDetailRoute,
    projectImportsRoute,
    projectActivityRoute,
    orgSettingsRoute,
  ]),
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
