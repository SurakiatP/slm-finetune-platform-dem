import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'
import type { Dataset } from '@/api/types'
import DatasetInsights from './DatasetInsights'
import { LanguageProvider } from '@/i18n/LanguageContext'

const report = {
  overall_quality_score: 100, label_distribution: [], length_distribution: [], issues: [],
  row_count: 10, scanned_rows: 10, duplicate_rows: 0, scan_truncated: false,
}
const ds = (id: string, created_at: string, extra: Partial<Dataset> = {}) =>
  ({ id, name: `name-${id}`, source: 'sdg', parent_dataset_id: null, generation_metadata: null, num_samples: 10, created_at, ...extra }) as Dataset

const state = vi.hoisted(() => ({ datasets: [] as Dataset[], requested: [] as (string | undefined)[] }))
vi.mock('@/hooks/queries', () => ({
  useProject: () => ({ data: { id: 'p', name: 'Project' } }),
  useDatasets: () => ({ data: { items: state.datasets }, isError: false, refetch: vi.fn() }),
  useDatasetInsights: (id: string | undefined) => {
    state.requested.push(id)
    return id ? { data: report, isLoading: false, isError: false, refetch: vi.fn() } : { isLoading: true, isError: false, refetch: vi.fn() }
  },
}))
vi.mock('@/components/dataset/DatasetList', () => ({ DatasetList: () => null }))
vi.mock('@/components/motion', () => ({ PageTransition: ({ children }: { children: React.ReactNode }) => <>{children}</>, FadeIn: ({ children }: { children: React.ReactNode }) => <>{children}</> }))
vi.mock('recharts', () => {
  const Stub = ({ children }: { children?: React.ReactNode }) => <>{children}</>
  return { BarChart: Stub, Bar: Stub, XAxis: Stub, YAxis: Stub, CartesianGrid: Stub, Tooltip: Stub, ResponsiveContainer: Stub, Cell: Stub, PieChart: Stub, Pie: Stub }
})

function mount() {
  localStorage.setItem('app-language', 'th')
  render(<LanguageProvider><MemoryRouter initialEntries={['/projects/p/insights']}><Routes><Route path="/projects/:id/insights" element={<DatasetInsights />} /></Routes></MemoryRouter></LanguageProvider>)
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'ข้อมูลเชิงลึกของชุดข้อมูล' }), { button: 0, ctrlKey: false })
}

beforeEach(() => { state.requested = [] })

it('defaults to the latest training dataset, not a newer hold-out or seed', () => {
  state.datasets = [
    ds('holdout', '2026-12-07T12:00:00Z', { parent_dataset_id: 'train-new' }),
    ds('seed', '2026-12-07T11:30:00Z', { source: 'seed' }),
    ds('train-new', '2026-12-07T11:00:00Z'),
    ds('train-old', '2026-12-06T11:00:00Z'),
  ]
  mount()
  const requested = state.requested.filter(Boolean)
  expect(requested[requested.length - 1]).toBe('train-new')
  expect(screen.getByRole('link', { name: /เริ่มฝึก/ })).toBeInTheDocument()
})

it('labels a hold-out set as evaluation-only and hides the train button', () => {
  state.datasets = [ds('holdout', '2026-12-07T12:00:00Z', { generation_metadata: { role: 'holdout' } })]
  mount()
  expect(screen.getByText('ชุดสำหรับประเมินผล — ไม่ใช้ฝึก')).toBeInTheDocument()
  expect(screen.queryByText('พร้อมสำหรับการฝึก')).toBeNull()
  expect(screen.queryByRole('link', { name: /เริ่มฝึก/ })).toBeNull()
})
