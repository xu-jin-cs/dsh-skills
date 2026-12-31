# Xj-engine 裁决引擎（Cordis 插件版）

与 [`../Xj-engine`](../Xj-engine) 同级并存的 DSH 接入层。Xj-engine 本体是 Python 包 + CLI，负责判定与签发；本目录是它的 Cordis 外壳，负责把 `engine.kernel.et()` 变成 DeepSeek Harness 的原生工具。

两者不是替代关系，是同一套引擎的两个入口：

```
Claude Code / Kimi / ZCode / 自研宿主 ──→ xj-engine CLI 或 import engine.kernel.et
                                              ↑
DeepSeek Harness（web / 桌面 / headless）──→ 本 bundle ──spawn──→ runner.py ──→ engine.kernel.et()
```

引擎只有一份，数据库只有一个（`engine.db`），签名密钥只有一份（`~/.dsh/xj-engine.secret`）。

## 链路

```
模型 → xj_et / xj_health / xj_paradigm_match（dsh 工具）
     → index.js（spawn，stdio JSON，30s 超时，abort 穿透；签发请求先过插件层 signScope）
     → runner.py（仅转发，无判定）
     → engine.kernel.et(payload)
     → 原样出参回传
```

`code=reject|block|timeout` 是**成功的业务结果**，不是工具异常；只有 runner 崩溃、超时、信号取消才会让工具报错。

## 安装

```bash
corepack enable pnpm

# 装进任意 profile（web / default / headless 各一次）；路径换成本机仓库位置
dsh plugin --profile web add ~/dsh-skills/Xj-engine-cordis

# 装完即选中；重启对应入口
dsh web
```

装好后侧边栏 **插件 → 已安装插件 → Xj-engine 裁决引擎（Cordis 插件版）**，整包一个开关；点进详情还有单行开关和「卸载」。开关走 HMR，拨动即装卸，不用重启。

## 使用步骤（截图）

1. **进插件页**：侧边栏「插件」→ 滚到底部「已安装插件」，卡片出现，右侧开关为开启态。

   ![已安装插件列表](images/01-plugins-installed.png)

2. **看组件**：点卡片进入详情，「包含的组件」显示 `dsh-bundle-xj-engine/plugin · 运行中`，这一行就是细粒度开关。

   ![插件详情](images/02-plugin-detail.png)

3. **拨开关**：拨到关，组件变「已关闭」，标题变「共 1 个 · 1 已停用」，三个工具当场卸载；再拨回即恢复，无需重启。

   ![关闭状态](images/03-switch-off.png)

## 插件市场

插件页「发现」按 名称 / 标题（权重 3）、关键词（2）、描述与分类标签（1）匹配，默认按相关度排序。市场标题定为「裁决引擎」，分类归 `workflow`（工作流与协作）；能力词同时写进标题和关键词：

| 想找什么 | 命中词 |
|---|---|
| 裁决 / 准入 | `裁决`、`准入`、`准入裁决`、`adjudication` |
| 交付门禁 / 质量门 | `交付门禁`、`门禁`、`质量门`、`delivery-gate` |
| 签发 / 审计 | `签发`、`交付物签发`、`审计`、`signing`、`audit` |
| 引擎 / 工作流 | `引擎`、`裁决引擎`、`执行引擎`、`工作流`、`编排`、`运行时`、`engine`、`runtime`、`workflow`、`orchestration` |
| 接入方式 | `xj-engine`、`cordis`、`dsh-bundle`、`python-bridge` |

自带索引地址（插件 → 实验性插件 → 打开「自定义插件市场」→ 发现 → 添加索引源）：

```text
https://xu-jin-cs.github.io/dsh-skills/Xj-engine-cordis/market/index.json
```

索引为 DSH 格式 1，已用 DSH 自带的 `parseMarketIndex` 校验；版本固定到 Git 提交，安装目标是 `git+https://github.com/xu-jin-cs/dsh-skills.git#<commit>&path:/Xj-engine-cordis`。

## 开关与作用域

| 层 | 位置 | 范围 |
|---|---|---|
| bundle 开关 | 插件页「已安装插件」 | 该 profile 的全部会话 |
| 单行开关 | 插件详情 → 包含的组件 | 同上，粒度到 `xj-engine` 这一行 |
| 机器级全局 | `~/.dsh/cordis.patch.yml` | 所有 profile，但不在插件页显示开关 |

`web`、`default`（桌面端）、`headless` 是三个独立 profile，各自一个开关。要"一处关全部"，只能走 home patch，代价是插件页那张卡片消失。

## 配置

本机路径全部可配置，插件包内**不含任何个人绝对路径**。自带 `cordis.patch.yml` 用 DSH loader 支持的 `!!js` 表达式在加载时解析：环境变量优先，缺省按当前用户 `$HOME` 的约定位置。也可在本机 profile 的 `~/.dsh/profiles/<name>/cordis.patch.yml` 用同 `id: xj-engine` 覆盖。

| 键 | 环境变量 | 默认 | 说明 |
|---|---|---|---|
| `engineDir` | `XJ_ENGINE_DIR` | `~/dsh-skills/Xj-engine` | runner 工作目录，也是默认数据库位置；config 未给该项时 index.js 依次回退环境变量 → 插件同级 `../Xj-engine` → 该路径 |
| `python` | `XJ_ENGINE_PYTHON` | `~/.venvs/xj-engine/bin/python` | 必须能 `import engine` |
| `dbUrl` | `XJ_ENGINE_DB_URL` | `sqlite:///<engineDir>/data/engine.db` | SQLAlchemy URL，**不是**裸路径 |
| `secretFile` | `XJ_ENGINE_SECRET_FILE` | `~/.dsh/xj-engine.secret` | 签发密钥；也可用 `secret` 明文或环境 `AGENT_ENGINE_SECRET` |
| `timeoutMs` | — | `30000` | 单次调用墙钟预算，超时 SIGKILL |
| `signScope` | — | `{ mode: 'off' }` | 插件层自动签发范围闸，见下节 |

自带 `cordis.patch.yml` 里的路径写法（已去除 `/Users/...` 个人绝对路径）：

```yaml
engineDir: !!js "process.env.XJ_ENGINE_DIR || (process.env.HOME || process.env.USERPROFILE) + '/dsh-skills/Xj-engine'"
python: !!js "process.env.XJ_ENGINE_PYTHON || (process.env.HOME || process.env.USERPROFILE) + '/.venvs/xj-engine/bin/python'"
dbUrl: !!js "process.env.XJ_ENGINE_DB_URL || 'sqlite:///' + (process.env.XJ_ENGINE_DIR || (process.env.HOME || process.env.USERPROFILE) + '/dsh-skills/Xj-engine') + '/data/engine.db'"
secretFile: !!js "process.env.XJ_ENGINE_SECRET_FILE || (process.env.HOME || process.env.USERPROFILE) + '/.dsh/xj-engine.secret'"
```

要改路径或签发范围，在本机 profile 的 `cordis.patch.yml` 覆盖即可。注意 DSH 的 patch 会**整体替换**该行 `config`（不是深度合并），覆盖时需重述全部键：

```yaml
- id: xj-engine
  config:
    engineDir: !!js "process.env.XJ_ENGINE_DIR || (process.env.HOME || process.env.USERPROFILE) + '/dsh-skills/Xj-engine'"
    python: !!js "process.env.XJ_ENGINE_PYTHON || (process.env.HOME || process.env.USERPROFILE) + '/.venvs/xj-engine/bin/python'"
    dbUrl: !!js "process.env.XJ_ENGINE_DB_URL || 'sqlite:///' + (process.env.XJ_ENGINE_DIR || (process.env.HOME || process.env.USERPROFILE) + '/dsh-skills/Xj-engine') + '/data/engine.db'"
    secretFile: !!js "process.env.XJ_ENGINE_SECRET_FILE || (process.env.HOME || process.env.USERPROFILE) + '/.dsh/xj-engine.secret'"
    timeoutMs: 30000
    signScope:
      mode: whitelist
      routes: ['release']
      tracePrefixes: ['proj-']
      nodeIds: []
```

## 首次启用与自动签发范围

`signScope` 是插件层的签发范围闸，位于模型 payload 之外的宿主配置里，模型无法通过 payload 自行放宽。它在 `xj_et` 转发之前生效：只要 `payload.content_issue.sign` 为真就检查，超范围直接返回 `code=block`、`signed_artifact=null`（`gate_result.reason` / `failure_info.error_msg` 写明原因），不调用 `runner.py` 与引擎，因此也不会写入 `engine_audit_events`；没有签发声明（或 `sign` 非 true）的 `xj_et`、`xj_health`、`xj_paradigm_match` 不受影响。

| `signScope.mode` | 行为 |
|---|---|
| `off`（默认） | 一律不签发：任何 `content_issue.sign=true` 都被插件拦截为 `code=block` |
| `whitelist` | 只在命中白名单范围时放行签发；配置了的维度必须全部命中（AND），三个维度全空按拒绝处理（fail-closed） |
| `all` | 不限制签发（等同 0.1.0 的行为） |

`whitelist` 的三个维度（都可选，填了才参与判断）：

- `routes`：`payload.gate_guard.route` 必须在列表内；
- `tracePrefixes`：`payload.trace_id` 必须以其中某个前缀开头；
- `nodeIds`：`payload.chain.node_id` 必须在列表内。

推荐首次启用顺序：

1. **保持默认 `mode: off`**，用 `xj_health` 与 `sign=false` 的 `xj_et` 确认引擎、数据库、密钥接通（插件页整包开关可随时停用）；
2. 明确要走签发的流程后，在 profile 的 `cordis.patch.yml` 按上节示例改成 `mode: whitelist` 并只给一个小范围（如 `routes: ['release']` 或 `tracePrefixes: ['proj-']`）；
3. 跑通后再按需扩大白名单，确需完全放开才改 `mode: all`。

## 工具

| 工具 | 入参 | 出参 |
|---|---|---|
| `xj_health` | 无 | 版本 / 入口 / 数据库 / python / 密钥是否就绪 |
| `xj_et` | `payload`（完整 ET Payload） | `code` / `signed_artifact` / `issue_meta` / `receipt` / `validate_result` / `gate_result` / `delivery` / `failure_info` |
| `xj_paradigm_match` | `text`，可选 `override` / `mode` | `paradigm` / `decision` / `scores` / `confidence` / `warnings` |

## 结构

```
Xj-engine-cordis/
├── package.json          # dsh.bundle.patch 清单 + locale 元数据
├── cordis.patch.yml      # 装载层：插入 id=xj-engine 一行（路径全部可配置）
├── index.js              # Cordis 插件：注册三个原生 JSON-Schema 工具 + signScope 签发范围闸
├── runner.py             # stdio 桥：一次进程一次调用
├── locale/en.json        # 插件页显示名（英）
├── locale/zh.json        # 插件页显示名（中）
├── images/               # 使用步骤截图
├── market/index.json     # 插件市场索引（格式 1）
├── market/icon.svg       # 市场卡片图标
├── LICENSE               # 与仓库根一致的许可证
└── README.md
```

## 自检

```bash
echo '{"op":"health"}' | ~/.venvs/xj-engine/bin/python runner.py
echo '{"op":"et","payload":{"trace_id":"t1","artifact":{"content":"hi"},"content_issue":{"sign":true}}}' \
  | AGENT_ENGINE_SECRET=dev XJ_ENGINE_DB_URL="sqlite:////tmp/xj.db" ~/.venvs/xj-engine/bin/python runner.py
```

## 边界

- 引擎不执行任何业务动作：写文件、跑测试、调模型都在宿主侧，插件只把宿主产出的 artifact 送审。
- 插件不读会话、不落盘、不记录工具调用；审计在引擎的 `engine_audit_events` 表里，按 `trace_id` 复现。唯一例外是插件层 `signScope` 拦截：在调用引擎之前返回 `code=block`，不进入引擎审计。
- 一个 Python 进程处理一次调用，无常驻状态，进程可随时被杀。

许可：MIT，见仓库根 [`../LICENSE`](../LICENSE)。
