# Xj-engine 变更记录

## 2026-12-04

### 文档重构 + 发布准备（仅文档资产，零代码改动）

- `README.md` 改为**中文主版**：新增用途说明（三类事故对照）、八条机制表（每条给代码落点）、一键下载（整仓 zip / 引擎 sparse checkout / clone）、7 段可复制上手示例（全部以本地实测输出校准）、入参契约速查表、CLI 命令表、目录结构、边界与测试说明
- 原英文版迁至 `README.en.md`（同步修正失效命令 `xj-engine flow` → `workflow init/validate`，补下载段与架构图）
- `README_zh.md` 降级为指针文件，保留以兼容其它目录既有链接（`parallel-dispatch` / `docs` / `gate-switch` 仍指向它）
- 新增 `images/xj-engine-architecture.jpg`（架构图，与 README 同源）
- 仓根 `README.md` / `README_zh.md` 增加「一键下载」段与 badge
- 示例口径校准（本地实跑，非推测）：`allowed_pairs` 为 `{from,to}` 对象数组；最小 payload 返回 `success`；非法跃迁返回 `block`；校验失败返回 `reject`；14 原语（`_VALIDATE_CHECK.type` 枚举实测 = 14）
- **回归实测（2026-12-04）**：`pytest -q` → **198 passed, 0 failed**（14.5s）。此前各轮记录的 `4F` 存量缺口已不复现；本轮未改判定逻辑，未对修复来源逐项归因
- 仓级可见性：根 README（中/英）新增「装进 DeepSeek Harness（DSH）」段——安装命令、`install/list/uninstall`、发现链 `<项目>/.dsh/skills → ~/.dsh/skills → ~/.agents/skills`、`--target/--copy`
- 勘误：根 README 原文称「五个技能 / 含 expert-clinic / 57 技能 zip 合集」——实测 `expert-clinic` 目录已于 `8a2f7b9` 删除、`skills.json` 只有 4 项、`Xj-rules/store-package` 下仅 2 个数据目录且从未有 zip（`git ls-files` = 2）。已改为「四个技能」并删掉失效行
- 勘误：本引擎 README 原拟写「`install Xj-engine` 技能安装」——实测 `dsh-skill.sh list` 不含 Xj-engine（引擎是 Python 包，不在 `skills.json`）。已改为 pip 安装口径

## 2026-11-17

### 删除整个 flow 层：执行与契约彻底分离（用户裁定「名字可以不改，删除方案按你给的执行」）

- **删除**（回滚点 `git tag pre-flow-strip-20261117`，基线 commit `e4199ad`）：
  - `engine/flow/` 全目录 3,536 行：`checkpoint.py`(1,031，sqlite 断点 + 快照 + 线程 + `checkpoint-pack.sh` ZIP)、`graph.py`(412，FlowGraph)、`edges.py`(405)、`state.py`(353，FlowState 运行时)、`integration.py`(323)、`prompt_manager.py`(206)、`file_utils.py`(92)、`__init__.py`(73)、`parallel/__init__.py`(13)
  - `engine/executors/`(70，节点执行器，全仓零引用)
  - `engine/.langgraph/checkpoints.db`(832K，langgraph 时代断点库)
  - `scripts/` 全目录：`verify_engine_run.py`(122，校验 `engine_flow_runs.jsonl` 的台账已无写入方)、`reconcile_sync_failed.py`(158，读 checkpoint 库，库已删)、`http_runner.py`(78，`--runner-cmd` 桥接端，属执行侧)
  - 测试 4 套件 17 用例：`test_flow_enforcement.py`、`test_checkpoint_dir.py`、`test_asset_judgment_hooks.py`、`test_spec_contract_fields.py`
- **新建 `engine/contract/`（672 行，契约职责独立成包）**：
  - `builder.py` ← flow/workflow_builder.py（316，契约物化：workflow.json + INDEX.md + manifest.md）
  - `validator.py` ← flow/workflow_validator.py（76，纯静态校验，仅 json/os）
  - `node_defs.py` ← flow/node_defs.py（150，FlowNodeMeta）
  - `compile.py` ← 从 workflow_compiler.py 摘 `compile_workflow_json`（92，其中 84 行为原样搬移，8 行为新头部；纯函数：只读 workflow.json，不写盘/不建图/不碰台账）
  - `__init__.py`（38，导出面）
- **改写**：`engine/cli.py`（204→117：删 `_cmd_flow_run` 与 `flow` 子命令共 87 行，`workflow init/validate` 改指 `engine.contract.*`，删无用 `subprocess` import）· `engine/paradigm/wiring.py`（消费者路径 → `engine/contract/compile.py`）· `engine/observe/contract_loader.py`（解耦注释）· `requirements.txt`（补 `pydantic>=2.0`——node_defs 用 BaseModel，此前靠环境隐式带入）
- **外部接线同步（先改后删）**：
  - `agent-harness/backend/observe/sync_service.py:1281` — `xj-engine flow run` 子进程调用改为 fail-closed 守卫：`command` 字段保留位但内容为废除说明，`OBSERVE_RERUN_EXEC` 开启时记 `execError=engine_flow_channel_removed` 而非拉起必失败进程。rerun 主链路（对绑定会话下发指令）不受影响
  - `agent-harness/backend/tests/test_registry_contract.py:205,1101` — import 改 `engine.contract.builder`
  - `~/.agents/agents/pm_reform_batch/maze_host_engine_probe.py` — 探针只验 init+validate，不再跑 flow
  - `~/.agents/skills/context-governance/scripts/claim_audit.py:33` — `ENGINE_CMD_RE` 删 `engine\.flow` 分支（否则该字样仍被当作"引擎链路内"而豁免方向盘闸）
- **口径效果**：「引擎不做执行」由结构缺省变为结构事实——仓内不存在任何图、断点、节点工厂或 runner；执行只属宿主（`assemble → spawn → snapshot`）。`engine_flow_runs.jsonl` 自此只读不写
- **验证**：pytest `211P/4F` → `194P/4F`（-17 恰为退役的 4 套件；4F 仍是 `test_observe_paradigm_contract::test_registry_carries_*` 存量缺口，零新增失败）；`kernel.py`/`et_contract.py`/`et_sign.py` sha256 与删除前逐字一致；`xj-engine health`/`run`/`workflow init`/`workflow validate` 全部 rc=0；`grep engine\.flow` 代码面归零

### 废除 headless 图执行通道（用户裁定「可以不要 headless 通道，选 a+b」；计划闸 A + REFORM-GATE 判 A，块文件 ~/.agents/logs/reform_blocks/REFORM-GATE_xj_engine_headless_removal_20261117.md）

- **删除**（备份存 ~/.agents/archive/xj-engine-headless-removed-20261117/）：
  - `engine/flow/nodes/`（nodes.py 2,242 行内置 PM 节点体含 DeepSeekInferNode 内置推理节点 + custom_agent_node.py + __init__.py）
  - `engine/flow/callback.py`（327 行，Harness HTTP 上报回调）
  - `engine/flow/harness_client.py`（335 行，平台 HTTP 客户端）
  - `engine/flow/parallel/` 执行件（branch_executor / branch_store / dispatcher / aggregator / topology，仅被已删 nodes.py 引用的孤儿链）
  - `gate/`（184 行，2026-08-25 台账已裁定撤除的 task_complete 附身闸残留）
  - `tests/test_nodes_registry.py`（被废除能力的测试同步退役）
- **改写**：`engine/flow/__init__.py`（摘导入导出）、`engine/flow/graph.py`（摘 ALL_NODES/callback/compile()/单例，NodeFn 本地重定义，FlowGraph 保留为通用注册容器）、`engine/cli.py`（删 --observe-callback）
- **保留**：workflow_compiler / validator / builder / edges（拓扑数据）/ state / checkpoint / integration / judge_parallel_fanout——契约编译/校验与节点调度控制面完整；`xj-engine flow run` 的 stage 节点+runner 委托骨架保留（runner 非生产入口，2026-11-13 口径不变）
- **口径效果**：「引擎不做执行」由纪律封印（11-01 正名/11-04 冻结）升级为结构事实——内置执行体不再存在；未来若需 headless 通道须从备份重立并走新 REFORM（DIM-062）
- **验证**：py_compile 全过；pytest 基线对照 218P/4F → 211P/4F（-7 恰为退役的 test_nodes_registry，4F 为 test_observe_paradigm_contract 存量失败与本轮无关，零新增失败）；grep 引用面归零

## 2026-08-25

### 初始独立化

- 从本地引擎 `agent-harness/backend/engine` 复制为独立引擎
- 目录：`dsh-skills/Xj-engine/`
- Python 包：`engine`

### 兼容性改造

- 移除 `backend.database` 依赖，新增本地 `database.py`
- 移除 `backend.services.test_skills` 依赖，`skills.py` 改为 stub
- 所有 `backend.engine.*` 导入改为包内相对导入
- （已删除）`claude_engine.py` 副本：引擎内零引用，执行改由宿主会话承担（2026-11-13）
- 新增 `.env.example`：`XJ_ENGINE_DB_URL` / `AGENT_ENGINE_SECRET`

### 可安装化

- 新增 `pyproject.toml`
- 支持 `pip install -e .`
- 新增 CLI：
  - `xj-engine health`
  - `xj-engine run --payload '...'`

### 默认引擎注册

- 本机默认引擎注册为 `Xj-engine`
- 注册表：
  - `~/.agents/engine_registry.json`
  - `~/.dsh/engine_registry.json`
- 全局 Agent 配置已声明默认引擎

### 任务域 + 桥接层

- 新增 `task.py`：任务生命周期动作
  - `task.complete`
  - `task.cancel`
  - `task.archive`
- 新增 `BridgeExecutor`：内核执行桥接分发，前端 adapter 外部注册
- 新增完成证据校验：
  - `complete` 必须携带非空 `evidence`
- 新增审计事件：
  - `task_complete_event`
  - `task_cancel_event`
  - `task_archive_event`
- 新增 `docs/bridge_contract.md`：桥接契约、adapter 接口、事件结构
- 扩展 `et_contract.py` Payload Schema：新增 `task` 块
- 扩展 Output Schema：新增 `task_result`

> 2026-08-25 终裁（用户裁定）：任务完成需要【附身闸】——新建任务时，附身闸
> `task_complete_attach_gate` 往任务末尾追加"完成步骤"：`todo_write` 将该任务
> `status` 置为 `"completed"`，DSH 面板即打勾。没有此附身闸，新任务不会被追加完成步骤 → 无法完成。
> 完成是"追加步骤"不是 hook；不引入 `task_complete_hook.py`、`xj-engine complete` 机制
> （引擎 `task.complete` 仅可选权威记录，非必需）。`Xj-engine/gate/task_complete_attach_gate.py`
> + `attached_complete.py` 保留。

## 2026-11-04 双法合流审核修复轮（用户授权执行）

### 裁定补录（此前缺失的变更日志）
- 2026-09-13：flow 图层平迁落地——langgraph FlowGraph 迁入 Xj-engine 为正式图编排层（自研 FlowGraph），原过渡组件 xjframe_flow 双跑一致性验收后退役
- 2026-10-13：节点执行器协议落地（REFORM-GATE 判A，node_executor_protocol_20261013.md），engine/executors 三件套
- 2026-11-01：工作流通道正名——pm 正通道=宿主 stage 隔离 spawn；引擎图执行通道降级 headless 备用

### langgraph 残迹清零（2026-11-04 用户裁定）
- logger 命名 langgraph.* → logging.getLogger(__name__)；User-Agent → xj-engine-harness-client/1.0
- checkpoint 默认目录 .langgraph → .xjengine（resolve_default_checkpoint_dir 带 legacy 回退，engine/.langgraph 存量 147KB 数据不断链；env 历史别名 LANGGRAPH_CHECKPOINT_DIR 暂兼容并 WARN）
- requirements-optional.txt 移除 langgraph>=0.2（全仓零 import 实证）；子图框架改执行器作者自备
- 自愈分类值 langgraph_script → script_filter（纯内部字符串，模块内闭环，零外部引用实证）；死路径 backend/langgraph/* → engine/flow/*
- 全部误导性 docstring 按现状重写（state/edges/callback/node_defs/parallel/file_utils/custom_agent/graph/harness_client/integration/prompt_manager/nodes 等）；历史来源记载保留于本文件与各文件头

### 口径漂移修正
- harness_client.py 头注释"静默降级"→实测口径"指数退避重试 3 次+sync_failed 留痕不阻塞"（附对账脚本指引）
- node_executor_contract.md"引擎 16 态"→状态机 allowed_pairs（FlowStatus 枚举实测 17 值）

### 潜伏缺陷与死代码
- json_to_state 同名双定义拆分：恢复版改名 state_from_json（graph.py 导入同步修正、flow/__init__ 导出新增），json_to_state 单义指向治理版（nodes.py 调用签名不变）
- 删除零引用死代码：integration.py 4 弃用函数（save_state_to_db/load_state_from_db/check_harness_guards/execute_harness_transition）+ build_sync_repair_updates（缺 return 缺陷）+ harness_client.py 脉象 4 函数（ENG-018 backlog 归档至本条目）

### 测试与工具
- 新增 tests/test_kernel_gates.py（19 用例）+ tests/test_checkpoint_dir.py（4 用例）+ tests/conftest.py（XJ_ENGINE_DB_URL 会话级隔离，不触碰生产 data/engine.db）；全仓 27 用例 pytest 全绿
- 新增 scripts/reconcile_sync_failed.py：sync_failed ↔ 宿主 deliverables 对账

## 2026-11-04 双法合流裁定执行轮（两视角独立子代理评审 → 宿主合流）

### 项① 环境层 langgraph 清零（合流裁定：自族四包卸载 + 底座族留账豁免）
- 卸载：langgraph 1.2.9 / langgraph-prebuilt 1.1.0 / langgraph-checkpoint 4.1.1 / langgraph-sdk 0.4.2（importlib.metadata 反查互为闭环，卸后全孤儿；posthog 对 langgraph/langchain-core 依赖均为 extra，卸后 import 实测正常）
- 豁免留账：langchain-core 1.4.9 / langchain-protocol 0.0.18 / langsmith 0.10.2（通用底座族，非 langgraph 残迹；未来执行器作者装回 langgraph 时 pip 自动解析带回；清理另立动作）
- 勘误（双视角独立证伪证据包错误表述）：langgraph-prebuilt 硬依赖的是 langgraph-checkpoint，**不依赖 langgraph 本体**——卸 prebuilt 依据是残迹清零政策，非依赖断裂
- pip 卸载后 site-packages 残留零文件 namespace 空壳树 langgraph/{checkpoint,cache,store}（4 空目录 0 文件，删除前实测复核），已删；终验 `import langgraph` → ModuleNotFoundError
- 卸后验证：引擎全量导入零 langgraph/langchain 模块加载 PASS；pytest 34 passed；posthog import OK；xj-engine health ok；宿主侧 /api/engine/health ok
- 本环境 python3/pip 同属 ~/.browser-use-env（browser-use 插件 venv）；pip check 现存 omlx 断裂系既有问题（omlx requires 无 lang* 项，与本次无关）

### 项② nodes.py 处置（合流裁定：候选 B 冻结+回归，双视角排序一致 B＞C/A；候选 A 双视角一致否决）
- 否决拆离插件包的依据：派生新主干（graph.py:35 顶层导入/pyproject packages/装载契约）+ 伤害"备用通道随引擎走"承诺 + 宿主镜像副本已漂移（2,227 行 vs 2,218 行，MD5 不同）拆离会恶化成三副本
- 前置骑士（视角二发现活体缺陷驱动）：宿主 2026-09-27 环1 三处修复回填引擎副本——①regen_flag 赋值+3 处重试写标记（此前校验通过路径 NameError 必崩，AST 实证）②PMNode._calc_rate 替代 staticmethod 内 self._calc_rate ③CHECKLIST_TEMPLATE 浅拷贝→copy.deepcopy（防跨任务串数据）；平台路径差异（backend.*↔engine.*）不移植
- 冻结声明落盘：nodes.py 头部 FROZEN-2026-11-04（管辖范围=引擎仓副本；起算点 2026-11-04；逐字引用 ~/.agents/skills/pm/SKILL.md:36 降级裁定原文；双副本归属=引擎副本冻结快照、缺陷单向自宿主回填留痕）；nodes/__init__.py 同步注记
- 回归固化：新增 tests/test_nodes_registry.py（7 用例：ALL_NODES 金样本 29 键逐键全等、可调用/显式降级 None、环1 三处修复源级钉死、HOST-ONLY 降级语义、冻结声明在场）
- 引用勘误（视角二发现）：工作流通道正名节实际位于 /Users/xujin/AGENTS.md:28-31（非 ~/.agents/AGENTS.md）；R-063 实证原文位于 ~/.agents/skills/pm/SKILL.md:36
- 定性勘误（视角一发现）：nodes.py 混载业务角色与治理/基础设施节点，勿以"纯业务角色"行文；此前证据包行数口径 10,732/7,641 为含 __pycache__ 误差，实测 10,598/7,506/70.8%
