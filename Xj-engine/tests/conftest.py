"""测试会话级隔离（2026-11-04 内核回归轮引入）。

必须在 engine.database 首次 import 前生效（DATABASE_URL 为 import 期解析）：
内核/状态库/审计一律落本目录临时 SQLite，绝不触碰生产 data/engine.db。

2026-11-17 扩展：执行台账同样隔离。此前 `stage_isolation.jsonl` 的默认路径
是生产台账 `~/.agents/logs/stage_isolation.jsonl`，测试产物会混进真实留痕
（历史污染特征：artifacts_root 为 /private/var/folders/.../pytest-*）。
两条台账一律重定向到本临时目录，禁止再写生产路径。
"""
import os
import tempfile

_TEST_DB_DIR = tempfile.mkdtemp(prefix="xjengine_test_db_")
os.environ["XJ_ENGINE_DB_URL"] = f"sqlite:///{_TEST_DB_DIR}/test_engine.db"

# 强制覆盖（不用 setdefault）：外部环境若有残留值也必须被测试隔离接管
os.environ["STAGE_ISOLATION_LEDGER"] = os.path.join(_TEST_DB_DIR, "stage_isolation.jsonl")
os.environ["ENGINE_FLOW_RUN_LEDGER"] = os.path.join(_TEST_DB_DIR, "engine_flow_runs.jsonl")
