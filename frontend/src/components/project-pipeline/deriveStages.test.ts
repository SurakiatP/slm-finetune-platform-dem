import { expect, it } from 'vitest'
import type { Dataset, JobStatus, Training } from '@/api/types'
import { computeStages, pickCurrentTraining } from './deriveStages'

const tr = (id: string, status: JobStatus, created_at: string, dataset_id = 'd1') => ({ id, status, created_at, dataset_id }) as Training

it('pickCurrentTraining keeps the completed run when a newer duplicate was cancelled', () => {
  const runs = [tr('done', 'completed', '2026-12-07T10:00:00Z'), tr('dup', 'cancelled', '2026-12-07T10:05:00Z'), tr('other', 'running', '2026-12-07T11:00:00Z', 'd2')]
  expect(pickCurrentTraining(runs, 'd1')?.id).toBe('done')
})

it('pickCurrentTraining prefers the running run over a completed one', () => {
  const runs = [tr('done', 'completed', '2026-12-07T12:00:00Z'), tr('live', 'running', '2026-12-07T10:00:00Z')]
  expect(pickCurrentTraining(runs, 'd1')?.id).toBe('live')
})

it('pickCurrentTraining returns the cancelled run when it is the only one', () => {
  expect(pickCurrentTraining([tr('c', 'cancelled', '2026-12-07T10:00:00Z')], 'd1')?.id).toBe('c')
})

const ds = (status: JobStatus) => ({ id: 'd1', status, created_at: '2026-12-07T09:00:00Z' }) as Dataset
it('computeStages smoke: completed dataset + completed training', () => {
  const stages = computeStages(null, ds('completed'), { ...tr('t', 'completed', '2026-12-07T10:00:00Z'), auto_pipeline: null } as Training)
  expect(stages.sdg).toBe('completed')
  expect(stages.training).toBe('completed')
})

it('computeStages maps cancelled SDG and cancelled training to "cancelled", not "failed"', () => {
  expect(computeStages(null, ds('cancelled'), null).sdg).toBe('cancelled')
  const stages = computeStages(null, ds('completed'), tr('t', 'cancelled', '2026-12-07T10:00:00Z'))
  expect(stages.training).toBe('cancelled')
  expect(computeStages(null, ds('failed'), null).sdg).toBe('failed')
})
