/**
 * Xj-engine × DeepSeek Harness 适配插件。
 *
 * 职责边界：
 *   插件只做「传输」——把模型给的 payload 交给 Python 侧的 engine.kernel.et()，
 *   再把引擎原样出参作为工具结果返回。不做本地裁决、不缓存、不重试。
 *   唯一的本地动作是宿主配置层的签发范围闸 signScope：只在转发前拦下
 *   超范围的 content_issue.sign=true（默认 off），不替代引擎自身的钩子与契约。
 *
 * 注册三个原生 JSON-Schema 工具：
 *   xj_health          引擎自检（版本 / 入口 / 数据库 / 密钥是否就绪）
 *   xj_et              唯一裁决口：契约校验 → 交付物校验 → 状态跃迁 → 路由门 → 签发 → 投递
 *   xj_paradigm_match  范式选型打分（matcher.decide）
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
const SIBLING_ENGINE_DIR = resolve(HERE, '..', 'Xj-engine')

/**
 * 本机路径缺省值：环境变量 → 插件同级 ../Xj-engine（仓库检出布局）→ $HOME 约定位置。
 * 不写死任何个人绝对路径；均可在 cordis.patch.yml / profile 覆盖层里配置。
 */
function defaultEngineDir() {
  if (process.env.XJ_ENGINE_DIR) return process.env.XJ_ENGINE_DIR
  if (existsSync(SIBLING_ENGINE_DIR)) return SIBLING_ENGINE_DIR
  return join(homedir(), 'dsh-skills', 'Xj-engine')
}

const DEFAULTS = {
  python: process.env.XJ_ENGINE_PYTHON || join(homedir(), '.venvs', 'xj-engine', 'bin', 'python'),
  engineDir: defaultEngineDir(),
  timeoutMs: 30_000,
  secretFile: process.env.XJ_ENGINE_SECRET_FILE || join(homedir(), '.dsh', 'xj-engine.secret'),
}

const SIGN_SCOPE_MODES = ['off', 'whitelist', 'all']

/** 把 `~/x` 这类路径展开成绝对路径。 */
function expandHome(value) {
  if (typeof value !== 'string') return ''
  if (value === '~') return homedir()
  if (value.startsWith('~/')) return join(homedir(), value.slice(2))
  return value
}

function stringList(value) {
  if (!Array.isArray(value)) return []
  return value.filter((item) => typeof item === 'string' && item.trim()).map((item) => item.trim())
}

/**
 * 解析插件层的签发范围闸（位于模型 payload 之外的宿主配置，模型无法自行放宽）。
 * 兼容两种写法：signScope: 'off' | 'whitelist' | 'all'，或
 * signScope: { mode, routes, tracePrefixes, nodeIds }。缺省 / 非法值一律按最严的 off。
 */
function resolveSignScope(raw) {
  const input = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const rawMode = typeof raw === 'string' ? raw : input.mode
  const mode = SIGN_SCOPE_MODES.includes(rawMode) ? rawMode : 'off'
  return {
    mode,
    routes: stringList(input.routes),
    tracePrefixes: stringList(input.tracePrefixes),
    nodeIds: stringList(input.nodeIds),
  }
}

/** 合并默认配置；所有路径在 apply 时一次性解析，运行期不再读配置。 */
function resolveConfig(raw) {
  const input = raw && typeof raw === 'object' ? raw : {}
  const engineDir = expandHome(input.engineDir) || DEFAULTS.engineDir
  const python = expandHome(input.python) || DEFAULTS.python
  const timeoutMs = Number.isFinite(input.timeoutMs) ? input.timeoutMs : DEFAULTS.timeoutMs
  const dbUrl = (typeof input.dbUrl === 'string' && input.dbUrl)
    || process.env.XJ_ENGINE_DB_URL
    || `sqlite:///${join(engineDir, 'data', 'engine.db')}`
  return {
    engineDir,
    python,
    timeoutMs,
    secretFile: expandHome(input.secretFile) || DEFAULTS.secretFile,
    secret: typeof input.secret === 'string' ? input.secret : '',
    dbUrl,
    runner: join(HERE, 'runner.py'),
    signScope: resolveSignScope(input.signScope),
  }
}

/** 该 payload 是否声明要签发（与引擎一致：content_issue.sign 为真即声明）。 */
function wantsSign(payload) {
  return Boolean(payload.content_issue && typeof payload.content_issue === 'object' && payload.content_issue.sign)
}

/**
 * 判断这次「声明签发」是否落在宿主配置的签发范围内。
 * off → 一律拒绝；all → 一律放行；whitelist → 配置了的维度必须全部命中（AND），
 * 三个维度全空按拒绝处理（fail-closed）。
 */
function checkSignScope(scope, payload) {
  if (scope.mode === 'all') return { allow: true, reason: '' }
  if (scope.mode !== 'whitelist') {
    return { allow: false, reason: 'signScope.mode=off：插件已禁止自动签发（content_issue.sign=true 在转发前被拦截）' }
  }
  const checks = []
  if (scope.routes.length) {
    const route = payload.gate_guard?.route ?? null
    checks.push({
      ok: scope.routes.includes(route),
      detail: `gate_guard.route=${JSON.stringify(route)} 不在 routes=${JSON.stringify(scope.routes)}`,
    })
  }
  if (scope.tracePrefixes.length) {
    const traceId = typeof payload.trace_id === 'string' ? payload.trace_id : ''
    checks.push({
      ok: scope.tracePrefixes.some((prefix) => traceId.startsWith(prefix)),
      detail: `trace_id=${JSON.stringify(traceId)} 未命中 tracePrefixes=${JSON.stringify(scope.tracePrefixes)}`,
    })
  }
  if (scope.nodeIds.length) {
    const nodeId = payload.chain?.node_id ?? null
    checks.push({
      ok: scope.nodeIds.includes(nodeId),
      detail: `chain.node_id=${JSON.stringify(nodeId)} 不在 nodeIds=${JSON.stringify(scope.nodeIds)}`,
    })
  }
  if (checks.length === 0) {
    return { allow: false, reason: 'signScope.mode=whitelist 但 routes / tracePrefixes / nodeIds 均为空，按拒绝处理' }
  }
  const missed = checks.filter((item) => !item.ok).map((item) => item.detail)
  if (missed.length) return { allow: false, reason: `signScope 白名单未命中：${missed.join('；')}` }
  return { allow: true, reason: '' }
}

/** 插件层拦截签发时返回与引擎出参同形的 block 结果（不调用引擎，不落 engine 审计）。 */
function signScopeBlock(payload, reason) {
  return {
    code: 'block',
    trace_id: payload.trace_id,
    parent_trace_id: typeof payload.parent_trace_id === 'string' ? payload.parent_trace_id : null,
    new_task_state: null,
    signed_artifact: null,
    gate_result: { pass: false, reason },
    validate_result: null,
    resource: null,
    issue_meta: null,
    receipt: null,
    delivery: null,
    failure_info: { error_msg: reason },
    audit_meta: payload.audit_meta && typeof payload.audit_meta === 'object' ? payload.audit_meta : null,
    task_result: null,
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
      + '宿主配置 signScope 默认 off：声明签发（content_issue.sign=true）但不在宿主放行范围的请求直接返回 code=block，不调用引擎。'
      + `payload 可用块：${PAYLOAD_FIELDS}。未知顶层字段会被契约直接拒绝。`,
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
      const payload = args.payload
      if (wantsSign(payload) && typeof payload.trace_id === 'string') {
        const verdict = checkSignScope(cfg.signScope, payload)
        if (!verdict.allow) return signScopeBlock(payload, verdict.reason)
      }
      return invoke(cfg, { op: 'et', payload }, exec.signal)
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

  const ready = `[xj-engine] 3 tools registered · engine=${cfg.engineDir} · python=${cfg.python} · signScope=${cfg.signScope.mode}`
  ctx.logger?.info?.(ready)
  console.log(ready)
}
