import { expect, it } from 'vitest'
import type { Training } from '@/api/types'
import { manualConfigSummary } from './trainingConfig'

const tr = (mode: string, config_json: Record<string, unknown>) => ({ mode, config_json }) as unknown as Training

it('reads the epochs/grad_accum the server actually used from config_json', () => {
  expect(manualConfigSummary(tr('manual', { num_train_epochs: 12, gradient_accumulation_steps: 4, per_device_train_batch_size: 2 }))).toEqual({
    epochs: 12,
    gradAccum: 4,
    batchSize: 2,
  })
})

it('returns null for HPO runs and for configs without the fields', () => {
  expect(manualConfigSummary(tr('hpo', { num_train_epochs: 3 }))).toBeNull()
  expect(manualConfigSummary(tr('manual', {}))).toBeNull()
})
