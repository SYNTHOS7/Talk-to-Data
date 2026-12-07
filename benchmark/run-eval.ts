import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { validateAndRewriteSql } from "@talktodata/guardrails";
import { createLlmProvider } from "@talktodata/llm";
import { executeReadOnlyQuery } from "../apps/api/src/db/executor.js";
import { env } from "../apps/api/src/env.js";
import { runAskPipeline } from "../apps/api/src/services/askService.js";
import { getDatabaseSchema } from "../apps/api/src/services/schemaService.js";
import { hasOrderBy, percentile, resultSetsMatch } from "./compare.js";

interface BenchmarkQuestion {
  id: string;
  db: "data" | "ecommerce";
  question: string;
  gold_sql: string;
  difficulty: "easy" | "medium" | "hard" | "ambiguous";
}

function parseArgs(argv: string[]) {
  const dryRun = argv.includes("--dry-run");
  const includeSamples = !argv.includes("--no-samples");
  const allowRepair = !argv.includes("--no-repair");
  const providerArg = argv.find((a) => a.startsWith("--provider="))?.split("=")[1];
  const limitArg = argv.find((a) => a.startsWith("--limit="))?.split("=")[1];
  const limit = limitArg ? Number(limitArg) : undefined;

  return { dryRun, includeSamples, allowRepair, providerArg, limit };
}

async function main() {
  const { dryRun, includeSamples, allowRepair, providerArg, limit } = parseArgs(
    process.argv.slice(2)
  );

  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const raw = await fs.readFile(path.join(__dirname, "questions.json"), "utf8");
  const allQuestions = JSON.parse(raw) as BenchmarkQuestion[];
  const questions = limit ? allQuestions.slice(0, limit) : allQuestions;

  const byDifficulty = questions.reduce<Record<string, number>>((acc, q) => {
    acc[q.difficulty] = (acc[q.difficulty] ?? 0) + 1;
    return acc;
  }, {});

  if (dryRun) {
    let validGold = 0;
    for (const q of questions) {
      const check = validateAndRewriteSql(q.gold_sql, env.SQL_MAX_ROWS);
      if (check.ok) validGold++;
      else console.error(`Gold SQL guardrail mismatch on ${q.id}: ${check.reason}`);
    }
    console.log(`Dry-run verified ${validGold}/${questions.length} benchmark gold queries.`);
    console.log("Breakdown by difficulty:", byDifficulty);
    if (validGold !== questions.length) process.exit(1);
    return;
  }

  const provider =
    (providerArg as "gemini" | "groq" | "mock" | undefined) ?? env.LLM_PROVIDER;
  const llm = createLlmProvider({
    provider,
    geminiApiKey: env.GEMINI_API_KEY,
    geminiModel: env.GEMINI_MODEL,
    groqApiKey: env.GROQ_API_KEY,
    groqModel: env.GROQ_MODEL,
  });

  let execMatches = 0;
  let validJsonCount = 0;
  let validSqlBeforeRepair = 0;
  let executableAfterRepair = 0;
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  const latencies: number[] = [];

  for (const q of questions) {
    const goldRes = await executeReadOnlyQuery(q.gold_sql, q.db);
    try {
      const askRes = await runAskPipeline(
        {
          question: q.question,
          schemaName: q.db,
          sessionId: "eval",
          maxRows: env.SQL_MAX_ROWS,
          allowRepair,
          includeSamples,
        },
        {
          llm,
          getSchema: getDatabaseSchema,
          executeQuery: executeReadOnlyQuery,
        }
      );

      if (askRes.validJsonInitial) validJsonCount++;
      if (askRes.validSqlInitial) validSqlBeforeRepair++;
      executableAfterRepair++;
      latencies.push(askRes.timings.totalMs);
      totalInputTokens += askRes.usage.inputTokens ?? 0;
      totalOutputTokens += askRes.usage.outputTokens ?? 0;

      const ordered = hasOrderBy(q.gold_sql);
      const matched = resultSetsMatch(
        goldRes.columns,
        goldRes.rows,
        askRes.columns,
        askRes.rows,
        ordered
      );
      if (matched) execMatches++;
      console.log(`[${matched ? "PASS" : "MISS"}] ${q.id} (${q.db}/${q.difficulty})`);
    } catch (err) {
      console.log(
        `[FAIL] ${q.id} (${q.db}/${q.difficulty}): ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  const n = questions.length;
  const pct = (count: number) => `${((count / Math.max(1, n)) * 100).toFixed(1)}%`;

  console.log("\n=== Evaluation Summary ===");
  console.log(
    `Config: provider=${provider}, samples=${includeSamples}, repair=${allowRepair}, n=${n}`
  );
  console.log(`Execution Accuracy:         ${pct(execMatches)} (${execMatches}/${n})`);
  console.log(`Valid-JSON Rate:            ${pct(validJsonCount)}`);
  console.log(`Executable-SQL (Pre-Repair):${pct(validSqlBeforeRepair)}`);
  console.log(`Executable-SQL (Final):     ${pct(executableAfterRepair)}`);
  console.log(`Latency p50 / p95 (ms):     ${percentile(latencies, 50)} / ${percentile(latencies, 95)}`);
  console.log(`Tokens (in / out):          ${totalInputTokens} / ${totalOutputTokens}`);
}

main().catch((err) => {
  console.error("Eval runner failed:", err);
  process.exit(1);
});
