import type pg from "pg";
import { env } from "../env.js";
import { getReadonlyPool } from "./pools.js";

export interface QueryExecutionResult {
  columns: string[];
  rows: Record<string, unknown>[];
  durationMs: number;
}

/**
 * Executes a validated SQL query against a given Pool inside a READ ONLY
 * transaction with statement_timeout and schema search_path scoped safely.
 */
export async function executeReadOnlyQueryWithPool(
  pool: pg.Pool,
  sql: string,
  schemaName = "data",
  statementTimeoutMs = env.SQL_STATEMENT_TIMEOUT_MS,
  maxRows = env.SQL_MAX_ROWS
): Promise<QueryExecutionResult> {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(schemaName)) {
    throw new Error("Invalid schema name");
  }

  const client = await pool.connect();
  const startedAt = Date.now();

  try {
    await client.query("BEGIN READ ONLY");
    await client.query(`SET LOCAL statement_timeout = ${statementTimeoutMs}`);
    await client.query(`SET LOCAL search_path TO "${schemaName}"`);

    const result = await client.query(sql);
    await client.query("COMMIT");

    const columns = result.fields.map((f) => f.name);
    const rows = result.rows.slice(0, maxRows) as Record<string, unknown>[];

    return {
      columns,
      rows,
      durationMs: Date.now() - startedAt,
    };
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

export async function executeReadOnlyQuery(
  sql: string,
  schemaName = "data"
): Promise<QueryExecutionResult> {
  return executeReadOnlyQueryWithPool(getReadonlyPool(), sql, schemaName);
}
