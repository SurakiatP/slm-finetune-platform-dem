import { act, renderHook } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { useSingleFlight } from './useSingleFlight'

it('runs the action once when triggered three times in one tick', async () => {
  const fn = vi.fn(() => new Promise<string>(() => {}))
  const { result } = renderHook(() => useSingleFlight())
  act(() => {
    void result.current.run(fn)
    void result.current.run(fn)
    void result.current.run(fn)
  })
  expect(fn).toHaveBeenCalledTimes(1)
  expect(result.current.busy).toBe(true)
})

it('reuses one idempotency key per attempt and mints a new one after an error', async () => {
  const keys: string[] = []
  const { result } = renderHook(() => useSingleFlight())
  await act(async () => {
    await result.current.run(async (key) => { keys.push(key); throw new Error('boom') }).catch(() => {})
  })
  expect(result.current.busy).toBe(false)
  await act(async () => {
    await result.current.run(async (key) => { keys.push(key); return 1 })
  })
  expect(keys).toHaveLength(2)
  expect(keys[0]).not.toBe(keys[1])
})

it('stays locked after success until released', async () => {
  const fn = vi.fn(async () => 1)
  const { result } = renderHook(() => useSingleFlight())
  await act(async () => { await result.current.run(fn) })
  await act(async () => { await result.current.run(fn) })
  expect(fn).toHaveBeenCalledTimes(1)
  act(() => result.current.release())
  await act(async () => { await result.current.run(fn) })
  expect(fn).toHaveBeenCalledTimes(2)
})
