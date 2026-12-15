import type { QueryClient } from '@tanstack/react-query'
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  redirect,
  type RouterHistory,
} from '@tanstack/react-router'
import { NotFoundPage, RootLayout, RouteErrorPage } from '@/components/layout/root-layout'
import { meQueryOptions, safeRedirect } from '@/features/auth/api'
import { LoginPage } from '@/features/auth/login-page'
import { RegisterPage } from '@/features/auth/register-page'
import { HomePage } from '@/features/workspace/home-page'

export type RouterContext = {
  queryClient: QueryClient
}

type AuthSearch = {
  redirect?: string
}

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

const routeTree = rootRoute.addChildren([indexRoute, loginRoute, registerRoute])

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
