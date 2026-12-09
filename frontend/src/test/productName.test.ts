import { expect, it } from 'vitest'

// DEF-037: the product is TuneLab. The landing footer's tagline
// ("TuneLab — Automated SLM Fine-Tuning Platform") is the one allowed use.
const sources = import.meta.glob(['/src/**/*.{ts,tsx}', '!/src/**/*.test.{ts,tsx}'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>

it('uses the TuneLab name instead of old product names', () => {
  const offenders = Object.entries(sources)
    .filter(([path]) => !path.endsWith('/landing/Footer.tsx'))
    .filter(([, text]) => /SLM Studio|SLM Fine-Tuning Platform/.test(text))
    .map(([path]) => path)
  expect(offenders).toEqual([])
})
