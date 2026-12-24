import assert from 'node:assert/strict'
import test from 'node:test'

import * as plugin from '../index.js'

function setup() {
  const handlers = new Map()
  const tools = []
  const ctx = {
    on(event, fn) {
      handlers.set(event, fn)
      return () => handlers.delete(event)
    },
    tools: {
      register(definition) {
        tools.push(definition)
      },
    },
    logger: { info() {} },
  }
  plugin.apply(ctx, {})
  return { handlers, tools }
}

const allow = async () => ({ kind: 'allow' })

test('registers three tools and the pre-execute sign gate', () => {
  const { handlers, tools } = setup()
  assert.deepEqual(tools.map((t) => t.name), ['xj_health', 'xj_et', 'xj_paradigm_match'])
  assert.equal(typeof handlers.get('tools/pre-execute'), 'function')
})

test('non-sign calls pass through to the next policy', async () => {
  const { handlers } = setup()
  const hook = handlers.get('tools/pre-execute')
  const pass = async (exec) => assert.deepEqual(await hook(exec, allow), { kind: 'allow' })

  await pass({ name: 'xj_health', arguments: {} })
  await pass({ name: 'xj_paradigm_match', arguments: { text: 'hi' } })
  await pass({ name: 'xj_et', arguments: { payload: { trace_id: 't1', artifact: {} } } })
  await pass({
    name: 'xj_et',
    arguments: { payload: { trace_id: 't1', artifact: {}, content_issue: { sign: false } } },
  })
  await pass({ name: 'xj_et', arguments: null })
})

test('signing xj_et asks with localized prompt and trace_id', async () => {
  const { handlers } = setup()
  const hook = handlers.get('tools/pre-execute')
  const decision = await hook(
    {
      name: 'xj_et',
      arguments: {
        payload: { trace_id: 'trace-123', artifact: { content: 'hi' }, content_issue: { sign: true } },
      },
    },
    allow,
  )
  assert.equal(decision.kind, 'ask')
  assert.match(decision.reason, /trace-123/)
  assert.match(decision.displayReason.zh, /trace-123/)
  assert.match(decision.displayReason.en, /trace-123/)
})

test('missing trace_id falls back and long trace_id is truncated', async () => {
  const { handlers } = setup()
  const hook = handlers.get('tools/pre-execute')

  const missing = await hook(
    { name: 'xj_et', arguments: { payload: { artifact: {}, content_issue: { sign: true } } } },
    allow,
  )
  assert.match(missing.displayReason.zh, /\(未提供\)/)

  const longTrace = 'x'.repeat(200)
  const truncated = await hook(
    {
      name: 'xj_et',
      arguments: { payload: { trace_id: longTrace, artifact: {}, content_issue: { sign: true } } },
    },
    allow,
  )
  assert.ok(truncated.displayReason.zh.includes('x'.repeat(64)))
  assert.ok(!truncated.displayReason.zh.includes('x'.repeat(65)))
})