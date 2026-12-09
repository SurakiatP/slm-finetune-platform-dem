import { expect, it } from 'vitest'
import type { Dataset } from '@/api/types'
import { datasetRoleTag } from './labels'

const ds = (role: string | null, source = 'uploaded') =>
  ({ id: 'd', source, parent_dataset_id: null, generation_metadata: role ? { role } : null }) as unknown as Dataset

it('treats template validation/test splits as hold-out and train as training', () => {
  expect(datasetRoleTag(ds('validation'))).toBe('hold-out')
  expect(datasetRoleTag(ds('test'))).toBe('hold-out')
  expect(datasetRoleTag(ds('train'))).toBe('training')
  expect(datasetRoleTag(ds('holdout'))).toBe('hold-out')
  expect(datasetRoleTag(ds(null, 'seed'))).toBe('seed')
})
