# TalkToData — Natural Language to Safe SQL Analytics

Convert plain-English business questions into validated, read-only PostgreSQL queries, interactive Recharts visualizations, and inspectable SQL.

* **Live Demo:** `[Add Vercel/Cloudflare Pages URL after deploy]`
* **Demo GIF:** `[Capture after running live against Neon + Gemini/Groq]`

---

## Problem and Target Users

Non-technical operators (ops, marketing, finance) wait on analysts for routine SQL reports, while naive "LLM-to-SQL" demos are vulnerable to destructive queries, prompt injection, and silent errors. TalkToData treats LLM output as untrusted input, enforces safety at the database and AST layers, and measures accuracy with a reproducible evaluation harness.

---

## Results at a Glance

* **Safety Suite (`npm run test:safety`):** **28/28** adversarial attack cases + Zod/UNION checks blocked in Vitest (`benchmark/attacks.json`, `benchmark/safety.test.ts`).
* **Benchmark Coverage:** **66** gold questions across two schemas (`data` Chinook music store and `ecommerce` orders/returns) verified via `npm run eval -- --dry-run`.
* **Live Accuracy & Ablations:** See [docs/results.md](./docs/results.md) (populate by running `npm run eval` once `.env` is configured with Neon + Gemini/Groq).

---

## How It Works

See [docs/architecture.md](./docs/architecture.md) for full component and sequence diagrams.

### Defense-in-Depth Stack
1. **Prompt instructions** (weakest layer, never trusted alone)
2. **Zod JSON validation** (`{ sql, chart_type, explanation }`)
3. **AST SQL allowlist (`node-sql-parser`)** — single `SELECT` only, blocks `pg_*`/`information_schema`, dangerous functions, `SELECT INTO`, `FOR UPDATE`, data-modifying CTEs, and forces `LIMIT`
4. **Read-only Postgres role + `BEGIN READ ONLY`** (`talktodata_readonly`)
5. **Resource caps** — `statement_timeout`, max row cap, and per-IP rate limiting

---

## API Reference

* `GET /health` — Server status, active LLM provider, available schemas.
* `GET /schema?schema=data|ecommerce|uploads&samples=true|false` — Introspected tables, columns, foreign keys, and sample values.
* `POST /ask` — `{ question, schema, sessionId }` -> `{ columns, rows, chart_type, sql, explanation, repaired, timings }`.
* `POST /upload` — `{ tableName, csvText }` -> parses CSV, infers types, loads into `uploads` schema.
* `GET /history?sessionId=default` — Recent session query history.

---

## Run Locally

1. Copy `.env.example` to `.env` and fill in your Postgres (Neon or local Docker) and Gemini/Groq keys:
   ```bash
   cp .env.example .env
   ```
2. Install dependencies and build workspaces:
   ```bash
   npm install
   npm run build
   ```
3. Initialize Postgres schemas (`data`, `ecommerce`, `uploads`, `app`) and roles (`talktodata_readonly`, `talktodata_app`):
   ```bash
   npm run db:setup
   npm run db:verify
   ```
4. Start API and Web UI in separate terminals:
   ```bash
   npm run dev:api
   npm run dev:web
   ```
5. Run tests and benchmark checks:
   ```bash
   npm test
   npm run test:safety
   npm run eval -- --dry-run
   ```

---

## Known Limitations

* Accuracy drops on complex multi-hop joins, window functions, and ambiguous business terms.
* Benchmark questions are authored (66 questions) and cleaner than arbitrary user phrasing.
* No per-user row-level security (not intended for direct production database access).
* Free-tier API/DB cold starts add latency to the first request after idle periods.
* Sample column values sent to the LLM prompt are not PII-masked.

---

## Project Docs

* [Project Spec](./project-1-talktodata.md)
* [3-Week Execution Plan](./WEEK_BY_WEEK_PLAN.md)
* [Architecture Notes](./docs/architecture.md)
* [Evaluation Results](./docs/results.md)
