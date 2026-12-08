import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import type { ProjectFormData } from '@/pages/NewProject'
import { LanguageProvider } from '@/i18n/LanguageContext'
import { ModelSelectionStep } from './ModelSelectionStep'

const state = vi.hoisted(() => ({ numSamples: 40 }))
vi.mock('@/hooks/queries', () => ({
  useBaseModels: () => ({ data: [], isLoading: false, isError: false }),
  useDataset: () => ({ data: { id: 'd1', num_samples: state.numSamples } }),
}))

const form: ProjectFormData = {
  projectName: 'p', taskPrompt: 'Classify tickets', taskType: 'classification', baseModel: null, maxSeqLength: null,
  seedDatasetId: null, trainingDatasetId: 'd1', trainingDatasetStatus: 'completed', templateDataset: null,
}

function mount(numSamples: number) {
  state.numSamples = numSamples
  localStorage.setItem('app-language', 'th')
  render(<LanguageProvider><ModelSelectionStep formData={form} updateForm={vi.fn()} /></LanguageProvider>)
}

it('warns that a 40-row dataset gets auto-sized epochs', () => {
  mount(40)
  expect(screen.getByText(/ชุดข้อมูลมี 40 แถว ระบบจะปรับจำนวน epoch ให้อัตโนมัติ/)).toBeInTheDocument()
})

it('does not warn for 500 rows', () => {
  mount(500)
  expect(screen.queryByText(/ระบบจะปรับจำนวน epoch/)).toBeNull()
})
