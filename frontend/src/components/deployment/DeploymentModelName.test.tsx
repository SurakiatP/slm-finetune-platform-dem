import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { DeploymentModelName } from './DeploymentModelName'

vi.mock('@/hooks/queries', () => ({
  useModel: (id: string) => ({ data: id ? { id, training_job_id: 'tr-7', name: 'artifact-raw-name' } : undefined }),
}))

it('uses the name already known from the model list', () => {
  render(<DeploymentModelName artifactId="m1" knownName="qa-policy-v4" fallback="deploy-1" trainingNames={{}} />)
  expect(screen.getByText('qa-policy-v4')).toBeInTheDocument()
})

it('looks up a model missing from the list instead of showing an id', () => {
  render(<DeploymentModelName artifactId="m2" knownName={undefined} fallback="3f2a9c1e-0000-4000-8000-000000000000" trainingNames={{ 'tr-7': 'support-bot' }} />)
  expect(screen.getByText('support-bot')).toBeInTheDocument()
})
