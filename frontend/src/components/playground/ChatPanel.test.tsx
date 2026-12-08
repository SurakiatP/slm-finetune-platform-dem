import { act, render, screen } from '@testing-library/react'
import { createRef } from 'react'
import { expect, it, vi } from 'vitest'
import { LanguageProvider } from '@/i18n/LanguageContext'
import { ChatPanel, type ChatPanelHandle } from './ChatPanel'

vi.mock('@/api/endpoints/inference', () => ({
  chatCompletions: vi.fn(),
  // Stream ends without a single content delta.
  streamChatCompletions: vi.fn(async () => ({ completion_tokens: 0 })),
}))

it('shows a placeholder when the model returns an empty reply', async () => {
  localStorage.setItem('app-language', 'th')
  const ref = createRef<ChatPanelHandle>()
  render(<LanguageProvider><ChatPanel ref={ref} modelId="m1" displayName="Model" /></LanguageProvider>)
  await act(async () => { ref.current?.send('สวัสดี') })
  expect(await screen.findByText('โมเดลไม่ได้ส่งข้อความกลับมา')).toBeInTheDocument()
})
