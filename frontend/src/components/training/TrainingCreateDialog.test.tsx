import { act, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import TrainingCreateDialog from './TrainingCreateDialog'
import { LanguageProvider } from '@/i18n/LanguageContext'

const state = vi.hoisted(() => ({ mutateAsync: vi.fn(() => new Promise(() => {})) }))
vi.mock('@/hooks/queries', () => ({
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
