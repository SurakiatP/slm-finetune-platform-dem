import { expect, it } from 'vitest'
import type { JobStatus, Training } from '@/api/types'
import { pickRepresentativeTraining } from './trainingSelection'

const tr = (id: string, status: JobStatus, created_at: string) => ({ id, status, created_at }) as Training

it('prefers an older completed run over a newer cancelled duplicate', () => {
  const runs = [tr('done', 'completed', '2026-12-07T10:00:00Z'), tr('dup', 'cancelled', '2026-12-07T10:05:00Z')]
  expect(pickRepresentativeTraining(runs)?.id).toBe('done')
})

it('prefers a running run over a completed one', () => {
  const runs = [tr('done', 'completed', '2026-12-07T12:00:00Z'), tr('live', 'running', '2026-12-07T10:00:00Z')]
  expect(pickRepresentativeTraining(runs)?.id).toBe('live')
})

it('prefers failed over cancelled, and returns the latest cancelled when that is all there is', () => {
  expect(pickRepresentativeTraining([tr('f', 'failed', '2026-12-07T10:00:00Z'), tr('c', 'cancelled', '2026-12-07T11:00:00Z')])?.id).toBe('f')
  expect(pickRepresentativeTraining([tr('c1', 'cancelled', '2026-12-07T10:00:00Z'), tr('c2', 'cancelled', '2026-12-07T11:00:00Z')])?.id).toBe('c2')
  expect(pickRepresentativeTraining([])).toBeNull()
})
