import { getAppPool } from "../db/pools.js";
import { clearSchemaCache } from "./schemaService.js";

export type InferredPgType = "BIGINT" | "NUMERIC" | "BOOLEAN" | "DATE" | "TEXT";

export interface ParsedCsvDataset {
  tableName: string;
  columns: Array<{ name: string; type: InferredPgType }>;
  rows: unknown[][];
}

const MAX_CSV_ROWS = 5000;
const MAX_CSV_COLS = 50;

export function sanitizeIdentifier(raw: string, fallback = "col"): string {
  let clean = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "");

  if (!clean) {
    clean = fallback;
  }
  if (/^[0-9]/.test(clean)) {
    clean = `${fallback}_${clean}`;
  }
  return clean.slice(0, 48);
}

export function parseCsvRows(csvText: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  const text = csvText.replace(/^\uFEFF/, "");

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\r" && next === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      i++;
    } else if (ch === "\n" || ch === "\r") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }

  if (inQuotes) {
    throw new Error("Malformed CSV: unclosed quote");
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  return rows.filter((r) => !(r.length === 1 && r[0].trim() === ""));
}

function inferType(values: string[]): InferredPgType {
  const nonEmpty = values.map((v) => v.trim()).filter((v) => v.length > 0);
  if (nonEmpty.length === 0) return "TEXT";

  if (nonEmpty.every((v) => /^(true|false)$/i.test(v))) {
    return "BOOLEAN";
  }
  if (nonEmpty.every((v) => /^-?\d+$/.test(v))) {
    return "BIGINT";
  }
  if (nonEmpty.every((v) => /^-?\d+(\.\d+)?$/.test(v))) {
    return "NUMERIC";
  }
  if (nonEmpty.every((v) => /^\d{4}-\d{2}-\d{2}$/.test(v))) {
    return "DATE";
  }
  return "TEXT";
}

function coerceValue(raw: string | undefined, type: InferredPgType): unknown {
  const trimmed = (raw ?? "").trim();
  if (trimmed === "") return null;

  switch (type) {
    case "BOOLEAN":
      return trimmed.toLowerCase() === "true";
    case "BIGINT":
      return Number.parseInt(trimmed, 10);
    case "NUMERIC":
      return Number(trimmed);
    case "DATE":
    case "TEXT":
      return trimmed;
  }
}

export function prepareCsvDataset(rawTableName: string, csvText: string): ParsedCsvDataset {
  const allRows = parseCsvRows(csvText);
  if (allRows.length < 2) {
    throw new Error("CSV must include a header row and at least one data row");
  }

  const rawHeaders = allRows[0];
  if (rawHeaders.length === 0 || rawHeaders.length > MAX_CSV_COLS) {
    throw new Error(`CSV column count must be between 1 and ${MAX_CSV_COLS}`);
  }

  const dataRows = allRows.slice(1);
  if (dataRows.length > MAX_CSV_ROWS) {
    throw new Error(`CSV exceeds free-tier cap of ${MAX_CSV_ROWS} rows`);
  }

  const usedNames = new Set<string>();
  const colNames = rawHeaders.map((h, idx) => {
    const base = sanitizeIdentifier(h, `col_${idx + 1}`);
    let candidate = base;
    let suffix = 2;
    while (usedNames.has(candidate)) {
      candidate = `${base}_${suffix++}`;
    }
    usedNames.add(candidate);
    return candidate;
  });

  const columns = colNames.map((name, colIdx) => {
    const sampleColumnValues = dataRows.map((r) => r[colIdx] ?? "");
    return { name, type: inferType(sampleColumnValues) };
  });

  const typedRows = dataRows.map((rawRow) =>
    columns.map((col, colIdx) => coerceValue(rawRow[colIdx], col.type))
  );

  return {
    tableName: sanitizeIdentifier(rawTableName, "uploaded_data"),
    columns,
    rows: typedRows,
  };
}

export async function loadCsvIntoUploadsSchema(
  rawTableName: string,
  csvText: string
): Promise<{ schema: string; tableName: string; rowCount: number; columns: string[] }> {
  const dataset = prepareCsvDataset(rawTableName, csvText);
  const pool = getAppPool();
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const columnDefs = dataset.columns
      .map((col) => `"${col.name}" ${col.type}`)
      .join(", ");

    await client.query(`DROP TABLE IF EXISTS uploads."${dataset.tableName}"`);
    await client.query(`CREATE TABLE uploads."${dataset.tableName}" (${columnDefs})`);
    await client.query(`GRANT SELECT ON uploads."${dataset.tableName}" TO talktodata_readonly`);

    const colList = dataset.columns.map((c) => `"${c.name}"`).join(", ");
    const batchSize = 200;

    for (let offset = 0; offset < dataset.rows.length; offset += batchSize) {
      const batch = dataset.rows.slice(offset, offset + batchSize);
      const values: unknown[] = [];
      const placeholders = batch
        .map((row, rowIdx) => {
          const rowPlaceholders = row.map((val, colIdx) => {
            values.push(val);
            return `$${rowIdx * dataset.columns.length + colIdx + 1}`;
          });
          return `(${rowPlaceholders.join(", ")})`;
        })
        .join(", ");

      await client.query(
        `INSERT INTO uploads."${dataset.tableName}" (${colList}) VALUES ${placeholders}`,
        values
      );
    }

    await client.query("COMMIT");
    clearSchemaCache("uploads:true");
    clearSchemaCache("uploads:false");

    return {
      schema: "uploads",
      tableName: dataset.tableName,
      rowCount: dataset.rows.length,
      columns: dataset.columns.map((c) => c.name),
    };
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}
