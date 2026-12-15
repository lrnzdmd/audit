import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider, type RouterHistory } from '@tanstack/react-router'
import { useState } from 'react'
import { createAppRouter } from './router'

function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  })
}

export default function App({
  queryClient: externalQueryClient,
  history,
}: {
  queryClient?: QueryClient
  history?: RouterHistory
}) {
  const [{ queryClient, router }] = useState(() => {
    const client = externalQueryClient ?? createQueryClient()
    return { queryClient: client, router: createAppRouter(client, history) }
  })

  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  )
}
