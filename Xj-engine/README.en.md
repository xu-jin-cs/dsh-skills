# Xj-engine — Standalone agent-engine kernel

> The default engine of the dsh-skills ecosystem: ET contracts, node scheduling & control, deliverable signing, event reporting — **the engine never runs the model for you**.
>
> **[中文](README.md)** | English · [← back to dsh-skills](../README.md)

![Xj-engine architecture](images/xj-engine-architecture.jpg)

## One-click download

```bash
# whole repo
curl -L -o dsh-skills.zip https://github.com/xu-jin-cs/dsh-skills/archive/refs/heads/main.zip && unzip dsh-skills.zip

# engine only (sparse checkout)
git clone --filter=blob:none --sparse https://github.com/xu-jin-cs/dsh-skills.git
cd dsh-skills && git sparse-checkout set Xj-engine && cd Xj-engine
pip install -r requirements.txt && pip install -e .
```

[⬇ Download dsh-skills.zip](https://github.com/xu-jin-cs/dsh-skills/archive/refs/heads/main.zip)

> ⚠️ **Usage boundary**: this engine **does not execute** anything — no built-in model, no node-body reasoning, no production runner.
> It is only responsible for: **content (deliverable) signing · node scheduling & control · contract compile/verify · event reporting**.
> Execution belongs to the host: `assemble → spawn → snapshot`; the model *is* the current session. (2026-11-13 ruling; **structural since 2026-11-17** — the headless in-process execution channel, its built-in PM node bodies and its LLM-inference node have been removed; the engine cannot execute a workflow by itself, by construction.)

## What it is / What pain it solves

Workflow orchestration for LLM agents usually blurs two layers: *who decides* and *who executes*. Xj-engine keeps them apart — the host session (with its model) does the reasoning; the engine does everything mechanical:

- Python package `engine`, API entry `engine.kernel.et`, CLI `xj-engine`.
- **Execution carrier boundary (2026-11-13 ruling)**: execution = host pulls the shape — `assemble → spawn (session/sub-agent) → snapshot`; the model *is* the current session. The engine only does: contract compile/verify, node scheduling & control, deliverable signing, event reporting.
- No runner bridge, no `SCI_RUNNER_CMD`, no stub mode: with the graph channel gone there is nothing for a runner to feed. Unconfigured execution is not a degraded mode — it simply does not exist here.
- 7 pytest suites under `tests/` guard kernel gates, contract compile/build, paradigm selection, team decisions and more.
- **Graph-execution channel fully removed (2026-11-17, round 2)**: the whole `engine/flow/` tree is gone — graph, checkpoint store, state runtime, node factories, runner bridge and the `flow run` subcommand. Contract duties survive in `engine/contract/` (builder / validator / compile). Execution belongs to the host only: `assemble → spawn → snapshot`.

## 30-second install

```bash
pip install -r Xj-engine/requirements.txt
pip install -e Xj-engine          # register as editable install (local default engine)
# optional Claude execution engine:
pip install -r Xj-engine/requirements-optional.txt
```

## 5-minute quickstart

CLI:

```bash
xj-engine health
xj-engine run --payload '{"trace_id": "t", "artifact": {}}'
xj-engine workflow init --spec spec.json --out-dir ./wf
xj-engine workflow validate --workflow-json ./wf/workflow.json --json
xj-engine paradigm match --text "..."       # paradigm selection / gates / escape
```

Python entry:

```python
from engine.kernel import et
# pass a payload conforming to the ET contract
```

Task lifecycle payload example:

```json
{
  "task": {
    "action": "complete",
    "task_id": "task-001",
    "evidence": {"output_file": "result.json"},
    "targets": ["dsh"]
  }
}
```

Bridge execution (host adapters register by contract):

```python
from engine.task import get_bridge_executor

def adapter_dsh(event):
    # e.g. call todo_write to mark completed
    return {"ok": True}

get_bridge_executor().register_adapter("dsh", adapter_dsh)
```

Details: `docs/bridge_contract.md`, plus `docs/node_executor_contract.md` / `docs/stage_runtime_contract.md`.

## Input / output

- **In**: ET-contract payloads (kernel), task lifecycle events (`complete` / `cancel` / `archive` with evidence), workflow definitions (init/validate).
- **Out**: contract-verified dispatch, signed deliverables, audit events, state persistence.
- **Layout**: `kernel.py` (unified entry incl. task bridging) · `et_contract.py` / `et_sign.py` (contract + signatures) · `audit.py` · `state_store.py` / `state_wiring.py` (dual-write) · `task.py` (lifecycle + BridgeExecutor) · `et_test_gates.py` · `database.py` (standalone SQLite) · `engine/contract/` (builder / validator / compile — contract only, no execution) · `engine/observe/` · `engine/paradigm/`.

## Capabilities & boundaries

- **Good at**: contract-verified orchestration, state persistence with dual-write wiring, signed deliverables, audit trails, test gates inside the ET contract.
- **Not in scope**: the engine never runs the model, never reasons node bodies, and has no production runner of its own — hosts execute, engines account.
- **Compatibility**: platform database dependency removed (local `database.py`); external test-skill service removed (`skills.py` stub); no private paths; no platform business code.
- **Env vars** (see `.env.example`): `XJ_ENGINE_DB_URL` (database), `AGENT_ENGINE_SECRET` (kernel signing key).

## Combines with

- **[gate-switch](../gate-switch/README.md)** — `et_test_gates` embeds gate semantics in the ET contract.
- **[parallel-dispatch](../parallel-dispatch/README.md)** — ≥10-unit batches route to engine workflow orchestration.

Registration: on machines that use it, the engine is registered as local default in `engine_registry.json` files (see `.env.example` and repo docs).

---

License: [Custom Source-Available](../LICENSE) (中文对照: [LICENSE-zh.md](../LICENSE-zh.md)) — personal non-commercial local use; no public forks, commercial distribution, or SaaS without written permission. Author: [xu-jin-cs](https://github.com/xu-jin-cs).
