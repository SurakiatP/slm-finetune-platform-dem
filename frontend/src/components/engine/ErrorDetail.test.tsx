import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { ErrorDetail } from './ErrorDetail'

vi.mock('@/i18n/LanguageContext', async () => {
  const { translations } = await import('@/i18n/translations')
  return { useLanguage: () => ({ language: 'th', t: (key: string) => translations.th[key] ?? key }) }
})

describe('ErrorDetail (DEF-001)', () => {
  it('shows the Thai text for a known reason instead of the English detail', () => {
    render(<ErrorDetail error={{ detail: 'no parseable rows in seed file', code: 'bad_request', reason: 'seed_unparseable' }} />)
    expect(screen.queryByText('no parseable rows in seed file')).not.toBeInTheDocument()
    expect(screen.getByText(/อ่านเป็น JSON/)).toBeInTheDocument()
  })

  it('falls back to the detail for an unknown reason', () => {
    render(<ErrorDetail error={{ detail: 'something new', reason: 'brand_new_code' }} />)
    expect(screen.getByText('something new')).toBeInTheDocument()
  })
})
