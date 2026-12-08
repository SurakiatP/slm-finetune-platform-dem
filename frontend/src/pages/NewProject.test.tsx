import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import NewProject, { type ProjectFormData } from './NewProject'
import { LanguageProvider } from '@/i18n/LanguageContext'

type StepProps = { updateForm: (p: Partial<ProjectFormData>) => void }
const state = vi.hoisted(() => ({
  createProject: vi.fn(async () => ({ id: 'p1', name: 'Ticket classifier', template_snapshot: null as unknown })),
  startTraining: vi.fn(() => new Promise(() => {})),
}))
vi.mock('@/hooks/queries', () => ({
  useCreateProject: () => ({ mutateAsync: state.createProject, isPending: false }),
  useStartTraining: () => ({ mutateAsync: state.startTraining, isPending: false }),
}))
vi.mock('@/components/new-project/TaskPromptStep', () => ({
  TaskPromptStep: ({ updateForm }: StepProps) => <button onClick={() => updateForm({ taskPrompt: 'Classify support tickets' })}>fill-prompt</button>,
}))
vi.mock('@/components/new-project/TaskSelectionStep', () => ({
  TaskSelectionStep: ({ updateForm }: StepProps) => <button onClick={() => updateForm({ taskType: 'classification' })}>pick-task</button>,
}))
vi.mock('@/components/new-project/DataUploadStep', () => ({
  DataUploadStep: ({ updateForm }: StepProps) => <button onClick={() => updateForm({ trainingDatasetId: 'd1', trainingDatasetStatus: 'completed' })}>pick-data</button>,
}))
vi.mock('@/components/new-project/ModelSelectionStep', () => ({
  ModelSelectionStep: ({ updateForm }: StepProps) => <button onClick={() => updateForm({ baseModel: 'qwen' })}>pick-model</button>,
}))

function mountWizard() {
  localStorage.setItem('app-language', 'en')
  render(<LanguageProvider><MemoryRouter><NewProject /></MemoryRouter></LanguageProvider>)
}

it('starts training once when the launch button is clicked three times in one tick', async () => {
  mountWizard()
  fireEvent.click(screen.getByText('fill-prompt'))
  fireEvent.click(screen.getByRole('button', { name: /next/i }))
  fireEvent.click(screen.getByText('pick-task'))
  fireEvent.click(screen.getByRole('button', { name: /next/i }))
  fireEvent.click(await screen.findByText('pick-data'))
  fireEvent.click(screen.getByRole('button', { name: /next/i }))
  fireEvent.click(screen.getByText('pick-model'))
  const launch = screen.getByRole('button', { name: /launch training/i })
  // One act = one tick: React cannot re-render the disabled button between clicks.
  act(() => {
    launch.click()
    launch.click()
    launch.click()
  })
  await waitFor(() => expect(state.startTraining).toHaveBeenCalledTimes(1))
  const call = state.startTraining.mock.calls[0] as unknown as [{ body: { dataset_id: string }; idempotencyKey: string }]
  expect(call[0].body.dataset_id).toBe('d1')
  expect(call[0].idempotencyKey).toEqual(expect.any(String))
})
