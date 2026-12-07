import { getReadonlyPool } from "../db/pools.js";

export interface ColumnInfo {
  name: string;
  dataType: string;
  nullable: boolean;
  sampleValues: string[];
}

export interface ForeignKeyInfo {
  column: string;
  referencesTable: string;
  referencesColumn: string;
}

export interface TableSchema {
  name: string;
  columns: ColumnInfo[];
  foreignKeys: ForeignKeyInfo[];
}

export interface DatabaseSchemaSummary {
  schemaName: string;
  tables: TableSchema[];
  cachedAt: string;
}

const schemaCache = new Map<string, DatabaseSchemaSummary>();

function quoteIdent(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`;
}

export function clearSchemaCache(schemaName?: string): void {
  if (schemaName) {
    schemaCache.delete(schemaName);
  } else {
    schemaCache.clear();
  }
}

export async function getDatabaseSchema(
  schemaName = "data",
  includeSamples = true
): Promise<DatabaseSchemaSummary> {
  const cacheKey = `${schemaName}:${includeSamples}`;
  const cached = schemaCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(schemaName)) {
    throw new Error("Invalid schema name");
  }

  const pool = getReadonlyPool();

  const colsResult = await pool.query<{
    table_name: string;
    column_name: string;
    data_type: string;
    is_nullable: string;
  }>(
    `
    SELECT table_name, column_name, data_type, is_nullable
    FROM information_schema.columns
    WHERE table_schema = $1
    ORDER BY table_name, ordinal_position
    `,
    [schemaName]
  );

  const fkResult = await pool.query<{
    table_name: string;
    column_name: string;
    foreign_table_name: string;
    foreign_column_name: string;
  }>(
    `
    SELECT
      tc.table_name,
      kcu.column_name,
      ccu.table_name AS foreign_table_name,
      ccu.column_name AS foreign_column_name
    FROM information_schema.table_constraints AS tc
    JOIN information_schema.key_column_usage AS kcu
      ON tc.constraint_name = kcu.constraint_name
      AND tc.table_schema = kcu.table_schema
    JOIN information_schema.constraint_column_usage AS ccu
      ON ccu.constraint_name = tc.constraint_name
      AND ccu.table_schema = tc.table_schema
    WHERE tc.constraint_type = 'FOREIGN KEY'
      AND tc.table_schema = $1
    `,
    [schemaName]
  );

  const tableMap = new Map<string, TableSchema>();

  for (const row of colsResult.rows) {
    let table = tableMap.get(row.table_name);
    if (!table) {
      table = { name: row.table_name, columns: [], foreignKeys: [] };
      tableMap.set(row.table_name, table);
    }

    let sampleValues: string[] = [];
    if (includeSamples) {
      try {
        const sampleRes = await pool.query<{ val: unknown }>(
          `SELECT DISTINCT ${quoteIdent(row.column_name)} AS val
           FROM ${quoteIdent(schemaName)}.${quoteIdent(row.table_name)}
           WHERE ${quoteIdent(row.column_name)} IS NOT NULL
           LIMIT 3`
        );
        sampleValues = sampleRes.rows.map((r) => String(r.val).slice(0, 60));
      } catch {
        sampleValues = [];
      }
    }

    table.columns.push({
      name: row.column_name,
      dataType: row.data_type,
      nullable: row.is_nullable === "YES",
      sampleValues,
    });
  }

  for (const fk of fkResult.rows) {
    const table = tableMap.get(fk.table_name);
    if (table) {
      table.foreignKeys.push({
        column: fk.column_name,
        referencesTable: fk.foreign_table_name,
        referencesColumn: fk.foreign_column_name,
      });
    }
  }

  const summary: DatabaseSchemaSummary = {
    schemaName,
    tables: Array.from(tableMap.values()),
    cachedAt: new Date().toISOString(),
  };

  schemaCache.set(cacheKey, summary);
  return summary;
}

export function formatSchemaForPrompt(summary: DatabaseSchemaSummary): string {
  return summary.tables
    .map((table) => {
      const cols = table.columns
        .map((c) => {
          const samples =
            c.sampleValues.length > 0 ? ` (e.g. ${c.sampleValues.join(", ")})` : "";
          return `  - ${c.name}: ${c.dataType}${samples}`;
        })
        .join("\n");
      const fks =
        table.foreignKeys.length > 0
          ? "\n  Foreign Keys:\n" +
            table.foreignKeys
              .map((fk) => `    - ${fk.column} -> ${fk.referencesTable}.${fk.referencesColumn}`)
              .join("\n")
          : "";
      return `Table ${table.name}:\n${cols}${fks}`;
    })
    .join("\n\n");
}
