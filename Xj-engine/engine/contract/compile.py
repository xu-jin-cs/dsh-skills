"""契约编译：workflow.json → 编译产物（FlowNodeMeta 声明集 + 接线计划）。

2026-11-17 从原 flow 层的 workflow_compiler 摘出（执行/契约分离）。
本模块为纯函数层：只读 workflow.json，不写盘、不建图、不碰台账、不调 runner。
契约不符一律抛 CompileError（BLOCK 语义），不静默降级。
"""
from __future__ import annotations

import json

from .node_defs import FlowNodeMeta

SUPPORTED_CONTRACT_VERSIONS = {"sci/1"}  # 锚契约版本（语义承诺）；transformer_version 仅观测不参与判定

CONTRACT_REQUIRED_KEYS = ("workflow_id", "topo_order", "stages", "stage_dirs")


class CompileError(Exception):
    """契约不符/校验失败（BLOCK 语义）。"""


# ─── 契约编译 ─────────────────────────────────────────────────

def compile_workflow_json(path: str) -> dict:
    """workflow.json → 编译产物（FlowNodeMeta 声明集 + 接线计划）。"""
    try:
        wf = json.load(open(path, encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as e:
        raise CompileError(f"workflow.json 读取失败: {e}")
    missing = [k for k in CONTRACT_REQUIRED_KEYS if k not in wf]
    if missing:
        raise CompileError(f"契约缺必填字段: {missing}")
    cv = wf.get("contract_version")
    if cv not in SUPPORTED_CONTRACT_VERSIONS:
        raise CompileError(f"契约版本不受支持: contract_version={cv!r}（支持 {sorted(SUPPORTED_CONTRACT_VERSIONS)}）")

    stages = wf["stages"]
    ids = [s["stage_id"] for s in stages]
    if len(ids) != len(set(ids)):
        raise CompileError("stage_id 重复")
    idset = set(ids)
    for s in stages:
        for d in s.get("depends_on", []):
            if d not in idset:
                raise CompileError(f"depends_on 引用不存在: {s['stage_id']} → {d}")

    metas = {
        s["stage_id"]: FlowNodeMeta(
            node_key=s["stage_id"],
            display_name=s.get("agent", s["stage_id"]),
            depends_on=list(s.get("depends_on", [])),
            produces=[a["name"] for a in s.get("output_artifacts", [])],
        )
        for s in stages
    }
    # 并行组：优先读契约显式声明的 parallel_group；旧产物无该字段时回落坐标文本启发
    coords = wf.get("coords", {})
    parallel_groups = {}
    for s in stages:
        pg = s.get("parallel_group")
        if pg:
            parallel_groups.setdefault(str(pg), []).append(s["stage_id"])
    if not parallel_groups:
        for sid, coord in coords.items():
            if "分支" in coord:
                layer = coord.split("分支")[0]
                parallel_groups.setdefault(layer, []).append(sid)

    return {
        "workflow_id": wf["workflow_id"],
        "metas": metas,
        "topo_order": list(wf["topo_order"]),
        "coords": coords,
        "parallel_groups": parallel_groups,
        "final_stages": list(wf.get("final_stages", [])),
        "cleanup_on_complete": bool(wf.get("cleanup_on_complete", False)),
        "stage_dirs": dict(wf["stage_dirs"]),
        "stages": {s["stage_id"]: s for s in stages},
        "enforcement": wf.get("enforcement") or {},
        "prompt": wf.get("prompt") or "",
        "tools": wf.get("tools") or [],
        "loop_bounds": wf.get("loop_bounds") or {},
        "refusal": wf.get("refusal") or {},
        "input_boundary": wf.get("input_boundary") or {},
        "asset_version": wf.get("asset_version") or "",
        "plan_approval": wf.get("plan_approval") or {},
        "failure_classes": wf.get("failure_classes") or {},
        "asset_acceptance": wf.get("asset_acceptance") or [],
        "asset_key": (wf.get("observe") or {}).get("assetKey") or "",
        "observe_runtime": (wf.get("observe") or {}).get("runtime") or "engine",
        "plugin_bin": wf.get("plugin_bin") or "",
    }
