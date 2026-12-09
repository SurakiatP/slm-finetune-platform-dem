import { act, fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import TrainingCreateDialog from './TrainingCreateDialog'
import { LanguageProvider } from '@/i18n/LanguageContext'

const state = vi.hoisted(() => ({ mutateAsync: vi.fn(() => new Promise(() => {})), numSamples: 500 }))
vi.mock('@/hooks/queries', () => ({
  useDataset: () => ({ data: { id: 'd', num_samples: state.numSamples } }),
  useProject: () => ({ data: { id: 'p', name: 'Ticket classifier' } }),
  useBaseModels: () => ({ data: [], isLoading: false }),
  useStartTraining: () => ({ mutateAsync: state.mutateAsync, isPending: false, error: null, reset: vi.fn() }),
}))

it('calls the start-training mutation once for three clicks in one tick', () => {
  localStorage.setItem('app-language', 'en')
  render(<LanguageProvider><TrainingCreateDialog projectId="p" datasetId="d" open onOpenChange={() => {}} /></LanguageProvider>)
  const submit = screen.getByRole('button', { name: /start training/i })
  // One act = one tick: React cannot re-render the disabled button between clicks.
  act(() => {
    submit.click()
    submit.click()
    submit.click()
  })
  expect(state.mutateAsync).toHaveBeenCalledTimes(1)
  const call = state.mutateAsync.mock.calls[0] as unknown as [{ idempotencyKey: string }]
  expect(call[0].idempotencyKey).toEqual(expect.any(String))
})

function mountDialog(numSamples: number, lang: 'en' | 'th' = 'th') {
  state.numSamples = numSamples
  state.mutateAsync.mockClear()
  localStorage.setItem('app-language', lang)
  render(<LanguageProvider><TrainingCreateDialog projectId="p" datasetId="d" open onOpenChange={() => {}} /></LanguageProvider>)
}

it('warns about a small dataset in manual mode and offers HPO', () => {
  mountDialog(40)
  expect(screen.getByText('ชุดข้อมูลมี 40 แถว ระบบจะปรับจำนวน epoch ให้อัตโนมัติ แนะนำให้ใช้ HPO')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'สลับไปใช้ HPO' }))
  expect(screen.queryByText(/ชุดข้อมูลมี 40 แถว/)).toBeNull()
})

it('does not warn for a 500-row dataset', () => {
  mountDialog(500)
  expect(screen.queryByText(/ระบบจะปรับจำนวน epoch/)).toBeNull()
})

it('leaves epochs and grad_accum to the server when the user keeps the defaults', () => {
  mountDialog(40, 'en')
  fireEvent.click(screen.getByRole('button', { name: /start training/i }))
  const call = state.mutateAsync.mock.calls[0] as unknown as [{ body: { manual_config: Record<string, unknown> } }]
  expect(call[0].body.manual_config).not.toHaveProperty('num_train_epochs')
  expect(call[0].body.manual_config).not.toHaveProperty('gradient_accumulation_steps')
  expect(call[0].body.manual_config).toHaveProperty('learning_rate', 0.0002)
})
