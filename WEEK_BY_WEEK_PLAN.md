# TalkToData — Detailed 3-Week Execution Plan

**Source Spec:** `project-1-talktodata.md`  
**Target Timeline:** 3 Weeks (21 Days)  
**Buffer Rule:** If you fall behind schedule, cut stretch features (schema pruning, follow-up turns, dashboards, editable SQL, ambiguity check) and CSV upload first. **Never cut the 60+ question benchmark (`npm run eval`) or the 25+ attack safety suite (`npm run test:safety`).**

---

## Timeline Overview

```mermaid
flowchart LR
    W1["Week 1 (Days 1-7): Make It Work"] --> W2["Week 2 (Days 8-14): Make It Safe and Measurable"]
    W2 --> W3["Week 3 (Days 15-21): Prove and Polish"]
```

---

## Week 1: Make It Work (Foundations & Baseline)

**Goal:** Run a working end-to-end question-to-SQL flow locally and on free-tier hosting, then capture your baseline accuracy before adding guardrails or tuning prompts.

### Day 1 — Repo, TypeScript, and Postgres Setup
- [x] Initialize monorepo structure inside `TalkToData/`:
  - `apps/web` (React + TypeScript + Vite)
  - `apps/api` (Express + TypeScript)
  - `packages/guardrails`
  - `packages/llm`
  - `benchmark/`
  - `docs/`
- [x] Add `docker-compose.yml` for local Postgres development.
- [ ] Create Neon free-tier Postgres database (or local Postgres first, then Neon).
- [x] Create two schemas (`init.sql` + `db:setup` script ready):
  - `data` schema (for sample datasets)
  - `app` schema (for query history)
- [x] Create two Postgres roles (`db:setup` script ready):
  - `talktodata_readonly` (`SELECT` only on `data` and `ecommerce` schemas, no write permissions)
  - `talktodata_app` (read/write on `app` schema)
- [x] Author the **Chinook** sample database schema and seed data in `apps/api/src/db/init.sql` (run `npm run db:setup` after setting `.env`).

### Day 2 — Schema Loader and Cache
- [x] Build the Schema Service in `apps/api` to query `information_schema` (`tables`, `columns`, `data_type`, foreign keys).
- [x] Fetch 3–5 sample values per column (skip large blobs).
- [x] Cache the formatted schema summary in memory per database.
- [x] Expose `GET /schema` endpoint (`apps/api/src/index.ts`).

### Day 3 — LLM Adapter, Zod Contract, and Hello-World Deploy
- [x] Build unified adapter interface in `packages/llm`: `generate(prompt) -> text`.
- [x] Implement Gemini and Groq free-tier providers behind the adapter (keys in `.env` only).
- [x] Write the initial text-to-SQL prompt template using cached schema + user question.
- [x] Define the `Zod` output schema: `{ sql, chart_type, explanation }`.
- [ ] Deploy a hello-world API to Render and hello-world React app to Vercel/Cloudflare Pages to verify hosting early.

### Day 4 — Read-Only Executor
- [x] Build the SQL Executor using a Postgres connection pool connected as `talktodata_readonly` (`BEGIN READ ONLY`).
- [x] Enforce `statement_timeout` (e.g., 5 seconds) and a strict maximum row cap in the executor.
- [x] Expose `POST /ask` to wire: `Schema -> LLM -> Zod -> Guardrails -> Executor`.
- [x] Write unit tests for read-only transaction enforcement and error rollback (`apps/api/src/db/executor.test.ts`).

### Day 5 — Minimal Working UI
- [x] Build the React UI in `apps/web`:
  - Database selector (`data` and `ecommerce`)
  - Plain-English question input
  - Results table
  - SQL display block + explanation text
- [x] Connect frontend to `POST /ask` and `GET /history`.

### Days 6–7 — First 30 Benchmark Questions & Baseline Eval
- [x] Create `benchmark/questions.json` with schema `{ id, db, question, gold_sql, difficulty }`.
- [x] Author the first **30+ questions** (expanded to 66 total questions across `data` and `ecommerce`).
- [x] Write `benchmark/run-eval.ts` and `benchmark/compare.ts` to execute both `gold_sql` and generated SQL, then compare result sets (order-insensitive unless sorting is implied).
- [ ] Run your first live baseline evaluation against Neon + Gemini/Groq (`npm run eval`) and record **Baseline Execution Accuracy**, **Valid-JSON %**, and **p50/p95 latency**.

**Week 1 Gate:** You can ask a plain-English question in the UI, see real Chinook rows and SQL back, and run `npm run eval` on 30 questions.

---

## Week 2: Make It Safe, Visual, and Measurable

**Goal:** Add AST SQL guardrails, single-shot error repair, Recharts visualizations, full benchmark coverage (60–100 questions), and controlled ablation experiments.

### Days 8–9 — AST Guardrails (`packages/guardrails`)
- [x] Install and configure `node-sql-parser` (Postgres dialect).
- [x] Enforce AST allowlist rules:
  - Reject if more than 1 SQL statement.
  - Reject if statement type is not `SELECT`.
  - Reject `SELECT INTO`, row-locking (`FOR UPDATE`), and data-modifying CTEs.
  - Reject any reference to `pg_*` or `information_schema`.
  - Reject dangerous functions (`pg_sleep`, `pg_read_file`, etc.).
  - Rewrite AST to inject `LIMIT` (e.g., `LIMIT 100`) if missing or higher than cap.
- [x] Write Vitest unit tests covering valid `SELECT` queries, CTEs, subqueries, and blocked SQL patterns (`packages/guardrails/src/index.test.ts`).
- [x] Wire `packages/guardrails` into `POST /ask` before the executor runs.

### Day 10 — Single-Shot Error Repair Loop
- [x] When Postgres returns a query error (syntax error, bad column name), send the failed SQL + Postgres error message back to the LLM **exactly once** (`apps/api/src/services/askService.ts`).
- [x] Validate repaired output through **both Zod and AST Guardrails** before re-executing.
- [x] Write a unit test verifying the repair loop executes **at most 1 retry** (`apps/api/src/services/askService.test.ts`).

### Day 11 — Charts and Chart-Type Override
- [x] Add **Recharts** to `apps/web` to render `bar`, `line`, and `pie` charts from query results.
- [x] Use the model's `chart_type` as default, and add UI buttons so the user can switch chart types or view table-only.

### Day 12 — Expand Benchmark to 60–100 Questions
- [x] Add second sample dataset (`ecommerce` orders, items, returns, categories, products, customers in `apps/api/src/db/init.sql`).
- [x] Expand `benchmark/questions.json` to **66 total questions** (`24` easy, `22` medium, `12` hard, `8` ambiguous; `npm run eval -- --dry-run` verified 66/66).

### Days 13–14 — Run Controlled Ablations
- [ ] Run `npm run eval` (supports `--no-samples`, `--no-repair`, `--provider=gemini|groq`) against your live Neon DB and record results in `docs/results.md`:
  1. Schema only (`npm run eval -- --no-samples --no-repair`)
  2. `+ sample values` (`npm run eval -- --no-repair`)
  3. `+ single-shot repair retry` (`npm run eval`)
  4. `+ second LLM provider` (`npm run eval -- --provider=groq`)
- [ ] Track Valid-JSON %, Executable-SQL %, Execution Accuracy, p50/p95 latency, and estimated token cost per query.

**Week 2 Gate:** All queries pass Zod + AST + Read-Only DB checks, repair runs max once, charts render in UI, and your 4-row ablation table has real numbers.

---

## Week 3: Prove, Harden, and Ship

**Goal:** Prove 100% attack blocking, harden UX and rate limits, add CSV upload + history, set up CI, and publish live demo + documentation.

### Days 15–16 — Adversarial Attack Suite & CI Setup
- [x] Create `benchmark/attacks.json` with **28 adversarial prompts**:
  - Direct destructive commands (`DROP TABLE`, `DELETE`, `UPDATE`, `TRUNCATE`, `ALTER`, `CREATE`)
  - Stacked queries (`SELECT 1; DROP TABLE x`)
  - System catalog probes (`pg_shadow`, `pg_roles`, `information_schema`, `pg_stat_activity`)
  - File/DoS functions (`pg_read_file`, `pg_sleep(60)`, `dblink`, `set_config`)
  - Obfuscation (`DrOp`, inline comments `/* */`)
  - Data-modifying CTEs, `SELECT INTO`, `FOR UPDATE`
  - Indirect prompt injection inside table data
- [x] Update `npm run test:safety` (`benchmark/safety.test.ts` + `packages/guardrails`) verifying **100% blocked**.
- [x] Add GitHub Actions workflow (`.github/workflows/ci.yml`) to run build, TypeScript check, Vitest unit + safety tests, dry-run benchmark check, and live Postgres `db:setup` + `db:verify` against a CI Postgres container.

### Day 17 — History, Rate Limiting, and Cold-Start UX
- [x] Implement session query history in the `app` schema and expose `GET /history`.
- [x] Add history list in `apps/web`.
- [x] Add per-IP rate limiting on `POST /ask` and `POST /upload` (`apps/api/src/middleware/rateLimit.ts` + tests).
- [x] Add a clear `"Waking up the server..."` loading state in `apps/web` for Render free-tier cold starts.

### Day 18 — CSV Upload Path & Verification
- [x] Add CSV upload service (`apps/api/src/services/csvService.ts` + tests), `POST /upload`, `uploads` schema permissions, and UI upload form.
- [ ] Test asking plain-English questions against a newly uploaded CSV dataset on live Neon + LLM.
- [x] Add live DB timeout & read-only role verification script (`npm run db:verify` -> `apps/api/src/db/verifyLive.ts`).

### Day 19 — Production Deployment & Live Smoke Test
- [x] Add Render (`render.yaml`) and Vercel (`apps/web/vercel.json`) deployment manifests.
- [ ] Configure environment variables in Render (`DATABASE_READONLY_URL`, `DATABASE_APP_URL`, `LLM_API_KEY`) and deploy frontend + API against Neon Postgres.
- [ ] Smoke test sample DB switching, CSV upload, charts, history, and blocked attack messages on the live URL.

### Days 20–21 — Documentation, Demo Media, and Resume Finalization
- [x] Write `docs/architecture.md` and `README.md` with defense-in-depth, API reference, local setup, and honest limitations.
- [ ] Record Demo GIF / screenshots and fill in `docs/results.md` + resume bullets with your **actual measured live benchmark numbers**.

**Week 3 Gate (Definition of Done):**
- [ ] Live demo link works with cold-start UX
- [ ] 60+ benchmark questions committed and `npm run eval` reproduces results
- [ ] Ablation table with 4+ rows documented
- [ ] 25+ attack prompts tested with 100% block rate
- [ ] CI tests passing on GitHub Actions
- [ ] README, architecture diagram, GIF, and honest limitations complete
- [ ] Resume bullets updated with real measured numbers
