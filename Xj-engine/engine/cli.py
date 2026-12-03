"""xj-engine 命令行入口。

边界（2026-11-17）：引擎不执行、只判定与签发。CLI 只保留
  health            内核自检
  run               调 kernel.et() 做一次准入判定/签发
  workflow init     从 spec 物化契约工件（workflow.json + 骨架）
  workflow validate 静态校验契约与骨架
  paradigm          范式选型打分/三门/逃逸检测

图执行通道（原 `flow run`）已删除：执行一律由宿主承担
（assemble → spawn → snapshot）。
"""
from __future__ import annotations

import argparse
import json
import os
import sys


def _cmd_health() -> int:
    try:
        import engine.kernel as kernel
        import engine.database as database
        print(json.dumps({
            "status": "ok",
            "engine": "Xj-engine",
            "entry": "engine.kernel.et",
            "database": str(database.DATABASE_URL),
            "has_et": hasattr(kernel, "et"),
        }, ensure_ascii=False, indent=2))
        return 0
    except Exception as exc:
        print(f"Xj-engine health check failed: {exc}", file=sys.stderr)
        return 1


def _cmd_run(payload_text: str) -> int:
    try:
        payload = json.loads(payload_text)
        from engine.kernel import et
        result = et(payload)
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return 0 if result.get("code") == "success" else 1
    except Exception as exc:
        print(f"xj-engine run failed: {exc}", file=sys.stderr)
        return 2


def _cmd_workflow_init(spec_path: str, out_dir: str, plugin_bin: str) -> int:
    try:
        from engine.contract.builder import build_workflow
        spec = json.load(open(os.path.expanduser(spec_path), encoding="utf-8"))
        wf = build_workflow(spec, os.path.expanduser(out_dir), plugin_bin)
        print(json.dumps({"workflow_id": wf["workflow_id"], "stages": len(wf["stages"]),
                          "out_dir": os.path.abspath(os.path.expanduser(out_dir))},
                         ensure_ascii=False, indent=1))
        return 0
    except Exception as exc:  # noqa: BLE001
        print(f"workflow init 失败: {exc}", file=sys.stderr)
        return 2


def _cmd_workflow_validate(path: str, as_json: bool) -> int:
    from engine.contract.validator import validate
    errs = validate(os.path.expanduser(path))
    if as_json:
        print(json.dumps({"valid": not errs, "errors": errs}, ensure_ascii=False, indent=1))
    elif errs:
        for e in errs:
            print(f"BLOCK {e}", file=sys.stderr)
    else:
        print("OK 工作流契约与骨架完整")
    return 0 if not errs else 2


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(prog="xj-engine", description="Xj-engine CLI")
    sub = parser.add_subparsers(dest="cmd", required=True)

    sub.add_parser("health", help="检查 Xj-engine 是否可用")

    run_p = sub.add_parser("run", help="执行引擎 payload")
    run_p.add_argument("--payload", required=True, help="JSON payload 字符串")

    wf_p = sub.add_parser("workflow", help="工作流契约构建/校验")
    wf_sub = wf_p.add_subparsers(dest="wf_cmd", required=True)
    wf_init = wf_sub.add_parser("init", help="从 spec 生成 workflow.json + 骨架")
    wf_init.add_argument("--spec", required=True)
    wf_init.add_argument("--out-dir", required=True)
    wf_init.add_argument("--plugin-bin", default="")
    wf_val = wf_sub.add_parser("validate", help="校验契约与骨架")
    wf_val.add_argument("--workflow-json", required=True)
    wf_val.add_argument("--json", action="store_true")

    par_p = sub.add_parser("paradigm", help="范式选型：打分 / 三门校验 / 逃逸检测（唯一实现）")
    # 其余参数交由 engine.paradigm.cli 解析（避免两处维护同一套选项）
    par_p.add_argument("rest", nargs=argparse.REMAINDER)

    args = parser.parse_args(argv)
    if args.cmd == "paradigm":
        from engine.paradigm.cli import main as paradigm_main
        return paradigm_main(list(args.rest))
    if args.cmd == "health":
        return _cmd_health()
    if args.cmd == "run":
        return _cmd_run(args.payload)
    if args.cmd == "workflow":
        if args.wf_cmd == "init":
            return _cmd_workflow_init(args.spec, args.out_dir, args.plugin_bin)
        return _cmd_workflow_validate(args.workflow_json, args.json)
    parser.print_help()
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
