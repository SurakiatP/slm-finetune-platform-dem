import { fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import type { Dataset, JobStatus, Training } from '@/api/types'
import { LanguageProvider } from '@/i18n/LanguageContext'
import { TrainingStageCard } from './TrainingStageCard'

vi.mock('@/components/training/TrainingCreateDialog', () => ({
  default: ({ open }: { open: boolean }) => (open ? <div>training-dialog-open</div> : null),
}))

const dataset = { id: 'd1', status: 'completed' } as Dataset
const training = (status: JobStatus) =>
  ({ id: 't1', status, dataset_id: 'd1', training_name: 'run-1', mode: 'manual', created_at: '2026-12-07T10:00:00Z' }) as Training

function mount(status: JobStatus, lang: 'en' | 'th' = 'en') {
  localStorage.setItem('app-language', lang)
  render(
    <QueryClientProvider client={new QueryClient()}>
      <LanguageProvider>
        <MemoryRouter>
          <TrainingStageCard projectId="p1" currentDataset={dataset} currentTraining={training(status)} />
        </MemoryRouter>
      </LanguageProvider>
    </QueryClientProvider>,
  )
}

it.each(['cancelled', 'failed'] as const)('offers "Restart training" after a %s run', (status) => {
  mount(status)
  fireEvent.click(screen.getByRole('button', { name: 'Restart training' }))
  expect(screen.getByText('training-dialog-open')).toBeInTheDocument()
})

it('shows the Thai restart label', () => {
  mount('cancelled', 'th')
  expect(screen.getByRole('button', { name: 'เริ่มการฝึกใหม่' })).toBeInTheDocument()
})

it('offers "Train again" after a completed run', () => {
  mount('completed')
  fireEvent.click(screen.getByRole('button', { name: 'Train again' }))
  expect(screen.getByText('training-dialog-open')).toBeInTheDocument()
})

it('offers no restart while a run is in progress', () => {
  mount('running')
  expect(screen.queryByRole('button', { name: /restart training|train again/i })).toBeNull()
})
