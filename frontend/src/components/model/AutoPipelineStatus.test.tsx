import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { AutoPipelineStatus } from '@/components/model/AutoPipelineStatus'

vi.mock('@/i18n/LanguageContext', () => ({
  useLanguage: () => ({ t: (key: string) => key }),
}))

describe('AutoPipelineStatus', () => {
  it('renders failed export and skipped evaluation details', () => {
    render(<AutoPipelineStatus pipeline={{
      export: {
        status: 'failed',
        artifact_id: null,
        error: 'Export worker failed',
      },
      evaluate: {
        status: 'skipped',
        evaluation_id: null,
        skip_reason: 'No holdout dataset was generated',
        error: null,
      },
    }} />)

    expect(screen.getByText('pipelineHub.autoStatus.failed')).toBeInTheDocument()
    expect(screen.getByText('pipelineHub.autoStatus.skipped')).toBeInTheDocument()
    expect(screen.getByText('Export worker failed')).toBeInTheDocument()
    expect(screen.getByText(/No holdout dataset was generated/)).toBeInTheDocument()
  })

  it('translates the skip reason by reason_code (DEF-001)', () => {
    render(<AutoPipelineStatus pipeline={{
      export: { status: 'completed', artifact_id: 'a1', error: null },
      evaluate: {
        status: 'skipped',
        evaluation_id: null,
        skip_reason: 'No holdout dataset found for training x',
        reason_code: 'no_holdout_dataset',
        error: null,
      },
    }} />)
    expect(screen.getByText(/pipelineHub\.skipReason\.no_holdout_dataset/)).toBeInTheDocument()
    expect(screen.queryByText(/No holdout dataset found/)).not.toBeInTheDocument()
  })
})
