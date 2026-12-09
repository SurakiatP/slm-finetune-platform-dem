import { fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import NewProject from './NewProject'
import { LanguageProvider } from '@/i18n/LanguageContext'

const state = vi.hoisted(() => ({
  createProject: vi.fn(async () => ({
    id: 'p1',
    name: 'Support tickets',
    template_snapshot: { template_id: 'tpl', train_dataset_id: 'tpl-train', train_sample_count: 6000 },
  })),
}))
vi.mock('@/hooks/queries', () => ({
  useCreateProject: () => ({ mutateAsync: state.createProject, isPending: false }),
  useStartTraining: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useTaskExample: () => ({ data: undefined }),
  useSdgPipelineModels: () => ({ data: undefined }),
  useUploadSeedDataset: () => ({ mutate: vi.fn(), reset: vi.fn(), isPending: false, isError: false }),
  useGenerateDataset: () => ({ mutate: vi.fn(), isPending: false, isError: false }),
  queryKeys: { dataset: (id: string) => ['datasets', 'detail', id] },
}))
vi.mock('@/components/new-project/TaskPromptStep', () => ({ TaskPromptStep: () => null }))
vi.mock('@/components/new-project/TaskSelectionStep', () => ({ TaskSelectionStep: () => null }))
vi.mock('@/components/new-project/ModelSelectionStep', () => ({ ModelSelectionStep: () => null }))

const template = { id: 'tpl', version: '1', name: 'Support tickets', taskType: 'classification', prompt: 'Classify support tickets by team' }

it('uses the template training split instead of asking for an upload', async () => {
  localStorage.setItem('app-language', 'th')
  render(
    <QueryClientProvider client={new QueryClient()}>
      <LanguageProvider>
        <MemoryRouter initialEntries={[{ pathname: '/projects/new', state: { template } }]}>
          <NewProject />
        </MemoryRouter>
      </LanguageProvider>
    </QueryClientProvider>,
  )
  fireEvent.click(screen.getByRole('button', { name: /ถัดไป/ }))
  fireEvent.click(screen.getByRole('button', { name: /ถัดไป/ }))
  expect(await screen.findByText('ใช้ชุดข้อมูลจากเทมเพลต (train 6,000 แถว)')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /ถัดไป/ })).toBeEnabled()
  expect(screen.getByRole('button', { name: 'อัปโหลดข้อมูลของฉันแทน' })).toBeInTheDocument()
})
