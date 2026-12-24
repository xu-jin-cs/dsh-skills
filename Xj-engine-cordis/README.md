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
     → index.js（spawn，stdio JSON，30s 超时，abort 穿透）
     → runner.py（仅转发，无判定）
     → engine.kernel.et(payload)
     → 原样出参回传
```

`xj_et` 声明 `content_issue.sign=true` 时，调用会在 `tools/pre-execute` 先被拦到 DSH 原生审批（见「签发确认」），用户允许一次才进入下面链路。

`code=reject|block|timeout` 是**成功的业务结果**，不是工具异常；只有 runner 崩溃、超时、信号取消才会让工具报错。

## 安装

```bash
corepack enable pnpm

# 装进任意 profile（web / default / headless 各一次）
dsh plugin --profile web add /Users/xujin/dsh-skills/Xj-engine-cordis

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

## 签发确认

模型发起签发（`xj_et` 的 `payload.content_issue.sign === true`）时，插件不直接放行，而是通过 `tools/pre-execute` 钩子返回 DSH 的 `ask` 决定，交给宿主原生审批：

- 审批卡（`@deepseek-ai/dsh-client-ui-approval`）显示本次签发说明与 `trace_id`，用户点「允许一次」才执行；点「拒绝」或按 Esc 即拒绝。
- 批准只对本次调用有效（`allowed-once`），下一次签发重新询问。
- 没有可用审批通道、无会话 agent、会话审批策略为 `never`（如 headless 无人值守）、用户拒绝或取消时，一律拒绝关闭：工具主体不执行，引擎收不到 payload，不会产出 `signed_artifact`。
- 其余两个工具与不声明签发的 `xj_et` 不弹确认。
- 审批请求与结果写入会话审计日志（`approval/asked` / `approval/decided`）。

签名密钥（hmac-sha256）只从本机配置读取，由 Node 进程注入 `runner.py` 子进程，模型拿不到；缺密钥时引擎直接报 `SecretMissingError`（`code=error`），不会回落默认密钥。

## 配置

配置写在自带的 `cordis.patch.yml`，装进 profile 后可用同 id 覆盖。

| 键 | 默认 | 说明 |
|---|---|---|
| `engineDir` | `../Xj-engine` | runner 工作目录，也是默认数据库位置 |
| `python` | `~/.venvs/xj-engine/bin/python` | 必须能 `import engine` |
| `dbUrl` | `sqlite:///<engineDir>/data/engine.db` | SQLAlchemy URL，**不是**裸路径 |
| `secretFile` | `~/.dsh/xj-engine.secret` | 签发密钥；也可用 `secret` 明文或环境 `AGENT_ENGINE_SECRET` |
| `timeoutMs` | `30000` | 单次调用墙钟预算，超时 SIGKILL |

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
├── cordis.patch.yml      # 装载层：插入 id=xj-engine 一行
├── index.js              # Cordis 插件：注册三个原生 JSON-Schema 工具
├── runner.py             # stdio 桥：一次进程一次调用
├── locale/en.json        # 插件页显示名（英）
├── locale/zh.json        # 插件页显示名（中）
├── images/               # 使用步骤截图
├── test/                 # tools/pre-execute 签发审批钩子测试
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

# 签发审批钩子单测（无需 DSH 进程）
node --test test/pre-execute.test.mjs
```

## 边界

- 引擎不执行任何业务动作：写文件、跑测试、调模型都在宿主侧，插件只把宿主产出的 artifact 送审。
- 签发要用户确认：模型只能发起 `xj_et` 请求；`content_issue.sign=true` 时由 DSH 审批卡一次性授权，拒绝/取消/无审批通道均不执行。
- 插件不读会话、不落盘、不记录工具调用；审计在引擎的 `engine_audit_events` 表里，按 `trace_id` 复现。
- 一个 Python 进程处理一次调用，无常驻状态，进程可随时被杀。

许可：见仓库根 [`../LICENSE`](../LICENSE)。
