import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import type { Dataset } from '@/api/types'
import { LanguageProvider } from '@/i18n/LanguageContext'
import { SdgStageCard } from './SdgStageCard'

const state = vi.hoisted(() => ({ mutate: vi.fn() }))
vi.mock('@/hooks/queries', () => ({
  useGenerateDataset: () => ({ mutate: state.mutate, isPending: false, isError: false, error: null, reset: vi.fn() }),
}))
vi.mock('@/components/dataset/SdgJobCard', () => ({ SdgJobCard: () => null }))

const cancelled = {
  id: 'd1',
  project_id: 'p1',
  name: 'tickets-training',
  task_type: 'classification',
  status: 'cancelled',
  num_samples: 0,
  generation_metadata: { sdg_mode: 'with_seed', task_description: 'Classify tickets', temperature: 0.7, requested_samples: 300, seed_dataset_id: 'seed-1' },
} as unknown as Dataset

function mount(lang: 'en' | 'th' = 'en') {
  localStorage.setItem('app-language', lang)
  render(<LanguageProvider><SdgStageCard currentDataset={cancelled} /></LanguageProvider>)
}

it('shows a cancelled SDG run as "Cancelled", not as an Error', () => {
  mount()
  expect(screen.queryByText('Error')).toBeNull()
  expect(screen.getByText('Cancelled')).toBeInTheDocument()
})

it('regenerates from the same seed', () => {
  mount('th')
  fireEvent.click(screen.getByRole('button', { name: 'สร้างข้อมูลใหม่' }))
  fireEvent.click(screen.getByRole('button', { name: 'เริ่มสร้างข้อมูล' }))
  expect(state.mutate).toHaveBeenCalledTimes(1)
  const body = (state.mutate.mock.calls[0] as unknown as [Record<string, unknown>])[0]
  expect(body).toMatchObject({
    project_id: 'p1',
    task_type: 'classification',
    sdg_mode: 'with_seed',
    seed_dataset_id: 'seed-1',
    task_description: 'Classify tickets',
    num_samples: 300,
    temperature: 0.7,
  })
})
