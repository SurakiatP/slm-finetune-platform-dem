import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiKeyManager } from './ApiKeyManager'

const mocks = vi.hoisted(() => ({ create: vi.fn(), revoke: vi.fn(), deployments: [] as Array<Record<string, unknown>>, keys: { items: [{ id: 'k1', name: 'Production', prefix: 'sk-slm-ab', last4: '1234', status: 'active', created_at: '2026-09-01', last_used_at: null }], total: 1, limit: 100, offset: 0 } }))
vi.mock('@/hooks/queries', () => ({
  useApiKeys: () => ({ data: mocks.keys, isLoading: false, isError: false }),
  useDeployments: () => ({ data: { items: mocks.deployments, total: mocks.deployments.length }, isLoading: false }),
  useCreateApiKey: () => ({ mutate: mocks.create, isPending: false, error: null }),
  useRevokeApiKey: () => ({ mutate: mocks.revoke, isPending: false, error: null }),
}))

vi.mock('@/i18n/LanguageContext', async () => {
  const { translations } = await import('@/i18n/translations')
  return { useLanguage: () => ({ language: 'en', t: (key: string) => translations.en[key] ?? key }) }
})

describe('ApiKeyManager', () => {
  beforeEach(() => { vi.clearAllMocks(); mocks.deployments = [] })

  it('shows only the masked backend key', () => {
    render(<ApiKeyManager />)
    expect(screen.getByText('Production')).toBeInTheDocument()
    expect(screen.getByText('sk-slm-ab••••1234')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /show real key/i })).not.toBeInTheDocument()
  })

  it('shows a newly created secret once and clears it when dismissed', () => {
    mocks.create.mockImplementation((_name, options) => options.onSuccess({ key: 'sk-slm-secret' }))
    render(<ApiKeyManager />)
    fireEvent.change(screen.getByPlaceholderText('e.g. local evaluation script'), { target: { value: 'Local test' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create key' }))
    expect(mocks.create).toHaveBeenCalledWith('Local test', expect.any(Object))
    expect(screen.getByText('sk-slm-secret')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'I saved it' }))
    expect(screen.queryByText('sk-slm-secret')).not.toBeInTheDocument()
  })

  it('uses the stable model id in the curl example, not the deployment id (DEF-035)', () => {
    mocks.deployments = [{ id: 'dep-111', model_artifact_id: 'art-222', status: 'running' }]
    render(<ApiKeyManager />)
    const example = screen.getByText(/chat\/completions/)
    expect(example.textContent).toContain('"model":"art-222"')
    expect(example.textContent).not.toContain('dep-111')
    expect(screen.getByText(/stays the same when you deploy the model again/)).toBeInTheDocument()
  })
})
