import { fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, expect, it, vi } from 'vitest'
import type { ProjectFormData } from '@/pages/NewProject'
import { LanguageProvider } from '@/i18n/LanguageContext'
import { DataUploadStep } from './DataUploadStep'

const state = vi.hoisted(() => ({
  upload: { mutate: vi.fn(), reset: vi.fn(), isPending: false, isError: false, error: null as unknown, data: undefined as unknown },
}))
vi.mock('@/hooks/queries', () => ({
  useTaskExample: () => ({ data: undefined }),
  useSdgPipelineModels: () => ({ data: undefined }),
  useUploadSeedDataset: () => state.upload,
  useGenerateDataset: () => ({ mutate: vi.fn(), isPending: false, isError: false }),
  queryKeys: { dataset: (id: string) => ['datasets', 'detail', id] },
}))

const baseForm: ProjectFormData = {
  projectName: 'p', taskPrompt: 'Classify tickets', taskType: 'classification', baseModel: null,
  maxSeqLength: null, seedDatasetId: null, trainingDatasetId: null, trainingDatasetStatus: null, templateDataset: null,
}

function mount(form: Partial<ProjectFormData> = {}) {
  localStorage.setItem('app-language', 'th')
  render(
    <QueryClientProvider client={new QueryClient()}>
      <LanguageProvider>
        <DataUploadStep formData={{ ...baseForm, ...form }} updateForm={vi.fn()} projectId="p1" />
      </LanguageProvider>
    </QueryClientProvider>,
  )
}

const fileList = (...files: File[]) => ({ length: files.length, item: (i: number) => files[i] ?? null }) as unknown as FileList

beforeEach(() => {
  state.upload = { mutate: vi.fn(), reset: vi.fn(), isPending: false, isError: false, error: null, data: undefined }
})

it('rejects a dropped .csv with a Thai message and does not upload', () => {
  mount()
  fireEvent.drop(screen.getByText('คลิกเพื่ออัปโหลด หรือลากไฟล์มาวาง'), { dataTransfer: { files: fileList(new File(['a,b'], 'seed.csv')) } })
  expect(screen.getByText(/รองรับเฉพาะ \.json, \.jsonl$/)).toBeInTheDocument()
  expect(screen.queryByText('seed.csv')).toBeNull()
  expect(state.upload.mutate).not.toHaveBeenCalled()
})

it('accepts .pdf for QA in the message', () => {
  mount({ taskType: 'qa' })
  fireEvent.drop(screen.getByText('คลิกเพื่ออัปโหลด หรือลากไฟล์มาวาง'), { dataTransfer: { files: fileList(new File(['a'], 'seed.docx')) } })
  expect(screen.getByText(/รองรับเฉพาะ \.json, \.jsonl, \.pdf/)).toBeInTheDocument()
})

it('clears the previous upload error when a new file is chosen', () => {
  state.upload.isError = true
  state.upload.error = new Error('no parseable rows in seed file')
  mount()
  fireEvent.drop(screen.getByText('คลิกเพื่ออัปโหลด หรือลากไฟล์มาวาง'), { dataTransfer: { files: fileList(new File(['{}'], 'seed.jsonl')) } })
  expect(state.upload.reset).toHaveBeenCalled()
})

it('warns about skipped unreadable lines and invalid rows after upload', () => {
  state.upload.data = { dataset_id: 's1', task_type: 'classification', num_samples: 2, invalid_rows: [3, 7, 9], unparseable_lines: [2, 5] }
  mount({ seedDatasetId: 's1' })
  expect(screen.getByText('ข้าม 2 บรรทัดที่อ่านไม่ได้ (บรรทัด 2, 5)')).toBeInTheDocument()
  expect(screen.getByText(/3 แถวไม่ผ่านการตรวจรูปแบบ/)).toBeInTheDocument()
})

function openToolsEditor() {
  mount({ taskType: 'tool_calling' })
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'ไม่มี seed (อธิบาย task)' }), { button: 0, ctrlKey: false })
  return screen.getByLabelText('นิยามเครื่องมือ (JSON)')
}

it('points at the tool and field the server would reject', () => {
  const editor = openToolsEditor()
  fireEvent.change(editor, { target: { value: '[{"name":"get_order_status","description":"","parameters":{}}]' } })
  expect(screen.getByText('เครื่องมือลำดับที่ 1: description ต้องไม่ว่าง')).toBeInTheDocument()
})

it('accepts a JSON Schema parameters block and normalises it on Format JSON', () => {
  const editor = openToolsEditor()
  fireEvent.change(editor, {
    target: { value: '[{"name":"get_order_status","description":"Look up","parameters":{"type":"object","properties":{"order_id":{"type":"string"}},"required":["order_id"]}}]' },
  })
  expect(screen.queryByText(/เครื่องมือลำดับที่/)).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'จัดรูปแบบ JSON' }))
  expect((editor as HTMLTextAreaElement).value).toContain('"required": true')
})
