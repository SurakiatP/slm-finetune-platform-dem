import { renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { expect, it, vi } from 'vitest'
import type { Dataset } from '@/api/types'
import { useDatasetNames } from './useDatasetNames'

const getDataset = vi.hoisted(() => vi.fn(async (id: string) => ({ id, name: `remote-${id}` })))
vi.mock('@/api/endpoints/datasets', () => ({ getDataset }))

it('names known datasets locally and fetches the ones outside the project', async () => {
  const known = [{ id: 'd1', name: 'project-holdout' }] as Dataset[]
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
  const { result } = renderHook(() => useDatasetNames(['d1', 'd9', 'd9'], known), { wrapper })
  await waitFor(() => expect(result.current).toEqual({ d1: 'project-holdout', d9: 'remote-d9' }))
  expect(getDataset).toHaveBeenCalledTimes(1)
  expect(getDataset).toHaveBeenCalledWith('d9')
})
