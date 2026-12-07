import { describe, expect, it } from "vitest";
import { parseCsvRows, prepareCsvDataset, sanitizeIdentifier } from "./csvService.js";

describe("csvService", () => {
  it("sanitizes identifiers safely", () => {
    expect(sanitizeIdentifier("Product Category!")).toBe("product_category");
    expect(sanitizeIdentifier("2026_Sales")).toBe("col_2026_sales");
    expect(sanitizeIdentifier("!!!", "tbl")).toBe("tbl");
  });

  it("parses quoted commas and escaped quotes", () => {
    const rows = parseCsvRows('name,note\n"Acme, Inc.","He said ""hi"""\n');
    expect(rows).toEqual([
      ["name", "note"],
      ["Acme, Inc.", 'He said "hi"'],
    ]);
  });

  it("infers column types and deduplicates column names", () => {
    const csv = [
      "Order Date,Category,Category,Units,Price,Returned",
      "2026-01-10,Electronics,Tech,5,19.99,false",
      "2026-01-11,Books,Print,2,9.50,true",
    ].join("\n");

    const dataset = prepareCsvDataset("Q1 Sales!", csv);
    expect(dataset.tableName).toBe("q1_sales");
    expect(dataset.columns).toEqual([
      { name: "order_date", type: "DATE" },
      { name: "category", type: "TEXT" },
      { name: "category_2", type: "TEXT" },
      { name: "units", type: "BIGINT" },
      { name: "price", type: "NUMERIC" },
      { name: "returned", type: "BOOLEAN" },
    ]);
    expect(dataset.rows[0]).toEqual(["2026-01-10", "Electronics", "Tech", 5, 19.99, false]);
  });

  it("rejects CSVs without data rows or with unclosed quotes", () => {
    expect(() => prepareCsvDataset("empty", "a,b\n")).toThrow();
    expect(() => parseCsvRows('a,b\n"unclosed,1')).toThrow("unclosed quote");
  });
});
