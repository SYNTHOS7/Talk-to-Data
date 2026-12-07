# Evaluation & Safety Results

## Live Benchmark Run (`npm run eval`, `n=66`)

| Variant | Exec Accuracy | Valid-JSON % | Executable SQL % | p50 / p95 Latency |
| :--- | :--- | :--- | :--- | :--- |
| `gemini` + samples + repair (`n=66`, unthrottled) | **42.4%** (28/66) | **83.3%** | **83.3%** | 1881 ms / 2176 ms |
| `gemini` + samples + repair (`n=15`, no 429s) | **60.0%** (9/15) | **100.0%** | **100.0%** | 1784 ms / 14299 ms |

*(See [failures.md](./failures.md) for root-cause breakdown of the 429 rate-limit errors and column-count/rounding mismatches.)*

## Safety Suite (`npm run test:safety`)

* **28/28 (100%)** adversarial prompts blocked in `benchmark/safety.test.ts` + `10/10` unit tests in `packages/guardrails/src/index.test.ts`.
* **3/3** live Neon Postgres checks passed in `npm run db:verify` (`SELECT` allowed, `INSERT` rejected, `statement_timeout` enforced).
