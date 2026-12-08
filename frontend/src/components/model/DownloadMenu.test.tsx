import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import type { ModelArtifact } from '@/api/types'
import { LanguageProvider } from '@/i18n/LanguageContext'
import { DownloadMenu } from './DownloadMenu'

const state = vi.hoisted(() => ({ toast: vi.fn() }))
vi.mock('@/hooks/queries', () => ({
  useModelDownloadUrl: () => ({
    mutate: (_vars: unknown, opts: { onError: (e: Error) => void; onSettled: () => void }) => {
      opts.onError(new Error('MINIO_PUBLIC_URL is not configured'))
      opts.onSettled()
    },
  }),
}))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: state.toast }) }))

it('reports a download-link error as a toast, not inside the header button row', () => {
  localStorage.setItem('app-language', 'en')
  const { container } = render(
    <LanguageProvider>
      <div data-testid="header-actions"><DownloadMenu model={{ id: 'm1', gguf_uri: 's3://x', lora_adapter_uri: null } as ModelArtifact} /></div>
    </LanguageProvider>,
  )
  const trigger = screen.getByRole('button', { name: /download/i })
  fireEvent.keyDown(trigger, { key: 'Enter' })
  fireEvent.click(screen.getByRole('menuitem', { name: /gguf/i }))
  expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive', description: 'MINIO_PUBLIC_URL is not configured' }))
  expect(container.querySelector('[data-testid="header-actions"] [role="alert"]')).toBeNull()
})
