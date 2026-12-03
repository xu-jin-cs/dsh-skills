"""engine.contract — 工作流契约层（构建 / 校验 / 编译）。

2026-11-17 由原 flow 层拆出：执行件删除后，契约职责独立成包。

边界：
  本包只处理"契约文件"——workflow.json 的生成、静态校验与编译成
  FlowNodeMeta 声明集。不调度节点、不建图、不跑 runner、不写执行台账。

  契约物化（build_workflow 写 workflow.json / INDEX.md / manifest.md）属于
  产出契约工件，不属于任务执行：它不调用模型，也不推进任何业务状态。
"""
from __future__ import annotations

from .builder import (
    BUILDER_VERSION,
    CONTRACT_VERSION,
    build_workflow,
)
from .compile import (
    CONTRACT_REQUIRED_KEYS,
    SUPPORTED_CONTRACT_VERSIONS,
    CompileError,
    compile_workflow_json,
)
from .node_defs import FlowNodeMeta
from .validator import validate

__all__ = [
    # builder
    "build_workflow", "CONTRACT_VERSION", "BUILDER_VERSION",
    # compile
    "compile_workflow_json", "CompileError",
    "CONTRACT_REQUIRED_KEYS", "SUPPORTED_CONTRACT_VERSIONS",
    # node defs
    "FlowNodeMeta",
    # validator
    "validate",
]
