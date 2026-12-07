# TalkToData Architecture

## System Overview

```mermaid
flowchart LR
    U["React + TypeScript + Recharts (apps/web)"] -->|"HTTPS JSON"| RL["Per-IP Rate Limiter"]
    RL --> API["Express API (apps/api)"]
    API --> SS["Schema Service (Cached information_schema)"]
    API --> LLM["LLM Adapter (packages/llm: Gemini / Groq)"]
    API --> GR["Guardrails (packages/guardrails: Zod + node-sql-parser)"]
    GR --> EX["Read-Only Executor (BEGIN READ ONLY + timeout)"]
    EX -->|"talktodata_readonly"| DS["Postgres: data, ecommerce, uploads schemas"]
    API -->|"talktodata_app"| AS["Postgres: app.query_history + CSV uploads"]
```

## Request Data Flow (`POST /ask`)

1. Per-IP rate limiter checks quota on `POST /ask`.
2. Schema service loads cached tables, columns, foreign keys, and sample values for the target schema (`data`, `ecommerce`, or `uploads`).
3. LLM adapter generates JSON `{ sql, chart_type, explanation }`.
4. `Zod` validates exact JSON shape (`parseLlmResponse`).
5. `node-sql-parser` AST allowlist validates single `SELECT`, rejects `SELECT INTO`, `FOR UPDATE`, data-modifying CTEs, `pg_*`, `information_schema`, and dangerous functions (`pg_sleep`, `pg_read_file`, etc.), and injects/caps `LIMIT`.
6. Read-only Postgres executor runs query inside `BEGIN READ ONLY` with `SET LOCAL statement_timeout` and row cap.
7. On Postgres error, one single-shot repair call is sent to the LLM and re-validated through steps 4–6.
8. Query metadata is saved to `app.query_history`.

## Defense-in-Depth Layers

1. **Prompt rules** (guidance only — weakest layer)
2. **Zod schema validation** (`packages/guardrails`)
3. **AST SQL allowlist + LIMIT rewrite** (`packages/guardrails`)
4. **Least-privilege Postgres roles** (`talktodata_readonly` can only `SELECT`)
5. **Transaction timeouts, row caps, and per-IP rate limiting** (`apps/api`)
