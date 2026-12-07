import NodeSqlParser from "node-sql-parser";
import { z } from "zod";

const { Parser } = NodeSqlParser;

export const ChartTypeSchema = z.enum(["table", "bar", "line", "pie"]);

export const LlmSqlResponseSchema = z.object({
  sql: z.string().trim().min(1, "SQL query cannot be empty"),
  chart_type: ChartTypeSchema.default("table"),
  explanation: z.string().trim().min(1, "Explanation cannot be empty"),
});

export type LlmSqlResponse = z.infer<typeof LlmSqlResponseSchema>;

export interface GuardrailResult {
  ok: true;
  sql: string;
}

export interface GuardrailError {
  ok: false;
  reason: string;
}

const BLOCKED_FUNCTIONS = new Set([
  "pg_sleep",
  "pg_read_file",
  "pg_read_binary_file",
  "pg_ls_dir",
  "pg_stat_file",
  "pg_stat_activity",
  "pg_terminate_backend",
  "pg_cancel_backend",
  "pg_reload_conf",
  "lo_import",
  "lo_export",
  "dblink",
  "dblink_exec",
  "query_to_xml",
  "set_config",
  "current_setting",
  "inet_server_addr",
  "inet_client_addr",
  "txid_current",
]);

const BLOCKED_SCHEMA_PREFIXES = ["pg_", "information_schema"];

function isBlockedIdentifier(name: string): boolean {
  const lower = name.toLowerCase();
  return BLOCKED_SCHEMA_PREFIXES.some((prefix) => lower.startsWith(prefix));
}

function validateSelectStatement(stmt: Record<string, unknown>): string | null {
  if (stmt.type !== "select") {
    return `Only SELECT statements are allowed (got: ${String(stmt.type ?? "unknown")})`;
  }

  const into = stmt.into as { expr?: unknown; position?: unknown } | null | undefined;
  if (into && (into.expr != null || into.position != null)) {
    return "SELECT INTO statements are forbidden";
  }

  if (stmt.for_update || stmt.locking_read) {
    return "Row-locking SELECT clauses (FOR UPDATE/SHARE) are forbidden";
  }

  if (Array.isArray(stmt.with)) {
    for (const cte of stmt.with) {
      if (cte && typeof cte === "object" && "stmt" in cte) {
        const cteStmt = (cte as { stmt?: Record<string, unknown> }).stmt;
        if (!cteStmt) {
          return "Invalid CTE statement";
        }
        const cteError = validateSelectStatement(cteStmt);
        if (cteError) {
          return `Blocked CTE: ${cteError}`;
        }
      }
    }
  }

  if (stmt._next && typeof stmt._next === "object") {
    const nextErr = validateSelectStatement(stmt._next as Record<string, unknown>);
    if (nextErr) {
      return nextErr;
    }
  }

  return null;
}

function containsBlockedNode(node: unknown): string | null {
  if (!node || typeof node !== "object") {
    return null;
  }

  if (Array.isArray(node)) {
    for (const item of node) {
      const hit = containsBlockedNode(item);
      if (hit) return hit;
    }
    return null;
  }

  const record = node as Record<string, unknown>;

  if (
    record.type === "select" ||
    record.type === "insert" ||
    record.type === "update" ||
    record.type === "delete" ||
    record.type === "drop" ||
    record.type === "alter" ||
    record.type === "create"
  ) {
    const stmtErr = validateSelectStatement(record);
    if (stmtErr) return stmtErr;
  }

  if (record.type === "function" && record.name && typeof record.name === "object") {
    const fnObj = record.name as { name?: Array<{ value?: string }> };
    const fnParts = fnObj.name?.map((p) => (p.value ?? "").toLowerCase()) ?? [];
    const fullName = fnParts.join(".");
    const baseName = fnParts[fnParts.length - 1] ?? "";
    if (BLOCKED_FUNCTIONS.has(baseName) || BLOCKED_FUNCTIONS.has(fullName)) {
      return `Blocked dangerous function: ${fullName || baseName}`;
    }
  }

  if (typeof record.db === "string" && isBlockedIdentifier(record.db)) {
    return `Access to system schema "${record.db}" is forbidden`;
  }

  if (typeof record.schema === "string" && isBlockedIdentifier(record.schema)) {
    return `Access to system schema "${record.schema}" is forbidden`;
  }

  if (typeof record.table === "string" && isBlockedIdentifier(record.table)) {
    return `Access to system table "${record.table}" is forbidden`;
  }

  for (const value of Object.values(record)) {
    const hit = containsBlockedNode(value);
    if (hit) return hit;
  }

  return null;
}

/**
 * Parses and validates LLM-generated JSON text against LlmSqlResponseSchema.
 * Strips optional markdown code fences before JSON parsing.
 */
export function parseLlmResponse(rawText: string): LlmSqlResponse {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  const parsed = JSON.parse(cleaned);
  return LlmSqlResponseSchema.parse(parsed);
}

/**
 * Validates that SQL is a single SELECT query with no system catalog access,
 * no SELECT INTO, no row-locking clauses, and no dangerous functions,
 * and enforces a maximum LIMIT.
 */
export function validateAndRewriteSql(
  sql: string,
  maxRows = 100
): GuardrailResult | GuardrailError {
  const trimmed = sql.trim();
  if (!trimmed) {
    return { ok: false, reason: "Empty SQL query" };
  }

  const parser = new Parser();
  let ast: unknown;
  try {
    ast = parser.astify(trimmed, { database: "Postgresql" });
  } catch (err) {
    return {
      ok: false,
      reason: `SQL syntax error: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  const statements = Array.isArray(ast) ? ast : [ast];
  if (statements.length !== 1) {
    return { ok: false, reason: "Only a single SQL statement is allowed" };
  }

  const stmt = statements[0] as Record<string, unknown> | null;
  if (!stmt) {
    return { ok: false, reason: "Empty AST statement" };
  }

  const stmtError = validateSelectStatement(stmt);
  if (stmtError) {
    return { ok: false, reason: stmtError };
  }

  const blockedReason = containsBlockedNode(stmt);
  if (blockedReason) {
    return { ok: false, reason: blockedReason };
  }

  let targetStmt = stmt;
  while (targetStmt._next && typeof targetStmt._next === "object") {
    targetStmt = targetStmt._next as Record<string, unknown>;
  }

  const existingLimit = targetStmt.limit as
    | { seperator?: string; value?: Array<{ type?: string; value?: number }> }
    | null
    | undefined;

  if (!existingLimit || !Array.isArray(existingLimit.value) || existingLimit.value.length === 0) {
    targetStmt.limit = {
      seperator: "",
      value: [{ type: "number", value: maxRows }],
    };
  } else {
    const firstVal = existingLimit.value[0];
    if (firstVal && typeof firstVal.value === "number" && firstVal.value > maxRows) {
      firstVal.value = maxRows;
    }
  }

  const safeSql = parser.sqlify(stmt as never, { database: "Postgresql" });
  return { ok: true, sql: safeSql };
}
