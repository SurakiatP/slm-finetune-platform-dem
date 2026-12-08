import { expect, it } from 'vitest'
import type { Dataset } from '@/api/types'
import { buildRegenerateRequest } from './regenerateRequest'

const ds = (task_type: string, meta: Record<string, unknown>) =>
  ({ id: 'd1', project_id: 'p1', name: 'x', task_type, status: 'cancelled', generation_metadata: meta }) as unknown as Dataset
const opts = { numSamples: 100, holdoutSize: 0, datasetName: 'x-retry' }

it('rebuilds a description_only classification request from stored labels', () => {
  const req = buildRegenerateRequest(ds('classification', { sdg_mode: 'description_only', task_description: 'd', labels: ['a', 'b'] }), opts)
  expect(req).toMatchObject({ sdg_mode: 'description_only', classification_config: { labels: ['a', 'b'] }, num_samples: 100, dataset_name: 'x-retry' })
})

it('returns null when the original inputs cannot be recovered', () => {
  expect(buildRegenerateRequest(ds('tool_calling', { sdg_mode: 'description_only', task_description: 'd' }), opts)).toBeNull()
  expect(buildRegenerateRequest(ds('classification', { sdg_mode: 'with_seed', task_description: 'd' }), opts)).toBeNull()
  expect(buildRegenerateRequest(ds('qa', {}), opts)).toBeNull()
})

it('passes a holdout size through only when positive', () => {
  const req = buildRegenerateRequest(ds('qa', { sdg_mode: 'description_only', task_description: 'd' }), { ...opts, holdoutSize: 20 })
  expect(req).toMatchObject({ sdg_mode: 'description_only', holdout_size: 20 })
})
