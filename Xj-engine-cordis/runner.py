#!/usr/bin/env python3
"""Xj-engine ⇄ DeepSeek Harness 桥。

协议：单进程、单次调用。
  请求（stdin）  {"op": "health" | "et" | "paradigm_match", ...}
  响应（stdout） {"ok": true,  "data": <引擎原样出参>}
                {"ok": false, "error": {"type": "...", "message": "...", "errors": [...]}}

本文件只做转发，不含任何判定逻辑：
准入、签发、状态迁移、审计全部由 engine.kernel.et() 承担。
"""
from __future__ import annotations

import json
import os
import sys
from importlib import metadata
from typing import Any

MAX_INPUT_BYTES = 4 * 1024 * 1024


def _read_request() -> dict[str, Any]:
    raw = sys.stdin.read(MAX_INPUT_BYTES)
    if not raw.strip():
        raise ValueError("stdin 为空：需要一个 JSON 请求对象")
    req = json.loads(raw)
    if not isinstance(req, dict):
        raise ValueError("请求必须是 JSON 对象")
    return req


def _health() -> dict[str, Any]:
    import engine.database as database
    import engine.kernel as kernel

    try:
        version = metadata.version("xj-engine")
    except metadata.PackageNotFoundError:
        version = "unknown"
    return {
        "status": "ok",
        "engine": "Xj-engine",
        "version": version,
        "entry": "engine.kernel.et",
        "has_et": hasattr(kernel, "et"),
        "database": str(database.DATABASE_URL),
        "python": sys.version.split()[0],
        "secret_configured": bool(os.environ.get("AGENT_ENGINE_SECRET")),
    }


def _et(payload: Any) -> dict[str, Any]:
    if not isinstance(payload, dict):
        raise ValueError("payload 必须是 JSON 对象（顶层字段：trace_id / artifact / …）")
    from engine.kernel import et

    return et(payload)


def _paradigm_match(text: Any, override: Any, mode: Any) -> dict[str, Any]:
    if not isinstance(text, str) or not text.strip():
        raise ValueError("text 必须是非空字符串")
    from engine.paradigm import matcher

    return matcher.decide(text, override=override, mode=mode, use_cache=True)


def _dispatch(req: dict[str, Any]) -> Any:
    op = req.get("op")
    if op == "health":
        return _health()
    if op == "et":
        return _et(req.get("payload"))
    if op == "paradigm_match":
        return _paradigm_match(req.get("text"), req.get("override"), req.get("mode"))
    raise ValueError(f"未知 op：{op!r}（支持 health / et / paradigm_match）")


def _error_payload(exc: BaseException) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "type": type(exc).__name__,
        "message": str(exc),
    }
    errors = getattr(exc, "errors", None)
    if isinstance(errors, list) and errors:
        payload["errors"] = errors[:50]
    return payload


def main() -> int:
    try:
        req = _read_request()
        data = _dispatch(req)
        json.dump({"ok": True, "data": data}, sys.stdout, ensure_ascii=False)
        return 0
    except Exception as exc:  # noqa: BLE001 — 任何失败都要变成结构化响应
        json.dump({"ok": False, "error": _error_payload(exc)}, sys.stdout, ensure_ascii=False)
        return 0


if __name__ == "__main__":
    sys.exit(main())
