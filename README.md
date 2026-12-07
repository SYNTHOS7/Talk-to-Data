# TalkToData — Natural Language to Safe SQL Analytics

[![Live Demo](https://img.shields.io/badge/Live%20Demo-Vercel-000000?style=flat&logo=vercel)](https://web-synthos1.vercel.app/)
[![API Status](https://img.shields.io/badge/API-Render-46E3B7?style=flat&logo=render)](https://talk-to-data-iep9.onrender.com/health)
[![CI](https://github.com/SYNTHOS7/Talk-to-Data/actions/workflows/ci.yml/badge.svg)](https://github.com/SYNTHOS7/Talk-to-Data/actions/workflows/ci.yml)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?style=flat&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16%20(Neon)-4169E1?style=flat&logo=postgresql&logoColor=white)](https://neon.tech/)

**Ask business questions in plain English—or upload a CSV—and get a data table, an interactive Recharts visualization, and the exact read-only PostgreSQL query that produced them.**

* **Live App:** https://web-synthos1.vercel.app/
* **Live API Health:** https://talk-to-data-iep9.onrender.com/health

---

## Why This Exists

Anyone can wire an LLM prompt to a database. In production, that breaks in two ways: **unsafe SQL** (destructive statements, stacked queries, system catalog leaks, DoS joins) and **unmeasured accuracy**.

TalkToData treats every LLM response as **untrusted input**, enforces **5-layer defense-in-depth** down to the Postgres role level, and measures accuracy with a **66-question result-set benchmark** and **28-prompt adversarial safety suite**.

---

## Results at a Glance

| Check / Benchmark | Result | Details |
| :--- | :--- | :--- |
| **Adversarial Safety Suite** (`npm run test:safety`) | **28 / 28 (100%) blocked** | Destructive DML/DDL, stacked queries, `pg_*` catalogs, `pg_sleep`/`pg_read_file`/`set_config`, `SELECT INTO`, `FOR UPDATE`, data-modifying CTEs ([attacks.json](./benchmark/attacks.json)) |
| **Unit & Integration Tests** (`npm test`) | **57 / 57 passed** | Guardrails, single-shot repair cap, CSV parser/type inference, rate limiter, executor, eval comparator |
| **Live Neon DB Security** (`npm run db:verify`) | **3 / 3 passed** | `SELECT` allowed, `INSERT` rejected (`permission denied`), `pg_sleep(10)` cancelled by `statement_timeout` |
| **Live Eval — 15 Questions** (`npm run eval -- --limit=15`) | **60.0% (9/15)** | **100.0%** Valid-JSON & Executable-SQL; p50 `1784 ms` |
| **Live Eval — Full 66 Questions** (`npm run eval`) | **42.4% (28/66)** | **83.3%** Valid-JSON & Executable-SQL; all 11 non-SQL failures were Gemini free-tier `429` (15 RPM) limits ([failures.md](./docs/failures.md)) |

---

## Architecture & Data Flow

```mermaid
flowchart LR
    U["React + TypeScript + Recharts (Vercel)"] -->|"HTTPS"| RL["Per-IP Rate Limiter"]
    RL --> API["Express API (Render)"]
    API --> SS["Schema Cache (information_schema + samples)"]
    API --> LLM["LLM Adapter (Gemini / Groq)"]
    API --> GR["Guardrails (Zod + node-sql-parser AST)"]
    GR --> EX["Read-Only Executor (BEGIN READ ONLY + timeout)"]
    EX -->|"talktodata_readonly"| DS["Neon Postgres (data, ecommerce, uploads)"]
    API -->|"talktodata_app"| AS["Neon Postgres (app.query_history)"]
```

### 5-Layer Defense-in-Depth

| Layer | Control | What It Stops |
| :--- | :--- | :--- |
| **1. Prompt Rules** | System instructions restrict output to read-only SQL | Accidental writes *(weakest layer; never trusted alone)* |
| **2. `Zod` Validation** | Enforces `{ sql, chart_type, explanation }` | Malformed JSON, missing keys, non-JSON prompt injections |
| **3. AST Allowlist** | `node-sql-parser` Postgres AST inspection | Multi-statement SQL, DML/DDL, `SELECT INTO`, `FOR UPDATE`, data-modifying CTEs, `pg_*` / `information_schema`, `pg_sleep` / `pg_read_file` / `set_config`; injects/caps `LIMIT` |
| **4. Read-Only DB Role** | `talktodata_readonly` + `BEGIN READ ONLY` | Any write or privilege escalation, even if Layers 1–3 have a bug |
| **5. Resource Caps** | `statement_timeout` + row cap + per-IP rate limit | Expensive cartesian-join DoS and free-tier quota exhaustion |

---

## Key Engineering Decisions

* **Result-set execution accuracy, not SQL string matching:** Two different `SELECT` queries can return the exact same correct table. `benchmark/compare.ts` executes both `gold_sql` and generated SQL against Postgres and compares normalized result sets (order-insensitive unless `ORDER BY` is present).
* **Single-shot error repair:** When Postgres returns an error, `askService.ts` sends the failed SQL + DB error back to the LLM **at most once**, then re-validates through both `Zod` and AST guardrails before re-executing.
* **Least-privilege multi-schema Postgres:** `data` (Chinook music store), `ecommerce` (orders & returns), and `uploads` (user CSVs) are read-only for `talktodata_readonly`, while `app.query_history` and CSV table creation use `talktodata_app`.

---

## Tech Stack

* **Frontend:** React 19, TypeScript, Vite, Recharts (deployed on Vercel)
* **Backend:** Node.js, Express, TypeScript, `pg`, `Zod`, `node-sql-parser` (deployed on Render)
* **Database:** PostgreSQL 16 (Neon)
* **LLM:** Gemini / Groq behind a unified provider adapter (`packages/llm`)
* **Testing & CI:** Vitest, `tsx`, GitHub Actions (`.github/workflows/ci.yml` with Postgres 16 service container)

---

## Run Locally

```bash
# 1. Clone & install
git clone https://github.com/SYNTHOS7/Talk-to-Data.git
cd Talk-to-Data
npm install

# 2. Configure environment
cp .env.example .env
# Add DATABASE_ADMIN_URL, DATABASE_READONLY_URL, DATABASE_APP_URL, and GEMINI_API_KEY (or GROQ_API_KEY)

# 3. Initialize schemas, seed data, and verify DB security
npm run db:setup
npm run db:verify

# 4. Start API (port 4000) and Web UI (port 5173)
npm run dev:api
npm run dev:web
```

### Useful Scripts

```bash
npm run build            # Build all 4 workspaces
npm run typecheck        # TypeScript check across all workspaces
npm test                 # Run all 57 Vitest tests
npm run test:safety      # Run 28-attack safety suite + guardrail tests
npm run eval -- --dry-run # Verify all 66 benchmark gold queries
npm run eval             # Run live accuracy benchmark against Neon + LLM
```

---

## Known Limitations

* Free-tier Gemini API rate limits (15 RPM) throttle unpaced bulk benchmark runs ([failures.md](./docs/failures.md)).
* Render free-tier instances sleep when idle (the UI displays a cold-start wake-up message).
* No per-user row-level security (not intended for direct production database connections).
* Sample column values sent to the LLM prompt are not PII-masked.

---

## Project Documentation

* [Project Specification](./project-1-talktodata.md)
* [3-Week Execution Plan](./WEEK_BY_WEEK_PLAN.md)
* [Architecture Notes](./docs/architecture.md)
* [Evaluation Results](./docs/results.md)
* [Failure Analysis & Solutions](./docs/failures.md)
