# Xj-engine — 单一裁决口的 Agent 引擎内核

[![License: Custom Source-Available](https://img.shields.io/badge/License-Custom%20Source--Available-orange)](../LICENSE)
[![Python 3.10+](https://img.shields.io/badge/python-3.10%2B-blue)](https://www.python.org/downloads/)
[![一键下载](https://img.shields.io/badge/%E4%B8%8B%E8%BD%BD-ZIP%20%E6%95%B4%E4%BB%93-blue?logo=github)](https://github.com/xu-jin-cs/dsh-skills/archive/refs/heads/main.zip)

**中文** | [English](README.en.md) | [← 返回 dsh-skills](../README.md)

> **一句话**：宿主负责「想」，引擎负责「算」。
> 模型和流程由宿主跑（`assemble → spawn → snapshot`，模型就是当前会话）；准入判定、交付物签发、状态迁移、审计留痕，全部由引擎按 JSON 契约机械完成。
> 引擎 **不执行任何东西**——没有内置模型，没有节点体推理，没有 runner。这是结构事实，不是纪律约束。

![Xj-engine 架构](images/xj-engine-architecture.jpg)

---

## 一键下载

**整仓下载（推荐）**

```bash
curl -L -o dsh-skills.zip https://github.com/xu-jin-cs/dsh-skills/archive/refs/heads/main.zip && unzip dsh-skills.zip
```

直接点：[⬇ 下载 dsh-skills.zip](https://github.com/xu-jin-cs/dsh-skills/archive/refs/heads/main.zip)

**只取引擎（稀疏检出，约 7,000 行）**

```bash
git clone --filter=blob:none --sparse https://github.com/xu-jin-cs/dsh-skills.git
cd dsh-skills && git sparse-checkout set Xj-engine && cd Xj-engine
pip install -r requirements.txt && pip install -e .
```

**克隆整仓**

```bash
git clone https://github.com/xu-jin-cs/dsh-skills.git
```

---

## 它有什么用：把「谁决策」和「谁执行」拆开

LLM Agent 的流程编排，最常见的失控点是**两件事被搅在一起**：模型一边推演一边给自己放行。于是出现三类固定事故：

| 事故 | 传统做法 | Xj-engine 的做法 |
|---|---|---|
| **自说自话**：Agent 喊「做完了」，其实文件没写、测试没跑 | 靠 prompt 提醒模型要诚实 | `artifact_validate` 用 14 种原语**实测**交付物；不达标返回 `reject`，不签不发 |
| **无法追责**：事后查不到当时凭什么放行 | 翻日志、翻对话记录 | 四钩子每次判定都落 `engine_audit_events`，按 `trace_id` 全链复现 |
| **流程跑飞**：状态被跳步、被回退、被并发撕裂 | 各服务各自判断 | 状态跃迁只在 `state_intercept` 里按 `allowed_pairs` 判；落库走乐观锁版本 |

**适合谁**：给 Claude Code / DeepSeek Harness / Kimi Code 这类宿主做「闸 + 账本」；需要「模型可以换、判定不许漂」的多模型编排；要求每一次放行都有签名可核验的交付链路。

---

## 核心机制（八条，全部是代码不是承诺）

| # | 机制 | 代码落点 | 它挡住了什么 |
|---|---|---|---|
| ① | **单一入口 + 固定时序** | `kernel.et()` | 调用方改不动执行顺序，只能声明规则。时序：`resource_control → artifact_validate → state_intercept → gate_guard → content_issue → delivery` |
| ② | **无状态** | `kernel.py` | 图执行层已删；状态只装在 `artifact` 里随 payload 回传，引擎进程随时可弃 |
| ③ | **契约先行** | `et_contract.py` | `additionalProperties: false`——未知字段直接 422，不静默忽略；规则零硬编码 |
| ④ | **服务端权威计量** | `resource_control` | 并发 / token / 花费台账夹紧，上报值无法穿透配额 |
| ⑤ | **抢占式超时** | `_exec_with_timeout` | 钩子在守护线程跑，超时即刻裁决返回，卡死的钩子兜得住 |
| ⑥ | **签发即证据** | `et_sign.py` | 交付物签名 + 回执签名同源；伪造、篡改、跳节点全部 `block` |
| ⑦ | **端口化可独立分发** | `kernel.bind()` | 宿主注入自己的 audit / task 实现，引擎侧无宿主依赖 |
| ⑧ | **边界清楚** | `engine/` | 14 个原语有限，契约实例无限；执行在宿主，引擎不越界 |

---

## 安装

```bash
pip install -r requirements.txt   # sqlalchemy>=2.0, jsonschema>=4.0, pydantic>=2.0
pip install -e .                  # 注册 xj-engine 命令
```

**必须设一个环境变量**（不设会在签发时直接报 `SecretMissingError`，不会用默认密钥兜底）：

```bash
export AGENT_ENGINE_SECRET='换成你自己的随机串'
```

| 环境变量 | 用途 | 默认 |
|---|---|---|
| `AGENT_ENGINE_SECRET` | hmac-sha256 签发/验签密钥 | 无，缺失即报错 |
| `XJ_ENGINE_DB_URL` | 审计 / 状态库地址 | `./data/engine.db` |

**装进 DeepSeek Harness（DSH）**：引擎是 **Python 包 + CLI**，不是 `SKILL.md` 技能——不在 `skills.json` 清单里，也不是 Cordis 插件（不会出现在 `dsh plugin add` / DSH Market 里）：

```bash
pip install -e .                   # 提供 xj-engine 命令与 import engine
export AGENT_ENGINE_SECRET='...'   # 签发必需
xj-engine health                   # 自检
```

宿主会话里用它只有一条路：把 payload 交给 `et()` 做准入判定与签发，执行仍归宿主。

---

## 5 分钟上手

### 1. 自检

```bash
xj-engine health
# {"status": "ok", "engine": "Xj-engine", "entry": "engine.kernel.et"}
```

### 2. 最小裁决：什么都不声明

```python
from engine.kernel import et

print(et({"trace_id": "demo-001", "artifact": {"content": "hello"}}))
# {'code': 'success', ...}  —— 没声明任何钩子，就只做契约校验
```

### 3. 四钩子全开：跃迁 + 路由 + 签发

```python
payload = {
    "trace_id": "demo-002",
    "artifact": {"content": "hello"},
    "state_intercept": {
        "current_state": "draft",
        "target_state": "ready",
        "allowed_pairs": [{"from": "draft", "to": "ready"}],   # 严格校验跃迁对
    },
    "gate_guard": {"route": "/publish", "route_whitelist": ["/publish"]},
    "content_issue": {"sign": True},
}

r = et(payload)
# r["code"]            == "success"
# r["new_task_state"]  == "ready"
# r["issue_meta"]["signature"] == "3d42f12240d6b1ee…"   ← 交付物指纹
```

跃迁对不合法，同一个函数返回：

```python
# {"code": "block", "failure_info": {"error_msg": "跃迁对 [ready → draft] 不在 allowed_pairs 内"}}
```

### 4. 交付物校验：不达标就 `reject`，不签不发

```python
ok = {
    "trace_id": "demo-003",
    "artifact": {"content": "x"},
    "artifact_validate": {"checks": [
        {"id": "c1", "type": "required_fields", "fields": ["content"]},
    ]},
}
et(ok)["code"]      # "success"

bad = {
    "trace_id": "demo-004",
    "artifact": {"content": "x"},
    "artifact_validate": {"checks": [
        {"id": "c2", "type": "regex", "path": "content", "pattern": "^y"},
    ]},
}
et(bad)["code"]     # "reject"
et(bad)["validate_result"]["failures"]
# [{'id': 'c2', 'type': 'regex', 'message': '文本未命中必需模式: ^y'}]
```

**14 个通用原语**（参数全部由 payload 给，内核零业务常量）：
`required_fields` · `file_exists` · `file_min_size` · `json_field` · `regex` · `min_ratio` · `items_regex` · `items_unique` · `items_required_fields` · `items_enum` · `dir_glob_count` · `dir_file_count_eq_json` · `dir_file_hash_unique` · `fields_distinct`

### 5. 节点链回执：链式执行，防伪造、防跳步

多节点流程里，每个节点的 `receipt` 是控制台的**权威状态源**——控制台读回执，不读进程状态。

```python
n1 = {
    "trace_id": "run-1", "artifact": {"content": "a"},
    "content_issue": {"sign": True, "secret": "demo-secret"},
    "chain": {"node_id": "step1", "seq": 1},
}
r1 = et(n1)
# r1["receipt"] = {node_id, seq, trace_id, root_trace_id, artifact_hash,
#                  code, algo, prev_sig: None, sig: "f4fa42d638151b1b…"}

n2 = {
    "trace_id": "run-1", "artifact": {"content": "b"},
    "content_issue": {"sign": True, "secret": "demo-secret"},
    "chain": {"node_id": "step2", "seq": 2, "prev_receipt": r1["receipt"]},
}
r2 = et(n2)
# r2["receipt"]["prev_sig"] == r1["receipt"]["sig"]   ← 链条扣上了
```

把上一节点的 `sig` 改一个字再传进去：

```python
# {"code": "block", "failure_info": {"error_msg": "chain_prev_forged: 前驱回执签名无效（伪造或篡改）"}}
```

内核还会拒：`chain_requires_signing`（声明链却没开签发）、`chain_trace_mismatch`（链根 trace 不一致）、`chain_prev_not_success`（前驱没成功）。

### 6. 任务生命周期

```python
from engine.task import get_bridge_executor

def adapter_dsh(event):     # 宿主侧实现：DSH 面板打勾、Kimi TodoList……
    return {"ok": True}

get_bridge_executor().register_adapter("dsh", adapter_dsh)

et({
    "trace_id": "task-001",
    "artifact": {"content": "done"},
    "task": {"action": "complete", "task_id": "task-001",
             "evidence": {"output_file": "result.json"}, "targets": ["dsh"]},
})
```

`complete` 必须带非空 `evidence`，否则不放行。

### 7. 宿主注入：让引擎脱离本仓独立分发

```python
import engine.kernel as kernel
from my_host import audit_impl, task_impl

kernel.bind(audit=audit_impl, task=task_impl, default_sign_algo="hmac-sha256")
# 幂等，启动时调一次。不注入则用包自带的本地 SQLite 实现。
```

---

## 入参契约速查

payload 顶层字段（`artifact` + `trace_id` 必填，其余全可选；未知字段直接 422）：

| 块 | 作用 |
|---|---|
| `artifact` | 交付物本体（签名对象） |
| `chain` | 节点链声明：`node_id` / `seq` / `root_trace_id` / `prev_receipt`，触发回执校验与签发 |
| `artifact_validate` | 交付物校验，`checks` 为 14 原语数组，失败 → `reject` |
| `state_intercept` | 状态跃迁：`current_state` / `target_state` / `allowed_pairs`，违规 → `block` |
| `gate_guard` | 路由与速率：`route` / `route_whitelist` / `rate_current` |
| `content_issue` | 签发：`sign` / `algo` / `secret`；出参 `signed_artifact` + `issue_meta` |
| `resource_control` | 配额：并发 / token / 花费 / 模型白名单 |
| `failure_policy` | 失败策略：重试预算、兜底目标 |
| `delivery` | 下游投递：`next_handler` / `require_ack` / 字段脱敏 |
| `task` | 任务生命周期：`complete` / `cancel` / `archive` |
| `audit_meta` / `debug` | 审计标签 / 调试开关 |

出参固定字段：`code`（`success` / `reject` / `block` / `timeout` / `error`）、`trace_id`、`signed_artifact`、`issue_meta`、`validate_result`、`gate_result`、`receipt`、`delivery`、`failure_info`。

---

## CLI

```bash
xj-engine health                                  # 内核自检
xj-engine run --payload '{"trace_id":"t","artifact":{}}'
xj-engine workflow init --spec spec.json --out-dir ./wf        # 物化 workflow.json + INDEX.md + manifest
xj-engine workflow validate --workflow-json ./wf/workflow.json --json
xj-engine paradigm match --text "帮我查一下昨天入库多少条"      # 范式选型打分
xj-engine paradigm validate --spec template.json                # 三门校验
xj-engine paradigm escape --declared react --facts '{"maxIterations":3}'   # 逃逸检测
```

`paradigm` 另有 `capability` / `wiring` / `team` 三个子命令。

---

## 目录结构

```
Xj-engine/
├── engine/
│   ├── kernel.py             # et() 唯一入口：六段固定时序 + 14 原语 + 抢占式超时
│   ├── et_contract.py        # Payload / Output JSON Schema（Draft 2020-12）
│   ├── et_sign.py            # 签发验签：v1 三元组 / v2 节点链 / 回执链
│   ├── et_test_gates.py      # 测试四门禁 ET（业务规则在 ET，裁决在内核）
│   ├── audit.py              # engine_audit_events，trace_id 索引
│   ├── state_store.py        # 状态版本 + 历史，乐观锁防并发撕裂
│   ├── state_wiring.py       # 状态双写收口（失败只告警，不阻断主流程）
│   ├── task.py               # 任务生命周期 + BridgeExecutor
│   ├── database.py           # 独立 SQLite（不依赖任何平台）
│   ├── cli.py                # xj-engine 命令
│   ├── contract/             # 契约层：builder / validator / compile / node_defs（不执行）
│   ├── observe/              # 声明加载 / 控制决策 / 进度派生 / 上报协议（唯一实现）
│   ├── paradigm/             # 范式选型：打分 / 三门 / 逃逸 / 团队决策 / 接线自检
│   └── model/                # 分层路由状态机（纯决策，不调模型）
├── docs/                     # bridge / node_executor / stage_runtime 三份契约
├── images/                   # 架构图
├── tests/                    # 7 个 pytest 套件
└── data/                     # 默认 SQLite 落盘
```

---

## 能力与边界

**擅长**：契约校验的准入判定 · 交付物与节点回执的链式签名 · 状态迁移的乐观锁持久化 · 审计留痕全链复现 · 范式选型与逃逸检测 · 工作流契约的物化与静态校验。

**不在射程**（有意为之，不是没做完）：

- 引擎**不调模型**。`engine/model/router.py` 只做路由决策，真实模型调用归宿主。
- 引擎**不跑 workflow**。图、断点库、节点工厂、runner 桥已整体删除（回滚点 `git tag pre-flow-strip-20261117`）。
- 引擎**不替你执行业务**。`skills.py` 是显式 stub，接自己的测试技能服务请替换。

---

## 测试

```bash
pytest -q
```

7 个套件看守内核四钩子、契约编译/构建、范式选型、能力矩阵、团队决策、模型路由、stage 运行时契约。`conftest.py` 在 import 前把数据库改到临时 SQLite，**不会碰生产库**。

---

## 与其它技能组合

- **[gate-switch](../gate-switch/README.md)** —— `et_test_gates` 把门禁语义装进 ET 契约。
- **[parallel-dispatch](../parallel-dispatch/README.md)** —— ≥10 单元批量走向工作流编排。
- **[archmap](../archmap/README.md)** —— 消费产物前用 `mtime_after` 核验新鲜度。

注册为本机默认引擎：在 `engine_registry.json` 写入 `{"default_engine":"Xj-engine","package":"engine","entry":"engine.kernel.et","cli":"xj-engine","path":"…/Xj-engine"}`。

---

许可：[自定义源码可用许可](../LICENSE)（[中文对照](../LICENSE-zh.md)）——仅供个人非商用本地使用；未经书面授权禁止公开 Fork、商用分发、SaaS 服务。作者 [xu-jin-cs](https://github.com/xu-jin-cs)。
