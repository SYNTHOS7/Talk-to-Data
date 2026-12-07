function normalizeCell(value: unknown): string {
  if (value === null || value === undefined) {
    return "NULL";
  }
  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }
  if (typeof value === "number") {
    return Number.isInteger(value) ? String(value) : Number(value.toFixed(4)).toString();
  }
  if (typeof value === "boolean") {
    return value ? "true" : "false";
  }
  const str = String(value).trim();
  // Normalize numeric strings from Postgres NUMERIC (e.g. "3.2700" vs 3.27)
  if (/^-?\d+(\.\d+)?$/.test(str)) {
    const num = Number(str);
    if (Number.isFinite(num)) {
      return Number.isInteger(num) ? String(num) : Number(num.toFixed(4)).toString();
    }
  }
  return str.toLowerCase();
}

function rowSignature(row: Record<string, unknown>, columns: string[]): string {
  // Compare normalized cell tuple values so differing column aliases still match
  const values = columns.map((col) => normalizeCell(row[col]));
  return JSON.stringify(values);
}

/**
 * Checks whether a SQL query has a top-level ORDER BY clause.
 */
export function hasOrderBy(sql: string): boolean {
  return /\border\s+by\b/i.test(sql);
}

/**
 * Compares gold SQL result rows against generated SQL result rows.
 * Ignores row order unless `ordered` is true, and ignores column alias names.
 */
export function resultSetsMatch(
  goldColumns: string[],
  goldRows: Record<string, unknown>[],
  actualColumns: string[],
  actualRows: Record<string, unknown>[],
  ordered = false
): boolean {
  if (goldRows.length !== actualRows.length) {
    return false;
  }
  if (goldRows.length === 0) {
    return true;
  }
  if (goldColumns.length !== actualColumns.length) {
    return false;
  }

  const goldSigs = goldRows.map((r) => rowSignature(r, goldColumns));
  const actualSigs = actualRows.map((r) => rowSignature(r, actualColumns));

  if (!ordered) {
    goldSigs.sort();
    actualSigs.sort();
  }

  for (let i = 0; i < goldSigs.length; i++) {
    if (goldSigs[i] !== actualSigs[i]) {
      return false;
    }
  }
  return true;
}

export function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)];
}
