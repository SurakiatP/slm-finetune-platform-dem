import { expect, it } from 'vitest'
import { computeOverallScore, tooFewRowsPerClassIssue } from './qualityCalculator'

const classes = (...counts: number[]) => {
  const total = counts.reduce((s, c) => s + c, 0)
  return counts.map((count, i) => ({ label: `c${i}`, count, percent: +((count / total) * 100).toFixed(1) }))
}
const base = { duplicateRows: 0, missingLabels: 0, outliers: 0 }

it('scores a 10-row, 3-class dataset below the "fix" threshold (65), same rule as the Engine', () => {
  const dist = classes(4, 3, 3)
  expect(computeOverallScore({ ...base, classDistribution: dist, totalRows: 10 })).toBeLessThan(65)
  expect(tooFewRowsPerClassIssue(dist)?.severity).toBe('critical')
  expect(tooFewRowsPerClassIssue(dist)?.id).toBe('too_few_rows_per_class')
})

it('deducts 15 when the smallest class has 30–99 rows', () => {
  expect(computeOverallScore({ ...base, classDistribution: classes(50, 50, 50), totalRows: 150 })).toBe(85)
})

it('keeps a balanced 300-row, 3-class dataset at 100', () => {
  const dist = classes(100, 100, 100)
  expect(computeOverallScore({ ...base, classDistribution: dist, totalRows: 300 })).toBe(100)
  expect(tooFewRowsPerClassIssue(dist)).toBeNull()
})
