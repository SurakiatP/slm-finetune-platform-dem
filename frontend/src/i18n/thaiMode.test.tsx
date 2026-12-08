/**
 * UAT NAV-002 / DEF-001: screens rendered in Thai must not leak the English
 * strings found in round 3. One render per screen; each asserts the exact
 * English words reported are gone.
 */
import { render, renderHook, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import type { ReactNode } from 'react'
import { beforeEach, expect, it, vi } from 'vitest'
import type { Dataset, Evaluation, Training } from '@/api/types'
import { LanguageProvider } from '@/i18n/LanguageContext'
import { useTaskTypeLabel } from '@/lib/labels'
import { EvaluationTable } from '@/components/evaluation/EvaluationTable'
import { DatasetList } from '@/components/dataset/DatasetList'
import { SdgJobCard } from '@/components/dataset/SdgJobCard'
import { ExportEvalStageCard } from '@/components/project-pipeline/ExportEvalStageCard'
import { AutoPipelineStatus } from '@/components/model/AutoPipelineStatus'
import { ProjectActivityTable } from '@/components/usage/ProjectActivityTable'
import { ModelSelectionStep } from '@/components/new-project/ModelSelectionStep'

const dataset = {
  id: 'd1', project_id: 'p1', name: 'tickets', task_type: 'classification', source: 'sdg', status: 'running',
  num_samples: 0, generation_metadata: { celery_task_id: 'job-1' }, celery_task_id: 'job-1', parent_dataset_id: null,
  created_at: '2026-12-07T10:00:00Z', updated_at: '2026-12-07T10:00:00Z', error_message: null, storage_uri: null, size_bytes: null,
} as unknown as Dataset

vi.mock('@/hooks/queries', () => ({
  useTaskTypes: () => ({
    data: [
      { task_type: 'classification', display_name: 'Text Classification' },
      { task_type: 'tool_calling', display_name: 'Tool Calling' },
      { task_type: 'qa', display_name: 'Question Answering' },
    ],
  }),
  useBaseModels: () => ({
    data: [{ id: 'unsloth/Qwen2.5-0.5B-Instruct-bnb-4bit', display_name: 'Qwen2.5 0.5B', family: 'qwen', params_billions: 0.5, context_length: 32768, quantization: '4-bit', notes: 'Smallest option; useful for fast iteration on small datasets.' }],
    isLoading: false, isError: false,
  }),
  useDataset: () => ({ data: undefined }),
  useCancelEvaluation: () => ({ mutate: vi.fn(), isPending: false }),
  useCancelDatasetGeneration: () => ({ mutate: vi.fn(), isPending: false }),
  useDatasetDownload: () => ({ mutate: vi.fn(), isPending: false }),
  useDatasetDownloadUrl: () => ({ mutate: vi.fn(), isPending: false }),
  useDatasetPreview: () => ({ data: undefined }),
  useDatasetUsage: () => ({ data: undefined }),
  useDeleteDataset: () => ({ mutate: vi.fn(), isPending: false }),
  useDatasets: () => ({ data: { items: [dataset], total: 1 }, isLoading: false, isError: false }),
  useModels: () => ({ data: { items: [] } }),
  useTrainings: () => ({ data: { items: [] } }),
  useProjectActivity: () => ({
    data: { items: [{ id: 'a1', action: 'sdg.completed', resource_type: 'sdg', resource_id: 'd1', actor_id: null, outcome: 'success', metadata: null, created_at: '2026-12-07T10:00:00Z' }], total: 1 },
    isLoading: false, isError: false,
  }),
  queryKeys: { dataset: (id: string) => ['datasets', 'detail', id] },
}))
vi.mock('@/components/dataset/DatasetActions', () => ({ DatasetActions: () => null }))
vi.mock('@/hooks/useJobProgress', () => ({
  useJobProgress: () => ({
    socketOpen: true, completed: false, failed: false, error: null, exportProgress: null,
    sdg: { phase: 'generating', samples_target: 100, samples_generated: 40, samples_valid: 30, samples_rejected: 5, duplicates_removed: 5 },
  }),
}))

function wrap(children: ReactNode) {
  return (
    <QueryClientProvider client={new QueryClient()}>
      <LanguageProvider>
        <MemoryRouter>{children}</MemoryRouter>
      </LanguageProvider>
    </QueryClientProvider>
  )
}
const expectNoEnglish = (...words: string[]) => {
  for (const w of words) expect(screen.queryByText(w)).toBeNull()
}

beforeEach(() => localStorage.setItem('app-language', 'th'))

it('task type names are Thai', () => {
  const { result } = renderHook(() => useTaskTypeLabel(), { wrapper: ({ children }) => wrap(children) })
  expect(result.current('classification')).toBe('การจำแนกข้อความ')
  expect(result.current('tool_calling')).toBe('การเรียกใช้เครื่องมือ')
  expect(result.current('qa')).toBe('การถามตอบ')
})

it('evaluation table headers are Thai', () => {
  const ev = { id: 'e1', model_artifact_id: 'm1', dataset_id: 'd1', status: 'completed', llm_judge_score: null, created_at: '2026-12-07T10:00:00Z' } as Evaluation
  render(wrap(<EvaluationTable evaluations={[ev]} />))
  expectNoEnglish('LLM Judge', 'Created', 'Actions')
})

it('dataset list headers are Thai', () => {
  render(wrap(<DatasetList projectId="p1" />))
  expectNoEnglish('Name', 'Source', 'Status', 'Created', 'Actions')
})

it('SDG counters are Thai', () => {
  render(wrap(<SdgJobCard dataset={dataset} />))
  expectNoEnglish('Samples generated', 'valid', 'rejected', 'duplicates', 'live')
})

it('auto-pipeline badges are translated, not raw keys or English', () => {
  const training = {
    id: 't1', status: 'completed', mode: 'manual', config_json: {},
    auto_pipeline: { export: { status: 'completed', error: null }, evaluate: { status: 'skipped', skip_reason: null, error: null } },
  } as unknown as Training
  render(wrap(<ExportEvalStageCard training={training} />))
  expect(screen.queryByText(/pipelineHub\.autoStatus/)).toBeNull()
  expect(screen.getAllByText('เสร็จสิ้น').length).toBeGreaterThan(0)
  expect(screen.getAllByText('ข้าม').length).toBeGreaterThan(0)
})

it('model detail auto-pipeline badges are Thai', () => {
  render(wrap(<AutoPipelineStatus pipeline={{ export: { status: 'completed', error: null }, evaluate: { status: 'skipped', skip_reason: null, error: null } } as never} />))
  expectNoEnglish('completed', 'skipped')
})

it('activity for sdg.completed is Thai', () => {
  render(wrap(<ProjectActivityTable projectId="p1" />))
  expect(screen.getByText('การสร้างข้อมูลสังเคราะห์ · เสร็จสิ้น')).toBeInTheDocument()
})

it('base model notes in the wizard are Thai', () => {
  const form = { projectName: '', taskPrompt: '', taskType: 'qa', baseModel: null, maxSeqLength: null, seedDatasetId: null, trainingDatasetId: null, trainingDatasetStatus: null, templateDataset: null } as const
  render(wrap(<ModelSelectionStep formData={{ ...form }} updateForm={vi.fn()} />))
  expectNoEnglish('Smallest option; useful for fast iteration on small datasets.')
})
