import { parseLlmResponse, validateAndRewriteSql } from "@talktodata/guardrails";
import type { LlmProvider, LlmUsage } from "@talktodata/llm";
import type { QueryExecutionResult } from "../db/executor.js";
import { buildRepairPrompt, buildSqlPrompt } from "./promptBuilder.js";
import type { DatabaseSchemaSummary } from "./schemaService.js";

export interface AskInput {
  question: string;
  schemaName: string;
  sessionId: string;
  maxRows: number;
  allowRepair?: boolean;
  includeSamples?: boolean;
}

export interface AskDependencies {
  llm: LlmProvider;
  getSchema: (schemaName: string, includeSamples: boolean) => Promise<DatabaseSchemaSummary>;
  executeQuery: (sql: string, schemaName: string) => Promise<QueryExecutionResult>;
  saveHistory?: (entry: {
    sessionId: string;
    dbName: string;
    question: string;
    sql: string;
    chartType: string;
    explanation: string;
    repaired: boolean;
    rowCount: number;
    durationMs: number;
  }) => Promise<void>;
}

export class BlockedSqlError extends Error {
  constructor(public readonly reason: string) {
    super(`Query blocked by SQL safety guardrails: ${reason}`);
    this.name = "BlockedSqlError";
  }
}

export interface AskOutput {
  columns: string[];
  rows: Record<string, unknown>[];
  chart_type: "table" | "bar" | "line" | "pie";
  sql: string;
  explanation: string;
  repaired: boolean;
  validJsonInitial: boolean;
  validSqlInitial: boolean;
  usage: LlmUsage;
  timings: {
    dbMs: number;
    totalMs: number;
  };
}

function sumUsage(a?: LlmUsage, b?: LlmUsage): LlmUsage {
  return {
    inputTokens: (a?.inputTokens ?? 0) + (b?.inputTokens ?? 0),
    outputTokens: (a?.outputTokens ?? 0) + (b?.outputTokens ?? 0),
  };
}

export async function runAskPipeline(
  input: AskInput,
  deps: AskDependencies
): Promise<AskOutput> {
  const startedAt = Date.now();
  const allowRepair = input.allowRepair ?? true;
  const includeSamples = input.includeSamples ?? true;

  const dbSchema = await deps.getSchema(input.schemaName, includeSamples);
  const prompt = buildSqlPrompt(input.question, dbSchema);
  const llmFirst = await deps.llm.generate(prompt);
  let totalUsage: LlmUsage = llmFirst.usage ?? {};

  let parsedLlm;
  try {
    parsedLlm = parseLlmResponse(llmFirst.text);
  } catch (jsonErr) {
    throw new Error(
      `Invalid JSON from LLM: ${jsonErr instanceof Error ? jsonErr.message : String(jsonErr)}`
    );
  }

  let guard = validateAndRewriteSql(parsedLlm.sql, input.maxRows);
  if (!guard.ok) {
    throw new BlockedSqlError(guard.reason);
  }

  let repaired = false;
  let validSqlInitial = true;
  let execResult: QueryExecutionResult;

  try {
    execResult = await deps.executeQuery(guard.sql, input.schemaName);
  } catch (firstErr) {
    validSqlInitial = false;
    if (!allowRepair) {
      throw firstErr;
    }

    const errMsg = firstErr instanceof Error ? firstErr.message : String(firstErr);
    const repairPrompt = buildRepairPrompt(input.question, dbSchema, guard.sql, errMsg);
    const llmRepair = await deps.llm.generate(repairPrompt);
    totalUsage = sumUsage(totalUsage, llmRepair.usage);

    parsedLlm = parseLlmResponse(llmRepair.text);
    const repairGuard = validateAndRewriteSql(parsedLlm.sql, input.maxRows);
    if (!repairGuard.ok) {
      throw new BlockedSqlError(repairGuard.reason);
    }

    guard = repairGuard;
    repaired = true;
    execResult = await deps.executeQuery(guard.sql, input.schemaName);
  }

  if (deps.saveHistory) {
    await deps
      .saveHistory({
        sessionId: input.sessionId,
        dbName: input.schemaName,
        question: input.question,
        sql: guard.sql,
        chartType: parsedLlm.chart_type,
        explanation: parsedLlm.explanation,
        repaired,
        rowCount: execResult.rows.length,
        durationMs: execResult.durationMs,
      })
      .catch(() => undefined);
  }

  return {
    columns: execResult.columns,
    rows: execResult.rows,
    chart_type: parsedLlm.chart_type,
    sql: guard.sql,
    explanation: parsedLlm.explanation,
    repaired,
    validJsonInitial: true,
    validSqlInitial,
    usage: totalUsage,
    timings: {
      dbMs: execResult.durationMs,
      totalMs: Date.now() - startedAt,
    },
  };
}
