/**
 * Xj-engine × DeepSeek Harness 适配插件。
 *
 * 职责边界：
 *   插件只做「传输」——把模型给的 payload 交给 Python 侧的 engine.kernel.et()，
 *   再把引擎原样出参作为工具结果返回。不做本地裁决、不缓存、不重试。
 *
 * 注册三个原生 JSON-Schema 工具：
 *   xj_health          引擎自检（版本 / 入口 / 数据库 / 密钥是否就绪）
 *   xj_et              唯一裁决口：契约校验 → 交付物校验 → 状态跃迁 → 路由门 → 签发 → 投递
 *   xj_paradigm_match  范式选型打分（matcher.decide）
 *
 * 签发确认：tools/pre-execute 钩子拦截 xj_et + payload.content_issue.sign=true 的调用，
 * 返回 ask 交给 DSH 原生审批（ctx.approval → Web 审批卡），用户允许一次才执行；
 * 无审批通道 / 无 agent / 策略 never / 拒绝 / 取消均由 DSH 流水线按拒绝关闭。
 */
import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const name = 'xj-engine'
export const inject = ['tools']

const HERE = fileURLToPath(new URL('.', import.meta.url))
const MAX_STDOUT_BYTES = 8 * 1024 * 1024
const MAX_STDERR_BYTES = 64 * 1024

const DEFAULTS = {
  python: join(homedir(), '.venvs', 'xj-engine', 'bin', 'python'),
  engineDir: resolve(HERE, '..', '..'),
  timeoutMs: 30_000,
  secretFile: join(homedir(), '.dsh', 'xj-engine.secret'),
}

/** 把 `~/x` 这类路径展开成绝对路径。 */
function expandHome(value) {
  if (typeof value !== 'string') return ''
  if (value === '~') return homedir()
  if (value.startsWith('~/')) return join(homedir(), value.slice(2))
  return value
}

/** 合并默认配置；所有路径在 apply 时一次性解析，运行期不再读配置。 */
function resolveConfig(raw) {
  const input = raw && typeof raw === 'object' ? raw : {}
  const engineDir = expandHome(input.engineDir) || DEFAULTS.engineDir
  const python = expandHome(input.python) || DEFAULTS.python
  const timeoutMs = Number.isFinite(input.timeoutMs) ? input.timeoutMs : DEFAULTS.timeoutMs
  return {
    engineDir,
    python,
    timeoutMs,
    secretFile: expandHome(input.secretFile) || DEFAULTS.secretFile,
    secret: typeof input.secret === 'string' ? input.secret : '',
    dbUrl: typeof input.dbUrl === 'string' && input.dbUrl ? input.dbUrl : `sqlite:///${join(engineDir, 'data', 'engine.db')}`,
    runner: join(HERE, 'runner.py'),
  }
}

/** 密钥优先级：配置明文 > 密钥文件 > dsh 进程环境变量。 */
function readSecret(cfg) {
  if (cfg.secret) return cfg.secret
  try {
    if (existsSync(cfg.secretFile)) {
      const value = readFileSync(cfg.secretFile, 'utf8').trim()
      if (value) return value
    }
  } catch {
    // 读不到就退回环境变量，让引擎自己报 SecretMissingError
  }
  return typeof process.env.AGENT_ENGINE_SECRET === 'string' ? process.env.AGENT_ENGINE_SECRET : ''
}

/** 构造 AbortError，保持与 dsh 工具管线的取消语义一致。 */
function abortError(signal) {
  const error = new Error(signal?.reason ? String(signal.reason) : 'xj-engine 调用已取消')
  error.name = 'AbortError'
  return error
}

/**
 * 启动一次 runner.py，写入请求、读回结构化响应。
 * 超时与 exec.signal 都会 SIGKILL 子进程，避免留下孤儿 Python。
 */
function invoke(cfg, request, signal) {
  return new Promise((settle, fail) => {
    if (signal?.aborted) {
      fail(abortError(signal))
      return
    }

    const child = spawn(cfg.python, [cfg.runner], {
      cwd: cfg.engineDir,
      env: {
        ...process.env,
        AGENT_ENGINE_SECRET: readSecret(cfg),
        XJ_ENGINE_DB_URL: cfg.dbUrl,
        PYTHONUNBUFFERED: '1',
      },
      stdio: ['pipe', 'pipe', 'pipe'],
    })

    let stdout = ''
    let stderr = ''
    let settled = false
    let timer

    const cleanup = () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
    }
    const finish = (fn, value) => {
      if (settled) return
      settled = true
      cleanup()
      fn(value)
    }
    const onAbort = () => {
      child.kill('SIGKILL')
      finish(fail, abortError(signal))
    }

    timer = setTimeout(() => {
      child.kill('SIGKILL')
      finish(fail, new Error(`xj-engine 调用超时（>${cfg.timeoutMs}ms）`))
    }, cfg.timeoutMs)
    signal?.addEventListener('abort', onAbort, { once: true })

    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (chunk) => {
      stdout += chunk
      if (stdout.length > MAX_STDOUT_BYTES) {
        child.kill('SIGKILL')
        finish(fail, new Error('xj-engine 输出超过 8MB 上限'))
      }
    })
    child.stderr.on('data', (chunk) => {
      if (stderr.length < MAX_STDERR_BYTES) stderr = (stderr + chunk).slice(0, MAX_STDERR_BYTES)
    })
    child.on('error', (error) => finish(fail, error))
    child.on('close', (code) => {
      if (settled) return
      let parsed
      try {
        parsed = JSON.parse(stdout)
      } catch {
        const tail = stderr.trim() || stdout.slice(0, 500) || '无输出'
        finish(fail, new Error(`xj-engine runner 异常退出（code=${code}）：${tail}`))
        return
      }
      if (!parsed || parsed.ok !== true) {
        const detail = parsed?.error ?? {}
        const error = new Error(detail.message || `xj-engine 调用失败（op=${request.op}）`)
        error.name = detail.type || 'XjEngineError'
        if (Array.isArray(detail.errors)) error.errors = detail.errors
        finish(fail, error)
        return
      }
      finish(settle, parsed.data)
    })

    child.stdin.on('error', () => {})
    child.stdin.end(JSON.stringify(request))
  })
}

const JSON_OBJECT_OUTPUT = {
  schema: { type: 'object', additionalProperties: true },
  render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
}

const PAYLOAD_FIELDS = [
  'trace_id（必填）',
  'artifact（必填，交付物本体，也是签名对象）',
  'artifact_validate（14 原语 checks，失败 → reject）',
  'state_intercept（current_state / target_state / allowed_pairs，违规 → block）',
  'gate_guard（route / route_whitelist / rate_current）',
  'content_issue（sign / algo / secret，产出 signed_artifact + issue_meta）',
  'chain（node_id / seq / prev_receipt，节点链回执）',
  'resource_control（并发 / token / 花费 / 模型白名单）',
  'delivery（next_handler / require_ack / 脱敏）',
  'task（complete / cancel / archive）',
  'failure_policy、audit_meta、debug',
].join('；')

/** 注册三个工具。dispose 时 Cordis 自动注销。 */
export function apply(ctx, config) {
  const cfg = resolveConfig(config)

  // 授权判断：仅 xj_et 且 payload.content_issue.sign === true 的调用需要用户确认。
  // 返回 ask → DSH 工具流水线经 ctx.approval 弹审批卡，allowed-once 才放行，其余一律拒绝关闭。
  ctx.on('tools/pre-execute', async (exec, next) => {
    if (exec.name !== 'xj_et') return next()
    const payload = exec.arguments && typeof exec.arguments === 'object' ? exec.arguments.payload : undefined
    const issue = payload && typeof payload === 'object' ? payload.content_issue : undefined
    if (!issue || issue.sign !== true) return next()
    const rawTrace = typeof payload.trace_id === 'string' ? payload.trace_id.trim() : ''
    const trace = (rawTrace || '(未提供)').slice(0, 64)
    return {
      kind: 'ask',
      reason: `xj_et requests artifact signing for trace ${trace}`,
      displayReason: {
        zh: `Xj-engine 请求对本次交付物签发（trace_id: ${trace}）。是否允许？`,
        en: `Xj-engine requests to sign the artifact for trace ${trace}. Allow this signing?`,
      },
    }
  })

  ctx.tools.register({
    name: 'xj_health',
    description: 'Xj-engine 自检：返回引擎版本、唯一入口 engine.kernel.et、数据库地址、python 版本，以及签发密钥是否已配置。在首次使用 xj_et 之前或判定异常时调用。',
    parameters: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    output: JSON_OBJECT_OUTPUT,
    async execute(_args, exec) {
      return invoke(cfg, { op: 'health' }, exec.signal)
    },
  })

  ctx.tools.register({
    name: 'xj_et',
    description:
      '把一次流程节点的 payload 交给 Xj-engine 做唯一裁决口：契约校验 → 交付物校验（14 原语实测）→ 状态跃迁校验 → 路由门 → 内容签发 → 下游投递。'
      + '返回固定字段 code（success / reject / block / timeout / error）、signed_artifact、issue_meta、receipt、validate_result、gate_result、delivery、failure_info。'
      + `payload 可用块：${PAYLOAD_FIELDS}。未知顶层字段会被契约直接拒绝。`
      + '声明 content_issue.sign=true 的调用会先触发 DSH 审批：用户允许一次后才会执行签发，拒绝/取消/无审批通道时不执行。',
    parameters: {
      type: 'object',
      properties: {
        payload: {
          type: 'object',
          description: '完整 ET Payload：必须含 trace_id 与 artifact，其余块按本次流程声明。',
          additionalProperties: true,
        },
      },
      required: ['payload'],
      additionalProperties: false,
    },
    output: JSON_OBJECT_OUTPUT,
    async execute(args, exec) {
      if (!args || typeof args.payload !== 'object' || args.payload === null || Array.isArray(args.payload)) {
        throw new Error('payload 必须是 JSON 对象')
      }
      return invoke(cfg, { op: 'et', payload: args.payload }, exec.signal)
    },
  })

  ctx.tools.register({
    name: 'xj_paradigm_match',
    description: '范式选型打分：输入一段任务描述，返回 matcher 的决策结果（paradigm / decision / scores / top / second / confidence / tie / warnings）。用于在开工前判断该用哪种范式。',
    parameters: {
      type: 'object',
      properties: {
        text: { type: 'string', description: '任务描述原文，例如“帮我查一下昨天入库多少条”。' },
        override: { type: 'string', description: '可选：强制指定范式，跳过打分结果。' },
        mode: { type: 'string', description: '可选：限定打分模式（与 matcher.decide 的 mode 参数一致）。' },
      },
      required: ['text'],
      additionalProperties: false,
    },
    output: JSON_OBJECT_OUTPUT,
    async execute(args, exec) {
      if (typeof args?.text !== 'string' || !args.text.trim()) {
        throw new Error('text 必须是非空字符串')
      }
      return invoke(cfg, { op: 'paradigm_match', text: args.text, override: args.override, mode: args.mode }, exec.signal)
    },
  })

  const ready = `[xj-engine] 3 tools registered · engine=${cfg.engineDir} · python=${cfg.python}`
  ctx.logger?.info?.(ready)
  console.log(ready)
}
