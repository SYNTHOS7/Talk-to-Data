# Failure Analysis & Solutions (`npm run eval`)

**Run Config:** `provider=gemini`, `samples=true`, `repair=true`, `n=66`  
**Observed Summary:**
* **Execution Accuracy:** `42.4%` (`28/66`)
* **Valid-JSON Rate:** `83.3%` (`55/66`)
* **Executable-SQL (Pre-Repair / Final):** `83.3%` (`55/66`)
* **Latency (p50 / p95):** `1881 ms / 2176 ms`
* **Tokens (in / out):** `68,569 / 5,962`

---

## 1. HTTP 429 Free-Tier Rate Limit (`11/66` queries = `16.7%`)

### Where It Failed
Questions `q-015`, `q-034`, `q-058`, `q-059` (and 7 others in the middle of the run) failed with:
> `Gemini API error (429): Quota exceeded for metric: generate_content_free_tier_requests, limit: 15`

### Root Cause
`benchmark/run-eval.ts` sends all 66 requests sequentially with zero pause between calls, exceeding Gemini's 15 requests-per-minute (RPM) free-tier cap.

### How to Solve It
1. **Eval Runner Pacing:** Add a `--delay-ms=4200` (or automatic `429` retry honoring `retryDelay`) in `benchmark/run-eval.ts` so requests stay under 15 RPM.
2. **Provider Failover:** In `packages/llm`, wrap `GeminiProvider` + `GroqProvider` in a fallback adapter so `429` errors automatically fail over to Groq.

---

## 2. Column-Count & Rounding Mismatches (`[MISS]` on Valid SQL)

### Where It Failed
Easy/medium queries such as `q-004`, `q-006`, `q-009`, `q-010`, `q-011`, `q-014`, `q-017`, `q-021`, `q-024`, `q-026`, `q-030`, `q-057`.

### Root Cause
1. **Extra ID/context columns:** The LLM often includes `id` or `country` alongside requested columns (e.g., `customer_id, first_name, last_name, city` instead of `first_name, last_name, city`), and `benchmark/compare.ts` requires exact `goldColumns.length === actualColumns.length`.
2. **Rounding differences:** `q-009` (`AVG(total)`) returned unrounded `2.8858...` while `gold_sql` used `ROUND(AVG(total), 2)`.

### How to Solve It
1. **Prompting (`promptBuilder.ts`):** Add explicit rule: *"Select ONLY the columns asked for by the user; do not include extra ID columns unless requested."*
2. **Comparator (`benchmark/compare.ts`):** Add a small numeric tolerance (`|a - b| <= 0.01`) for floating-point averages/ratios.

---

## 3. Ambiguous Business Questions (`q-061`, `q-062`, `q-063`, `q-065`, `q-066`)

### Where It Failed
Vague questions like `"How is sales performance trending?"` or `"Which products are problematic?"` have multiple valid SQL interpretations (e.g., `LIMIT 5` vs `LIMIT 10`, revenue vs units sold, `month` vs `day`).

### How to Solve It
1. **Semantic Definitions:** Add a short business-metrics glossary to the system prompt (e.g., *"top/best = ORDER BY revenue DESC LIMIT 5"*).
2. **Ambiguity Check (Stretch):** Return a clarifying question to the user when a prompt has multiple valid interpretations.
