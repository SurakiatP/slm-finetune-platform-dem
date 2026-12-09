import { expect, it } from 'vitest'
import { normalizeToolDefinitions } from './toolDefinitions'

it('converts a JSON Schema parameters block into the server format', () => {
  const res = normalizeToolDefinitions([
    {
      name: 'get_order_status',
      description: 'Look up an order',
      parameters: { type: 'object', properties: { order_id: { type: 'string' } }, required: ['order_id'] },
    },
  ])
  expect(res).toEqual({
    tools: [{ name: 'get_order_status', description: 'Look up an order', parameters: { order_id: { type: 'string', required: true } } }],
  })
})

it('unwraps the OpenAI {type:"function", function:{...}} envelope', () => {
  const res = normalizeToolDefinitions([{ type: 'function', function: { name: 'a', description: 'b', parameters: {} } }])
  expect(res).toEqual({ tools: [{ name: 'a', description: 'b', parameters: {} }] })
})

it('flags an empty description with the tool index', () => {
  const res = normalizeToolDefinitions([{ name: 'a', description: 'ok' }, { name: 'b', description: ' ' }])
  expect(res).toEqual({ errorKey: 'sdgNoSeed.toolsErrDescription', index: 1 })
})

it('flags an unsupported parameter type and names the parameter', () => {
  const res = normalizeToolDefinitions([{ name: 'a', description: 'x', parameters: { order_id: { type: 'str' } } }])
  expect(res).toEqual({ errorKey: 'sdgNoSeed.toolsErrParamType', index: 0, param: 'order_id' })
})

it('rejects keys the server forbids', () => {
  const res = normalizeToolDefinitions([{ name: 'a', description: 'x', parameters: {}, returns: 'string' }])
  expect(res).toEqual({ errorKey: 'sdgNoSeed.toolsErrExtraKey', index: 0, param: 'returns' })
})

it('rejects non-arrays, empty arrays, missing and duplicate names', () => {
  expect(normalizeToolDefinitions({})).toEqual({ errorKey: 'sdgNoSeed.toolsError', index: -1 })
  expect(normalizeToolDefinitions([])).toEqual({ errorKey: 'sdgNoSeed.toolsError', index: -1 })
  expect(normalizeToolDefinitions([{ description: 'x' }])).toEqual({ errorKey: 'sdgNoSeed.toolsErrName', index: 0 })
  expect(normalizeToolDefinitions([{ name: 'a', description: 'x' }, { name: 'a', description: 'y' }])).toEqual({
    errorKey: 'sdgNoSeed.toolsErrDuplicate',
    index: 1,
  })
})
