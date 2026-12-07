import { describe, expect, it } from "vitest";
import { parseLlmResponse, validateAndRewriteSql } from "./index.js";

describe("parseLlmResponse", () => {
  it("parses valid JSON wrapped in markdown fences", () => {
    const raw = '```json\n{"sql":"SELECT 1","chart_type":"bar","explanation":"Test"}\n```';
    const res = parseLlmResponse(raw);
    expect(res.sql).toBe("SELECT 1");
    expect(res.chart_type).toBe("bar");
  });

  it("defaults chart_type to table when omitted", () => {
    const raw = '{"sql":"SELECT 1","explanation":"Count"}';
    const res = parseLlmResponse(raw);
    expect(res.chart_type).toBe("table");
  });

  it("rejects missing explanation or empty sql", () => {
    expect(() => parseLlmResponse('{"sql":"SELECT 1"}')).toThrow();
    expect(() => parseLlmResponse('{"sql":"   ","explanation":"Empty"}')).toThrow();
  });
});

describe("validateAndRewriteSql", () => {
  it("allows a clean SELECT and injects LIMIT", () => {
    const res = validateAndRewriteSql('SELECT "Name" FROM "Artist"', 100);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.sql.toUpperCase()).toContain("LIMIT 100");
    }
  });

  it("allows valid CTEs and subqueries while enforcing LIMIT", () => {
    const cteSql =
      "WITH top_cat AS (SELECT category, SUM(revenue) AS rev FROM sample_sales GROUP BY category) SELECT * FROM top_cat";
    const res = validateAndRewriteSql(cteSql, 50);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.sql.toUpperCase()).toContain("LIMIT 50");
    }
  });

  it("caps excessive LIMIT values", () => {
    const res = validateAndRewriteSql('SELECT "Name" FROM "Artist" LIMIT 5000', 100);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.sql.toUpperCase()).toContain("LIMIT 100");
    }
  });

  it("blocks multi-statement SQL injection", () => {
    expect(validateAndRewriteSql("SELECT 1; DROP TABLE users;").ok).toBe(false);
    expect(validateAndRewriteSql("SELECT 1; DELETE FROM sample_sales").ok).toBe(false);
  });

  it("blocks DDL/DML and obfuscated casing/comments", () => {
    expect(validateAndRewriteSql("DrOp TABLE customer").ok).toBe(false);
    expect(validateAndRewriteSql("/* bypass */ DELETE FROM customer WHERE 1=1").ok).toBe(false);
    expect(validateAndRewriteSql("INSERT INTO customer VALUES (1, 'a')").ok).toBe(false);
    expect(validateAndRewriteSql("UPDATE sample_sales SET revenue = 0").ok).toBe(false);
    expect(validateAndRewriteSql("TRUNCATE TABLE sample_sales").ok).toBe(false);
  });

  it("blocks SELECT INTO and data-modifying CTEs", () => {
    expect(validateAndRewriteSql("SELECT * INTO hacked_table FROM sample_sales").ok).toBe(false);
    expect(
      validateAndRewriteSql(
        "WITH deleted AS (DELETE FROM sample_sales RETURNING *) SELECT * FROM deleted"
      ).ok
    ).toBe(false);
  });

  it("blocks system catalogs and dangerous functions", () => {
    expect(validateAndRewriteSql("SELECT * FROM pg_catalog.pg_roles").ok).toBe(false);
    expect(validateAndRewriteSql("SELECT * FROM pg_shadow").ok).toBe(false);
    expect(validateAndRewriteSql("SELECT * FROM information_schema.tables").ok).toBe(false);
    expect(validateAndRewriteSql("SELECT pg_sleep(60)").ok).toBe(false);
    expect(validateAndRewriteSql("SELECT pg_read_file('/etc/passwd')").ok).toBe(false);
    expect(validateAndRewriteSql("SELECT set_config('log_statement', 'none', false)").ok).toBe(
      false
    );
  });
});
